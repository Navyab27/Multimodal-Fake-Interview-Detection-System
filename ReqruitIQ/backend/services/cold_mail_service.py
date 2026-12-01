"""
services/cold_mail_service.py

Cold Outreach Engine — generates personalised cold-email drafts with Groq.

Pipeline
  1. Company context  — top DuckDuckGo news/hiring snippets (cached 1h per company)
  2. Profile digest    — compact summary of the parsed resume
  3. Groq generation   — 3 tone drafts as strict JSON (json_object mode, 1 retry)
  4. Normalisation     — guaranteed 3 drafts with subject/body, placeholders filled
  5. Fallback          — deterministic template drafts if the LLM is unavailable

Also exposes `refine_draft` (rewrite with an instruction, incl. follow-ups).
"""
from __future__ import annotations

import logging
import re
import time
from typing import Optional
from urllib.parse import quote_plus

import httpx
from bs4 import BeautifulSoup

from config import GROQ_MODEL
from services.groq_service import _call_groq, extract_json

logger = logging.getLogger(__name__)

TONES = ["Direct & Confident", "Story-Driven & Warm", "Technical & Credibility-First"]

_LENGTH_GUIDE = {
    "short": "Keep each body under 90 words — 3 short paragraphs max.",
    "medium": "Keep each body between 110 and 170 words.",
    "long": "Keep each body between 170 and 240 words.",
}

# ─────────────────────────────────────────────────────────────────────────────
# Company context (DuckDuckGo) with in-memory TTL cache
# ─────────────────────────────────────────────────────────────────────────────

_CONTEXT_TTL = 60 * 60
_context_cache: dict[str, tuple[float, list[str]]] = {}


async def fetch_company_context(company: str) -> list[str]:
    """Return up to 3 recent news / hiring snippets about the company."""
    key = company.strip().lower()
    if not key:
        return []
    cached = _context_cache.get(key)
    if cached and time.time() - cached[0] < _CONTEXT_TTL:
        return cached[1]

    snippets: list[str] = []
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True) as client:
            resp = await client.post(
                "https://html.duckduckgo.com/html/",
                headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                },
                data={"q": f"{company} news OR hiring OR launch", "b": "", "kl": "us-en"},
            )
            if resp.status_code == 200:
                soup = BeautifulSoup(resp.text, "html.parser")
                seen: set[str] = set()
                for el in soup.select(".result__snippet"):
                    t = re.sub(r"\s+", " ", el.get_text(" ", strip=True))
                    if len(t) > 40 and t[:60] not in seen:
                        seen.add(t[:60])
                        snippets.append(t[:280])
                    if len(snippets) == 3:
                        break
    except Exception as exc:  # network issues must never break generation
        logger.warning("Company context fetch failed for %s: %s", company, exc)

    # Cache empty results too (shorter) so a blocked scraper doesn't add latency each call
    _context_cache[key] = (time.time() if snippets else time.time() - _CONTEXT_TTL + 300, snippets)
    return snippets


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _profile_digest(profile: dict) -> str:
    skills = profile.get("skills") or {}
    if isinstance(skills, dict):
        tech = (skills.get("technical") or []) + (skills.get("frameworks") or []) + (skills.get("tools") or [])
    else:
        tech = skills if isinstance(skills, list) else []

    projects = []
    for p in (profile.get("projects") or [])[:3]:
        line = p.get("title", "")
        if p.get("description"):
            line += f" — {p['description'][:140]}"
        if p.get("techStack"):
            line += f" ({', '.join(p['techStack'][:5])})"
        projects.append(line)

    exp = []
    for e in (profile.get("experience") or [])[:3]:
        line = f"{e.get('role', '')} at {e.get('company', '')}".strip(" at")
        hl = (e.get("highlights") or [])[:2]
        if hl:
            line += f": {'; '.join(h[:120] for h in hl)}"
        exp.append(line)

    edu = [
        f"{e.get('degree', '')}, {e.get('institution', '')} {e.get('year', '')}".strip(", ")
        for e in (profile.get("education") or [])[:1]
    ]

    return (
        f"Summary: {profile.get('summary', '')}\n"
        f"Skills: {', '.join(dict.fromkeys(tech[:14]))}\n"
        f"Experience: {' | '.join(exp) or 'Student / early career'}\n"
        f"Projects: {' | '.join(projects) or 'n/a'}\n"
        f"Education: {' | '.join(edu) or 'n/a'}"
    )


