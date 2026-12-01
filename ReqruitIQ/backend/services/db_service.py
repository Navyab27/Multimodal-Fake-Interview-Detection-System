"""
Relational persistence on Supabase (schema: db/schema.sql, from docs/database.md).

Talks to Supabase's REST API (PostgREST) with the service-role / secret key from .env
(SUPABASE_URL, SUPABASE_SECRET_KEY) — the same credentials firebase_service already uses,
no database password needed at runtime.

Every write is best-effort: if Supabase is unreachable or the schema isn't applied yet,
the call logs one warning and returns None so the feature that triggered it keeps working.

Tables written by the app:
    users                ← Google sign-in (email / name / avatar), or a local handle fallback
    interviews           ← final multi-round report (fit score, verdict, proctoring flags)
    interview_scores     ← per-round scores + round details
    mail_tracks          ← every cold email actually sent (follow-up due in 5 days)
    applications         ← auto-apply runs
    roadmaps             ← every generated prep pack
    roadmap_milestones   ← one per day/week of the prep plan; ticking tasks completes them and
                           the DB trigger keeps roadmaps.progress_pct / status in sync
"""

from __future__ import annotations

import json
import logging
import os
import re
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import httpx

logger = logging.getLogger(__name__)

_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
_PROFILE_PATH = Path(__file__).resolve().parent.parent / "google_profile.json"
_TIMEOUT = 10.0

_user_cache: dict[str, str] = {}      # email → users.id
LOCAL_USER_EMAIL = "local-user@vantaos.local"   # used until a Google account is connected
_down_until = 0.0                      # circuit breaker after a connection failure
_warned: set[str] = set()


# ─────────────────────────────────────────────────────────────────────────────
# Low-level REST client
# ─────────────────────────────────────────────────────────────────────────────

def _creds() -> tuple[str, str]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SECRET_KEY", "").strip()
    if not (url and key):
        try:  # keys pasted into .env later work without a restart
            from dotenv import dotenv_values
            vals = dotenv_values(_ENV_PATH)
            url = url or (vals.get("SUPABASE_URL") or "").strip().rstrip("/")
            key = key or (vals.get("SUPABASE_SECRET_KEY") or "").strip()
        except Exception:  # noqa: BLE001
            pass
    return url, key


def enabled() -> bool:
    url, key = _creds()
    return bool(url and key)


def _headers(key: str, prefer: str = "return=representation") -> dict:
    return {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": prefer,
    }


def _warn_once(tag: str, msg: str) -> None:
    if tag not in _warned:
        _warned.add(tag)
        logger.warning(msg)


async def _request(method: str, path: str, *, params: Optional[dict] = None, body: Any = None,
                   prefer: str = "return=representation") -> Optional[Any]:
    global _down_until
    url, key = _creds()
    if not (url and key):
        _warn_once("nocreds", "Supabase not configured (SUPABASE_URL / SUPABASE_SECRET_KEY) — skipping DB writes.")
        return None
    if time.time() < _down_until:
        return None
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            r = await client.request(method, f"{url}/rest/v1/{path}", params=params,
                                     content=json.dumps(body, default=str) if body is not None else None,
                                     headers=_headers(key, prefer))
    except httpx.HTTPError as e:
        _down_until = time.time() + 60
        _warn_once("down", f"Supabase unreachable ({e.__class__.__name__}: {e}) — DB writes paused for 60 s.")
        return None
    if r.status_code >= 400:
        detail = r.text[:300]
        if "42501" in detail or "permission denied" in detail:
            _warn_once("perms", "Supabase refused access (42501 permission denied) — the API roles have no table "
                                "privileges. Run db/fix_permissions.sql in the Supabase SQL Editor (or "
                                "`python scripts/setup_supabase.py`). Nothing is being saved until then.")
        elif "PGRST205" in detail or "does not exist" in detail:
            _warn_once("schema", "Supabase tables missing — run `python scripts/setup_supabase.py` (or paste db/schema.sql "
                                 "into the SQL Editor).")
        else:
            logger.warning("Supabase %s %s → %s %s", method, path, r.status_code, detail)
        return None
    if not r.content:
        return []
    try:
        return r.json()
    except ValueError:
        return None


async def _insert(table: str, row: dict | list) -> Optional[list]:
    return await _request("POST", table, body=row)


