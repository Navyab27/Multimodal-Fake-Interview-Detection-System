"""
services/classroom_service.py

Handles interaction with Google Classroom API.
Used for fetching upcoming assignments and courses.
"""
import logging
from typing import List, Optional
from googleapiclient.discovery import build
from google.oauth2.credentials import Credentials

logger = logging.getLogger(__name__)

def _get_service(access_token: str):
    creds = Credentials(token=access_token)
    return build('classroom', 'v1', credentials=creds)

async def fetch_classroom_assignments(access_token: str) -> List[dict]:
    """
    Fetches upcoming assignments from all active courses.
    """
    try:
        service = _get_service(access_token)
        
        # 1. Fetch courses
        courses_res = service.courses().list(courseStates='ACTIVE').execute()
        courses = courses_res.get('courses', [])
        
        all_assignments = []
        for course in courses:
            course_id = course['id']
            course_name = course['name']
            
            # 2. Fetch coursework for each course
            cw_res = service.courses().courseWork().list(courseId=course_id).execute()
            course_work = cw_res.get('courseWork', [])
            
            for cw in course_work:
                if 'dueDate' in cw:
                    all_assignments.append({
                        "id": cw['id'],
                        "title": cw['title'],
                        "course_name": course_name,
                        "due_date": cw['dueDate'],
                        "link": cw.get('alternateLink'),
                        "type": "classroom_assignment"
                    })
        
        return all_assignments
    except Exception as e:
        logger.error("Failed to fetch Google Classroom data: %s", e)
        return []


# ─────────────────────────────────────────────────────────────────────────────
# Priority List feed — async REST (the client above blocks the event loop)
# ─────────────────────────────────────────────────────────────────────────────

import asyncio
import re
from datetime import date, datetime, timedelta, timezone

import httpx

_CLASSROOM = "https://classroom.googleapis.com/v1"
_DONE_STATES = {"TURNED_IN", "RETURNED"}
_HORIZON_DAYS = 60


def _work_type(title: str, work_type: str) -> str:
    t = title.lower()
    if re.search(r"\b(mid ?sem|end ?sem|exam|examination|final)\b", t):
        return "college_exam"
    if re.search(r"\bquiz\b", t) or work_type in ("MULTIPLE_CHOICE_QUESTION", "SHORT_ANSWER_QUESTION"):
        return "college_quiz"
    return "assignment"


async def fetch_upcoming_work(access_token: str) -> tuple[list[dict], dict]:
    """
    → (events, status). Events are ExtractedEvent-shaped dicts for coursework due in the next
    60 days that the student hasn't turned in. status = {"ok", "courses", "events", "error"}.
    """
    headers = {"Authorization": f"Bearer {access_token}"}
    today = date.today()
    async with httpx.AsyncClient(timeout=20, headers=headers) as client:
        r = await client.get(f"{_CLASSROOM}/courses", params={"courseStates": "ACTIVE", "studentId": "me", "pageSize": 50})
        if r.status_code != 200:
            msg = (r.json().get("error", {}) if r.headers.get("content-type", "").startswith("application/json") else {}).get("message", r.text[:200])
            if "has not been used" in msg or "is disabled" in msg:
                msg = "Google Classroom API is disabled for this app's Google Cloud project — enable it in the console."
            logger.warning("Classroom courses → %s: %s", r.status_code, msg)
            return [], {"ok": False, "courses": 0, "events": 0, "error": msg}
        courses = r.json().get("courses", [])

        async def course_events(course: dict) -> list[dict]:
            cid, cname = course["id"], course.get("name", "Course")
            work_r, subs_r = await asyncio.gather(
                client.get(f"{_CLASSROOM}/courses/{cid}/courseWork",
                           params={"courseWorkStates": "PUBLISHED", "pageSize": 100, "orderBy": "dueDate desc"}),
                client.get(f"{_CLASSROOM}/courses/{cid}/courseWork/-/studentSubmissions",
                           params={"userId": "me", "pageSize": 200}),
            )
            if work_r.status_code != 200:
                return []
            done = set()
            if subs_r.status_code == 200:
                done = {s["courseWorkId"] for s in subs_r.json().get("studentSubmissions", [])
                        if s.get("state") in _DONE_STATES}
            out = []
            for cw in work_r.json().get("courseWork", []):
                d = cw.get("dueDate")
                if not d or cw["id"] in done:
                    continue
                t = cw.get("dueTime") or {}
                try:  # Classroom due date/time is UTC → the student's local time
                    due_dt = datetime(d["year"], d["month"], d["day"], t.get("hours", 23), t.get("minutes", 59),
                                      tzinfo=timezone.utc).astimezone()
                except (KeyError, ValueError):
                    continue
                due = due_dt.date()
                if not (today <= due <= today + timedelta(days=_HORIZON_DAYS)):
                    continue
                out.append({
                    "eventType": _work_type(cw.get("title", ""), cw.get("workType", "")),
                    "title": f"{cw.get('title', 'Coursework')} · {cname}",
                    "company": None,
                    "date": due.isoformat(),
                    "time": due_dt.strftime("%H:%M") if t else None,
                    "marks": cw.get("maxPoints"),
                })
            return out

        results = await asyncio.gather(*(course_events(c) for c in courses), return_exceptions=True)
    events = [e for res in results if isinstance(res, list) for e in res]
    return events, {"ok": True, "courses": len(courses), "events": len(events), "error": None}
