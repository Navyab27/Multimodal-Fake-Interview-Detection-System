"""
Google sign-in (OAuth 2.0 web flow) for VantaOS.

Keys come from backend/.env — nothing is hard-coded:

    GOOGLE_CLIENT_ID       OAuth client ID       (Google Cloud Console → APIs & Services → Credentials →
    GOOGLE_CLIENT_SECRET   OAuth client secret    "OAuth client ID" → type "Web application")
    GOOGLE_REDIRECT_URI    must be listed under "Authorized redirect URIs" on that client
                           (default http://localhost:8000/auth/google/callback)
    FRONTEND_URL           where to send the browser after sign-in (default http://localhost:3000)

Flow:
    GET /auth/google/login     → 307 to Google's consent screen (offline access → refresh token)
    GET /auth/google/callback  → exchanges the code, saves backend/token.json, redirects to FRONTEND_URL
    GET /auth/google/status    → configured? connected? who?
    POST /auth/google/logout   → revokes the token and deletes token.json

token.json is the same file the Gmail service (priority engine, cold outreach) and
GET /api/google-token already use, so every Gmail-powered feature works once you sign in.
"""

from __future__ import annotations

import json
import logging
import os
import secrets
import time
from pathlib import Path
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

# Google may return extra previously-granted scopes; that's fine, not an error.
os.environ.setdefault("OAUTHLIB_RELAX_TOKEN_SCOPE", "1")

TOKEN_PATH = Path(__file__).resolve().parent.parent / "token.json"
PROFILE_PATH = Path(__file__).resolve().parent.parent / "google_profile.json"

SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/classroom.courses.readonly",
    "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
]

_STATE_TTL_S = 600
_pending: dict[str, tuple[float, object, str]] = {}  # state → (created_at, Flow, return_to) — keeps the PKCE verifier


_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


def _settings() -> dict:
    # Re-read .env so keys pasted in later work without restarting the backend.
    try:
        from dotenv import dotenv_values
        for k, v in dotenv_values(_ENV_PATH).items():
            if k.startswith(("GOOGLE_", "FRONTEND_URL")) and v is not None:
                os.environ[k] = v
    except Exception:  # noqa: BLE001
        pass
    return {
        "client_id": os.getenv("GOOGLE_CLIENT_ID", "").strip(),
        "client_secret": os.getenv("GOOGLE_CLIENT_SECRET", "").strip(),
        "redirect_uri": os.getenv("GOOGLE_REDIRECT_URI", "").strip() or "http://localhost:8000/auth/google/callback",
        "frontend_url": (os.getenv("FRONTEND_URL", "").strip() or "http://localhost:3000").rstrip("/"),
    }


def is_configured() -> bool:
    s = _settings()
    return bool(s["client_id"] and s["client_secret"])


def frontend_url() -> str:
    return _settings()["frontend_url"]


def safe_return_to(url: Optional[str]) -> Optional[str]:
    """Only bounce back to a local dev origin (localhost / 127.0.0.1, any port) — never an open redirect."""
    from urllib.parse import urlparse
    if not url:
        return None
    try:
        u = urlparse(url)
    except ValueError:
        return None
    if u.scheme in ("http", "https") and u.hostname in ("localhost", "127.0.0.1") and not u.username:
        return f"{u.scheme}://{u.netloc}"
    return None


def _flow(state: Optional[str] = None):
    from google_auth_oauthlib.flow import Flow

    s = _settings()
    config = {
        "web": {
            "client_id": s["client_id"],
            "client_secret": s["client_secret"],
            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "redirect_uris": [s["redirect_uri"]],
        }
    }
    return Flow.from_client_config(config, scopes=SCOPES, redirect_uri=s["redirect_uri"], state=state)