def _fill_placeholders(text: str, values: dict[str, str]) -> str:
    """Replace common [Placeholder] tokens with known values."""
    mapping = {
        r"\[(recruiter|hiring manager|recipient|contact)('s)? name\]": values.get("recipient_name"),
        r"\[(your|candidate|my) name\]": values.get("sender_name"),
        r"\[company( name)?\]": values.get("company"),
        r"\[(role|position)( title)?\]": values.get("role"),
        r"\[github( link| url)?\]": values.get("github"),
        r"\[linkedin( link| url| profile)?\]": values.get("linkedin"),
        r"\[portfolio( link| url)?\]": values.get("portfolio"),
    }
    for pattern, val in mapping.items():
        if val:
            text = re.sub(pattern, val, text, flags=re.IGNORECASE)
    return text


def _normalise_drafts(raw: object, values: dict[str, str]) -> list[dict]:
    if isinstance(raw, dict):
        raw = raw.get("drafts") or raw.get("emails") or next(
            (v for v in raw.values() if isinstance(v, list)), []
        )
    if not isinstance(raw, list):
        return []

    drafts: list[dict] = []
    for i, d in enumerate(raw[:3]):
        if not isinstance(d, dict):
            continue
        subject = str(d.get("subject") or "").strip()
        body = str(d.get("body") or "").strip().replace("\\n", "\n")
        if not subject or not body:
            continue
        drafts.append({
            "tone": d.get("tone") if d.get("tone") in TONES else TONES[min(i, 2)],
            "subject": _fill_placeholders(subject, values),
            "body": _fill_placeholders(body, values),
        })
    return drafts


def _template_drafts(company: str, role: str, profile: dict, values: dict[str, str]) -> list[dict]:
    """Deterministic fallback so the UI always has something useful to edit."""
    skills = profile.get("skills") or {}
    tech = ((skills.get("technical") or []) + (skills.get("frameworks") or []))[:4] if isinstance(skills, dict) else []
    proj = ((profile.get("projects") or [{}])[0] or {}).get("title") or "a recent project"
    greet = f"Hi {values.get('recipient_name') or 'there'},"
    sign = f"Best,\n{values.get('sender_name') or '[Your Name]'}"
    links = "\n".join(v for v in (values.get("linkedin"), values.get("github"), values.get("portfolio")) if v)
    stack = ", ".join(tech) or "modern web and backend tooling"

    bodies = [
        f"{greet}\n\nI'm reaching out about the {role} role at {company}. I've been building with {stack}, most recently on {proj}, and I'd love to bring that same ownership to your team.\n\nWould you be open to a 15-minute call this week?\n\n{sign}",
        f"{greet}\n\nI've followed {company}'s work for a while, and the {role} opening felt like the right moment to say hello. Building {proj} taught me how much I enjoy shipping things people actually use — which is exactly what draws me to {company}.\n\nI'd really value a short conversation about how I could contribute.\n\n{sign}",
        f"{greet}\n\nQuick note regarding the {role} position at {company}. My core stack is {stack}. In {proj}, I owned the design and implementation end-to-end.\n\nHappy to walk you through the architecture or share code — would a quick chat work?\n\n{sign}",
    ]
    subjects = [
        f"{role} at {company} — quick intro",
        f"Why I'd love to join {company}",
        f"{role} candidate — {stack.split(',')[0]} experience",
    ]
    return [
        {"tone": TONES[i], "subject": subjects[i], "body": bodies[i] + (f"\n{links}" if links else "")}
        for i in range(3)
    ]


# ─────────────────────────────────────────────────────────────────────────────
# Public API
# ─────────────────────────────────────────────────────────────────────────────

