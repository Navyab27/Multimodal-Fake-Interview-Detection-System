"""
services/priority_engine.py

Deterministic priority scoring — no randomness, no AI in the numbers, fully auditable.

Formula (unchanged in spirit — see docs/priority-engine.md):
    priority_score = (weight × urgency) + bonus

    urgency = 1 / max(days_until, 1)          confirmed date, today or later
            = 0.5                              no / unparseable date ("treat as ~2 days, unconfirmed")
    bonus   = inactivity nudge  3.0 × urgency  only when 0 h studied today — scales with urgency so it
                                               pushes what is actually due (a flat +3 on every event
                                               never changed the ranking, it only inflated scores)
            + imminent bonus    +1.5 today, +1.0 tomorrow
            + company bonus     tier (placement_drive only) + target-company match (company_service)

Correctness rules added on top of the formula:
    • Past events (days_until < 0) are NOT ranked — previously they got urgency 1.0 and the
      imminent bonus, so an expired deadline outranked tomorrow's interview. They are returned
      separately so the planner/UI can mention them.
    • Duplicates (the same event extracted from several reminder emails) are merged before scoring.
    • "Today" is the student's local date (utils.date_utils.today_local), not UTC.

Tie-breaking (lexicographic, deterministic):
    1. higher priority_score  2. sooner deadline  3. higher event weight
    4. earlier time of day    5. title (alphabetical)
"""
from __future__ import annotations

import asyncio
import logging
import re
from typing import List, Optional, Tuple

from config import EVENT_WEIGHTS
from models.schemas import (
    CompanyProfile,
    EventType,
    ExtractedEvent,
    ScoredEvent,
    StudentProfile,
)
from services import company_service
from utils.date_utils import days_until, parse_date_safe, today_local

logger = logging.getLogger(__name__)

UNDATED_URGENCY = 0.5        # an undated event is treated like one due in ~2 days
INACTIVITY_NUDGE = 3.0       # × urgency, only when nothing was studied today
TODAY_BONUS = 1.5
TOMORROW_BONUS = 1.0


# ─────────────────────────────────────────────────────────────────────────────
# Pure helpers
# ─────────────────────────────────────────────────────────────────────────────

def _get_weight(event_type: EventType) -> int:
    return EVENT_WEIGHTS.get(event_type.value, 1)


def _compute_urgency(days: Optional[int]) -> float:
    """
    urgency = 1 / max(days_until, 1) for dated events (today/tomorrow → 1.0).
    Undated → UNDATED_URGENCY: surfaced, but never above a confirmed deadline due tomorrow.
    (Past events never reach this function — they are filtered out before scoring.)
    """
    if days is None:
        return UNDATED_URGENCY
    return 1.0 / max(days, 1)


def _compute_base_bonus(days: Optional[int], urgency: float, hours_studied: float) -> tuple[float, dict]:
    """Returns (bonus_total, breakdown) for the non-company rules."""
    breakdown: dict = {}
    bonus = 0.0

    if hours_studied <= 0:
        nudge = round(INACTIVITY_NUDGE * urgency, 4)
        bonus += nudge
        breakdown["no_study_bonus"] = nudge

    if days == 0:
        bonus += TODAY_BONUS
        breakdown["urgency_bonus"] = TODAY_BONUS
    elif days == 1:
        bonus += TOMORROW_BONUS
        breakdown["urgency_bonus"] = TOMORROW_BONUS

    return bonus, breakdown


def _time_key(time_str: Optional[str]) -> int:
    """Minutes after midnight for tie-breaking ('2:00 PM', '14:00', '10 am'); unknown → end of day."""
    if not time_str:
        return 24 * 60
    m = re.search(r"(\d{1,2})(?::(\d{2}))?\s*([AaPp][Mm])?", time_str)
    if not m:
        return 24 * 60
    h, mi = int(m.group(1)), int(m.group(2) or 0)
    ap = (m.group(3) or "").lower()
    if ap == "pm" and h < 12:
        h += 12
    if ap == "am" and h == 12:
        h = 0
    return min(h, 23) * 60 + min(mi, 59)


_NOISE = re.compile(r"\b(re|fwd?|fw|reminder|gentle reminder|final reminder|update[d]?|important|urgent)\b[:\s-]*", re.I)


def _dedupe_key(event: ExtractedEvent, parsed_date) -> Tuple[str, str, str]:
    title = _NOISE.sub(" ", event.title or "").lower()
    title = re.sub(r"[^a-z0-9]+", " ", title).strip()
    company = company_service.normalize_company_name(event.company).lower() if event.company else ""
    # Same company + same type + same day is the same event even if subjects differ slightly.
    ident = company or title
    return (event.eventType.value, ident, parsed_date.isoformat() if parsed_date else title)