async def _select(table: str, **filters: str) -> list:
    params = {"select": filters.pop("select", "*"), **filters}
    return await _request("GET", table, params=params) or []


# ─────────────────────────────────────────────────────────────────────────────
# Users
# ─────────────────────────────────────────────────────────────────────────────

async def upsert_user(email: str, name: Optional[str] = None, avatar_url: Optional[str] = None,
                      parsed_profile: Optional[dict] = None) -> Optional[str]:
    """Create or update a user by email → users.id."""
    email = (email or "").strip().lower()
    if not email:
        return None
    row: dict = {"email": email, "name": name or email.split("@")[0], "updated_at": _now()}
    if avatar_url:
        row["avatar_url"] = avatar_url
    if parsed_profile:
        row["parsed_profile"] = parsed_profile
    res = await _request("POST", "users", params={"on_conflict": "email"}, body=row,
                         prefer="resolution=merge-duplicates,return=representation")
    if res:
        _user_cache[email] = res[0]["id"]
        return res[0]["id"]
    return None


def _signed_in_profile() -> dict:
    try:
        return json.loads(_PROFILE_PATH.read_text())
    except (OSError, ValueError):
        return {}


async def current_user_id(handle: Optional[str] = None) -> Optional[str]:
    """
    The signed-in Google account if there is one, otherwise one stable local identity.
    This is a single-user local app: every screen must resolve to the SAME user, so the handle
    each screen passes (dashboard username, "vanta-user", …) is deliberately not used as identity —
    otherwise interviews, mails and roadmaps would be split across several users.
    """
    prof = _signed_in_profile()
    email = (prof.get("email") or "").lower()
    name = prof.get("name")
    if not email:
        email, name = LOCAL_USER_EMAIL, "VantaOS user"
    if email in _user_cache:
        return _user_cache[email]
    rows = await _select("users", email=f"eq.{email}", select="id")
    if rows:
        _user_cache[email] = rows[0]["id"]
        return rows[0]["id"]
    return await upsert_user(email, name, prof.get("picture"))


# ─────────────────────────────────────────────────────────────────────────────
# Interviews (final multi-round report)
# ─────────────────────────────────────────────────────────────────────────────

_VERDICTS = {"strong hire": "Strong Hire", "hire": "Hire", "borderline": "Borderline", "no hire": "No Hire"}


async def save_interview_report(payload: dict, report: dict, handle: Optional[str] = None) -> Optional[str]:
    uid = await current_user_id(handle)
    if not uid:
        return None
    rounds = report.get("rounds") or {}
    integrity = report.get("integrity") or {}
    ident = (payload.get("integrity") or {}).get("identity") or {}
    proctor = (payload.get("integrity") or {}).get("proctor") or {}
    rec = (report.get("recommendation") or "").lower()
    verdict = "Hold" if rec.startswith("hold") else _VERDICTS.get((report.get("band") or "").lower())
    tech_sum = (rounds.get("tech") or {}).get("summary") or {}
    now = _now()
    interview = await _insert("interviews", {
        "user_id": uid,
        "company": payload.get("company") or "Unknown",
        "role": payload.get("role") or "Unknown",
        "jd_text": (payload.get("jd_text") or "")[:20000] or None,
        "scheduled_at": now,
        "duration_minutes": 45,
        "status": "completed",
        "tab_switch_count": int(proctor.get("tab_switches") or 0),
        "face_verified": not bool((ident.get("face") or {}).get("flagged_count")) and not ident.get("skipped"),
        "voice_verified": not bool((ident.get("voice") or {}).get("flagged_count")) and not ident.get("skipped"),
        "final_fit_score": report.get("fit_score"),
        "hire_verdict": verdict,
        "executive_summary": report.get("headline") or tech_sum.get("overall_verdict"),
        "completed_at": now,
    })
    if not interview:
        return None
    iid = interview[0]["id"]
    await _insert("interview_scores", {
        "interview_id": iid,
        "aptitude_score": (rounds.get("aptitude") or {}).get("score", 0),
        "dsa_score": (rounds.get("dsa") or {}).get("score", 0),
        "tech_score": (rounds.get("tech") or {}).get("score", 0),
        "cultural_score": (rounds.get("cultural") or {}).get("score", 0),
        "round_details": {
            "weights": report.get("weights"),
            "skill_score": report.get("skill_score"),
            "early_exit_penalty": report.get("early_exit_penalty"),
            "integrity": integrity,
            "notes": report.get("notes"),
            "rounds": rounds,
        },
        "strengths": (report.get("strengths") or [])[:10],
        "critical_gaps": (report.get("growth_areas") or [])[:10],
    })
    return iid


