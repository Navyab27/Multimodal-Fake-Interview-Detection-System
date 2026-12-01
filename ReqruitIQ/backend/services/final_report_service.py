"""
Final multi-round report: one fit score built from what the candidate actually did
in Round 2 (aptitude), Round 3 (DSA), Round 4 (technical interview) and Round 5
(cultural fit), plus an integrity check (proctoring + voice/face identity).

All scores are computed here from round data. The LLM is used for two things only:
grading the free-text answers (tech interview via interviewer.generate_summary, STAR
answers via a rubric) and writing the narrative — it never sets the final numbers.

    aptitude   = correct / total questions                       (unanswered = wrong)
    dsa        = mean sandbox score over ALL problems presented  (not submitted = 0)
    tech       = AI interview score × coverage                   (coverage = answered / questions in the round)
    cultural   = mean rubric score over all STAR questions       (empty or copied example answer = 0)

    fit = Σ weight × round score,  weights: aptitude 15%, DSA 30%, tech 35%, cultural 20%
    early exit: ending the tech interview before all questions are answered costs
               min(15, 5 + unanswered questions) points off the final fit (on top of the lower coverage);
    integrity: identity mismatch → ×0.80 and recommendation held for review;
               skipped identity check / heavy proctoring flags → ×0.95
    balance gate: any round below 40 caps the recommendation at "Borderline".
"""

from __future__ import annotations

import json
from typing import Any, Optional

WEIGHTS = {"aptitude": 0.15, "dsa": 0.30, "tech": 0.35, "cultural": 0.20}
BANDS = [(85, "Strong Hire"), (70, "Hire"), (55, "Borderline"), (0, "No Hire")]


def _clamp(v: Any, lo: int = 0, hi: int = 100) -> int:
    try:
        return max(lo, min(hi, int(round(float(v)))))
    except (TypeError, ValueError):
        return 0


# ─────────────────────────────────────────────────────────────────────────────
# Round scorers
# ─────────────────────────────────────────────────────────────────────────────

def score_aptitude(data: dict) -> dict:
    qs = data.get("questions") or []
    total = len(qs)
    correct = sum(1 for q in qs if q.get("given") and q.get("given") == q.get("correctKey"))
    answered = sum(1 for q in qs if q.get("given"))
    by_cat: dict[str, list[int]] = {}
    for q in qs:
        c = by_cat.setdefault(str(q.get("category") or "General"), [0, 0])
        c[1] += 1
        c[0] += int(bool(q.get("given")) and q.get("given") == q.get("correctKey"))
    return {
        "score": round(100 * correct / total) if total else 0,
        "attempted": answered > 0,
        "correct": correct,
        "answered": answered,
        "total": total,
        "time_up": bool(data.get("time_up")),
        "by_category": [{"category": k, "correct": v[0], "total": v[1]} for k, v in by_cat.items()],
    }


def score_dsa(data: dict) -> dict:
    problems = data.get("problems") or []
    results = {r.get("id"): r for r in (data.get("results") or [])}
    rows = []
    for p in problems:
        r = results.get(p.get("id"))
        rows.append({
            "id": p.get("id"),
            "title": p.get("title"),
            "difficulty": p.get("difficulty") or "",
            "submitted": r is not None,
            "score": _clamp(r.get("score")) if r else 0,
            "passed": r.get("passed") if r else 0,
            "total": r.get("total") if r else 0,
            "status": r.get("status") if r else "not_submitted",
            "verdict": (r or {}).get("verdict", ""),
        })
    n = len(rows)
    return {
        "score": round(sum(r["score"] for r in rows) / n) if n else 0,
        "attempted": any(r["submitted"] for r in rows),
        "submitted": sum(r["submitted"] for r in rows),
        "accepted": sum(r["status"] == "accepted" for r in rows),
        "total": n,
        "problems": rows,
    }


async def score_tech(data: dict, company: str, role: str, jd_text: str) -> dict:
    history = [m for m in (data.get("history") or []) if m.get("role") in ("user", "assistant") and m.get("content")]
    total_q = max(int(data.get("total_questions") or 0), 1)
    if isinstance(data.get("answered_questions"), int):
        # Counted by the client from the interviewer's own "advanced/answer" signal (clarifications excluded).
        answered = min(int(data["answered_questions"]), total_q)
    else:
        answered = min(sum(1 for m in history if m["role"] == "user" and len(m["content"].strip()) > 3), total_q)
    ended_early = bool(data.get("ended_early")) and answered < total_q
    coverage = min(1.0, answered / total_q)
    if answered == 0:
        return {"score": 0, "attempted": False, "answered": 0, "total_questions": total_q, "coverage": 0.0,
                "raw_score": 0, "summary": None, "ended_early": ended_early}
    summary = data.get("summary")
    if not summary or summary.get("overall_score") is None:
        from interviewer import generate_summary
        try:
            summary = await generate_summary(history=history, company=company, role=role,
                                             questions_asked=data.get("questions_asked") or [], jd_text=jd_text)
        except Exception as e:  # noqa: BLE001
            summary = {"overall_score": None, "overall_verdict": f"AI review unavailable ({e})"}
    raw = summary.get("overall_score")
    if raw is None:
        # No AI review: fall back to the per-answer live scores if the client sent any, else coverage only.
        live = [s for s in (data.get("live_scores") or []) if isinstance(s, (int, float))]
        raw = round(sum(live) / len(live) * 10) if live else 50
    raw = _clamp(raw)
    return {
        "score": round(raw * coverage),
        "attempted": True,
        "raw_score": raw,
        "answered": answered,
        "total_questions": total_q,
        "coverage": round(coverage, 2),
        "ended_early": ended_early,
        "skipped": int(data.get("skipped_questions") or 0),
        "summary": summary,
    }