def _richness(event: ExtractedEvent) -> int:
    return sum(bool(x) for x in (event.date, event.time, event.company, event.marks, event.company_profile))


def dedupe_events(events: List[ExtractedEvent]) -> List[ExtractedEvent]:
    """Merge duplicate extractions (reminder / follow-up mails about the same event), keeping the most complete."""
    best: dict[Tuple[str, str, str], ExtractedEvent] = {}
    order: list[Tuple[str, str, str]] = []
    for ev in events:
        key = _dedupe_key(ev, parse_date_safe(ev.date))
        if key not in best:
            best[key] = ev
            order.append(key)
        elif _richness(ev) > _richness(best[key]):
            best[key] = ev
    if len(order) < len(events):
        logger.info("Merged %d duplicate event(s).", len(events) - len(order))
    return [best[k] for k in order]


# ─────────────────────────────────────────────────────────────────────────────
# Async scoring (company classification may call Groq)
# ─────────────────────────────────────────────────────────────────────────────

async def score_event_async(
    event: ExtractedEvent,
    hours_studied_today: float = 0.0,
    student_profile: Optional[StudentProfile] = None,
) -> ScoredEvent:
    """Score one (upcoming or undated) event with a full, transparent score_breakdown."""
    parsed_date = parse_date_safe(event.date)
    days = days_until(parsed_date, today_local()) if parsed_date else None

    weight = _get_weight(event.eventType)
    urgency = _compute_urgency(days)
    base_bonus, breakdown = _compute_base_bonus(days, urgency, hours_studied_today)

    # ── Company intelligence ───────────────────────────────────────────────
    company_profile: Optional[CompanyProfile] = event.company_profile
    if event.company and company_profile is None:
        company_profile = await company_service.classify_company_tier(event.company)

    is_placement = event.eventType == EventType.placement_drive
    company_bonus = company_service.evaluate_company_priority(
        company_profile, student_profile, is_placement_drive=is_placement,
    )
    if company_bonus:
        breakdown["company_bonus"] = company_bonus

    # ── Final score ────────────────────────────────────────────────────────
    base = weight * urgency
    priority_score = round(base + base_bonus + company_bonus, 4)

    breakdown["weight"] = weight
    breakdown["urgency"] = round(urgency, 6)
    breakdown["base"] = round(base, 4)
    breakdown["total"] = priority_score
    if days is None:
        breakdown["date_unconfirmed"] = True

    logger.debug("Scored '%s' → w=%d u=%.4f bonus=%.2f co=%.1f score=%.4f",
                 event.title, weight, urgency, base_bonus, company_bonus, priority_score)

    return ScoredEvent(
        eventType=event.eventType,
        title=event.title,
        company=event.company,
        company_profile=company_profile,
        # Normalised to ISO so the frontend calendar can place it.
        date=parsed_date.isoformat() if parsed_date else event.date,
        time=event.time,
        marks=event.marks,
        priority_score=priority_score,
        score_breakdown=breakdown,
        days_until=days,
        source_email_id=event.source_email_id,
    )


def split_past_events(events: List[ExtractedEvent]) -> tuple[List[ExtractedEvent], List[ExtractedEvent]]:
    """→ (upcoming_or_undated, past). Past events are not ranked."""
    today = today_local()
    upcoming, past = [], []
    for ev in events:
        d = parse_date_safe(ev.date)
        (past if d is not None and (d - today).days < 0 else upcoming).append(ev)
    return upcoming, past


def _sort_key(s: ScoredEvent):
    return (
        -s.priority_score,
        s.days_until if s.days_until is not None else 999,
        -_get_weight(s.eventType),
        _time_key(s.time),
        s.title,
    )


async def rank_events_async(
    events: List[ExtractedEvent],
    hours_studied_today: float = 0.0,
    student_profile: Optional[StudentProfile] = None,
) -> List[ScoredEvent]:
    """
    Dedupe → drop past events → score all remaining events concurrently → sort deterministically.
    (Use split_past_events() first if the caller wants to report the past ones.)
    """
    upcoming, past = split_past_events(dedupe_events(events))
    if past:
        logger.info("Ignoring %d past event(s) in ranking.", len(past))
    scored: List[ScoredEvent] = await asyncio.gather(*[
        score_event_async(event, hours_studied_today, student_profile) for event in upcoming
    ])
    scored.sort(key=_sort_key)
    return scored
