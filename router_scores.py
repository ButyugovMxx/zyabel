import json
import re
import secrets
import sqlite3
import time
from pathlib import Path

from flask import Blueprint, abort, current_app, g, request, session

from router_catalog import TCP_IP_CHANNELS, TCP_IP_DISTRACTORS, TCP_IP_DISTRACTOR_SLOTS


router = Blueprint("router", __name__, url_prefix="/router")
ROUND_MS = 30_000
ARCADE_MIN_MS = 3_500
TIMED_ROUND_MS = 40_000
TIMED_CARD_MIN_MS = 350
TIMED_ERROR_LIMIT = 3
TIMED_PACKETS = TIMED_ROUND_MS // TIMED_CARD_MIN_MS + 1
TIMED_FORMAT = 2
MINUTE_FORMAT = 3
MINUTE_ROUND_MS = 60_000
MINUTE_PACKETS = MINUTE_ROUND_MS // TIMED_CARD_MIN_MS + 1
MINUTE_ATTEMPT_LIMIT = 10
MINUTE_WINDOW_MS = 86_400_000
# Even unsteered cards reach a basket within this bound, including feedback.
MINUTE_MAX_CARD_MS = 3_300
FORMATS = {"classic": 0, "arcade": 1, "timed": TIMED_FORMAT, "minute": MINUTE_FORMAT}
WINDOW_MS = 3_600_000
ATTEMPT_LIMIT = 5
ERROR_LIMIT = 3
PACKET_TIMES = (
    2750, 5150, 7550, 9950, 12350, 14750, 17150, 19550, 21950,
    23800, 25400, 27000, 28300, 29400,
)
PACKETS = {
    example["name"]: route
    for route, channel in enumerate(TCP_IP_CHANNELS)
    for example in channel["examples"]
}
DISCARD_ROUTE = len(TCP_IP_CHANNELS)
MINUTE_ROUTES = {**PACKETS, **dict.fromkeys(TCP_IP_DISTRACTORS, DISCARD_ROUTE)}
RANDOM = secrets.SystemRandom()


def now_ms():
    return time.time_ns() // 1_000_000


def database():
    if "router_db" not in g:
        directory = Path(current_app.instance_path)
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        db = sqlite3.connect(directory / "router.sqlite3")
        db.row_factory = sqlite3.Row
        db.executescript("""
            CREATE TABLE IF NOT EXISTS quota (
                account TEXT PRIMARY KEY,
                used INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS attempts (
                id TEXT PRIMARY KEY,
                account TEXT NOT NULL,
                started_at INTEGER NOT NULL,
                terms TEXT NOT NULL,
                errors INTEGER
            );
            CREATE INDEX IF NOT EXISTS attempts_expiry ON attempts (started_at);
            CREATE TABLE IF NOT EXISTS results (
                account TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                errors INTEGER NOT NULL,
                finished_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS timed_results (
                account TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                score INTEGER NOT NULL,
                finished_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS minute_results (
                account TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                errors INTEGER NOT NULL,
                score INTEGER NOT NULL,
                finished_at INTEGER NOT NULL
            );
        """)
        if db.execute("PRAGMA user_version").fetchone()[0] < 2:
            with db:
                db.execute("BEGIN IMMEDIATE")
                version = db.execute("PRAGMA user_version").fetchone()[0]
                if version < 1:
                    db.execute("ALTER TABLE attempts ADD COLUMN arcade INTEGER NOT NULL DEFAULT 0")
                if version < 2:
                    db.execute("ALTER TABLE attempts ADD COLUMN score INTEGER")
                    db.execute("PRAGMA user_version = 2")
        g.router_db = db
    return g.router_db


@router.record_once
def register_database_cleanup(state):
    @state.app.teardown_appcontext
    def close_database(_error=None):
        db = g.pop("router_db", None)
        if db is not None:
            db.close()


def quota_rules(account, game_format):
    if game_format == MINUTE_FORMAT:
        return f"minute:{account}", MINUTE_ATTEMPT_LIMIT, MINUTE_WINDOW_MS
    return account, ATTEMPT_LIMIT, WINDOW_MS


def quota_state(db, account, now, limit):
    row = db.execute(
        "SELECT used, expires_at FROM quota WHERE account = ? AND expires_at > ?",
        (account, now),
    ).fetchone()
    return {
        "remaining": limit - row["used"] if row else limit,
        "reset_ms": row["expires_at"] - now if row else 0,
    }


