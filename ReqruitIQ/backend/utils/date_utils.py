"""
utils/date_utils.py — deterministic date arithmetic helpers.

All functions are pure (no side-effects, no I/O) so they are trivially testable.
"""
from __future__ import annotations

import os
import re
from datetime import date, datetime, timezone
from typing import Optional


_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}


def today_utc() -> date:
    """Return today's date in UTC."""
    return datetime.now(tz=timezone.utc).date()


def today_local() -> date:
    """
    Today's date in the student's timezone (APP_TIMEZONE, e.g. "Asia/Kolkata"; default: this
    machine's local zone). Deadlines are local-calendar concepts — using UTC made "today" lag by a
    day between midnight and 05:30 IST.
    """
    tz_name = os.getenv("APP_TIMEZONE", "").strip()
    if tz_name:
        try:
            from zoneinfo import ZoneInfo
            return datetime.now(tz=ZoneInfo(tz_name)).date()
        except Exception:  # noqa: BLE001 — unknown zone → fall back to local clock
            pass
    return datetime.now().astimezone().date()


def parse_date_safe(raw: Optional[str]) -> Optional[date]:
    """
    Parse a 'YYYY-MM-DD' string into a ``datetime.date``.

    Returns ``None`` if the string is missing, malformed, or out of range.
    Never raises.
    """
    if not raw:
        return None
    raw = str(raw).strip()
    try:
        if _DATE_PATTERN.match(raw):
            return date.fromisoformat(raw)
        # ISO date-time ("2026-11-20T10:00:00", "2026-11-20 10:00")
        m = re.match(r"^(\d{4}-\d{2}-\d{2})[T ]", raw)
        if m:
            return date.fromisoformat(m.group(1))
        # Day-first numeric, as written in Indian college / placement mails: 20/11/2026, 20-11-26, 20.11.2026
        m = re.match(r"^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$", raw)
        if m:
            d_, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
            y = y + 2000 if y < 100 else y
            return date(y, mo, d_)
        # "20 Nov 2026", "20 November", "Nov 20, 2026", "November 20"
        m = re.match(r"^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s*(\d{4})?$", raw) or None
        if m:
            d_, mon, y = int(m.group(1)), m.group(2), m.group(3)
        else:
            m = re.match(r"^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?$", raw)
            if not m:
                return None
            mon, d_, y = m.group(1), int(m.group(2)), m.group(3)
        month = _MONTHS.get(mon[:3].lower())
        if not month:
            return None
        if y:
            return date(int(y), month, d_)
        # No year: the next occurrence of that day (a deadline mail never refers to last year).
        today = today_local()
        candidate = date(today.year, month, d_)
        return candidate if (candidate - today).days >= -30 else date(today.year + 1, month, d_)
    except ValueError:
        return None


def days_until(event_date: Optional[date], reference: Optional[date] = None) -> Optional[int]:
    """
    Return the number of calendar days between *reference* (default: today UTC)
    and *event_date*.  Returns ``None`` when *event_date* is ``None``.

    Negative values mean the event is in the past; callers decide how to handle
    that (the priority engine clamps to 1).
    """
    if event_date is None:
        return None
    ref = reference or today_utc()
    return (event_date - ref).days


def is_tomorrow(event_date: Optional[date], reference: Optional[date] = None) -> bool:
    """Return ``True`` iff *event_date* is exactly one day after *reference*."""
    delta = days_until(event_date, reference)
    return delta == 1


def format_date(d: Optional[date]) -> Optional[str]:
    """Return an ISO-8601 string or ``None``."""
    return d.isoformat() if d else None


def now_iso() -> str:
    """Return the current UTC timestamp as an ISO-8601 string."""
    return datetime.now(tz=timezone.utc).isoformat()