def login_url(return_to: Optional[str] = None) -> str:
    """Google consent URL. Raises RuntimeError when the keys are missing or a package isn't installed."""
    if not is_configured():
        raise RuntimeError("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set in backend/.env")
    now = time.time()
    for st in [k for k, v in _pending.items() if now - v[0] > _STATE_TTL_S]:
        _pending.pop(st, None)
    state = secrets.token_urlsafe(24)
    try:
        flow = _flow(state)
    except ImportError as e:
        raise RuntimeError(
            f"{e.name or 'google-auth-oauthlib'} is not installed in the Python running the backend — "
            "start it with ./run_backend.sh (uses .venv) or pip install -r requirements.txt"
        ) from e
    url, _ = flow.authorization_url(
        access_type="offline",          # → refresh token, so the backend keeps working after 1 h
        prompt="consent",               # always return a refresh token, even on re-consent
        include_granted_scopes="true",
    )
    _pending[state] = (now, flow, safe_return_to(return_to) or frontend_url())
    return url


def return_to_for(state: Optional[str]) -> str:
    """Where the browser that started this sign-in came from (falls back to FRONTEND_URL)."""
    entry = _pending.get(state or "")
    return entry[2] if entry else frontend_url()


def handle_callback(code: str, state: str) -> dict:
    """Exchange the auth code, persist token.json + basic profile. Returns the profile."""
    entry = _pending.pop(state, None)
    if entry is None or time.time() - entry[0] > _STATE_TTL_S:
        raise ValueError("Sign-in link expired or was already used — please try again.")
    flow = entry[1]
    flow.fetch_token(code=code)
    creds = flow.credentials
    if not creds.refresh_token:
        logger.warning("Google returned no refresh token — access will stop after the token expires.")
    TOKEN_PATH.write_text(creds.to_json())
    try:
        os.chmod(TOKEN_PATH, 0o600)
    except OSError:
        pass
    profile = _fetch_profile(creds.token)
    PROFILE_PATH.write_text(json.dumps(profile))
    logger.info("Google account connected: %s", profile.get("email"))
    return profile


def _fetch_profile(access_token: str) -> dict:
    try:
        r = httpx.get("https://openidconnect.googleapis.com/v1/userinfo",
                      headers={"Authorization": f"Bearer {access_token}"}, timeout=10)
        r.raise_for_status()
        d = r.json()
        return {"email": d.get("email"), "name": d.get("name"), "picture": d.get("picture"),
                "given_name": d.get("given_name")}
    except Exception as e:  # noqa: BLE001
        logger.warning("Could not fetch Google profile: %s", e)
        return {}


def _load_credentials():
    if not TOKEN_PATH.exists():
        return None
    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials

    creds = Credentials.from_authorized_user_file(str(TOKEN_PATH))
    if not creds.valid and creds.expired and creds.refresh_token:
        creds.refresh(Request())
        TOKEN_PATH.write_text(creds.to_json())
    return creds


def status() -> dict:
    configured = is_configured()
    out = {"configured": configured, "connected": False, "profile": None, "scopes": [],
           "login_url": "/auth/google/login" if configured else None}
    try:
        creds = _load_credentials()
    except Exception as e:  # noqa: BLE001 — revoked / corrupt token → treat as disconnected
        logger.warning("Stored Google token unusable: %s", e)
        out["error"] = "Stored Google session expired or was revoked — sign in again."
        return out
    if creds and creds.valid:
        out["connected"] = True
        out["scopes"] = sorted(creds.scopes or [])
        out["gmail"] = any("gmail" in s for s in out["scopes"])
        if PROFILE_PATH.exists():
            try:
                out["profile"] = json.loads(PROFILE_PATH.read_text())
            except ValueError:
                pass
        if not out["profile"]:
            out["profile"] = _fetch_profile(creds.token)
            if out["profile"]:
                PROFILE_PATH.write_text(json.dumps(out["profile"]))
    return out


def logout() -> None:
    try:
        creds = _load_credentials()
        if creds and (creds.refresh_token or creds.token):
            httpx.post("https://oauth2.googleapis.com/revoke",
                       params={"token": creds.refresh_token or creds.token}, timeout=10)
    except Exception as e:  # noqa: BLE001
        logger.warning("Google token revoke failed (continuing with local logout): %s", e)
    for p in (TOKEN_PATH, PROFILE_PATH):
        try:
            p.unlink()
        except FileNotFoundError:
            pass