def packet_order():
    terms = list(PACKETS)
    RANDOM.shuffle(terms)
    # The first repeat differs from the last packet of the first pass.
    repeats = RANDOM.sample(terms[:-1], len(PACKET_TIMES) - len(terms))
    return terms + repeats


def timed_packet_order(count):
    terms = []
    while len(terms) < count:
        batch = RANDOM.sample(list(PACKETS), len(PACKETS))
        if terms and batch[0] == terms[-1]:
            batch.append(batch.pop(0))
        terms.extend(batch)
    return terms[:count]


def minute_packet_order():
    terms = timed_packet_order(MINUTE_PACKETS - len(TCP_IP_DISTRACTORS))
    distractors = RANDOM.sample(TCP_IP_DISTRACTORS, len(TCP_IP_DISTRACTORS))
    for (first, last), term in zip(TCP_IP_DISTRACTOR_SLOTS, distractors, strict=True):
        terms.insert(RANDOM.randint(first, last), term)
    return terms


@router.get("/quota")
def quota():
    game_format = FORMATS.get(request.args.get("format", "classic"))
    if game_format is None:
        abort(400)
    account, limit, _ = quota_rules(session["station"]["signature"], game_format)
    return quota_state(database(), account, now_ms(), limit)


@router.post("/start")
def start():
    account = session["station"]["signature"]
    attempt_id = request.form.get("attempt_id", "")
    game_format = FORMATS.get(request.form.get("format", "classic"))
    if not re.fullmatch(r"[a-f0-9]{32}", attempt_id) or game_format is None:
        abort(400)
    if game_format >= TIMED_FORMAT and session["station"]["demo"]:
        abort(401)

    quota_account, limit, window = quota_rules(account, game_format)
    db = database()
    with db:
        db.execute("BEGIN IMMEDIATE")
        now = now_ms()
        db.execute("DELETE FROM attempts WHERE started_at <= ? AND arcade <> ?", (now - WINDOW_MS, MINUTE_FORMAT))
        db.execute("DELETE FROM attempts WHERE started_at <= ? AND arcade = ?", (now - MINUTE_WINDOW_MS, MINUTE_FORMAT))
        db.execute("DELETE FROM quota WHERE expires_at <= ?", (now,))
        budget = quota_state(db, quota_account, now, limit)
        existing = db.execute(
            "SELECT account, terms, arcade FROM attempts WHERE id = ?", (attempt_id,),
        ).fetchone()
        if existing:
            if existing["account"] != account or existing["arcade"] != game_format:
                abort(409)
            return {"id": attempt_id, "terms": json.loads(existing["terms"]), **budget}
        if budget["remaining"] <= 0:
            return budget, 429

        expires = now + (budget["reset_ms"] or window)
        used = limit - budget["remaining"] + 1
        db.execute(
            """
            INSERT INTO quota (account, used, expires_at) VALUES (?, ?, ?)
            ON CONFLICT(account) DO UPDATE SET used = excluded.used, expires_at = excluded.expires_at
            """,
            (quota_account, used, expires),
        )
        if game_format == MINUTE_FORMAT:
            terms = minute_packet_order()
        elif game_format == TIMED_FORMAT:
            terms = timed_packet_order(TIMED_PACKETS)
        else:
            terms = packet_order()
        db.execute(
            "INSERT INTO attempts (id, account, started_at, terms, arcade) VALUES (?, ?, ?, ?, ?)",
            (attempt_id, account, now, json.dumps(terms), game_format),
        )
    return {"id": attempt_id, "terms": terms, "remaining": limit - used, "reset_ms": expires - now}, 201


