import re
import secrets
import sqlite3
import time
from io import BytesIO
from pathlib import Path

import segno
from flask import Blueprint, abort, current_app, g, request, send_file, session, url_for


relay = Blueprint("relay", __name__, url_prefix="/relay")
LINE_TTL_MS = 30 * 60 * 1000


def valid_line(value):
    return value if re.fullmatch(r"[A-Za-z0-9_-]{22}", value or "") else None


def now_ms():
    return time.time_ns() // 1_000_000


def database():
    if "relay_db" not in g:
        directory = Path(current_app.instance_path)
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        db = sqlite3.connect(directory / "relay.sqlite3")
        db.row_factory = sqlite3.Row
        db.execute("""
            CREATE TABLE IF NOT EXISTS lines (
                id TEXT PRIMARY KEY,
                sender TEXT NOT NULL,
                sender_name TEXT NOT NULL,
                receiver TEXT,
                receiver_name TEXT,
                message TEXT,
                expires_at INTEGER NOT NULL,
                sent_at INTEGER,
                received_at INTEGER
            )
        """)
        g.relay_db = db
    return g.relay_db


@relay.teardown_request
def close_database(_error=None):
    db = g.pop("relay_db", None)
    if db is not None:
        db.close()


def get_line(line_id):
    if not valid_line(line_id):
        abort(404)
    line = database().execute(
        "SELECT * FROM lines WHERE id = ? AND expires_at > ?", (line_id, now_ms()),
    ).fetchone()
    if line is None:
        abort(404)
    return line


def view(line, side):
    signature = session["station"]["signature"]
    if line[side] != signature:
        abort(403)

    if line["received_at"] is not None:
        phase = "received"
    elif line["sent_at"] is not None:
        phase = "sent"
    elif line["receiver"] is not None:
        phase = "connected"
    else:
        phase = "waiting"

    state = {
        "phase": phase,
        "sender": line["sender_name"],
        "receiver": line["receiver_name"],
    }
    if phase == "received":
        state["message"] = line["message"]
        state["delivery_ms"] = max(0, line["received_at"] - line["sent_at"])
    return state


@relay.post("")
def create():
    station = session["station"]
    line_id = secrets.token_urlsafe(16)
    now = now_ms()
    db = database()
    with db:
        db.execute("DELETE FROM lines WHERE expires_at <= ?", (now,))
        db.execute(
            "INSERT INTO lines (id, sender, sender_name, expires_at) VALUES (?, ?, ?, ?)",
            (line_id, station["signature"], station["name"], now + LINE_TTL_MS),
        )
    return {
        "line": line_id,
        **view(get_line(line_id), "sender"),
    }, 201


@relay.get("/<line_id>")
def status(line_id):
    side = "receiver" if request.args.get("receive") == "1" else "sender"
    return view(get_line(line_id), side)


@relay.get("/<line_id>/qr.png")
def qr(line_id):
    line = get_line(line_id)
    if line["sender"] != session["station"]["signature"]:
        abort(403)

    invite = current_app.config["RELAY_ORIGIN"] + url_for("magic", receive=line_id)
    image = BytesIO()
    segno.make_qr(invite).save(image, kind="png", scale=6)
    image.seek(0)
    return send_file(image, mimetype="image/png")


@relay.post("/<line_id>/join")
def join(line_id):
    get_line(line_id)
    station = session["station"]
    db = database()
    with db:
        update = db.execute(
            """
            UPDATE lines SET receiver = ?, receiver_name = ?
            WHERE id = ? AND expires_at > ? AND (receiver IS NULL OR receiver = ?)
            """,
            (station["signature"], station["name"], line_id, now_ms(), station["signature"]),
        )
        if update.rowcount != 1:
            abort(409)
    return view(get_line(line_id), "receiver")


@relay.post("/<line_id>/send")
def send(line_id):
    line = get_line(line_id)
    signature = session["station"]["signature"]
    if line["sender"] != signature:
        abort(403)
    message = request.form.get("message", "").strip()
    if not message or len(message) > 160:
        abort(400)

    db = database()
    now = now_ms()
    with db:
        update = db.execute(
            """
            UPDATE lines SET message = ?, sent_at = ?
            WHERE id = ? AND sender = ? AND expires_at > ?
                AND receiver IS NOT NULL AND sent_at IS NULL
            """,
            (message, now, line_id, signature, now),
        )
        if update.rowcount != 1:
            abort(409)
    return view(get_line(line_id), "sender")


@relay.post("/<line_id>/receive")
def receive(line_id):
    line = get_line(line_id)
    signature = session["station"]["signature"]
    if line["receiver"] != signature:
        abort(403)
    if line["sent_at"] is None:
        abort(409)

    db = database()
    now = now_ms()
    with db:
        db.execute(
            """
            UPDATE lines SET received_at = COALESCE(received_at, ?)
            WHERE id = ? AND receiver = ? AND expires_at > ? AND sent_at IS NOT NULL
            """,
            (now, line_id, signature, now),
        )
    return view(get_line(line_id), "receiver")
