import React from "react"
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, RotateCcw, ShieldAlert, ShieldCheck, XCircle } from "lucide-react"
import { RadialScoreGauge } from "@/components/ui/radial-score-gauge"

/** Final multi-round report (Rounds 2-5 → one fit score), rendered from backend /interview/final-report. */

export interface FinalReport {
  fit_score: number
  early_exit_penalty?: number
  skill_score: number
  recommendation: string
  band: string
  weights: Record<"aptitude" | "dsa" | "tech" | "cultural", number>
  rounds: {
    aptitude: any
    dsa: any
    tech: any
    cultural: any
  }
  integrity: { level: "clear" | "minor" | "review"; factor: number; flags: string[] }
  notes: string[]
  headline: string
  strengths: string[]
  growth_areas: string[]
  next_steps: string[]
}

type RoundKey = "aptitude" | "dsa" | "tech" | "cultural"

interface Props {
  report: FinalReport | null
  loading: boolean
  error: string | null
  company: string
  role: string
  onRetry: () => void
  onGoToRound: (round: RoundKey) => void
  onReset: () => void
  onModify: () => void
}

const ROUND_META: Record<RoundKey, { label: string; round: string; tone: string }> = {
  aptitude: { label: "Aptitude", round: "Round 2", tone: "text-purple-700" },
  dsa: { label: "DSA (Sandbox)", round: "Round 3", tone: "text-indigo-700" },
  tech: { label: "Technical Interview", round: "Round 4", tone: "text-blue-700" },
  cultural: { label: "Cultural Fit", round: "Round 5", tone: "text-rose-700" },
}

const scoreTone = (s: number) => (s >= 70 ? "text-emerald-700" : s >= 55 ? "text-amber-700" : "text-rose-700")
const barTone = (s: number) => (s >= 70 ? "bg-emerald-500" : s >= 55 ? "bg-amber-400" : "bg-rose-500")

function roundDetail(key: RoundKey, r: any): string {
  if (!r?.attempted) return "Not attempted — scored 0."
  if (key === "aptitude") return `${r.correct}/${r.total} correct${r.time_up ? " · time ran out" : ""}`
  if (key === "dsa") return `${r.accepted}/${r.total} accepted · ${r.submitted}/${r.total} submitted (unsubmitted = 0)`
  if (key === "tech")
    return `${r.answered}/${r.total_questions} questions answered · answer quality ${r.raw_score}/100${r.ended_early ? " · ended early" : ""}`
  return `${r.answered}/${r.total} STAR answers given`
}