@router.post("/attempt/<attempt_id>/finish")
def finish(attempt_id):
    if not re.fullmatch(r"[a-f0-9]{32}", attempt_id):
        abort(404)
    station = session["station"]
    account = station["signature"]
    raw_answers = request.form.get("answers", "")
    if len(raw_answers) > 4 * MINUTE_PACKETS + 2:
        abort(400)
    try:
        answers = json.loads(raw_answers)
    except ValueError:
        abort(400)
    if not isinstance(answers, list) or len(answers) > MINUTE_PACKETS or any(
        type(answer) is not int or not -1 <= answer <= DISCARD_ROUTE
        for answer in answers
    ):
        abort(400)

    db = database()
    with db:
        db.execute("BEGIN IMMEDIATE")
        now = now_ms()
        attempt = db.execute(
            "SELECT started_at, terms, errors, arcade, score FROM attempts WHERE id = ? AND account = ?",
            (attempt_id, account),
        ).fetchone()
        if attempt is None:
            abort(404)
        if attempt["arcade"] >= TIMED_FORMAT:
            return finish_timed(db, station, attempt_id, attempt, answers, now)
        if len(answers) != len(PACKET_TIMES) or DISCARD_ROUTE in answers:
            abort(400)
        if not attempt["arcade"] and -1 in answers:
            abort(400)
        if attempt["errors"] is not None:
            return {"errors": attempt["errors"], "ranked": not station["demo"]}
        elapsed = now - attempt["started_at"]
        minimum = ARCADE_MIN_MS if attempt["arcade"] else ROUND_MS
        if elapsed < minimum:
            return {"wait_ms": minimum - elapsed}, 409
        if elapsed >= WINDOW_MS:
            abort(404)

        terms = json.loads(attempt["terms"])
        errors = sum(answer != PACKETS[term] for answer, term in zip(answers, terms, strict=True))
        if errors > ERROR_LIMIT:
            abort(422)
        db.execute("UPDATE attempts SET errors = ? WHERE id = ?", (errors, attempt_id))
        if not station["demo"]:
            db.execute(
                """
                INSERT INTO results (account, name, errors, finished_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(account) DO UPDATE SET
                    name = excluded.name,
                    errors = excluded.errors,
                    finished_at = excluded.finished_at
                WHERE excluded.errors < results.errors
                """,
                (account, station["name"], errors, now),
            )
    return {"errors": errors, "ranked": not station["demo"]}


def finish_timed(db, station, attempt_id, attempt, answers, now):
    if station["demo"]:
        abort(401)
    minute = attempt["arcade"] == MINUTE_FORMAT
    if len(answers) > (MINUTE_PACKETS if minute else TIMED_PACKETS) or (not minute and DISCARD_ROUTE in answers):
        abort(400)
    if attempt["score"] is not None:
        return {"score": attempt["score"], "errors": attempt["errors"], "ranked": True}
    elapsed = now - attempt["started_at"]
    if elapsed >= (MINUTE_WINDOW_MS if minute else WINDOW_MS):
        abort(404)

    terms = json.loads(attempt["terms"])
    routes = MINUTE_ROUTES if minute else PACKETS
    mistakes = [answer != routes[term] for answer, term in zip(answers, terms)]
    errors = sum(mistakes)
    if minute:
        if len(answers) < MINUTE_ROUND_MS // MINUTE_MAX_CARD_MS - 1:
            abort(422)
        minimum = MINUTE_ROUND_MS
    else:
        if errors > TIMED_ERROR_LIMIT or (errors == TIMED_ERROR_LIMIT and not mistakes[-1]):
            abort(422)
        minimum = (len(answers) - 1) * TIMED_CARD_MIN_MS if errors == TIMED_ERROR_LIMIT else TIMED_ROUND_MS
    if elapsed < minimum:
        return {"wait_ms": minimum - elapsed}, 409

    score = len(answers) - errors
    db.execute("UPDATE attempts SET errors = ?, score = ? WHERE id = ?", (errors, score, attempt_id))
    if minute:
        db.execute(
            """
            INSERT INTO minute_results (account, name, errors, score, finished_at) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(account) DO UPDATE SET
                name = excluded.name,
                errors = excluded.errors,
                score = excluded.score,
                finished_at = excluded.finished_at
            WHERE excluded.errors < minute_results.errors
                OR (excluded.errors = minute_results.errors AND excluded.score > minute_results.score)
            """,
            (station["signature"], station["name"], errors, score, now),
        )
    else:
        db.execute(
            """
            INSERT INTO timed_results (account, name, score, finished_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(account) DO UPDATE SET
                name = excluded.name,
                score = excluded.score,
                finished_at = excluded.finished_at
            WHERE excluded.score > timed_results.score
            """,
            (station["signature"], station["name"], score, now),
        )
    return {"score": score, "errors": errors, "ranked": True}


def minute_leaderboard():
    return database().execute("""
        SELECT account, name, errors, score,
            RANK() OVER (ORDER BY errors, score DESC) AS position
        FROM minute_results
        ORDER BY position, finished_at, account
    """).fetchall()


def timed_leaderboard():
    return database().execute("""
        SELECT account, name, score,
            RANK() OVER (ORDER BY score DESC) AS position
        FROM timed_results
        ORDER BY position, finished_at, account
    """).fetchall()


def leaderboard():
    return database().execute("""
        SELECT account, name, errors, finished_at,
            RANK() OVER (ORDER BY errors) AS position
        FROM results
        ORDER BY position, finished_at, account
    """).fetchall()
