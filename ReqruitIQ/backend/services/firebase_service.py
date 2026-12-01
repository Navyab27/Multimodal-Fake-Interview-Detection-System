"""
services/firebase_service.py

Persistence facade with three backends, tried in order:
  1. Supabase (Postgres via REST) — used when SUPABASE_URL/SUPABASE_SECRET_KEY are set.
  2. Firestore — used when a valid firebase_credentials.json is present.
  3. In-memory — always available, always correct, last-resort fallback.

Design decision:
  Every operation is wrapped in try/except and falls through to the next
  backend (and always keeps an in-memory copy) so the service is crash-proof
  regardless of which persistence backend is actually configured.

  In-memory data survives only for the lifetime of the server process.
"""
from __future__ import annotations

import asyncio
import logging
import os
import datetime
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional

import httpx

from config import (
    FIREBASE_CREDENTIALS_FILE,
    FIREBASE_PROJECT_ID,
    SUPABASE_URL,
    SUPABASE_SECRET_KEY,
)

logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────────────────────────────────────
# In-memory store  (always available, always correct)
# ─────────────────────────────────────────────────────────────────────────────
_mem: dict[str, Any] = {}

def _mem_set(key: str, data: dict) -> None:
    _mem[key] = data

def _mem_get(key: str) -> Optional[dict]:
    return _mem.get(key)


