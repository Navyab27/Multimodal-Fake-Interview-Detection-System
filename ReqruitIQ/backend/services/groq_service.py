"""
services/groq_service.py

Low-level async wrapper for the Groq Chat Completions API.

Responsibilities:
  - Single shared httpx client (created per call — Groq is stateless REST)
  - Retry with exponential back-off on 429 / 5xx
  - JSON extraction from LLM response text
  - Email text sanitisation before sending to external API
  - Two public coroutines:
      extract_events_from_email(subject, body) → list[dict]
      generate_daily_plan(sorted_events_json)  → dict | None
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any, Optional

import os
import httpx

from config import GROQ_CLASSIFY_MODEL, GROQ_FALLBACK_MODELS, GROQ_MODEL

logger = logging.getLogger(__name__)

_GROQ_URL       = "https://api.groq.com/openai/v1/chat/completions"
_MAX_TOKENS     = 4096
_RETRY_DELAYS   = [1.0, 2.5, 5.0]


# ─────────────────────────────────────────────────────────────────────────────
# Text sanitation
# ─────────────────────────────────────────────────────────────────────────────

def sanitize_email_text(text: str) -> str:
    """
    Strip email addresses, phone numbers, and collapse blank lines before
    sending to an external LLM to reduce PII exposure and token waste.
    """
    text = re.sub(r"[\w.\-+]+@[\w.\-]+\.\w+", "[EMAIL]", text)
    text = re.sub(r"\+?\d[\d\s\-().]{7,}\d", "[PHONE]", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


# ─────────────────────────────────────────────────────────────────────────────
# Core HTTP helper
# ─────────────────────────────────────────────────────────────────────────────

# ─── Shared Client ────────────────────────────────────────────────────────────
_client: httpx.AsyncClient | None = None

async def get_groq_client() -> httpx.AsyncClient:
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(timeout=60.0)
    return _client

# ─── Per-model token budget (Groq free tier: ~8k tokens/minute per model) ─────
# Groq counts prompt + requested max_tokens against a rolling 60 s window. Firing several
# large requests at once (e.g. the prep pack) blows the window and every retry 429s again
# before it refills. We track our own spend per model and wait for room before sending.
import time as _time

_WINDOW_S = 60.0
_DEFAULT_TPM = int(os.getenv("GROQ_TPM_LIMIT", "8000"))
_tpm_limit: dict[str, int] = {}
_spend: dict[str, list[list[float]]] = {}   # model → [[timestamp, tokens], …]
_budget_lock = asyncio.Lock()


def _estimate_tokens(messages: list[dict]) -> int:
    return int(sum(len(str(m.get("content", ""))) for m in messages) / 3.5) + 20 * len(messages)


def _parse_duration(v: Optional[str]) -> float:
    """Groq reset headers look like '7.66s', '577ms', '1m2.5s'."""
    if not v:
        return 0.0
    total = 0.0
    for num, unit in re.findall(r"([\d.]+)(ms|h|m|s)", v):
        total += float(num) * {"ms": 0.001, "s": 1, "m": 60, "h": 3600}[unit]
    return total


def _clamp_max_tokens(model: str, prompt_tokens: int, max_tokens: int) -> int:
    limit = _tpm_limit.get(model, _DEFAULT_TPM)
    room = limit - prompt_tokens - 200
    return max(256, min(max_tokens, room))


async def _reserve(model: str, cost: int, max_wait: float) -> Optional[list]:
    """Wait (≤ max_wait s) until `cost` tokens fit in the model's 60 s window, then book them."""
    deadline = _time.monotonic() + max_wait
    while True:
        async with _budget_lock:
            now = _time.monotonic()
            log = [e for e in _spend.get(model, []) if now - e[0] < _WINDOW_S]
            _spend[model] = log
            used = sum(e[1] for e in log)
            limit = _tpm_limit.get(model, _DEFAULT_TPM)
            if used + cost <= limit or not log:
                entry = [now, float(cost)]
                log.append(entry)
                return entry
            # Room frees up as the oldest bookings age out of the window.
            freed, wait = used, _WINDOW_S
            for ts, tok in log:
                freed -= tok
                if freed + cost <= limit:
                    wait = _WINDOW_S - (now - ts) + 0.25
                    break
        if _time.monotonic() + wait > deadline:
            return None
        await asyncio.sleep(min(wait, 5.0))


# Models whose *daily* quota (TPD/RPD) is used up → monotonic time when it's worth trying again.
_exhausted: dict[str, float] = {}


