import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from urllib.error import URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from dotenv import load_dotenv
from flask import Flask, abort, flash, redirect, render_template, request, session, url_for

from router_catalog import TCP_IP_CHANNELS
from router_scores import ATTEMPT_LIMIT, ERROR_LIMIT, PACKET_TIMES, ROUND_MS, leaderboard, router


def read_json(url, *, data=None, headers=None):
    with urlopen(Request(url, data=data, headers=headers or {}), timeout=8) as response:
        return json.load(response)


def create_app():
    load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))
    app = Flask(__name__, instance_path=os.getenv("PORTFOLIO_INSTANCE_PATH"))
    secret_key = os.getenv("FLASK_SECRET_KEY")
    client_id = os.getenv("YANDEX_CLIENT_ID")
    client_secret = os.getenv("YANDEX_CLIENT_SECRET")
    redirect_uri = os.getenv("YANDEX_REDIRECT_URI", "http://127.0.0.1:5000/auth/yandex/callback")
    origin = urlsplit(redirect_uri)
    app.config.update(
        SECRET_KEY=secret_key or secrets.token_hex(32),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=origin.scheme == "https",
    )
    app.register_blueprint(router)
    oauth_ready = bool(secret_key and client_id and client_secret and redirect_uri)
    demo_enabled = os.getenv("MAGIC_DEMO") == "1"

    def open_station(identity, name, *, demo=False):
        signature = hmac.new(app.secret_key.encode(), identity.encode(), hashlib.sha256).hexdigest()
        session.clear()
        session["station"] = {"name": name, "signature": signature[:12], "demo": demo}

    def require_form_token():
        expected = session.get("form_token")
        provided = request.form.get("token", "").encode()
        if not expected or not secrets.compare_digest(expected.encode(), provided):
            abort(400)

    def current_form_token():
        if session.get("station") or demo_enabled:
            if "form_token" not in session:
                session["form_token"] = secrets.token_urlsafe(24)
            return session["form_token"]

    @app.before_request
    def protect_router():
        if request.blueprint == "router":
            if not session.get("station"):
                abort(401)
            if request.method == "POST":
                require_form_token()

    @app.after_request
    def protect_private_pages(response):
        if request.blueprint == "router" or request.endpoint in {
            "magic", "rating", "yandex_login", "yandex_callback", "demo", "logout",
        }:
            response.headers["Cache-Control"] = "no-store"
            response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/index.html")
    def old_index():
        return redirect(url_for("index"), code=301)

    @app.get("/magic")
    def magic():
        return render_template(
            "magic.html", station=session.get("station"), oauth_ready=oauth_ready,
            demo_enabled=demo_enabled, form_token=current_form_token(), channels=TCP_IP_CHANNELS,
            packet_times=PACKET_TIMES, round_ms=ROUND_MS, error_limit=ERROR_LIMIT,
            attempt_limit=ATTEMPT_LIMIT, goal=len(PACKET_TIMES) - ERROR_LIMIT,
        )

    @app.get("/magic/arcade")
    def arcade():
        return render_template("magic-arcade.html", channels=TCP_IP_CHANNELS)

    @app.get("/magic/rating")
    def rating():
        station = session.get("station")
        entries = leaderboard() if station and not station["demo"] else []
        return render_template(
            "router-rating.html", station=station, oauth_ready=oauth_ready,
            form_token=current_form_token(), entries=entries,
        )

    @app.get("/auth/yandex")
    def yandex_login():
        destination = "rating" if request.args.get("next") == "rating" else "magic"
        if not oauth_ready:
            return redirect(url_for(destination))

        state = secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        session["oauth"] = {
            "state": state, "verifier": verifier, "issued_at": time.time(),
            "rating": destination == "rating",
        }
        params = urlencode({
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": "login:info",
            "state": state,
            "code_challenge": challenge.rstrip(b"=").decode(),
            "code_challenge_method": "S256",
        })
        return redirect(f"https://oauth.yandex.ru/authorize?{params}")

    @app.get("/auth/yandex/callback")
    def yandex_callback():
        attempt = session.get("oauth")
        state = request.args.get("state", "").encode()
        if not oauth_ready or not attempt or not secrets.compare_digest(attempt["state"].encode(), state):
            flash("Не удалось подтвердить вход. Начните заново со станции.")
            return redirect(url_for("magic"))

        session.pop("oauth")
        code = request.args.get("code")
        if time.time() - attempt["issued_at"] > 600:
            flash("Время на вход истекло. Попробуйте ещё раз.")
        elif request.args.get("error") == "access_denied":
            flash("Вход отменён. Попробуйте ещё раз, когда будете готовы.")
        elif code and not request.args.get("error"):
            try:
                token = read_json("https://oauth.yandex.ru/token", data=urlencode({
                    "grant_type": "authorization_code", "code": code, "client_id": client_id,
                    "client_secret": client_secret, "code_verifier": attempt["verifier"],
                }).encode())
                profile = read_json("https://login.yandex.ru/info?format=json", headers={
                    "Authorization": f"OAuth {token['access_token']}",
                })
                identity = profile["id"]
                if profile.get("client_id") != client_id or not isinstance(identity, str) or not identity:
                    raise ValueError("Invalid Yandex ID response")
                name = " ".join((profile.get("first_name") or "").split())[:36] or "Радист"
                open_station(f"yandex:{identity}", name)
            except (URLError, TimeoutError, ValueError, KeyError, TypeError, AttributeError):
                flash("Яндекс ID не завершил вход. Попробуйте ещё раз.")
        else:
            flash("Яндекс ID не завершил вход. Попробуйте ещё раз.")

        return redirect(url_for("rating" if attempt.get("rating") else "magic"))

    @app.post("/auth/demo")
    def demo():
        if not demo_enabled:
            abort(404)
        require_form_token()
        if not session.get("station"):
            open_station("demo", "Гость", demo=True)
        return redirect(url_for("magic"), code=303)

    @app.post("/auth/logout")
    def logout():
        require_form_token()
        session.clear()
        return redirect(url_for("magic"), code=303)

    return app