def _sanitize_data(data: Any) -> Any:
    """
    Recursively converts Firestore-native objects (datetime, Timestamp)
    to JSON-friendly formats (ISO strings).
    """
    if isinstance(data, dict):
        return {k: _sanitize_data(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [_sanitize_data(v) for v in data]
    elif isinstance(data, datetime.datetime):
        return data.isoformat()
    # Check for google.cloud.firestore.Timestamp if possible, but isoformat() covers standard SDK
    elif hasattr(data, "isoformat"):
        return data.isoformat()
    return data


# ─────────────────────────────────────────────────────────────────────────────
# Supabase client  (optional — Postgres via PostgREST)
# ─────────────────────────────────────────────────────────────────────────────
_SUPABASE_TABLE_URL = f"{SUPABASE_URL.rstrip('/')}/rest/v1/kv_store" if SUPABASE_URL else ""


def _use_supabase() -> bool:
    return bool(SUPABASE_URL and SUPABASE_SECRET_KEY)


def _supabase_headers() -> dict:
    return {
        "apikey": SUPABASE_SECRET_KEY,
        "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
        "Content-Type": "application/json",
    }


async def _supabase_get(key: str) -> Optional[dict]:
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            _SUPABASE_TABLE_URL,
            headers=_supabase_headers(),
            params={"key": f"eq.{key}", "select": "data", "limit": 1},
        )
    resp.raise_for_status()
    rows = resp.json()
    return rows[0]["data"] if rows else None


async def _supabase_set(key: str, data: dict) -> None:
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            _SUPABASE_TABLE_URL,
            headers={**_supabase_headers(), "Prefer": "resolution=merge-duplicates,return=minimal"},
            params={"on_conflict": "key"},
            json=[{
                "key": key,
                "data": data,
                "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            }],
        )
    resp.raise_for_status()


async def _supabase_merge_set(key: str, patch: dict) -> None:
    existing = await _supabase_get(key) or {}
    await _supabase_set(key, {**existing, **patch})


async def _supabase_query_prefix(prefix: str) -> list[dict]:
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            _SUPABASE_TABLE_URL,
            headers=_supabase_headers(),
            params={"key": f"like.{prefix}*", "select": "data"},
        )
    resp.raise_for_status()
    return [row["data"] for row in resp.json()]


if _use_supabase():
    logger.info("Supabase persistence ready (%s).", SUPABASE_URL)


# ─────────────────────────────────────────────────────────────────────────────
# Firestore client  (optional)
# ─────────────────────────────────────────────────────────────────────────────
_db: Any   = None
_executor  = ThreadPoolExecutor(max_workers=4, thread_name_prefix="firestore")


def _try_init_firestore() -> None:
    """
    Only initialise firebase_admin when a valid credentials FILE exists.
    We validate the file is JSON before touching the firebase_admin SDK
    so a stale global app from another project can't pollute our client.
    """
    global _db

    creds_path = os.path.abspath(FIREBASE_CREDENTIALS_FILE)

    # ── Gate 1: file must exist ────────────────────────────────────────────
    if not os.path.isfile(creds_path):
        logger.warning(
            "Firestore: credentials file '%s' not found — using %s.",
            creds_path,
            "Supabase" if _use_supabase() else "in-memory store",
        )
        return

    # ── Gate 2: file must look like valid JSON ─────────────────────────────
    import json
    try:
        with open(creds_path) as f:
            creds_data = json.load(f)
        if "project_id" not in creds_data:
            logger.warning(
                "Firestore: '%s' does not look like a service-account key "
                "(missing 'project_id') — using in-memory store.",
                creds_path,
            )
            return
    except Exception as exc:
        logger.warning("Firestore: could not read credentials file: %s", exc)
        return

    # ── Only reached when we have a real project key ───────────────────────
    try:
        import firebase_admin                                # type: ignore
        from firebase_admin import credentials, firestore   # type: ignore

        # Delete every stale app unconditionally so we start clean
        for stale in list(firebase_admin._apps.values()):
            try:
                firebase_admin.delete_app(stale)
            except Exception:
                pass

        firebase_admin.initialize_app(credentials.Certificate(creds_path))
        _db = firestore.client()
        logger.info(
            "Firestore ready (project=%s).",
            creds_data.get("project_id", FIREBASE_PROJECT_ID or "?"),
        )
    except Exception as exc:
        logger.error("Firestore init failed (%s) — using in-memory store.", exc)
        _db = None


_try_init_firestore()


def _use_firestore() -> bool:
    """True only when a real, tested Firestore client is available."""
    return _db is not None


# ─────────────────────────────────────────────────────────────────────────────
# Async executor helper
# ─────────────────────────────────────────────────────────────────────────────

async def _run(fn) -> Any:
    """Run a zero-arg blocking function on the thread-pool."""
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(_executor, fn)


# ─────────────────────────────────────────────────────────────────────────────
# Persistence helpers — Supabase → Firestore → in-memory
# ─────────────────────────────────────────────────────────────────────────────

async def _persist_get(key: str) -> Optional[dict]:
    if _use_supabase():
        try:
            data = await _supabase_get(key)
            if data is not None:
                return data
        except Exception as exc:
            logger.warning("Supabase get(%s) failed (%s) — falling back.", key, exc)

    if _use_firestore():
        try:
            def _r():
                doc = _db.document(key).get()
                return doc.to_dict() if doc.exists else None
            raw = await _run(_r)
            if raw is not None:
                return _sanitize_data(raw)
        except Exception as exc:
            logger.warning("Firestore get(%s) failed (%s) — falling back.", key, exc)

    return _mem_get(key)


async def _persist_set(key: str, data: dict, *, merge: bool = False) -> None:
    _mem_set(key, {**(_mem_get(key) or {}), **data} if merge else data)

    if _use_supabase():
        try:
            if merge:
                await _supabase_merge_set(key, data)
            else:
                await _supabase_set(key, data)
            return
        except Exception as exc:
            logger.warning("Supabase set(%s) failed (%s) — falling back.", key, exc)

    if _use_firestore():
        try:
            await _run(lambda: _db.document(key).set(data, merge=merge))
        except Exception as exc:
            logger.warning("Firestore set(%s) failed (%s) — kept in-memory.", key, exc)


async def _persist_query_prefix(prefix: str, collection_path: str) -> list[dict]:
    if _use_supabase():
        try:
            return await _supabase_query_prefix(prefix)
        except Exception as exc:
            logger.warning("Supabase prefix-query(%s) failed (%s) — falling back.", prefix, exc)

    if _use_firestore():
        try:
            def _r():
                docs = _db.collection(collection_path).stream()
                return [doc.to_dict() for doc in docs]
            raw = await _run(_r)
            return _sanitize_data(raw)
        except Exception as exc:
            logger.warning("Firestore prefix-query(%s) failed (%s) — falling back.", collection_path, exc)

    return [v for k, v in _mem.items() if k.startswith(prefix)]


# ─────────────────────────────────────────────────────────────────────────────
# Student profile
# ─────────────────────────────────────────────────────────────────────────────

async def get_student_profile(user_id: str) -> Optional[dict]:
    return await _persist_get(f"user_profiles/{user_id}")


async def save_student_profile(user_id: str, profile_data: dict) -> None:
    await _persist_set(f"user_profiles/{user_id}", profile_data, merge=True)
    logger.info("Saved profile for user=%s", user_id)


# ─────────────────────────────────────────────────────────────────────────────
# Study logs
# ─────────────────────────────────────────────────────────────────────────────

async def log_study_hours(user_id: str, date: str, hours_studied: float) -> None:
    key  = f"users/{user_id}/study_logs/{date}"
    data = {"user_id": user_id, "date": date, "hours_studied": hours_studied}
    await _persist_set(key, data)
    logger.info("Logged %.2f hours for user=%s date=%s", hours_studied, user_id, date)


async def get_study_hours(user_id: str, date: str) -> Optional[float]:
    doc = await _persist_get(f"users/{user_id}/study_logs/{date}")
    return doc["hours_studied"] if doc else None


async def get_today_study_hours(user_id: str, today_str: str) -> float:
    hours = await get_study_hours(user_id, today_str)
    return hours if hours is not None else 0.0


# ─────────────────────────────────────────────────────────────────────────────
# Events snapshot
# ─────────────────────────────────────────────────────────────────────────────

async def save_scored_events(user_id: str, date: str, events: list[dict]) -> None:
    key  = f"users/{user_id}/events/{date}"
    data = {"user_id": user_id, "date": date, "events": events}
    await _persist_set(key, data)


# ─────────────────────────────────────────────────────────────────────────────
# Daily plan
# ─────────────────────────────────────────────────────────────────────────────

async def save_daily_plan(user_id: str, date: str, plan: dict) -> None:
    key  = f"users/{user_id}/plans/{date}"
    data = {"user_id": user_id, "date": date, "plan": plan}
    await _persist_set(key, data)


async def get_daily_plan(user_id: str, date: str) -> Optional[dict]:
    doc = await _persist_get(f"users/{user_id}/plans/{date}")
    return doc["plan"] if doc else None


# ─────────────────────────────────────────────────────────────────────────────
# Mission Control — Applications
# ─────────────────────────────────────────────────────────────────────────────

async def save_application(user_id: str, app: dict) -> None:
    app_id = app.get("id") or app.get("company").lower().replace(" ", "_")
    key = f"users/{user_id}/applications/{app_id}"
    await _persist_set(key, app, merge=True)


async def get_applications(user_id: str) -> list[dict]:
    prefix = f"users/{user_id}/applications/"
    return await _persist_query_prefix(prefix, prefix.rstrip("/"))


# ─────────────────────────────────────────────────────────────────────────────
# Mission Control — Performance History
# ─────────────────────────────────────────────────────────────────────────────

async def log_performance_score(user_id: str, date: str, score: int) -> None:
    key = f"users/{user_id}/performance_logs/{date}"
    await _persist_set(key, {"interview_score": score, "date": date}, merge=True)


async def get_performance_history(user_id: str, limit: int = 30) -> list[dict]:
    prefix = f"users/{user_id}/performance_logs/"
    rows = await _persist_query_prefix(prefix, prefix.rstrip("/"))
    return sorted(rows, key=lambda x: x.get("date", ""), reverse=True)[:limit]
