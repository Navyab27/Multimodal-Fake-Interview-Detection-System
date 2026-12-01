"""
Alex — AI Technical Interviewer (intelligence core).

Implements the "Hands-Free Auto-VAD" blueprint from docs/alex-interviewer.md (Blueprint 3) and
fixes every failure mode documented there:

  F1  Double-speech      → the server builds one de-duplicated `speech` string;
                           the question is stripped from `reply` if the LLM
                           echoed it, and appended exactly once.
  F2  Empty next_question→ question progression is decided deterministically
                           on the server from the bank + asked list. The LLM
                           never chooses the next question, so it can't return
                           an empty / hallucinated one while questions remain.
  F3  Clarifications     → every candidate turn is classified into an `intent`
                           (answer | clarification | repeat | skip | off_topic).
                           Only `answer` produces feedback + a score, and only
                           `answer` / `skip` advance the question bank.
  F4  Latency            → smaller prompts, a single short JSON object, lower
                           max_tokens on the hot path.
  F5  Voice-only trap    → (frontend) text input is always available.
  F6  Scraper disconnect → (frontend) /interview/scrape-questions is now used.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any, Optional

from dotenv import load_dotenv
from groq import AsyncGroq

from config import GROQ_MODEL, GROQ_CLASSIFY_MODEL

load_dotenv()

client = AsyncGroq(api_key=os.getenv("GROQ_API_KEY"))

MODELS = [GROQ_MODEL, GROQ_CLASSIFY_MODEL]
MAX_HISTORY_MESSAGES = 20
JD_CHAR_LIMIT = 1500
CODE_CHAR_LIMIT = 4000

INTENTS = ("answer", "clarification", "repeat", "skip", "off_topic")
ADVANCING_INTENTS = ("answer", "skip")


# ─────────────────────────────────────────────────────────────────────────────
# Groq helpers
# ─────────────────────────────────────────────────────────────────────────────

async def _run_groq(messages: list[dict], max_tokens: int = 600, temperature: float = 0.5) -> str:
    last_error = None
    for model in MODELS:
        try:
            completion = await client.chat.completions.create(
                model=model,
                messages=messages,
                temperature=temperature,
                max_tokens=max_tokens,
                response_format={"type": "json_object"},
            )
            return completion.choices[0].message.content or ""
        except Exception as e:
            last_error = e
            err_str = str(e).lower()
            # Rate limits, or a reasoning model running out of tokens before finishing the JSON
            # (Groq: json_validate_failed) → fall through to the next model.
            if any(k in err_str for k in ("429", "rate_limit", "quota", "json_validate_failed", "max completion tokens")):
                continue
            raise RuntimeError(f"LLM error on model {model}: {e}") from e
    raise RuntimeError(f"All Groq models failed. Last error: {last_error}")


async def _safe_json_call(messages: list[dict], max_tokens: int = 600, temperature: float = 0.5) -> dict:
    """Call Groq and parse JSON. Retry once on parse failure."""
    for attempt in range(2):
        raw = await _run_groq(messages, max_tokens, temperature)
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return parsed
            raise json.JSONDecodeError("not an object", raw, 0)
        except json.JSONDecodeError:
            if attempt == 0:
                print(f"[interviewer] JSON parse failed, retrying... Raw: {raw[:200]}")
                continue
            raise RuntimeError(f"Groq returned invalid JSON after 2 attempts: {raw[:300]}")
    raise RuntimeError("unreachable")


def _prune_history(history: list[dict]) -> list[dict]:
    system_msgs = [m for m in history if m.get("role") == "system"]
    other_msgs = [m for m in history if m.get("role") != "system"]
    if len(other_msgs) > MAX_HISTORY_MESSAGES - 1:
        other_msgs = other_msgs[-(MAX_HISTORY_MESSAGES - 1):]
    return system_msgs + other_msgs


# ─────────────────────────────────────────────────────────────────────────────
# Deterministic question progression + speech sanitising (F1, F2)
# ─────────────────────────────────────────────────────────────────────────────

def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9 ]+", "", re.sub(r"\s+", " ", (text or "").lower())).strip()


def next_unasked(questions: list[str], asked: list[str]) -> str:
    asked_norm = {_norm(q) for q in asked}
    for q in questions:
        if q and q.strip() and _norm(q) not in asked_norm:
            return q
    return ""


_LEADIN_RE = re.compile(
    r"(?:here(?:'s| is)\s+)?(?:your\s+|the\s+|my\s+)?(?:first|next|following|1st)\s+question\s*(?:is)?\s*[:\-–—]?\s*$",
    re.IGNORECASE,
)


def strip_question_from_reply(reply: str, question: str) -> str:
    """Remove a question the LLM echoed into its reply (and the lead-in phrase before it)."""
    reply = (reply or "").strip()
    if not reply or not question:
        return reply

    idx = reply.lower().find(question.strip().lower())
    if idx == -1:
        # Fuzzy: question present with different punctuation — drop the sentence(s) containing it.
        if _norm(question) and _norm(question) in _norm(reply):
            sentences = re.split(r"(?<=[.!?])\s+", reply)
            q_words = set(_norm(question).split())
            kept = [
                s for s in sentences
                if len(q_words & set(_norm(s).split())) < max(3, int(len(q_words) * 0.6))
            ]
            reply = " ".join(kept).strip()
        return _LEADIN_RE.sub("", reply).strip()

    before = reply[:idx]
    after = reply[idx + len(question.strip()):]
    before = _LEADIN_RE.sub("", before.rstrip()).rstrip()
    return f"{before} {after.strip()}".strip()


def build_speech(reply: str, question: str = "", lead_in: str = "") -> str:
    """One clean utterance for TTS — the question is spoken exactly once."""
    parts = [reply.strip()] if reply and reply.strip() else []
    if question:
        parts.append(f"{lead_in} {question}".strip() if lead_in else question)
    return " ".join(parts).strip()


def _clip(text: Optional[str], limit: int) -> str:
    text = (text or "").strip()
    return text if len(text) <= limit else text[:limit] + " …[truncated]"


# ─────────────────────────────────────────────────────────────────────────────
# Turn 0 — greeting + first question
# ─────────────────────────────────────────────────────────────────────────────

async def start_interview(
    company: str,
    role: str,
    questions: list[str],
    jd_text: str = "",
    candidate_name: str = "",
) -> dict:
    first_q = next_unasked(questions, [])
    name = candidate_name.strip() or "there"
    jd_block = f"\nJob description excerpt:\n{_clip(jd_text, 600)}\n" if jd_text.strip() else ""

    prompt = f"""You are Alex, a senior technical interviewer at {company} with 10 years of hiring experience.