async def score_cultural(data: dict, company: str, role: str) -> dict:
    from interviewer import _safe_json_call

    qs = data.get("questions") or []
    rows: list[dict] = []
    to_grade = []
    for q in qs:
        ans = q.get("answer") or {}
        text_len = sum(len(str(ans.get(k) or "").strip()) for k in ("situation", "task", "action", "result"))
        row = {"id": q.get("id"), "prompt": q.get("prompt"), "value": q.get("value") or q.get("category") or "",
               "score": 0, "feedback": "", "status": "graded"}
        if text_len < 40:
            row.update(status="unanswered", feedback="No answer given.")
        elif q.get("example_used"):
            row.update(status="example_used", feedback="The loaded example answer was submitted instead of the candidate's own story.")
        else:
            to_grade.append((row, q, ans))
        rows.append(row)

    if to_grade:
        payload = [{"i": i, "question": q.get("prompt"), "value_tested": row["value"],
                    "answer": {k: str(ans.get(k) or "")[:1200] for k in ("situation", "task", "action", "result")}}
                   for i, (row, q, ans) in enumerate(to_grade)]
        prompt = f"""You are a {company} bar-raiser grading behavioral (STAR) answers from a {role} candidate.
Score each answer 0-100 with this rubric:
- STAR completeness: concrete situation, the candidate's own task, specific actions, outcome (40)
- Ownership: "I" did specific things, not vague "we" (20)
- Measurable, credible result and what was learned (20)
- Evidence of the value / competency being tested (20)
Generic, hypothetical or obviously copied answers score low. Be strict and specific.

Answers: {json.dumps(payload)}

Return JSON: {{"grades": [{{"i": 0, "score": 0, "feedback": "<one or two sentences: the main strength and the main gap>"}}]}}"""
        try:
            data_ = await _safe_json_call([{"role": "system", "content": prompt},
                                           {"role": "user", "content": "Grade now."}], max_tokens=1500, temperature=0.1)
            grades = {int(g["i"]): g for g in data_.get("grades") or [] if "i" in g}
        except Exception as e:  # noqa: BLE001
            grades = {}
            for row, _, _ in to_grade:
                row["feedback"] = f"AI grading unavailable ({e})."
        for i, (row, _, ans) in enumerate(to_grade):
            g = grades.get(i)
            if g:
                row["score"] = _clamp(g.get("score"))
                row["feedback"] = str(g.get("feedback") or "")[:400]
            else:
                # Structural fallback: share of STAR parts with substantive content.
                filled = sum(len(str(ans.get(k) or "").strip()) >= 30 for k in ("situation", "task", "action", "result"))
                row["score"] = filled * 15
                row["status"] = "structural_only"
    n = len(rows)
    return {
        "score": round(sum(r["score"] for r in rows) / n) if n else 0,
        "attempted": any(r["status"] not in ("unanswered",) for r in rows),
        "answered": sum(r["status"] != "unanswered" for r in rows),
        "total": n,
        "questions": rows,
    }


def assess_integrity(data: dict) -> dict:
    proctor = data.get("proctor") or {}
    identity = data.get("identity") or {}
    flags: list[str] = []
    level = "clear"

    face = identity.get("face") or {}
    voice = identity.get("voice") or {}
    if face.get("flagged_count") or voice.get("flagged_count"):
        level = "review"
        if face.get("flagged_count"):
            flags.append(f"{face['flagged_count']} face-verification flag(s) (mismatch or another person in frame)")
        if voice.get("flagged_count"):
            flags.append(f"{voice['flagged_count']} answer(s) spoken by a different voice")
    if identity.get("skipped"):
        flags.append("Identity check (voice + face) was skipped")
        level = "minor" if level == "clear" else level

    counts = proctor.get("counts") or {}
    phone = int(counts.get("phone") or 0)
    people = int(counts.get("multiple_people") or 0)
    tabs = int(proctor.get("tab_switches") or 0)
    away = float(proctor.get("away_ratio") or 0)
    if phone:
        flags.append(f"Phone detected in view {phone} time(s)")
    if people:
        flags.append(f"Another person detected {people} time(s)")
    if tabs:
        flags.append(f"Left the interview tab {tabs} time(s)")
    if away > 0.25:
        flags.append(f"Looking away from the screen {round(away * 100)}% of the session")
    if level == "clear" and (phone or people or tabs >= 3 or away > 0.25):
        level = "minor"
    if level != "review" and (phone >= 3 or people >= 3 or proctor.get("verdict") == "review"):
        level = "review"
        flags.append("In-browser proctoring rated the session 'review'")
    factor = {"clear": 1.0, "minor": 0.95, "review": 0.80}[level]
    return {"level": level, "factor": factor, "flags": flags}