# ─────────────────────────────────────────────────────────────────────────────
# Mail tracks (cold outreach)
# ─────────────────────────────────────────────────────────────────────────────

async def save_sent_mail(to_email: str, subject: str, body: str, company: Optional[str] = None,
                         role: Optional[str] = None, recipient_name: Optional[str] = None,
                         tone: Optional[str] = None, handle: Optional[str] = None,
                         follow_up_days: int = 5) -> Optional[str]:
    uid = await current_user_id(handle)
    if not uid:
        return None
    now = datetime.now(timezone.utc)
    domain_company = (to_email.split("@")[-1].split(".")[0] if "@" in to_email else "").capitalize()
    res = await _insert("mail_tracks", {
        "user_id": uid,
        "company": company or domain_company or "Unknown",
        "role": role or "Unknown",
        "recipient_name": recipient_name,
        "recipient_email": to_email,
        "subject": subject[:500],
        "body_snippet": body[:400],
        "tone": tone or "Direct & Confident",
        "status": "sent",
        "is_follow_up": bool(re.match(r"^\s*(re|follow[- ]?up)\b", subject, re.I)),
        "follow_up_due_at": (now + timedelta(days=follow_up_days)).isoformat(),
        "sent_at": now.isoformat(),
    })
    return res[0]["id"] if res else None


# ─────────────────────────────────────────────────────────────────────────────
# Applications (auto-apply)
# ─────────────────────────────────────────────────────────────────────────────

async def save_application(company: str, role: str, job_url: Optional[str] = None,
                           status: str = "applied", handle: Optional[str] = None) -> Optional[str]:
    uid = await current_user_id(handle)
    if not uid:
        return None
    res = await _insert("applications", {
        "user_id": uid, "company": company or "Unknown", "role": role or "Unknown", "job_url": job_url,
        "status": status, "applied_at": _now() if status != "wishlist" else None,
    })
    return res[0]["id"] if res else None


# ─────────────────────────────────────────────────────────────────────────────
# Roadmaps (prep packs) + milestone completion
# ─────────────────────────────────────────────────────────────────────────────

def _category(text: str) -> str:
    t = text.lower()
    if re.search(r"behaviou?r|star|culture|leadership|values", t):
        return "cultural"
    if re.search(r"system design|architecture|scal|distributed|caching|shard", t):
        return "system_design"
    if re.search(r"mock|simulat", t):
        return "mock_test"
    if re.search(r"dsa|leetcode|array|graph|tree|dynamic programming|\bdp\b|algorithm|coding", t):
        return "dsa"
    return "core_prep"


async def save_roadmap(company: str, role: str, days_total: int, strategy: dict,
                       handle: Optional[str] = None) -> Optional[str]:
    """Prep pack → roadmaps row + one roadmap_milestones row per plan entry (Day/Week N)."""
    uid = await current_user_id(handle)
    if not uid:
        return None
    plan = strategy.get("daily_plan") or []
    days_total = max(1, int(days_total or len(plan) or 14))
    rm = await _insert("roadmaps", {
        "user_id": uid, "company": company, "role": role,
        "target_date": (date.today() + timedelta(days=days_total)).isoformat(),
        "days_total": days_total,
        "strategy_overview": str(strategy.get("strategy") or "")[:4000] or None,
        "priority_topics": [str(a) for a in (strategy.get("priority_areas") or [])][:10],
    })
    if not rm:
        return None
    rid = rm[0]["id"]
    unit_days = 7 if plan and str(plan[0].get("day", "")).lower().startswith("week") else 1
    rows = []
    for i, d in enumerate(plan):
        tasks = [str(t) for t in (d.get("tasks") or [])]
        title = f"{d.get('day') or f'Day {i + 1}'}: {d.get('focus') or 'Preparation'}"
        rows.append({
            "roadmap_id": rid,
            "day_number": i * unit_days + 1,
            "order_index": i + 1,
            "title": title[:300],
            "category": _category(f"{d.get('focus', '')} {' '.join(tasks)}"),
            "estimated_hours": 2.0 if unit_days == 1 else 8.0,
            "tasks": [{"id": f"{i}:{ti}", "text": t, "completed": False} for ti, t in enumerate(tasks)],
        })
    if rows:
        await _insert("roadmap_milestones", rows)  # trigger fills total_milestones / status
    return rid