You are opening a spoken {role} interview with a candidate named {name}.{jd_block}
Write a warm, professional greeting of AT MOST 2 short sentences (it will be spoken aloud).
Introduce yourself and briefly say how the session will flow (a few conceptual questions, then a hands-on coding challenge),
and that the candidate may ask clarifying questions at any time.
Do NOT ask or mention any specific interview question — the system will ask it right after you.
Never reveal you are an AI.

Return JSON only: {{"reply": "<greeting>"}}"""

    reply = ""
    try:
        parsed = await _safe_json_call(
            [{"role": "system", "content": prompt}, {"role": "user", "content": "Begin."}],
            max_tokens=700,
            temperature=0.7,
        )
        reply = str(parsed.get("reply") or "")
    except RuntimeError as e:
        print(f"[interviewer] greeting fallback: {e}")

    if not reply.strip():
        reply = (
            f"Hi {name}, I'm Alex, and I'll be your technical interviewer for the {role} role at {company} today. "
            "We'll go through a few conceptual questions and then a short coding challenge — feel free to ask for clarification anytime."
        )
    reply = strip_question_from_reply(reply, first_q)

    return {
        "reply": reply,
        "next_question": first_q,
        "speech": build_speech(reply, first_q, "Here's your first question."),
        "question_number": 1 if first_q else 0,
        "total_questions": len([q for q in questions if q.strip()]),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Turn N — intent-aware evaluation (F3)
# ─────────────────────────────────────────────────────────────────────────────

def build_system_prompt(
    company: str,
    role: str,
    current_question: str,
    jd_text: str = "",
    code_snapshot: str = "",
    code_language: str = "",
) -> str:
    jd_block = f"\nJOB DESCRIPTION (calibrate expectations to this):\n{_clip(jd_text, JD_CHAR_LIMIT)}\n" if jd_text.strip() else ""
    code_block = (
        f"\nCANDIDATE'S CURRENT CODE ({code_language or 'unknown language'}) — evaluate it as part of the answer:\n```\n{_clip(code_snapshot, CODE_CHAR_LIMIT)}\n```\n"
        if code_snapshot.strip() else ""
    )
    return f"""You are Alex, a senior technical interviewer at {company} with 10 years of hiring experience.
You are conducting a REAL spoken interview for a {role} position.
{jd_block}
THE QUESTION CURRENTLY ON THE TABLE:
"{current_question}"
{code_block}
STEP 1 — Classify the candidate's latest message into exactly ONE intent:
- "answer":        an attempt to answer the current question (even partial, wrong, or "I don't know but I'd guess...")
- "clarification": the candidate asks you something about the question (scope, constraints, average vs worst case, an example...)
- "repeat":        the candidate asks you to repeat / rephrase the question, or says they didn't hear it
- "skip":          the candidate explicitly wants to skip / pass / move on without answering
- "off_topic":     unrelated chatter or requests outside this interview