export default function FinalSummary({ report, loading, error, company, role, onRetry, onGoToRound, onReset, onModify }: Props) {
  if (loading) {
    return (
      <div className="p-10 rounded-3xl bg-white border border-neutral-200/80 shadow-md flex flex-col items-center gap-3 text-center">
        <Activity size={26} className="animate-spin text-[#2e2a72]" />
        <div className="text-base font-black text-neutral-900">Scoring all four rounds…</div>
        <p className="text-xs text-neutral-500 max-w-md">
          Grading your aptitude answers, sandbox submissions, technical interview answers and STAR stories, then checking
          integrity signals to compute your overall fit for {role} at {company}.
        </p>
      </div>
    )
  }

  if (error || !report) {
    return (
      <div className="p-6 rounded-3xl bg-white border border-rose-200 shadow-md space-y-3">
        <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
          <AlertTriangle size={16} /> {error || "No report yet."}
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-2 rounded-xl bg-[#2e2a72] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw size={13} /> Generate report
        </button>
      </div>
    )
  }

  const keys: RoundKey[] = ["aptitude", "dsa", "tech", "cultural"]
  const integrityBad = report.integrity.level === "review"
  const techSummary = report.rounds.tech?.summary

  return (
    <div className="p-6 sm:p-9 rounded-3xl bg-white dark:bg-[#0d0c10] border border-neutral-200/80 dark:border-neutral-800 shadow-md space-y-7">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6 border-b border-neutral-200 dark:border-neutral-800 pb-6">
        <div className="space-y-2 flex-1">
          <span className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-white block">
            Round 6 of 6 • Comprehensive Evaluation &amp; Final Fit
          </span>
          <h2 className={`text-2xl sm:text-3xl font-black ${integrityBad ? "text-rose-700 dark:text-rose-400" : "text-neutral-900 dark:text-white"}`}>
            {report.recommendation}
          </h2>
          <p className="text-sm text-neutral-700 dark:text-neutral-300 font-medium max-w-xl">{report.headline}</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {role} at {company}
          </p>
        </div>
        <div className="w-full sm:w-72 md:w-80 shrink-0 flex justify-center md:justify-end">
          <RadialScoreGauge
            score={report.fit_score}
            band={integrityBad ? "Integrity Review" : report.band || "No Hire"}
            label="FINAL FIT SCORE"
            size="md"
          />
        </div>
      </div>

      {/* Round breakdown */}
      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h4 className="text-xs font-black text-[#2e2a72] uppercase tracking-wider">How the fit score is built</h4>
          <span className="text-[11px] font-bold text-neutral-500">
            Σ weight × round score = {report.skill_score}
            {report.integrity.factor < 1 ? ` × ${report.integrity.factor} integrity` : ""}
            {report.early_exit_penalty ? ` − ${report.early_exit_penalty} early exit` : ""}
            {report.integrity.factor < 1 || report.early_exit_penalty ? ` = ${report.fit_score}` : ""}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {keys.map((k) => {
            const r = report.rounds[k]
            const s = r?.score ?? 0
            return (
              <div key={k} className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className={`text-[10px] font-black uppercase tracking-wider ${ROUND_META[k].tone}`}>
                    {ROUND_META[k].round} · {Math.round(report.weights[k] * 100)}%
                  </span>
                  <span className={`text-lg font-black ${scoreTone(s)}`}>{s}</span>
                </div>
                <div className="text-xs font-bold text-neutral-900">{ROUND_META[k].label}</div>
                <div className="h-1.5 rounded-full bg-neutral-200 overflow-hidden">
                  <div className={`h-full ${barTone(s)}`} style={{ width: `${s}%` }} />
                </div>
                <p className="text-[11px] text-neutral-500 leading-snug">{roundDetail(k, r)}</p>
                {!r?.attempted && (
                  <button
                    type="button"
                    onClick={() => onGoToRound(k)}
                    className="text-[11px] font-bold text-[#2e2a72] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    Go to {ROUND_META[k].round} <ArrowRight size={11} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
        {report.notes.length > 0 && (
          <ul className="text-[11px] text-amber-800 font-semibold list-disc pl-4 space-y-0.5">
            {report.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Integrity */}
      <div className={`rounded-xl border p-4 ${integrityBad ? "border-rose-200 bg-rose-50" : report.integrity.level === "minor" ? "border-amber-200 bg-amber-50" : "border-neutral-200 bg-neutral-50"}`}>
        <div className="flex items-center gap-2 mb-1">
          {integrityBad ? <ShieldAlert size={16} className="text-rose-600" /> : <ShieldCheck size={16} className={report.integrity.level === "minor" ? "text-amber-600" : "text-emerald-600"} />}
          <span className="text-sm font-bold text-neutral-900">
            Integrity:{" "}
            {integrityBad ? "Review required before any decision" : report.integrity.level === "minor" ? "Minor flags" : "Clear — same candidate, no violations"}
          </span>
        </div>
        {report.integrity.flags.length > 0 ? (
          <ul className="text-xs text-neutral-700 list-disc pl-4 space-y-0.5">
            {report.integrity.flags.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-neutral-500">Voice + face identity checks and proctoring raised no flags.</p>
        )}
      </div>

      {/* Strengths / growth */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[
          { title: "DEMONSTRATED STRENGTHS", items: report.strengths },
          { title: "AREAS FOR GROWTH", items: report.growth_areas },
        ].map((box) => (
          <div key={box.title} className="vanta-contrast-box rounded-2xl border-2 border-[#2E2A72] overflow-hidden bg-white dark:bg-[#0d0c10] shadow-xs">
            <div className="vanta-contrast-header bg-[#2E2A72] text-white px-4 py-2.5">
              <h4 className="text-xs font-black uppercase tracking-wider text-white">{box.title}</h4>
            </div>
            <div className="p-4 sm:p-5">
              <ul className="space-y-2 text-xs text-neutral-900 dark:text-white font-medium">
                {box.items.length ? (
                  box.items.map((s, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="vanta-contrast-bullet text-[#2E2A72] font-black text-sm leading-none shrink-0">•</span>
                      <span className="vanta-box-text">{s}</span>
                    </li>
                  ))
                ) : (
                  <li className="text-neutral-500">Not enough answers to assess.</li>
                )}
              </ul>
            </div>
          </div>
        ))}
      </div>

      {/* Per-round details */}
      <details className="group rounded-2xl border border-neutral-200 bg-white" open>
        <summary className="cursor-pointer px-5 py-3 text-xs font-black text-[#2e2a72] uppercase tracking-wider">Round-by-round detail</summary>
        <div className="px-5 pb-5 space-y-5 text-xs text-neutral-700">
          {/* Aptitude */}
          <div className="space-y-1.5">
            <div className="font-black text-neutral-900">Round 2 · Aptitude — {report.rounds.aptitude.score}/100</div>
            <div className="flex flex-wrap gap-1.5">
              {(report.rounds.aptitude.by_category || []).map((c: any) => (
                <span key={c.category} className="px-2 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 font-bold">
                  {c.category}: {c.correct}/{c.total}
                </span>
              ))}
            </div>
          </div>
          {/* DSA */}
          <div className="space-y-1.5">
            <div className="font-black text-neutral-900">Round 3 · DSA — {report.rounds.dsa.score}/100</div>
            {(report.rounds.dsa.problems || []).map((p: any) => (
              <div key={p.id} className="flex items-start gap-2">
                {p.status === "accepted" ? (
                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <XCircle size={14} className="text-rose-500 shrink-0 mt-0.5" />
                )}
                <span>
                  <strong>{p.title}</strong> {p.difficulty && `(${p.difficulty})`} —{" "}
                  {p.submitted ? `${p.score}/100 · ${p.passed}/${p.total} tests` : "not submitted (0)"}
                  {p.verdict && <span className="text-neutral-500"> · {p.verdict}</span>}
                </span>
              </div>
            ))}
          </div>
          {/* Tech */}
          <div className="space-y-1.5">
            <div className="font-black text-neutral-900">
              Round 4 · Technical interview — {report.rounds.tech.score}/100
              {report.rounds.tech.attempted && (
                <span className="font-semibold text-neutral-500">
                  {" "}
                  (quality {report.rounds.tech.raw_score} × coverage {Math.round(report.rounds.tech.coverage * 100)}%)
                </span>
              )}
            </div>
            {techSummary?.overall_verdict && <p>{techSummary.overall_verdict}</p>}
            {(techSummary?.question_reviews || []).slice(0, 12).map((q: any, i: number) => (
              <div key={i} className="pl-3 border-l-2 border-neutral-200">
                <div className="font-semibold text-neutral-900">
                  {q.score}/10 · {q.question}
                </div>
                {q.what_was_missing && <div className="text-neutral-500">Missing: {q.what_was_missing}</div>}
              </div>
            ))}
          </div>
          {/* Cultural */}
          <div className="space-y-1.5">
            <div className="font-black text-neutral-900">Round 5 · Cultural fit — {report.rounds.cultural.score}/100</div>
            {(report.rounds.cultural.questions || []).map((q: any) => (
              <div key={q.id} className="pl-3 border-l-2 border-neutral-200">
                <div className="font-semibold text-neutral-900">
                  {q.score}/100 · {q.value ? `[${q.value}] ` : ""}
                  {q.prompt}
                </div>
                <div className={q.status === "graded" ? "text-neutral-500" : "text-rose-700"}>{q.feedback}</div>
              </div>
            ))}
          </div>
        </div>
      </details>

      {report.next_steps.length > 0 && (
        <div className="rounded-xl border border-[#2e2a72]/20 bg-[#fbfbfe] p-4">
          <div className="text-[10.5px] font-black uppercase tracking-wider text-[#2e2a72] mb-1">Next steps</div>
          <ol className="list-decimal pl-4 text-xs text-neutral-700 space-y-0.5">
            {report.next_steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}

      {/* Actions */}
      <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100">
        <button
          type="button"
          onClick={onReset}
          className="px-6 py-2.5 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center gap-2 cursor-pointer shadow-md"
        >
          <RotateCcw size={14} />
          <span>Start New Interview</span>
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-700 hover:text-neutral-900 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} /> Re-score
          </button>
          <button
            type="button"
            onClick={onModify}
            className="px-4 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-700 hover:text-neutral-900 text-xs font-bold transition-all cursor-pointer"
          >
            Modify Role, Company &amp; JD
          </button>
        </div>
      </div>
    </div>
  )
}