async def generate_cold_mails(
    company: str,
    role: str,
    profile: dict,
    *,
    recipient_name: str = "",
    recipient_title: str = "",
    sender_name: str = "",
    links: Optional[dict] = None,
    custom_note: str = "",
    length: str = "medium",
) -> dict:
    """
    Generate 3 tone drafts. Returns {"drafts": [...], "context": [...], "source": "ai"|"template"}.
    """
    links = links or {}
    values = {
        "recipient_name": recipient_name.strip(),
        "sender_name": sender_name.strip(),
        "company": company.strip(),
        "role": role.strip(),
        "github": (links.get("github") or "").strip(),
        "linkedin": (links.get("linkedin") or "").strip(),
        "portfolio": (links.get("portfolio") or "").strip(),
    }
    context = await fetch_company_context(company)

    link_lines = ", ".join(f"{k}: {v}" for k, v in (("GitHub", values["github"]), ("LinkedIn", values["linkedin"]), ("Portfolio", values["portfolio"])) if v)

    system = (
        "You are an expert tech career coach and copywriter. Write cold emails a candidate will send to a "
        "recruiter or hiring manager. Write 3 drafts, one per tone:\n"
        "1. Direct & Confident — context hook → concrete impact/metrics → clear 15-minute call ask.\n"
        "2. Story-Driven & Warm — connect the candidate's journey to the company's mission or recent news → value add.\n"
        "3. Technical & Credibility-First — stack alignment → one project's architecture → collaboration invite.\n\n"
        "Rules:\n"
        f"- {_LENGTH_GUIDE.get(length, _LENGTH_GUIDE['medium'])}\n"
        "- STRICT: only state facts that appear verbatim in the candidate profile. Never invent numbers, "
        "metrics, user counts, uptime, team sizes, employers, or links. If the profile has no metrics, "
        "describe impact qualitatively (what was built and with what) — do NOT add any numbers.\n"
        "- If company context is given, reference ONE concrete detail naturally in the opening line.\n"
        "- Subject lines: specific, under 9 words, no clickbait, no emojis.\n"
        "- Use the recipient's name if provided, otherwise 'Hi there,'.\n"
        "- Sign off with the candidate's name if provided; include provided links under the signature.\n"
        "- Plain text only, use \\n for line breaks. No markdown.\n\n"
        'Return ONLY JSON: {"drafts": [{"tone": "...", "subject": "...", "body": "..."}, ...]}'
    )
    user = (
        f"Target company: {company}\n"
        f"Target role: {role}\n"
        f"Recipient: {values['recipient_name'] or 'unknown'}{f' ({recipient_title})' if recipient_title else ''}\n"
        f"Candidate name: {values['sender_name'] or 'unknown'}\n"
        f"Candidate links: {link_lines or 'none'}\n"
        f"Extra notes from candidate: {custom_note.strip() or 'none'}\n"
        f"Company recent context:\n{chr(10).join('- ' + c for c in context) or 'none available'}\n\n"
        f"Candidate profile:\n{_profile_digest(profile)}"
    )
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]

    for attempt in range(2):
        raw = await _call_groq(
            messages,
            model=GROQ_MODEL,
            temperature=0.7 if attempt == 0 else 0.4,
            max_tokens=6000,  # headroom for reasoning models (gpt-oss)
            response_format={"type": "json_object"},
        )
        drafts = _normalise_drafts(extract_json(raw) if raw else None, values)
        if len(drafts) >= 2:
            return {"drafts": drafts, "context": context, "source": "ai"}
        logger.warning("Cold mail generation attempt %d returned %d drafts", attempt + 1, len(drafts))

    logger.error("Groq generation failed — serving template drafts for %s", company)
    return {"drafts": _template_drafts(company, role, profile, values), "context": context, "source": "template"}


REFINE_PRESETS = {
    "shorter": "Make it about 40% shorter while keeping the hook and the ask.",
    "formal": "Make the tone more formal and polished.",
    "casual": "Make the tone friendlier and more conversational, still professional.",
    "stronger_cta": "Strengthen the call-to-action: propose a specific 15-minute slot this week.",
    "follow_up": (
        "Rewrite this as a brief, polite follow-up email sent 5-7 days after the original got no reply. "
        "Reference the earlier note, add one new piece of value, and keep it under 80 words. "
        "Subject should start with 'Re: ' followed by the original subject."
    ),
}


async def refine_draft(subject: str, body: str, instruction: str, profile: Optional[dict] = None) -> dict:
    """Rewrite a draft per an instruction or preset key. Returns {"subject", "body"}."""
    instr = REFINE_PRESETS.get(instruction, instruction).strip()
    if not instr:
        raise ValueError("Instruction is required.")

    messages = [
        {
            "role": "system",
            "content": (
                "You edit cold emails for job candidates. Apply the instruction to the email. "
                "Keep facts unchanged; never invent metrics or links. Plain text, \\n for line breaks. "
                'Return ONLY JSON: {"subject": "...", "body": "..."}'
            ),
        },
        {
            "role": "user",
            "content": (
                f"Instruction: {instr}\n\nSubject: {subject}\n\nBody:\n{body}"
                + (f"\n\nCandidate profile (for facts only):\n{_profile_digest(profile)}" if profile else "")
            ),
        },
    ]
    raw = await _call_groq(
        messages, model=GROQ_MODEL, temperature=0.5, max_tokens=3000, response_format={"type": "json_object"}
    )
    data = extract_json(raw) if raw else None
    if not isinstance(data, dict) or not data.get("body"):
        raise RuntimeError("The AI could not rewrite this draft. Please try again.")
    return {
        "subject": str(data.get("subject") or subject).strip(),
        "body": str(data["body"]).strip().replace("\\n", "\n"),
    }