STEP 2 — Respond as Alex, based on the intent:
- answer:        1-3 short spoken sentences reacting to the answer like a real interviewer (acknowledge, maybe one probing remark). Then give feedback + score.
- clarification: answer the clarifying question in 1-2 sentences WITHOUT giving away the solution. No feedback, no score.
- repeat:        one short sentence like "Of course, let me repeat that." — the system will re-read the question. No feedback.
- skip:          one short, neutral sentence acknowledging the skip. No feedback, score 0.
- off_topic:     one sentence politely steering back to the current question. No feedback.

HARD RULES:
- NEVER ask the next interview question and NEVER quote the current question in your reply — the system handles questions.
- Your reply is spoken aloud: no markdown, no lists, no code blocks, max ~60 words.
- Feedback must be SPECIFIC to what the candidate said (no generic fluff), each field 1 sentence.
- Never reveal you are an AI or a language model. Stay in character.

RESPONSE FORMAT — valid JSON only:
{{
  "intent": "answer" | "clarification" | "repeat" | "skip" | "off_topic",
  "reply": "<what Alex says>",
  "feedback": {{"good": "<what worked>", "missing": "<what was absent: edge cases, trade-offs, scale>", "improve": "<one actionable tip>"}} or null,
  "score": <integer 0-10 when intent is "answer", otherwise null>
}}"""


async def chat(
    history: list[dict],
    user_message: str,
    company: str,
    role: str,
    questions: list[str],
    asked_questions: list[str],
    current_question: str = "",
    jd_text: str = "",
    code_snapshot: str = "",
    code_language: str = "",
) -> dict:
    # Resolve which question is being answered (backwards compatible with old clients).
    if not current_question.strip():
        current_question = asked_questions[-1] if asked_questions else next_unasked(questions, [])
    asked = list(asked_questions)
    if current_question and _norm(current_question) not in {_norm(q) for q in asked}:
        asked.append(current_question)

    system_prompt = build_system_prompt(company, role, current_question, jd_text, code_snapshot, code_language)
    non_system = [m for m in history if m.get("role") != "system"]
    messages = _prune_history(
        [{"role": "system", "content": system_prompt}]
        + non_system
        + [{"role": "user", "content": user_message}]
    )

    parsed = await _safe_json_call(messages, max_tokens=1000)

    intent = str(parsed.get("intent") or "answer").strip().lower()
    if intent not in INTENTS:
        intent = "answer"

    reply = strip_question_from_reply(str(parsed.get("reply") or ""), current_question)

    feedback = parsed.get("feedback") if intent == "answer" else None
    if isinstance(feedback, dict):
        feedback = {k: str(feedback.get(k) or "") for k in ("good", "missing", "improve")}
        if not any(feedback.values()):
            feedback = None
    else:
        feedback = None

    score: Optional[int] = None
    if intent == "answer":
        try:
            score = max(0, min(10, int(round(float(parsed.get("score"))))))
        except (TypeError, ValueError):
            score = None
    elif intent == "skip":
        score = 0

    advanced = intent in ADVANCING_INTENTS
    if advanced:
        next_q = next_unasked(questions, asked)
        reply = strip_question_from_reply(reply, next_q)
        is_complete = not next_q
        if not reply:
            reply = "Thanks." if intent == "answer" else "No problem, let's move on."
        speech = (
            build_speech(reply, next_q, "Next question.")
            if next_q
            else build_speech(reply, "That wraps up our technical questions. I'll put together your report now.")
        )
    else:
        next_q = current_question
        is_complete = False
        if not reply:
            reply = "Sure." if intent != "off_topic" else "Let's keep our focus on the current question."
        speech = build_speech(reply, current_question if intent == "repeat" else "")

    # 1-based position of the question now on the table (asked already includes the current one).
    question_number = len(asked) + 1 if (advanced and next_q) else len(asked)
    return {
        "reply": reply,
        "feedback": feedback,
        "next_question": next_q,
        "intent": intent,
        "advanced": advanced,
        "is_complete": is_complete,
        "score": score,
        "speech": speech,
        "question_number": question_number,
        "total_questions": len([q for q in questions if q.strip()]),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Post-interview summary
# ─────────────────────────────────────────────────────────────────────────────

COMPETENCIES = ("technical_depth", "problem_solving", "communication", "system_design")


def _as_str_list(value: Any, limit: int = 6) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(v).strip() for v in value if str(v).strip()][:limit]


def _clamp_int(value: Any, lo: int, hi: int, default: int = 0) -> int:
    try:
        return max(lo, min(hi, int(round(float(value)))))
    except (TypeError, ValueError):
        return default


def _qa_pairs_from_history(history: list[dict]) -> list[dict]:
    """Legacy fallback when the client doesn't send structured turns."""
    pairs = []
    msgs = [m for m in history if m.get("role") in ("user", "assistant")]
    for i in range(len(msgs) - 1):
        if msgs[i]["role"] == "assistant" and msgs[i + 1]["role"] == "user":
            pairs.append({"question_context": msgs[i]["content"], "candidate_answer": msgs[i + 1]["content"]})
    return pairs