async def set_task_completed(roadmap_id: str, day_index: int, task_index: int, completed: bool) -> Optional[dict]:
    """
    Tick / untick one task of a prep-plan entry. The milestone is complete when all of its tasks are;
    the DB trigger then updates the roadmap's completed_milestones, progress_pct and status.
    """
    ms = await _select("roadmap_milestones", roadmap_id=f"eq.{roadmap_id}", order_index=f"eq.{day_index + 1}",
                       select="id,tasks,is_completed")
    if not ms:
        return None
    m = ms[0]
    tasks = m.get("tasks") or []
    for t in tasks:
        if t.get("id") == f"{day_index}:{task_index}":
            t["completed"] = bool(completed)
    done = bool(tasks) and all(t.get("completed") for t in tasks)
    await _request("PATCH", "roadmap_milestones", params={"id": f"eq.{m['id']}"}, body={
        "tasks": tasks, "is_completed": done, "completed_at": _now() if done else None,
    })
    rm = await _select("roadmaps_overview", id=f"eq.{roadmap_id}",
                       select="id,status,progress_pct,completed_milestones,total_milestones,days_remaining")
    return {"milestone_id": m["id"], "milestone_completed": done, "roadmap": rm[0] if rm else None}


# ─────────────────────────────────────────────────────────────────────────────
# Unified dashboard (docs/database.md §4)
# ─────────────────────────────────────────────────────────────────────────────

async def unified_dashboard(handle: Optional[str] = None) -> dict:
    uid = await current_user_id(handle)
    if not uid:
        return {"connected": False, "items": []}
    interviews = await _select("interviews", user_id=f"eq.{uid}", order="scheduled_at.desc", limit="50",
                               select="company,role,status,scheduled_at,final_fit_score,hire_verdict")
    roadmaps = await _select("roadmaps_overview", user_id=f"eq.{uid}", order="target_date.asc", limit="50",
                             select="id,company,role,status,target_date,progress_pct,completed_milestones,total_milestones,days_remaining")
    mails = await _select("mail_tracks", user_id=f"eq.{uid}", order="sent_at.desc", limit="50",
                          select="company,role,status,follow_up_due_at,recipient_name,recipient_email")
    items = (
        [{"category": "Interview", "company": i["company"], "role": i["role"], "status": i["status"],
          "due_or_scheduled": i["scheduled_at"],
          "score_or_progress": f"{i['final_fit_score']}%" if i.get("final_fit_score") is not None else "Pending"}
         for i in interviews]
        + [{"category": "Roadmap", "company": r["company"], "role": r["role"], "status": r["status"],
            "due_or_scheduled": r["target_date"], "roadmap_id": r["id"],
            "score_or_progress": f"{r['progress_pct']}% complete ({r['completed_milestones']}/{r['total_milestones']})",
            "days_remaining": r["days_remaining"]}
           for r in roadmaps]
        + [{"category": "Cold Outreach", "company": m["company"], "role": m["role"], "status": m["status"],
            "due_or_scheduled": m["follow_up_due_at"],
            "score_or_progress": f"Recipient: {m.get('recipient_name') or m['recipient_email']}"}
           for m in mails]
    )
    items.sort(key=lambda x: str(x.get("due_or_scheduled") or "9999"))
    return {"connected": True, "user_id": uid, "items": items}