def model_available(model: str) -> bool:
    return _exhausted.get(model, 0.0) <= _time.monotonic()


def _fallback_models(tried: tuple[str, ...]) -> list[str]:
    chain = dict.fromkeys([GROQ_MODEL, GROQ_CLASSIFY_MODEL, *GROQ_FALLBACK_MODELS])
    return [m for m in chain if m and m not in tried and model_available(m)]


def _penalise(model: str, seconds: float) -> None:
    """Groq said 429: treat the window as full until it says the budget resets."""
    limit = _tpm_limit.get(model, _DEFAULT_TPM)
    stamp = _time.monotonic() - _WINDOW_S + max(seconds, 1.0)
    _spend.setdefault(model, []).append([stamp, float(limit)])


async def _call_groq(
    messages: list[dict],
    *,
    model: str = "",
    temperature: float = 0.1,
    max_tokens: int = _MAX_TOKENS,
    response_format: Optional[dict] = None,
    extra: Optional[dict] = None,
    fail_fast_on_429: bool = False,
    _tried: tuple[str, ...] = (),
) -> Optional[str]:
    """
    Send a chat completion request to Groq and return the assistant's text.
    Uses a shared httpx client for connection pooling.

    extra             — additional payload fields (e.g. {"reasoning_effort": "low"} for gpt-oss)
    fail_fast_on_429  — return None immediately on a rate limit so the caller can switch models
    """
    api_key = os.environ.get("GROQ_API_KEY", "").strip()
    if not api_key:
        logger.error("GROQ_API_KEY is not set — Groq call skipped.")
        return None

    chosen_model = model or GROQ_MODEL
    tried = (*_tried, chosen_model)

    async def fallback() -> Optional[str]:
        for nxt in _fallback_models(tried):
            logger.warning("Falling back to %s after rate limits on %s.", nxt, chosen_model)
            return await _call_groq(
                messages, model=nxt, temperature=temperature, max_tokens=max_tokens,
                response_format=response_format, extra=extra, _tried=tried,
            )
        return None

    if not model_available(chosen_model):
        # Daily quota already known to be gone — don't waste a request on it.
        return None if fail_fast_on_429 else await fallback()

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": chosen_model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if response_format:
        payload["response_format"] = response_format
    if extra:
        payload.update(extra)
    if "gpt-oss" not in chosen_model:
        payload.pop("reasoning_effort", None)  # gpt-oss-only knob; other models reject "low"

    client = await get_groq_client()

    prompt_tokens = _estimate_tokens(messages)
    payload["max_tokens"] = _clamp_max_tokens(chosen_model, prompt_tokens, max_tokens)
    cost = prompt_tokens + payload["max_tokens"]

    last_status: Optional[int] = None
    wait_hint = 0.0
    for attempt, delay in enumerate([0.0] + _RETRY_DELAYS, start=1):
        delay = max(delay, wait_hint)
        wait_hint = 0.0
        if delay:
            await asyncio.sleep(delay)
        # Fail-fast callers have another model to try, so only wait briefly for room on this one.
        booking = await _reserve(chosen_model, cost, max_wait=3.0 if fail_fast_on_429 else 75.0)
        if booking is None:
            if fail_fast_on_429:
                logger.info("Groq budget full (model=%s) — caller will try another model", chosen_model)
                return None
            last_status = 429
            continue
        try:
            resp = await client.post(_GROQ_URL, headers=headers, json=payload)
            try:
                lim = resp.headers.get("x-ratelimit-limit-tokens")
                if lim:
                    _tpm_limit[chosen_model] = int(lim)
            except ValueError:
                pass

            if resp.status_code == 200:
                body = resp.json()
                used_tokens = (body.get("usage") or {}).get("total_tokens")
                if used_tokens:
                    booking[1] = float(used_tokens)  # free the unused part of max_tokens
                return body["choices"][0]["message"]["content"]

            if resp.status_code == 429 and ("per day" in resp.text.lower()):
                # Daily quota (TPD/RPD) — retrying this model is pointless until it resets.
                retry = float(resp.headers.get("retry-after", "0") or 0)
                _exhausted[chosen_model] = _time.monotonic() + max(retry, 60.0)
                logger.warning("Groq daily quota reached for %s (retry in %.0fs) — switching model.", chosen_model, retry)
                last_status = 429
                if fail_fast_on_429:
                    return None
                break

            if resp.status_code == 429:
                reset = max(_parse_duration(resp.headers.get("x-ratelimit-reset-tokens")),
                            float(resp.headers.get("retry-after", "0") or 0))
                _penalise(chosen_model, reset)
                if "request too large" in resp.text.lower() or "reduce your message size" in resp.text.lower():
                    payload["max_tokens"] = max(256, payload["max_tokens"] // 2)
                    cost = prompt_tokens + payload["max_tokens"]

            if resp.status_code == 429 and fail_fast_on_429:
                logger.info("Groq 429 (model=%s) — failing fast so caller can switch model", chosen_model)
                return None

            if resp.status_code in (429, 500, 502, 503):
                last_status = resp.status_code
                logger.warning(
                    "Groq API %s on attempt %d (model=%s) — retrying…",
                    resp.status_code, attempt, chosen_model,
                )
                continue

            logger.error(
                "Groq non-retryable error %s: %s",
                resp.status_code, resp.text[:400],
            )
            return None

        except (httpx.TimeoutException, httpx.ConnectError) as exc:
            logger.warning("Groq network error attempt %d: %s", attempt, exc)

    logger.error("Groq API failed (model=%s).", chosen_model)
    # This model is rate-limited → try the next model, which has its own quota.
    if last_status == 429:
        return await fallback()
    return None


# ─────────────────────────────────────────────────────────────────────────────
# JSON extraction
# ─────────────────────────────────────────────────────────────────────────────

def extract_json(text: str) -> Any:
    """
    Extract the first valid JSON object or array from LLM output.
    Handles markdown fences, inline JSON, and bare JSON.
    """
    # 1. Fenced code block (```json … ```)
    m = re.search(r"```(?:json)?\s*([\[\{].*?)```", text, re.DOTALL)
    if m:
        content = m.group(1)
        try:
            return json.loads(content)
        except json.JSONDecodeError:
            cleaned = _clean_llm_json(content)
            try:
                return json.loads(cleaned)
            except json.JSONDecodeError:
                pass

    # 2. First JSON-looking substring
    m = re.search(r"([\[\{].*[\]\}])", text, re.DOTALL)
    if m:
        content = m.group(1)
        try:
            return json.loads(content)
        except json.JSONDecodeError:
            cleaned = _clean_llm_json(content)
            try:
                return json.loads(cleaned)
            except json.JSONDecodeError:
                pass

    # 3. Entire string
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        cleaned = _clean_llm_json(text)
        try:
            return json.loads(cleaned)
        except json.JSONDecodeError:
            return None


def _clean_llm_json(text: str) -> str:
    """
    Heuristically fix common LLM JSON errors:
    - Replace backticks used for multi-line strings with escaped double quotes
    - Remove trailing commas before closing braces/brackets
    """
    # 1. Replace backticks used as string delimiters: "key": `value` -> "key": "value"
    # This also attempts to escape newlines inside the content for valid JSON
    def backtick_replacer(match):
        prefix = match.group(1)
        content = match.group(2)
        # Escape double quotes and newlines in the content
        content = content.replace('"', '\\"').replace("\n", "\\n")
        return f'{prefix}"{content}"'

    text = re.sub(r'(:\s*)`([\s\S]*?)`', backtick_replacer, text)

    # 2. Remove trailing commas in objects/arrays
    text = re.sub(r",\s*([\]\}])", r"\1", text)

    return text


# ─────────────────────────────────────────────────────────────────────────────
# Public coroutine: company classification
# ─────────────────────────────────────────────────────────────────────────────

async def classify_company_with_groq(company_name: str) -> Optional[dict]:
    """
    Ask Groq to classify *company_name* into a placement tier.

    Returns a dict like::
        {"tier": "Tier1", "reason": "FAANG — top product company."}
    or None on failure.
    """
    messages = [
        {
            "role": "system",
            "content": (
                "You are an expert on Indian campus placements. "
                "Classify companies into tiers based on brand, package, and work culture. "
                "Respond ONLY with a valid JSON object — no prose."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Classify this company for Indian campus placements:\n\nCompany: {company_name}\n\n"
                "Return ONLY this JSON:\n"
                '{"tier": "Tier1 | Tier2 | Tier3 | Unknown", "reason": "<short reason>"}\n\n'
                "Rules:\n"
                "- Tier1: FAANG, top product companies (Google, Meta, Apple, Microsoft, Amazon, "
                "  Stripe, Anthropic, OpenAI, Goldman Sachs quant, DE Shaw, etc.)\n"
                "- Tier2: Good product companies / funded startups "
                "  (Adobe, Uber, Atlassian, Razorpay, Zepto, CRED, Meesho, etc.)\n"
                "- Tier3: Mass recruiters / IT services "
                "  (TCS, Infosys, Wipro, Capgemini, Cognizant, Accenture, etc.)\n"
                "- Unknown: Insufficient information\n"
                "Return ONLY the JSON. No other text."
            ),
        },
    ]
    raw = await _call_groq(messages, model=GROQ_CLASSIFY_MODEL, temperature=0.0, max_tokens=128)
    if not raw:
        return None
    return extract_json(raw)


# ─────────────────────────────────────────────────────────────────────────────
# Public coroutine: event extraction
# ─────────────────────────────────────────────────────────────────────────────

async def extract_events_from_email(subject: str, body: str) -> list[dict]:
    """
    Use Groq to extract structured placement/exam events from one email.
    Returns an empty list on failure — never raises.
    """
    clean_subject = sanitize_email_text(subject)
    clean_body    = sanitize_email_text(body)

    messages = [
        {
            "role": "system",
            "content": (
                "You are a structured information extractor for a student placement assistant. "
                "Extract ALL placement/exam/internship/assignment events from emails. "
                "Respond ONLY with a valid JSON array — no prose, no markdown."
            ),
        },
        {
            "role": "user",
            "content": (
                f"EMAIL SUBJECT: {clean_subject}\nEMAIL BODY:\n{clean_body}\n\n"
                "Extract all events. Each object MUST follow this EXACT schema:\n"
                "{\n"
                '  "eventType": "<placement_drive|aptitude_test|college_exam|'
                'internship_deadline|college_quiz|assignment>",\n'
                '  "title": "<concise title>",\n'
                '  "company": "<exact company name as written in the email, or null>",\n'
                '  "date": "<YYYY-MM-DD or null>",\n'
                '  "time": "<HH:MM or null>",\n'
                '  "marks": <number or null>\n'
                "}\n\n"
                "IMPORTANT:\n"
                "- For 'company': preserve the EXACT brand name (e.g. 'Google', 'TCS NQT', 'Flipkart').\n"
                "- One email can yield MULTIPLE events (e.g. a timetable → multiple college_exam entries).\n"
                "- Return [] if there are no relevant events.\n"
                "- Return ONLY the JSON array. No other text."
            ),
        },
    ]

    raw = await _call_groq(messages, temperature=0.1)
    if not raw:
        return []

    parsed = extract_json(raw)
    if not isinstance(parsed, list):
        logger.warning("Groq event extraction returned non-list: %r", raw[:200])
        return []
    return parsed


# ─────────────────────────────────────────────────────────────────────────────
# Public coroutine: daily plan generation
# ─────────────────────────────────────────────────────────────────────────────

async def generate_daily_plan(sorted_events_json: str) -> Optional[dict]:
    """
    Ask Groq to produce a focussed daily study plan from the ranked events.
    Returns a dict matching the DailyPlan schema, or None on failure.
    """
    messages = [
        {
            "role": "system",
            "content": (
                "You are an expert academic and placement coach for Indian engineering students. "
                "Create concise, realistic, and actionable daily study plans. "
                "Respond ONLY with a valid JSON object — no prose, no markdown."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Today's time budget and prioritised events (highest priority first):\n\n{sorted_events_json}\n\n"
                "Generate a daily plan for TODAY ONLY.\n\n"
                "Return ONLY this JSON schema:\n"
                "{\n"
                '  "focus_verdict": "<single most important thing to do today>",\n'
                '  "reason": "<1-2 sentence rationale>",\n'
                '  "hourly_breakdown": [\n'
                '    {"hours": <0.5–3>, "task": "<what to do>", "reason": "<why>"}\n'
                "  ],\n"
                '  "skip_today": ["<titles of events safe to skip today>"],\n'
                '  "warning": "<urgent warning or empty string>"\n'
                "}\n\n"
                "Rules:\n"
                "- Total hours in hourly_breakdown must NOT exceed hours_available_today.\n"
                "- Events with days_until <= 1 are CRITICAL — allocate the most time.\n"
                "- NEVER put an event with must_not_skip=true in skip_today.\n"
                "- Use event titles exactly as given when you refer to them.\n"
                "- Higher priority_score = more time allocated.\n"
                "- Return ONLY the JSON. No other text."
            ),
        },
    ]

    raw = await _call_groq(messages, temperature=0.3)
    if not raw:
        return None

    parsed = extract_json(raw)
    if not isinstance(parsed, dict):
        logger.warning("Groq plan generation returned non-dict: %r", raw[:200])
        return None
    return parsed


async def extract_application_status(subject: str, body: str) -> Optional[dict]:
    """
    Use Groq to determine if an email represents a job application status change.
    Returns a dict with company and status, or None if irrelevant.
    """
    clean_subject = sanitize_email_text(subject)
    clean_body    = sanitize_email_text(body)[:2000] # Truncate to save tokens

    messages = [
        {
            "role": "system",
            "content": (
                "You are an AI recruiter tracking application pipelines. "
                "Classify emails into: 'applied', 'assessment', 'interview', 'offer', 'rejected'. "
                "Respond ONLY with valid JSON or 'null'."
            ),
        },
        {
            "role": "user",
            "content": (
                f"SUBJECT: {clean_subject}\nBODY: {clean_body}\n\n"
                "If this email is an update about a job application, return this JSON:\n"
                "{\n"
                '  "company": "<company name>",\n'
                '  "status": "applied | assessment | interview | offer | rejected"\n'
                "}\n"
                "Otherwise return literal null."
            ),
        },
    ]

    raw = await _call_groq(messages, model=GROQ_CLASSIFY_MODEL, temperature=0.0, max_tokens=128)
    if not raw or "null" in raw.lower():
        return None
    return extract_json(raw)


# ─────────────────────────────────────────────────────────────────────────────
# Batched event extraction (one request per ~8 emails instead of one per email)
# Groq's free tier allows ~8k tokens/min: firing 20 full emails in parallel got every request
# rate-limited and the Priority List came back empty. Bodies are trimmed and batched instead.
# ─────────────────────────────────────────────────────────────────────────────

_BATCH_SIZE = 8
_BODY_CHARS = 700


async def extract_events_batch(emails: list[dict], today: str) -> Optional[dict[str, list[dict]]]:
    """
    emails: [{"id", "subject", "body", "received_at"}] → {email_id: [event dicts]}.
    Returns None if every batch failed (caller falls back to keyword extraction);
    emails whose batch failed are simply absent from the result.
    """
    out: dict[str, list[dict]] = {}
    any_ok = False
    for start in range(0, len(emails), _BATCH_SIZE):
        chunk = emails[start:start + _BATCH_SIZE]
        listing = "\n\n".join(
            f"[{i}] RECEIVED: {e.get('received_at', '')[:31]}\nSUBJECT: {sanitize_email_text(e['subject'])[:200]}\n"
            f"BODY: {sanitize_email_text(e['body'])[:_BODY_CHARS]}"
            for i, e in enumerate(chunk)
        )
        messages = [
            {"role": "system", "content": (
                "You extract dated action items for a student's placement / college priority list. "
                "Respond ONLY with JSON."
            )},
            {"role": "user", "content": (
                f"TODAY: {today}\n\nEMAILS:\n{listing}\n\n"
                'Return {"events": [ ... ]} where each event is\n'
                '{"email": <index>, "eventType": "<placement_drive|aptitude_test|college_exam|internship_deadline|college_quiz|assignment>", '
                '"title": "<concise title>", "company": "<exact company name or null>", '
                '"date": "<YYYY-MM-DD or null>", "time": "<HH:MM or null>", "marks": <number or null>}\n'
                "Rules: only real interviews, drives, tests, exams, quizzes, assignments or application deadlines the student "
                "must act on. Ignore promotions, sales, newsletters, security alerts and social invitations. "
                "Resolve relative dates (tomorrow, Friday) against RECEIVED. An email may yield several events or none."
            )},
        ]
        raw = await _call_groq(messages, temperature=0.0, max_tokens=1500,
                               response_format={"type": "json_object"}, extra={"reasoning_effort": "low"})
        data = extract_json(raw) if raw else None
        if not isinstance(data, dict):
            continue
        any_ok = True
        for ev in data.get("events") or []:
            if not isinstance(ev, dict):
                continue
            try:
                idx = int(ev.pop("email"))
            except (KeyError, TypeError, ValueError):
                continue
            if 0 <= idx < len(chunk):
                out.setdefault(chunk[idx]["id"], []).append(ev)
        for e in chunk:
            out.setdefault(e["id"], [])
    return out if any_ok else None