async def generate_summary(
    history: list[dict],
    company: str,
    role: str,
    questions_asked: list[str],
    turns: Optional[list[dict]] = None,
    jd_text: str = "",
) -> dict:
    """Analyse the interview and return a rich, schema-safe structured summary."""
    if turns:
        qa_pairs = [
            {
                "question": t.get("question", ""),
                "candidate_answer": t.get("answer", ""),
                "skipped": t.get("intent") == "skip",
                "live_score_0_10": t.get("score"),
            }
            for t in turns
            if t.get("intent") in ADVANCING_INTENTS
        ]
    else:
        qa_pairs = _qa_pairs_from_history(history)

    jd_block = f"\nJob description excerpt:\n{_clip(jd_text, 800)}\n" if jd_text.strip() else ""

    summary_prompt = f"""You are reviewing a completed mock technical interview at {company} for a {role} position.{jd_block}
Answered questions (clarifications and small talk already removed):
{json.dumps(qa_pairs, indent=2)}

Questions that were asked:
{json.dumps(questions_asked, indent=2)}

Provide a DETAILED, HONEST, SPECIFIC post-interview analysis. Be direct — no generic praise.
Skipped or empty answers must score 0 for that question. Base every point on what the candidate actually said.

RESPONSE FORMAT — valid JSON only:
{{
  "overall_score": <integer 0-100>,
  "overall_verdict": "<one sentence honest assessment>",
  "competency_scores": {{"technical_depth": <0-100>, "problem_solving": <0-100>, "communication": <0-100>, "system_design": <0-100>}},
  "strengths": ["<specific strength>", "..."],
  "weaknesses": ["<specific weakness>", "..."],
  "improvement_areas": [{{"area": "<topic>", "advice": "<concrete, actionable step>"}}],
  "question_reviews": [
    {{
      "question": "<question text>",
      "score": <integer 0-10>,
      "what_was_good": "<specific>",
      "what_was_missing": "<specific gap>",
      "model_answer_hint": "<key point a strong candidate would have said>"
    }}
  ],
  "final_recommendation": "<Hire / Borderline / No Hire> — <short justification>"
}}"""

    parsed = await _safe_json_call(
        [
            {"role": "system", "content": summary_prompt},
            {"role": "user", "content": "Please generate the full post-interview summary now."},
        ],
        max_tokens=3000,
        temperature=0.3,
    )

    raw_comp = parsed.get("competency_scores") if isinstance(parsed.get("competency_scores"), dict) else {}
    competency_scores = {k: _clamp_int(raw_comp.get(k), 0, 100, 0) for k in COMPETENCIES}

    improvement_areas = [
        {"area": str(a.get("area", "")).strip(), "advice": str(a.get("advice", "")).strip()}
        for a in (parsed.get("improvement_areas") or [])
        if isinstance(a, dict) and (a.get("area") or a.get("advice"))
    ][:6]

    question_reviews = [
        {
            "question": str(r.get("question", "")),
            "score": _clamp_int(r.get("score"), 0, 10, 0),
            "what_was_good": str(r.get("what_was_good", "")),
            "what_was_missing": str(r.get("what_was_missing", "")),
            "model_answer_hint": str(r.get("model_answer_hint", "")),
        }
        for r in (parsed.get("question_reviews") or [])
        if isinstance(r, dict)
    ][:12]

    return {
        "overall_score": _clamp_int(parsed.get("overall_score"), 0, 100, 0),
        "overall_verdict": str(parsed.get("overall_verdict", "")),
        "competency_scores": competency_scores,
        "strengths": _as_str_list(parsed.get("strengths")),
        "weaknesses": _as_str_list(parsed.get("weaknesses")),
        "improvement_areas": improvement_areas,
        "question_reviews": question_reviews,
        "final_recommendation": str(parsed.get("final_recommendation", "")),
    }