def _band(score: int) -> str:
    return next(label for cut, label in BANDS if score >= cut)


# ─────────────────────────────────────────────────────────────────────────────
# Entry point
# ─────────────────────────────────────────────────────────────────────────────

async def build_final_report(payload: dict) -> dict:
    import asyncio
    from interviewer import _safe_json_call

    company = payload.get("company") or "the company"
    role = payload.get("role") or "the role"
    jd = payload.get("jd_text") or ""

    aptitude = score_aptitude(payload.get("aptitude") or {})
    dsa = score_dsa(payload.get("dsa") or {})
    tech, cultural = await asyncio.gather(
        score_tech(payload.get("tech") or {}, company, role, jd),
        score_cultural(payload.get("cultural") or {}, company, role),
    )
    integrity = assess_integrity(payload.get("integrity") or {})

    rounds = {"aptitude": aptitude, "dsa": dsa, "tech": tech, "cultural": cultural}
    skill = sum(WEIGHTS[k] * rounds[k]["score"] for k in WEIGHTS)
    notes: list[str] = []
    early_penalty = 0
    if tech.get("ended_early"):
        unanswered = tech["total_questions"] - tech["answered"]
        early_penalty = min(15, 5 + unanswered)
        notes.append(f"Ended the technical interview early ({tech['answered']}/{tech['total_questions']} answered): "
                     f"−{early_penalty} points off the final fit, and unanswered questions score 0.")
    fit = max(0, round(skill * integrity["factor"]) - early_penalty)
    band = _band(fit)
    weak = [k for k in WEIGHTS if rounds[k]["score"] < 40]
    if weak and band in ("Strong Hire", "Hire"):
        band = "Borderline"
        notes.append(f"Capped at Borderline: {', '.join(weak)} below 40 — a fit needs every round to clear the bar.")
    not_attempted = [k for k in WEIGHTS if not rounds[k]["attempted"]]
    if not_attempted:
        notes.append(f"Not attempted (scored 0): {', '.join(not_attempted)}.")
    if integrity["level"] == "review":
        recommendation = f"Hold — integrity review required (skills: {band})"
        notes.append("Identity or proctoring flags must be reviewed before any hiring decision.")
    else:
        recommendation = band

    # Narrative — grounded in the computed numbers, which the model must not change.
    facts = {
        "fit_score": fit,
        "recommendation": recommendation,
        "round_scores": {k: rounds[k]["score"] for k in WEIGHTS},
        "aptitude": {"correct": aptitude["correct"], "total": aptitude["total"], "by_category": aptitude["by_category"]},
        "dsa": [{k: p[k] for k in ("title", "difficulty", "submitted", "score", "status", "verdict")} for p in dsa["problems"]],
        "tech": {"answered": tech["answered"], "of": tech["total_questions"],
                 "verdict": (tech.get("summary") or {}).get("overall_verdict"),
                 "strengths": (tech.get("summary") or {}).get("strengths"),
                 "weaknesses": (tech.get("summary") or {}).get("weaknesses")},
        "cultural": [{k: q[k] for k in ("value", "score", "status", "feedback")} for q in cultural["questions"]],
        "integrity": integrity,
        "notes": notes,
    }
    narrative: dict = {}
    try:
        narrative = await _safe_json_call([{"role": "system", "content": f"""Write the final debrief for a {role} candidate at {company}
from these multi-round results (ground truth — do not change or re-score any number):
{json.dumps(facts)[:9000]}

Return JSON:
{{"headline": "<one honest sentence on overall fit>",
  "strengths": ["<specific, cite the round>", "... (3-5)"],
  "growth_areas": ["<specific, cite the round>", "... (3-5)"],
  "next_steps": ["<concrete preparation step>", "... (3)"]}}"""},
            {"role": "user", "content": "Write it."}], max_tokens=1200, temperature=0.3)
    except Exception as e:  # noqa: BLE001
        narrative = {"headline": f"Fit score {fit}/100 ({recommendation}).", "strengths": [], "growth_areas": [],
                     "next_steps": [], "_error": str(e)}

    return {
        "fit_score": fit,
        "skill_score": round(skill),
        "early_exit_penalty": early_penalty,
        "recommendation": recommendation,
        "band": band,
        "weights": WEIGHTS,
        "rounds": rounds,
        "integrity": integrity,
        "notes": notes,
        "headline": str(narrative.get("headline") or ""),
        "strengths": [str(s) for s in narrative.get("strengths") or []][:5],
        "growth_areas": [str(s) for s in narrative.get("growth_areas") or []][:5],
        "next_steps": [str(s) for s in narrative.get("next_steps") or []][:4],
    }
