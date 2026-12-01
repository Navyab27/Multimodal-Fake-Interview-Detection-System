import React, { useEffect, useState } from "react"
import { ArrowRight, CheckCircle2, Clock, ExternalLink, XCircle } from "lucide-react"

/**
 * Round 2 — one question at a time, like a real online assessment:
 * pick an option → "Submit answer" locks it → the next question appears.
 * Answers can't be revisited. When every question is answered (or time runs
 * out) a review with the correct answers, explanations and sources is shown.
 */

export interface QuizQuestion {
  id: string
  category: string
  question: string
  options: { key: string; text: string }[]
  correctKey: string
  explanation: string
  source?: { site: string; url: string; title?: string }
}

interface Props {
  questions: QuizQuestion[]
  answers: Record<string, string>
  onAnswer: (questionId: string, key: string) => void
  timeUp: boolean
  disabled?: boolean
}

export default function AptitudeQuiz({ questions, answers, onAnswer, timeUp, disabled }: Props) {
  // Resume at the first unanswered question (e.g. after navigating away and back).
  const firstOpen = questions.findIndex((q) => !answers[q.id])
  const [index, setIndex] = useState(firstOpen === -1 ? questions.length : firstOpen)
  const [choice, setChoice] = useState<string | null>(null)

  // New question set → start again from the top.
  const setKey = questions.map((q) => q.id).join("|")
  useEffect(() => {
    const open = questions.findIndex((q) => !answers[q.id])
    setIndex(open === -1 ? questions.length : open)
    setChoice(null)
  }, [setKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const finished = timeUp || index >= questions.length
  const correct = questions.filter((q) => answers[q.id] === q.correctKey).length
  const answered = questions.filter((q) => answers[q.id]).length

  const submit = () => {
    const q = questions[index]
    if (!q || !choice) return
    onAnswer(q.id, choice)
    setChoice(null)
    setIndex((i) => i + 1)
  }

  // Progress dots
  const progress = (
    <div className="flex items-center gap-1.5 flex-wrap">
      {questions.map((q, i) => {
        const done = Boolean(answers[q.id])
        const current = !finished && i === index
        return (
          <span
            key={q.id}
            className={`h-2 rounded-full transition-all ${current ? "w-6 bg-[#2e2a72]" : done ? "w-2 bg-[#2e2a72]/50" : "w-2 bg-neutral-200"}`}
            title={`Question ${i + 1}${done ? " (answered)" : ""}`}
          />
        )
      })}
    </div>
  )

  if (!questions.length) return null

  if (finished) {
    return (
      <div className="space-y-5">
        <div className="rounded-2xl bg-white border border-neutral-200/80 shadow-2xs p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
              {timeUp && answered < questions.length ? (
                <>
                  <Clock size={13} className="text-rose-600" /> Time is up
                </>
              ) : (
                "Round complete"
              )}
            </div>
            <div className="text-2xl font-black text-neutral-900 mt-1">
              {correct}/{questions.length} correct
              <span className="text-sm font-bold text-neutral-400 ml-2">({Math.round((correct / questions.length) * 100)}%)</span>
            </div>
            {answered < questions.length && (
              <div className="text-xs font-semibold text-rose-700 mt-0.5">{questions.length - answered} question(s) left unanswered</div>
            )}
          </div>
          {progress}
        </div>

        <div className="space-y-3">
          {questions.map((q, i) => {
            const given = answers[q.id]
            const ok = given === q.correctKey
            return (
              <div key={q.id} className="rounded-2xl bg-white border border-neutral-200/80 shadow-2xs p-5 space-y-2">
                <div className="flex items-start gap-2.5">
                  {ok ? (
                    <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-neutral-400">
                      Q{i + 1} · {q.category}
                    </div>
                    <p className="text-sm font-semibold text-neutral-900 leading-relaxed">{q.question}</p>
                    <div className="text-xs text-neutral-700">
                      Your answer:{" "}
                      <strong className={ok ? "text-emerald-700" : "text-rose-700"}>
                        {given ? `${given}. ${q.options.find((o) => o.key === given)?.text ?? ""}` : "—"}
                      </strong>
                      {!ok && (
                        <>
                          {" · "}Correct:{" "}
                          <strong className="text-emerald-700">
                            {q.correctKey}. {q.options.find((o) => o.key === q.correctKey)?.text}
                          </strong>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed">{q.explanation}</p>
                    {q.source?.url && (
                      <a
                        href={q.source.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-500 hover:text-[#2e2a72] hover:underline"
                      >
                        Source: {q.source.site} <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const q = questions[index]
  return (
    <div className={`rounded-2xl bg-white border border-neutral-200/80 shadow-2xs p-6 sm:p-8 space-y-5 ${disabled ? "opacity-50 pointer-events-none" : ""}`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-[#EAE9FD] text-[#2e2a72] font-black text-sm flex items-center justify-center shrink-0">
            {index + 1}
          </span>
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-neutral-500">{q.category}</div>
            <div className="text-[11px] font-bold text-neutral-400">
              Question {index + 1} of {questions.length}
            </div>
          </div>
        </div>
        {progress}
      </div>

      <p className="text-sm sm:text-[15px] font-semibold text-neutral-900 leading-relaxed">{q.question}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {q.options.map((opt) => {
          const chosen = choice === opt.key
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => setChoice(opt.key)}
              className={`flex items-center gap-3 p-3.5 rounded-xl border text-left text-xs font-semibold transition-all cursor-pointer ${chosen ? "bg-[#2e2a72] text-white border-[#2e2a72] shadow-xs" : "bg-neutral-50 hover:bg-neutral-100 text-neutral-800 border-neutral-200"
                }`}
            >
              <span
                className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-black shrink-0 ${chosen ? "bg-white/20 text-white" : "bg-neutral-200 text-neutral-700"
                  }`}
              >
                {opt.key}
              </span>
              <span className="leading-snug">{opt.text}</span>
            </button>
          )
        })}
      </div>

      <div className="flex items-center justify-between gap-3 pt-2 border-t border-neutral-100 flex-wrap">
        <span className="text-[11px] font-semibold text-neutral-400">
          Answers lock when submitted — you can't go back. Solutions are shown at the end.
        </span>
        <button
          type="button"
          onClick={submit}
          disabled={!choice}
          className="px-6 py-2.5 rounded-xl bg-[#2e2a72] text-white text-xs font-black hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span>{index === questions.length - 1 ? "Submit final answer" : "Submit & next question"}</span>
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  )
}
