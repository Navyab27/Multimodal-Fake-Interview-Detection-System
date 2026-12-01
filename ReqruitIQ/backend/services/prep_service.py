"""
services/prep_service.py  —  Module 3: Company Intel + Smart Prep Engine (v2)

Pipeline
  1. Input   — free text ("Google SWE 2 weeks"), a pasted recruiter email, a
               structured form (company/role/timeline), or a Gmail scan.
  2. Extract — Groq pulls company / role / timeline (skipped for structured input).
  3. Generate (asyncio.gather, all sections in parallel, strict JSON mode):
       • questions   — 10 company-specific questions + "what they're testing" hint
       • leetcode    — candidates verified live against LeetCode (real slug,
                       difficulty, premium flag); hallucinated titles are dropped
       • culture     — interview process (rounds), 6 DOs, 6 DON'Ts
       • strategy    — time-adapted plan with a structured day/week schedule
       • your_edge   — (only with a resume profile) strengths, gaps, talking points
     Each section is validated and retried once on its own if it comes back thin.
  4. Cache   — packs cached 6h per (company, role, timeline, profile).

Also: on-demand model answers per question (`generate_answer`).

Response keys stay backwards compatible with the original RecruitIQ frontend
(top_questions, leetcode_problems, dos, donts, prep_strategy).
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
import time
from typing import Any, Optional

import httpx
from fastapi import HTTPException

from config import GROQ_CLASSIFY_MODEL, GROQ_FALLBACK_MODELS, GROQ_MODEL
from services.groq_service import _call_groq

logger = logging.getLogger(__name__)

# Fast model first, larger model as fallback
GROQ_MODELS = [m for m in dict.fromkeys([GROQ_CLASSIFY_MODEL, GROQ_MODEL, *GROQ_FALLBACK_MODELS]) if m]

GMAIL_SEARCH_QUERY = (
    "subject:(interview OR placement OR shortlist OR shortlisted OR assessment OR round OR offer OR intern "
    "OR internship OR application OR invitation OR drive OR aptitude OR exam OR assignment OR quiz OR deadline) "
    "newer_than:60d"
)

PACK_TTL = 6 * 60 * 60
_pack_cache: dict[str, tuple[float, dict]] = {}
_answer_cache: dict[str, dict] = {}
_leetcode_cache: dict[str, Optional[dict]] = {}

_JSON_SYSTEM = (
    "You are a senior engineering interviewer and career coach with deep knowledge of how specific "
    "tech companies interview. Be concrete and company-specific, never generic. "
    "Respond ONLY with a valid JSON object."
)


# ─────────────────────────────────────────────────────────────────────────────
# LLM helpers
# ─────────────────────────────────────────────────────────────────────────────

def parse_json_safe(raw: Optional[str], fallback: Any = None) -> Any:
    """Robustly parse JSON from LLM output."""
    if not raw:
        return fallback
    cleaned = re.sub(r"^```(?:json)?\s*\n?", "", raw.strip())
    cleaned = re.sub(r"\n?```\s*$", "", cleaned).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    for pattern in (r"\{[\s\S]*\}", r"\[[\s\S]*\]"):
        m = re.search(pattern, cleaned)
        if m:
            try:
                return json.loads(m.group())
            except json.JSONDecodeError:
                continue
    try:
        return json.loads(re.sub(r",\s*([}\]])", r"\1", cleaned))
    except json.JSONDecodeError:
        logger.warning("[prep] JSON parse failed: %s", raw[:300])
        return fallback


async def _llm_json(
    prompt: str, *, max_tokens: int = 2500, temperature: float = 0.5, primary: int = 0
) -> Optional[dict]:
    """
    One JSON-mode completion, rate-limit aware.

    • gpt-oss models get reasoning_effort=low → far fewer hidden reasoning tokens (faster, cheaper),
      and Groq counts requested max_tokens against the per-minute quota, so budgets stay modest.
    • On a 429 we switch to the other model immediately instead of backing off on the same one;
      `primary` lets parallel sections start on different models to spread the quota.
    • Last resort: one call with the client's normal back-off retries.
    """
    messages = [{"role": "system", "content": _JSON_SYSTEM}, {"role": "user", "content": prompt}]
    order = GROQ_MODELS[primary % len(GROQ_MODELS):] + GROQ_MODELS[: primary % len(GROQ_MODELS)]

    async def attempt(model: str, fail_fast: bool, tokens: int) -> Optional[dict]:
        raw = await _call_groq(
            messages,
            model=model,
            temperature=temperature,
            max_tokens=tokens,
            response_format={"type": "json_object"},
            extra={"reasoning_effort": "low"} if "gpt-oss" in model else None,
            fail_fast_on_429=fail_fast,
        )
        data = parse_json_safe(raw)
        return data if isinstance(data, dict) else None

    for model in order:
        data = await attempt(model, True, max_tokens)
        if data is not None:
            return data
    # Output may have been cut off or both models were rate-limited: one patient retry with more room
    return await attempt(order[0], False, int(max_tokens * 1.6))


async def _call_groq_prep(prompt: str, system_prompt: str = _JSON_SYSTEM) -> str:
    """Backwards-compatible text call (raises 502 when every model fails)."""
    data = await _llm_json(prompt)
    if data is None:
        raise HTTPException(status_code=502, detail="Groq API unavailable. Please try again.")
    return json.dumps(data)


def _list(data: Optional[dict], *keys: str) -> list:
    if not isinstance(data, dict):
        return []
    for k in keys:
        if isinstance(data.get(k), list):
            return data[k]
    return next((v for v in data.values() if isinstance(v, list)), [])


def _clean_str_list(items: Any, limit: int) -> list[str]:
    out = []
    for it in items if isinstance(items, list) else []:
        s = it if isinstance(it, str) else (it.get("text") or it.get("item") or "") if isinstance(it, dict) else ""
        # Models sometimes return one newline/numbered string instead of a list
        for part in re.split(r"\n+", str(s)):
            part = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", part).strip()
            if part:
                out.append(part)
    return out[:limit]


# ─────────────────────────────────────────────────────────────────────────────
# Input parsing
# ─────────────────────────────────────────────────────────────────────────────

EMAIL_SIGNALS = [
    r"dear\s+\w+", r"hi\s+\w+", r"hello\s+\w+",
    r"subject\s*:", r"from\s*:", r"to\s*:", r"date\s*:",
    r"interview\s+(scheduled|invitation|confirmation|round)",
    r"we\s+(are\s+)?pleased\s+to", r"shortlisted",
    r"application\s+(for|to)", r"regarding\s+your",
    r"coding\s+(round|test|challenge)", r"technical\s+interview",
    r"hr\s+round", r"phone\s+screen", r"on-?site",
    r"best\s+regards", r"sincerely", r"thanks\s*(&|and)\s*regards",
]


def detect_mode(input_text: str) -> str:
    text_lower = input_text.lower()
    score = sum(1 for p in EMAIL_SIGNALS if re.search(p, text_lower))
    if score >= 2 or (len(input_text.split("\n")) > 5 and score >= 1):
        return "email"
    return "manual"


def parse_days(time_left: str) -> int:
    """'2 weeks' → 14, '48 hours' → 2, '1 month' → 30, 'tomorrow' → 1. Defaults to 14."""
    t = (time_left or "").lower()
    if "tomorrow" in t:
        return 1
    if "today" in t:
        return 1
    m = re.search(r"(\d+(?:\.\d+)?)\s*(hour|hr|day|week|wk|month|mo)", t)
    if not m:
        words = {"a": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "ten": 10}
        m2 = re.search(r"\b(a|one|two|three|four|five|six|ten)\s+(hour|day|week|month)", t)
        if not m2:
            return 14
        n, unit = float(words[m2.group(1)]), m2.group(2)
    else:
        n, unit = float(m.group(1)), m.group(2)
    if unit.startswith(("hour", "hr")):
        return max(1, round(n / 24))
    if unit.startswith(("week", "wk")):
        return max(1, round(n * 7))
    if unit.startswith(("month", "mo")):
        return max(1, round(n * 30))
    return max(1, round(n))


async def extract_info(input_text: str, mode: str) -> dict:
    if mode == "email":
        prompt = (
            "Extract every company inviting the candidate to an interview/assessment in this email, with the role "
            "and how much time is left before it (e.g. '5 days', 'Not specified'). Return JSON:\n"
            '{"companies": [{"company": "Name", "role": "Role or Software Engineer", "time_left": "time"}]}\n\n'
            f"Email:\n{input_text[:6000]}"
        )
    else:
        prompt = (
            "Extract the company, role and preparation time from this text. Expand abbreviations "
            "(SWE → Software Engineer, SDE → Software Development Engineer). Return JSON:\n"
            '{"company": "Name", "role": "Role or Software Engineer", "time_left": "time or 2 weeks"}\n\n'
            f"Text:\n{input_text[:2000]}"
        )
    result = await _llm_json(prompt, max_tokens=1500, temperature=0.1)
    if not result:
        if mode == "email":
            return {"companies": []}
        return {"company": input_text.split()[0] if input_text.split() else "Unknown", "role": "Software Engineer", "time_left": "2 weeks"}
    return result


# ─────────────────────────────────────────────────────────────────────────────
# Profile digest (optional personalisation from the parsed resume)
# ─────────────────────────────────────────────────────────────────────────────

def profile_digest(profile: Optional[dict]) -> str:
    if not profile:
        return ""
    skills = profile.get("skills") or {}
    tech = []
    if isinstance(skills, dict):
        for k in ("technical", "frameworks", "tools"):
            tech += skills.get(k) or []
    projects = "; ".join(
        f"{p.get('title', '')} ({', '.join((p.get('techStack') or [])[:4])})" for p in (profile.get("projects") or [])[:3]
    )
    exp = "; ".join(f"{e.get('role', '')} at {e.get('company', '')}" for e in (profile.get("experience") or [])[:3])
    return (
        f"Skills: {', '.join(dict.fromkeys(tech[:15]))}\n"
        f"Experience: {exp or 'none listed'}\n"
        f"Projects: {projects or 'none listed'}\n"
        f"Summary: {profile.get('summary', '')}"
    )


# ─────────────────────────────────────────────────────────────────────────────
# LeetCode verification
# ─────────────────────────────────────────────────────────────────────────────

def _slugify(title: str) -> str:
    s = re.sub(r"^\d+\.\s*", "", title.strip().lower())
    s = re.sub(r"[^a-z0-9\s-]", "", s)
    return re.sub(r"[\s-]+", "-", s).strip("-")


async def _verify_leetcode(client: httpx.AsyncClient, title: str) -> Optional[dict]:
    slug = _slugify(title)
    if not slug:
        return None
    if slug in _leetcode_cache:
        return _leetcode_cache[slug]
    try:
        resp = await client.post(
            "https://leetcode.com/graphql",
            json={
                "query": "query q($s:String!){question(titleSlug:$s){title titleSlug difficulty isPaidOnly topicTags{name}}}",
                "variables": {"s": slug},
            },
            headers={"Referer": "https://leetcode.com", "Content-Type": "application/json"},
        )
        q = (resp.json().get("data") or {}).get("question") if resp.status_code == 200 else None
    except Exception as exc:
        logger.info("LeetCode verify failed for %s: %s", slug, exc)
        return {"unverified": True, "titleSlug": slug}  # network issue → don't cache, don't drop
    _leetcode_cache[slug] = q
    return q


# ─────────────────────────────────────────────────────────────────────────────
# Section generators
# ─────────────────────────────────────────────────────────────────────────────

_CATEGORIES = {"DSA", "System Design", "Behavioral", "Cultural Fit", "Domain"}
_DIFFS = {"Easy", "Medium", "Hard"}


async def generate_questions(company: str, role: str, digest: str = "") -> list:
    prompt = (
        f"Write the 10 most likely interview questions for a {role} candidate at {company}, reflecting how "
        f"{company} actually interviews (their known round formats, values and technical focus). "
        "Mix: ~4 DSA, ~2 System Design (scale to seniority), ~3 Behavioral/Cultural Fit framed in the company's "
        "own values, ~1 Domain question relevant to the company's products.\n"
        + (f"Tailor 2-3 questions to probe the candidate's own background:\n{digest}\n" if digest else "")
        + "For each, add a one-sentence 'hint' describing what the interviewer is really evaluating.\n"
        'Return JSON: {"questions": [{"question": "...", "category": "DSA|System Design|Behavioral|Cultural Fit|Domain", '
        '"difficulty": "Easy|Medium|Hard", "hint": "..."}]}'
    )
    for _ in range(2):
        items = _list(await _llm_json(prompt), "questions")
        out = []
        for q in items:
            if not isinstance(q, dict) or not str(q.get("question", "")).strip():
                continue
            out.append({
                "question": str(q["question"]).strip(),
                "category": q.get("category") if q.get("category") in _CATEGORIES else "DSA",
                "difficulty": q.get("difficulty") if q.get("difficulty") in _DIFFS else "Medium",
                "hint": str(q.get("hint", "")).strip(),
            })
        if len(out) >= 6:
            return out[:10]
    return []


async def generate_leetcode(company: str, role: str) -> list:
    prompt = (
        f"List 12 real LeetCode problems that are frequently reported in {company} interviews for {role}. "
        "Use the EXACT official LeetCode problem titles. Prefer problems tagged to this company; avoid "
        "trivial warm-ups unless the company is known to ask them. Cover diverse topics.\n"
        'Return JSON: {"problems": [{"title": "Exact LeetCode Title", "topic": "Graphs", "why": "why '
        f'{company} asks this (one sentence)"}}]}}'
    )
    for _ in range(2):
        items = [p for p in _list(await _llm_json(prompt, primary=1), "problems") if isinstance(p, dict) and p.get("title")]
        if not items:
            continue
        async with httpx.AsyncClient(timeout=5.0) as client:
            checks = await asyncio.gather(*[_verify_leetcode(client, p["title"]) for p in items])
        out, seen = [], set()
        for p, q in zip(items, checks):
            if not q:
                continue  # hallucinated / non-existent problem
            slug = q.get("titleSlug") or _slugify(p["title"])
            if slug in seen:
                continue
            seen.add(slug)
            verified = not q.get("unverified")
            out.append({
                "title": q.get("title") or p["title"],
                "slug": slug,
                "url": f"https://leetcode.com/problems/{slug}/",
                "difficulty": q.get("difficulty") or p.get("difficulty") or "Medium",
                "topic": p.get("topic") or ", ".join(t["name"] for t in (q.get("topicTags") or [])[:2]),
                "tags": [t["name"] for t in (q.get("topicTags") or [])[:4]],
                "premium": bool(q.get("isPaidOnly")),
                "verified": verified,
                "why": str(p.get("why", "")).strip(),
            })
        if len(out) >= 5:
            order = {"Easy": 0, "Medium": 1, "Hard": 2}
            return sorted(out[:8], key=lambda x: order.get(x["difficulty"], 1))
    return []


async def generate_culture(company: str, role: str) -> dict:
    prompt = (
        f"For a {role} candidate interviewing at {company}:\n"
        f"1. interview_process: the typical rounds in {company}'s process, in order (3-6 rounds), each with what it "
        "focuses on and one tactical tip.\n"
        f"2. dos: exactly 6 DOs specific to {company}'s culture and interview style (e.g. their values/principles).\n"
        f"3. donts: exactly 6 DON'Ts specific to {company}.\n"
        "No generic advice like 'be on time' or 'dress well'.\n"
        'Return JSON: {"interview_process": [{"round": "Online Assessment", "focus": "...", "tip": "..."}], '
        '"dos": ["..."], "donts": ["..."]}'
    )
    best = {"interview_process": [], "dos": [], "donts": []}
    for _ in range(2):
        data = await _llm_json(prompt) or {}
        rounds = [
            {"round": str(r.get("round", "")).strip(), "focus": str(r.get("focus", "")).strip(), "tip": str(r.get("tip", "")).strip()}
            for r in (data.get("interview_process") or []) if isinstance(r, dict) and r.get("round")
        ][:6]
        res = {
            "interview_process": rounds,
            "dos": _clean_str_list(data.get("dos"), 6),
            "donts": _clean_str_list(data.get("donts") or data.get("don_ts") or data.get("dont"), 6),
        }
        if sum(len(v) for v in res.values()) > sum(len(v) for v in best.values()):
            best = res
        if len(res["dos"]) >= 4 and len(res["donts"]) >= 4 and len(rounds) >= 2:
            return res
    return best


async def generate_strategy(company: str, role: str, time_left: str, digest: str = "") -> dict:
    days = parse_days(time_left)
    if days <= 14:
        unit, n_rows = "Day", days
    else:
        unit, n_rows = "Week", min(8, max(2, round(days / 7)))
    intensity = (
        "crash mode: only the highest-yield topics, mock interview the day before"
        if days <= 3 else
        "focused: core patterns + 1-2 mocks" if days <= 10 else
        "thorough: build fundamentals, then company-specific drills, then mocks"
    )
    prompt = (
        f"Create a preparation plan for a {role} interview at {company} with {time_left} left (~{days} days). "
        f"Intensity: {intensity}.\n"
        + (f"Candidate background (focus extra time on likely gaps):\n{digest}\n" if digest else "")
        + f"daily_plan must have exactly {n_rows} entries labelled '{unit} 1'..'{unit} {n_rows}', each with a focus "
        "and 2-4 concrete tasks (specific topics, problem counts, mock types).\n"
        'Return JSON: {"strategy": "3-4 sentence overview", "priority_areas": ["3-5 areas"], '
        f'"daily_plan": [{{"day": "{unit} 1", "focus": "...", "tasks": ["..."]}}], '
        '"daily_plan_summary": "one-line summary"}'
    )
    data = None
    for _ in range(2):
        data = await _llm_json(prompt, max_tokens=3500, primary=1)
        if data and isinstance(data.get("daily_plan"), list) and data["daily_plan"]:
            break
    data = data or {}
    plan = []
    for i, d in enumerate(data.get("daily_plan") or []):
        if not isinstance(d, dict):
            continue
        plan.append({
            "day": str(d.get("day") or f"{unit} {i + 1}"),
            "focus": str(d.get("focus", "")).strip(),
            "tasks": _clean_str_list(d.get("tasks"), 5),
        })
    strategy = data.get("strategy", "")
    if isinstance(strategy, (dict, list)):
        strategy = json.dumps(strategy)
    return {
        "strategy": str(strategy) or "Unable to generate a strategy right now. Please regenerate.",
        "priority_areas": _clean_str_list(data.get("priority_areas"), 5),
        "daily_plan": plan[: n_rows],
        "daily_plan_summary": str(data.get("daily_plan_summary", "")),
        "days_available": days,
        "plan_unit": unit,
    }


async def generate_your_edge(company: str, role: str, digest: str) -> dict:
    prompt = (
        f"Compare this candidate against what {company} looks for in a {role}.\n{digest}\n\n"
        "Return JSON: {\"fit_summary\": \"2 sentences\", \"strengths\": [\"3-4 strengths grounded in the profile\"], "
        "\"gaps\": [\"3-4 gaps to close before the interview, each with a concrete fix\"], "
        "\"talking_points\": [\"3 stories/projects from the profile to bring up, and which question they answer\"]}\n"
        "Only use facts present in the profile."
    )
    data = await _llm_json(prompt, primary=1) or {}
    return {
        "fit_summary": str(data.get("fit_summary", "")),
        "strengths": _clean_str_list(data.get("strengths"), 4),
        "gaps": _clean_str_list(data.get("gaps"), 4),
        "talking_points": _clean_str_list(data.get("talking_points"), 3),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Pack assembly
# ─────────────────────────────────────────────────────────────────────────────

def _cache_key(company: str, role: str, days: int, digest: str) -> str:
    h = hashlib.sha1(digest.encode()).hexdigest()[:10] if digest else "-"
    return f"{company.strip().lower()}|{role.strip().lower()}|{days}|{h}"


async def generate_company_data(
    company: str, role: str, time_left: str, profile: Optional[dict] = None, *, refresh: bool = False
) -> dict:
    """Generate every section concurrently. Cached for 6h."""
    digest = profile_digest(profile)
    key = _cache_key(company, role, parse_days(time_left), digest)
    hit = _pack_cache.get(key)
    if hit and not refresh and time.time() - hit[0] < PACK_TTL:
        return {**hit[1], "cached": True}

    t0 = time.time()

    async def safe(name: str, coro, fallback):
        try:
            return await coro
        except Exception as exc:
            logger.exception("[prep] %s generation failed: %s", name, exc)
            return fallback

    tasks = [
        safe("questions", generate_questions(company, role, digest), []),
        safe("leetcode", generate_leetcode(company, role), []),
        safe("culture", generate_culture(company, role), {"interview_process": [], "dos": [], "donts": []}),
        safe("strategy", generate_strategy(company, role, time_left, digest), {}),
    ]
    if digest:
        tasks.append(safe("your_edge", generate_your_edge(company, role, digest), None))
    results = await asyncio.gather(*tasks)
    questions, leetcode, culture, strategy = results[:4]
    your_edge = results[4] if digest else None

    warnings = [
        name for name, ok in (
            ("questions", bool(questions)),
            ("leetcode", bool(leetcode)),
            ("dos/donts", bool(culture.get("dos")) and bool(culture.get("donts"))),
            ("strategy", bool(strategy.get("daily_plan"))),
        ) if not ok
    ]
    data = {
        "top_questions": questions,
        "leetcode_problems": leetcode,
        "dos": culture.get("dos", []),
        "donts": culture.get("donts", []),
        "interview_process": culture.get("interview_process", []),
        "prep_strategy": strategy,
        "your_edge": your_edge,
        "personalised": bool(digest),
        "warnings": warnings,
        "generated_in_s": round(time.time() - t0, 1),
        "cached": False,
    }
    if not warnings:
        _pack_cache[key] = (time.time(), data)
    return data


async def handle_manual_mode(info: dict, profile: Optional[dict] = None, refresh: bool = False) -> dict:
    company = (info.get("company") or "Unknown").strip()
    role = (info.get("role") or "Software Engineer").strip()
    time_left = (info.get("time_left") or "2 weeks").strip()
    data = await generate_company_data(company, role, time_left, profile, refresh=refresh)
    return {"mode": "manual", "company": company, "role": role, "time_left": time_left, **data}


async def handle_email_mode(info: dict, profile: Optional[dict] = None) -> dict:
    entries = [c for c in (info.get("companies") or []) if isinstance(c, dict) and c.get("company")][:3]
    if not entries:
        return {"mode": "email", "companies": []}

    async def one(entry: dict) -> dict:
        company = entry.get("company", "Unknown")
        role = entry.get("role") or "Software Engineer"
        time_left = entry.get("time_left") or "Not specified"
        try:
            data = await generate_company_data(company, role, time_left, profile)
            return {"company": company, "role": role, "time_left": time_left, "data": data}
        except Exception as exc:
            return {"company": company, "role": role, "time_left": time_left, "data": None, "error": str(exc)}

    return {"mode": "email", "companies": list(await asyncio.gather(*[one(e) for e in entries]))}


# ─────────────────────────────────────────────────────────────────────────────
# On-demand model answers
# ─────────────────────────────────────────────────────────────────────────────

def _guard_invented_numbers(text: str, digest: str) -> str:
    """
    Behavioral answers must not fabricate achievements. Any metric (number / percentage / multiplier)
    that does not appear in the candidate's profile becomes a placeholder the candidate fills in.
    """
    known = set(re.findall(r"\d+(?:\.\d+)?", digest or ""))

    def repl(m: re.Match) -> str:
        num = re.match(r"\d+(?:\.\d+)?", m.group(0)).group(0)
        return m.group(0) if num in known else "[your metric]"

    # numbers with optional %, x, k, + suffixes — skip years (19xx/20xx)
    return re.sub(r"(?<![\w\[])(?!(?:19|20)\d\d\b)\d+(?:[.,]\d+)?\s?(?:%|x|k|\+)?(?![\w])", repl, text)


async def generate_answer(
    question: str, category: str, company: str, role: str, profile: Optional[dict] = None
) -> dict:
    digest = profile_digest(profile)
    key = hashlib.sha1(f"{question}|{company}|{role}|{digest}".encode()).hexdigest()
    if key in _answer_cache:
        return _answer_cache[key]

    if category in ("Behavioral", "Cultural Fit"):
        shape = (
            '{"approach": "how to structure it (STAR) and what to emphasise for this company", '
            '"key_points": ["3-5 points"], "sample_answer": "a 120-180 word STAR answer", "pitfalls": ["2-3"]}'
        )
        extra = (
            f"Build the sample answer from the candidate's real background:\n{digest}\n"
            "STRICT: use only facts present in that profile. Any specific detail NOT in the profile "
            "(metrics, outcomes, technical specifics, names, conflicts) must be a [bracketed placeholder] "
            "for the candidate to fill in — never invent it."
            if digest else "Write a templated STAR answer with [brackets] for the candidate's own details."
        )
    elif category == "System Design":
        shape = (
            '{"approach": "step-by-step framework", "key_points": ["components, data model, scaling, trade-offs"], '
            '"sample_answer": "a concise 150-220 word walkthrough", "pitfalls": ["2-3"]}'
        )
        extra = ""
    else:
        shape = (
            '{"approach": "the key insight / pattern", "key_points": ["step 1", "step 2", "..."], '
            '"sample_answer": "clean Python solution as a code string", "complexity": "time and space", '
            '"pitfalls": ["edge cases"]}'
        )
        extra = ""

    prompt = (
        f"Interview question ({category}) for a {role} at {company}:\n\"{question}\"\n\n"
        f"Explain how to answer it well at {company}. {extra}\nReturn JSON: {shape}"
    )
    data = await _llm_json(prompt, max_tokens=3500, temperature=0.4, primary=1)
    if not data:
        raise HTTPException(status_code=502, detail="Could not generate an answer right now. Please retry.")
    sample = str(data.get("sample_answer", "")).replace("\\n", "\n")
    if category in ("Behavioral", "Cultural Fit"):
        sample = _guard_invented_numbers(sample, digest)
    out = {
        "approach": str(data.get("approach", "")),
        "key_points": _clean_str_list(data.get("key_points"), 6),
        "sample_answer": sample,
        "complexity": str(data.get("complexity", "")) or None,
        "pitfalls": _clean_str_list(data.get("pitfalls"), 4),
    }
    _answer_cache[key] = out
    return out


# ─────────────────────────────────────────────────────────────────────────────
# Gmail scan (discovery only — packs are generated on demand)
# ─────────────────────────────────────────────────────────────────────────────

async def gmail_scan(access_token: Optional[str]) -> dict:
    from services.gmail_service import _get_master_token, fetch_emails

    if not (access_token or _get_master_token()):
        raise HTTPException(
            status_code=401,
            detail="Gmail is not connected. Use Sign in with Google in VantaOS, or paste the email instead.",
        )
    try:
        emails = await fetch_emails(access_token, query=GMAIL_SEARCH_QUERY, max_results=10)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gmail sync failed: {exc}")

    if not emails:
        return {"mode": "gmail", "companies": [], "emails_scanned": 0,
                "message": "No interview-related emails found in the last 60 days."}

    combined = "\n\n---EMAIL SEPARATOR---\n\n".join(
        f"From: {e.sender}\nDate: {e.received_at}\nSubject: {e.subject}\nContent: {e.body[:2000]}" for e in emails
    )
    data = await _llm_json(
        "Emails are separated by '---EMAIL SEPARATOR---'. Extract ALL unique companies that invited the candidate "
        "to an interview, assessment, coding round, or sent an offer. Ignore newsletters/promotions. For each, give "
        "the role, time left before the event (e.g. '3 days', 'Not specified') and the email subject.\n"
        'Return JSON: {"companies": [{"company": "Name", "role": "Role", "time_left": "time", "subject": "..."}]}\n\n'
        f"Emails:\n{combined[:9000]}",
        temperature=0.1,
    )
    seen, unique = set(), []
    for c in _list(data, "companies"):
        name = str(c.get("company", "")).strip() if isinstance(c, dict) else ""
        if name and name.lower() not in seen:
            seen.add(name.lower())
            unique.append(c)
    return {
        "mode": "gmail",
        "companies": unique,
        "emails_scanned": len(emails),
        "message": f"Found {len(unique)} interview invitation(s) in {len(emails)} emails.",
    }


def gmail_connected() -> bool:
    from services.gmail_service import _get_master_token
    return bool(_get_master_token())