async def history(handle: Optional[str] = None, limit: int = 100) -> dict:
    """
    Everything the user has done, newest first, with full detail:
    roadmaps (+ milestones/tasks), interviews (+ per-round scores), cold emails, applications.
    """
    uid = await current_user_id(handle)
    if not uid:
        return {"connected": False, "roadmaps": [], "interviews": [], "mails": [], "applications": []}
    lim = str(max(1, min(limit, 500)))
    roadmaps = await _select(
        "roadmaps_overview", user_id=f"eq.{uid}", order="created_at.desc", limit=lim,
        select="id,company,role,status,target_date,days_total,days_remaining,progress_pct,"
               "completed_milestones,total_milestones,strategy_overview,priority_topics,created_at,updated_at")
    if roadmaps:
        ids = ",".join(r["id"] for r in roadmaps)
        ms = await _select("roadmap_milestones", roadmap_id=f"in.({ids})", order="order_index.asc",
                           select="id,roadmap_id,day_number,order_index,title,category,estimated_hours,"
                                  "tasks,is_completed,completed_at")
        by_rm: dict[str, list] = {}
        for m in ms:
            by_rm.setdefault(m["roadmap_id"], []).append(m)
        for r in roadmaps:
            r["milestones"] = by_rm.get(r["id"], [])
    interviews = await _select(
        "interviews", user_id=f"eq.{uid}", order="created_at.desc", limit=lim,
        select="id,company,role,target_level,status,scheduled_at,completed_at,duration_minutes,"
               "tab_switch_count,face_verified,voice_verified,final_fit_score,hire_verdict,executive_summary,"
               "created_at,interview_scores(aptitude_score,dsa_score,tech_score,cultural_score,strengths,critical_gaps)")
    for i in interviews:
        sc = i.pop("interview_scores", None)
        i["scores"] = (sc[0] if isinstance(sc, list) and sc else sc) or None
    mails = await _select(
        "mail_tracks", user_id=f"eq.{uid}", order="sent_at.desc", limit=lim,
        select="id,company,role,recipient_name,recipient_email,subject,body_snippet,tone,status,"
               "is_follow_up,follow_up_due_at,sent_at,replied_at")
    applications = await _select(
        "applications", user_id=f"eq.{uid}", order="created_at.desc", limit=lim,
        select="id,company,role,job_url,status,applied_at,created_at")
    return {"connected": True, "user_id": uid, "roadmaps": roadmaps, "interviews": interviews,
            "mails": mails, "applications": applications}


# ─────────────────────────────────────────────────────────────────────────────
# Per-section UI history (Mock Interview History, My Preps & Roadmaps, Outreach Log)
# Each item is the exact object the section renders, stored in kv_store under
#   hist:<user_id>:<section>:<item_id>
# so a section's history survives browser changes. The relational tables above are
# still written by the feature endpoints for reporting.
# ─────────────────────────────────────────────────────────────────────────────

HISTORY_SECTIONS = {"interviews", "roadmaps", "outreach"}
_ITEM_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,120}$")


def _hist_key(uid: str, section: str, item_id: str = "") -> str:
    return f"hist:{uid}:{section}:{item_id}"


def valid_history_ref(section: str, item_id: Optional[str] = None) -> bool:
    return section in HISTORY_SECTIONS and (item_id is None or bool(_ITEM_ID_RE.match(item_id)))


async def list_history_items(section: str) -> Optional[list]:
    """All saved items of one section, or None when Supabase can't be used (caller stays local-only)."""
    uid = await current_user_id()
    if not uid:
        return None
    rows = await _request("GET", "kv_store", params={
        "select": "data", "key": f"like.{_hist_key(uid, section)}*", "order": "updated_at.desc", "limit": "500",
    })
    if rows is None:
        return None
    return [r["data"] for r in rows if isinstance(r.get("data"), dict)]


async def put_history_item(section: str, item_id: str, item: dict) -> bool:
    uid = await current_user_id()
    if not uid:
        return False
    res = await _request("POST", "kv_store", params={"on_conflict": "key"},
                         body={"key": _hist_key(uid, section, item_id), "data": {**item, "id": item_id},
                               "updated_at": _now()},
                         prefer="resolution=merge-duplicates,return=minimal")
    return res is not None


async def delete_history_item(section: str, item_id: str) -> bool:
    uid = await current_user_id()
    if not uid:
        return False
    res = await _request("DELETE", "kv_store", params={"key": f"eq.{_hist_key(uid, section, item_id)}"},
                         prefer="return=minimal")
    return res is not None


async def status() -> dict:
    url, key = _creds()
    if not (url and key):
        return {"configured": False, "reachable": False, "schema": False}
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            r = await client.get(f"{url}/rest/v1/roadmaps_overview", params={"select": "id", "limit": 1},
                                 headers=_headers(key))
        ok = r.status_code == 200
        out = {"configured": True, "reachable": True, "schema": ok, "detail": None if ok else r.text[:200]}
        if not ok and "42501" in r.text:
            out["fix"] = "Tables exist but the API role has no privileges — run db/fix_permissions.sql in the SQL Editor."
        return out
    except httpx.HTTPError as e:
        return {"configured": True, "reachable": False, "schema": False, "detail": f"{e.__class__.__name__}: {e}"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()
