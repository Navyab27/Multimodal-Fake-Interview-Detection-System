import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Terminal,
  XCircle,
} from "lucide-react"
import DsaCodeEditor, { type ViolationKind } from "./DsaCodeEditor"

/**
 * Round 3 — DSA round with the real code sandbox.
 *
 * Problems are real LeetCode problems fetched for the target company / role by
 * the backend (POST /questions/dsa). Code is typed into the paste-blocked
 * DsaCodeEditor and executed in the Piston sandbox:
 *   Run    → POST /dsa/run     (official examples)
 *   Submit → POST /dsa/submit  (examples + hidden tests + AI code review)
 */

const API = "http://localhost:8000"

const LANG_LABEL: Record<string, string> = {
  python: "Python",
  javascript: "JavaScript",
  typescript: "TypeScript",
  java: "Java",
  cpp: "C++",
  go: "Go",
}
const LANG_EXT: Record<string, string> = { python: "py", javascript: "js", typescript: "ts", java: "java", cpp: "cpp", go: "go" }

// Starter skeletons for the built-in LRU problem (fetched problems ship LeetCode's own starters).
const LRU_STARTERS: Record<string, string> = {
  python: "class LRUCache:\n    def __init__(self, capacity: int):\n        pass\n\n    def get(self, key: int) -> int:\n        pass\n\n    def put(self, key: int, value: int) -> None:\n        pass\n",
  javascript: "class LRUCache {\n  constructor(capacity) {\n  }\n\n  get(key) {\n  }\n\n  put(key, value) {\n  }\n}\n",
  typescript: "class LRUCache {\n  constructor(capacity: number) {\n  }\n\n  get(key: number): number {\n    return -1;\n  }\n\n  put(key: number, value: number): void {\n  }\n}\n",
  java: "class LRUCache {\n    public LRUCache(int capacity) {\n    }\n\n    public int get(int key) {\n        return -1;\n    }\n\n    public void put(int key, int value) {\n    }\n}\n",
  cpp: "class LRUCache {\npublic:\n    LRUCache(int capacity) {\n    }\n\n    int get(int key) {\n        return -1;\n    }\n\n    void put(int key, int value) {\n    }\n};\n",
  go: "type LRUCache struct {\n}\n\nfunc Constructor(capacity int) LRUCache {\n\treturn LRUCache{}\n}\n\nfunc (this *LRUCache) Get(key int) int {\n\treturn -1\n}\n\nfunc (this *LRUCache) Put(key int, value int) {\n}\n",
}

export interface DsaProblem {
  id: string
  kind?: "function"
  title: string
  tag: string
  difficulty?: string
  topics?: string[]
  statement: string
  time_target?: string
  space_target?: string
  languages?: string[]
  starter?: Record<string, string>
  samples: { id: number; name: string; description: string; args?: unknown[]; expected: unknown }[]
  hidden_count: number
  perf_name?: string | null
  source?: {
    site?: string
    url?: string
    title?: string
    found_via?: { kind: string; engine?: string; url?: string; title?: string; detail?: string }
  }
}

interface CaseResult {
  id: number
  name: string
  hidden: boolean
  passed: boolean
  status: string
  ms: number | null
  message?: string
}

interface RunResult {
  status: string
  engine: string
  compile_error: string
  cases: CaseResult[]
  passed: number
  total: number
  hidden_passed: number
  hidden_total: number
  perf?: { status: string; name?: string; ms?: number; message?: string } | null
  stdout: string
  stderr: string
  runtime_note?: string
  wall_ms: number
}

interface SubmitResult {
  tests: RunResult
  scores: Record<string, number>
  analysis: {
    time_complexity: string
    space_complexity: string
    meets_complexity_target: boolean
    approach: string
    verdict: string
    strengths: string[]
    improvements: string[]
    bugs: string[]
    optimal_hint: string
  }
  integrity: { flags: string[] }
}

export interface DsaRoundSummary {
  attempted: number
  submitted: number
  averageScore: number | null
  /** every problem presented in the round — unsubmitted ones count as 0 in the final report */
  problems: { id: string; title: string; difficulty: string }[]
  results: { id: string; title: string; score: number; passed: number; total: number; status: string; verdict: string }[]
}

interface Props {
  company: string
  role: string
  jdText?: string
  onSummaryChange?: (summary: DsaRoundSummary) => void
  /** fired once problems are on screen — the round timer starts then, not while fetching */
  onReady?: () => void
}

const storage = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value)
    } catch {
      /* storage unavailable — draft just isn't remembered */
    }
  },
}

const fmt = (v: unknown) => {
  const s = JSON.stringify(v)
  return s && s.length > 140 ? s.slice(0, 139) + "…" : s
}

const cleanTitle = (t: string) => t.replace(/^(leetcode\s*)?\d+[\.\-\s]+/i, "").trim()

export default function DsaSandboxRound({ company, role, jdText = "", onSummaryChange, onReady }: Props) {
  const [problems, setProblems] = useState<DsaProblem[]>([])
  const [meta, setMeta] = useState<{ engine?: string; profile?: string; cached?: boolean } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [lang, setLang] = useState("python")
  const [codeMap, setCodeMap] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<"run" | "submit" | null>(null)
  const [runResult, setRunResult] = useState<Record<string, RunResult>>({})
  const [submitResult, setSubmitResult] = useState<Record<string, SubmitResult>>({})
  const [requestError, setRequestError] = useState<string | null>(null)
  const [sandbox, setSandbox] = useState<{ engine: string; reachable: boolean; languages: string[] } | null>(null)
  const [violationNote, setViolationNote] = useState<string | null>(null)
  const integrity = useRef<Record<string, { paste_attempts: number; drop_attempts: number; large_insertions: number; typed_chars: number }>>({})

  const active = problems.find((p) => p.id === activeId) || null
  const draftKey = (pid: string, l: string) => `dsa-draft:${pid}:${l}`
  const starterFor = (p: DsaProblem, l: string) => (p.kind === "function" ? p.starter?.[l] ?? "" : LRU_STARTERS[l] ?? "")
  const languages = active ? (active.kind === "function" ? active.languages ?? ["python"] : Object.keys(LRU_STARTERS)) : []
  const codeKey = active ? `${active.id}:${lang}` : ""
  const code = active ? codeMap[codeKey] ?? storage.get(draftKey(active.id, lang)) ?? starterFor(active, lang) : ""

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true)
      setError(null)
      try {
        const res = await fetch(`${API}/questions/dsa`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ company, role, jd_text: jdText, refresh }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`)
        setProblems(data.problems)
        setMeta({ engine: data.search_engine, profile: data.profile, cached: data.cached })
        setActiveId(data.problems[0]?.id ?? null)
      } catch (e: any) {
        setError(
          e?.message?.includes("Failed to fetch")
            ? "The backend isn't reachable on :8000 — start it to fetch real problems."
            : e?.message || "Could not fetch problems."
        )
      } finally {
        setLoading(false)
      }
    },
    [company, role, jdText]
  )

  const loadBuiltIn = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`${API}/dsa/problems/lru-cache`)
      if (!res.ok) throw new Error(`Request failed (${res.status})`)
      const p = await res.json()
      const problem: DsaProblem = {
        ...p,
        statement: p.statement ?? "",
        samples: p.samples.map((s: any) => ({ ...s, expected: s.expected })),
        source: { site: "LeetCode", url: "https://leetcode.com/problems/lru-cache/", title: "LeetCode 146. LRU Cache" },
      }
      setProblems([problem])
      setMeta({ engine: "built-in" })
      setActiveId(problem.id)
    } catch {
      setError("The backend isn't reachable on :8000 — the sandbox needs it to run code.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load(false)
    fetch(`${API}/dsa/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setSandbox)
      .catch(() => setSandbox(null))
  }, [load])

  useEffect(() => {
    if (!loading && problems.length > 0) onReady?.()
  }, [loading, problems.length]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (active && !languages.includes(lang)) setLang(languages[0] ?? "python")
  }, [activeId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Report a round summary upwards (used by the final scorecard).
  useEffect(() => {
    if (!onSummaryChange) return
    const results = problems
      .filter((p) => submitResult[p.id])
      .map((p) => {
        const r = submitResult[p.id]
        return {
          id: p.id,
          title: p.title,
          score: r.scores.overall,
          passed: r.tests.passed,
          total: r.tests.total,
          status: r.tests.status,
          verdict: r.analysis?.verdict ?? "",
        }
      })
    onSummaryChange({
      attempted: problems.filter((p) => runResult[p.id] || submitResult[p.id]).length,
      submitted: results.length,
      averageScore: results.length ? Math.round(results.reduce((a, r) => a + r.score, 0) / results.length) : null,
      problems: problems.map((p) => ({ id: p.id, title: p.title, difficulty: p.difficulty ?? "" })),
      results,
    })
  }, [submitResult, runResult, problems]) // eslint-disable-line react-hooks/exhaustive-deps

  const setCode = (value: string) => {
    if (!active) return
    setCodeMap((m) => ({ ...m, [codeKey]: value }))
    storage.set(draftKey(active.id, lang), value)
  }

  const tally = () => {
    if (!active) return { paste_attempts: 0, drop_attempts: 0, large_insertions: 0, typed_chars: 0 }
    integrity.current[active.id] ??= { paste_attempts: 0, drop_attempts: 0, large_insertions: 0, typed_chars: 0 }
    return integrity.current[active.id]
  }

  const onViolation = (kind: ViolationKind) => {
    const t = tally()
    if (kind === "paste") t.paste_attempts++
    else if (kind === "drop") t.drop_attempts++
    else t.large_insertions++
    setViolationNote(
      kind === "paste" ? "Paste is disabled in this round — type your solution." : "Bulk text insertion was blocked — type your solution."
    )
    window.setTimeout(() => setViolationNote(null), 3500)
  }

  const call = async (kind: "run" | "submit") => {
    if (!active || busy) return
    setBusy(kind)
    setRequestError(null)
    try {
      const res = await fetch(`${API}/dsa/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problem_id: active.id,
          language: lang,
          code,
          ...(kind === "submit" ? { integrity: tally() } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || `Sandbox error (${res.status})`)
      if (kind === "run") setRunResult((m) => ({ ...m, [active.id]: data }))
      else {
        setSubmitResult((m) => ({ ...m, [active.id]: data }))
        setRunResult((m) => ({ ...m, [active.id]: data.tests }))
      }
    } catch (e: any) {
      setRequestError(e?.message?.includes("Failed to fetch") ? "Backend unreachable on :8000." : e?.message || "Sandbox error")
    } finally {
      setBusy(null)
    }
  }

  const run = active ? runResult[active.id] : undefined
  const submitted = active ? submitResult[active.id] : undefined

  // ── Loading / error states ────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="p-8 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs flex flex-col items-center gap-3 text-center">
        <Activity size={22} className="animate-spin text-[#2e2a72]" />
        <div className="text-sm font-bold text-neutral-900">
          Fetching real {company} DSA questions for {role}…
        </div>
        <div className="text-xs text-neutral-500 max-w-md">
          Curating interview questions, pulling problem statements and examples, and preparing hidden tests in the
          sandbox. The first fetch for a role can take up to a minute; results are cached afterwards.
        </div>
      </div>
    )
  }

  if (error || !active) {
    return (
      <div className="p-6 rounded-2xl bg-white border border-rose-200 shadow-2xs space-y-3">
        <div className="flex items-center gap-2 text-rose-700 text-sm font-bold">
          <AlertTriangle size={16} />
          <span>{error || "No problems available."}</span>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => load(false)}
            className="px-4 py-2 rounded-xl bg-[#2e2a72] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={13} /> Retry
          </button>
          <button
            type="button"
            onClick={loadBuiltIn}
            className="px-4 py-2 rounded-xl border border-neutral-200 bg-white text-neutral-700 text-xs font-bold cursor-pointer"
          >
            Use built-in problem (LRU Cache)
          </button>
        </div>
      </div>
    )
  }

  // ── Main layout ───────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      {/* Problem tabs + source meta */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex gap-2 flex-wrap">
          {problems.map((p, i) => {
            const res = submitResult[p.id]
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setActiveId(p.id)}
                className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${p.id === activeId
                  ? "bg-[#2e2a72] text-white border-[#2e2a72] shadow-xs"
                  : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
                  }`}
              >
                <span>Q{i + 1}</span>
                <span className="max-w-[180px] truncate">{cleanTitle(p.title)}</span>
                {res && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${res.tests.status === "accepted" ? "bg-emerald-500 text-white" : "bg-amber-400 text-neutral-900"
                      }`}
                  >
                    {res.scores.overall}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: statement + samples */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-5 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-neutral-900">{cleanTitle(active.title)}</h3>
              </div>
            </div>
            {active.topics && active.topics.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {active.topics.slice(0, 6).map((t) => (
                  <span key={t} className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600">
                    {t}
                  </span>
                ))}
              </div>
            )}
            <div className="text-xs text-neutral-700 font-medium whitespace-pre-line leading-relaxed max-h-[380px] overflow-y-auto pr-1 border-t border-neutral-100 pt-3">
              {active.statement}
            </div>
            {(active.time_target || active.space_target) && (
              <div className="pt-2 border-t border-neutral-100 flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-neutral-500 uppercase">Target:</span>
                {active.time_target && (
                  <span className="px-2 py-0.5 rounded bg-neutral-100 text-[11px] font-mono font-bold text-neutral-800">
                    Time {active.time_target}
                  </span>
                )}
                {active.space_target && (
                  <span className="px-2 py-0.5 rounded bg-neutral-100 text-[11px] font-mono font-bold text-neutral-800">
                    Space {active.space_target}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Test cases */}
          <div className="p-5 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-[#2e2a72] uppercase tracking-wider">Test Cases</span>
              <span className="text-[11px] font-bold text-neutral-500">
                {active.samples.length} examples · {active.hidden_count} hidden
                {active.perf_name ? " · 1 performance" : ""}
              </span>
            </div>
            <div className="space-y-2">
              {active.samples.map((s) => {
                const r = run?.cases.find((c) => c.id === s.id)
                return (
                  <div key={s.id} className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-neutral-800">{s.name}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${!r ? "bg-neutral-200 text-neutral-700" : r.passed ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                          }`}
                      >
                        {!r ? "Not run" : r.passed ? `PASSED${r.ms != null ? ` · ${r.ms.toFixed(1)}ms` : ""}` : r.status.replace("_", " ").toUpperCase()}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-neutral-600 break-all">{s.description}</div>
                    {s.args && <div className="text-[11px] font-mono text-neutral-500 break-all">expected: {fmt(s.expected)}</div>}
                    {r && !r.passed && r.message && (
                      <div className="text-[11px] font-mono text-rose-700 break-all">{r.message}</div>
                    )}
                  </div>
                )
              })}
              {run && run.hidden_total > 0 && (
                <div className="text-[11px] font-bold text-neutral-600">
                  Hidden tests: {run.hidden_passed}/{run.hidden_total} passed
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: editor + console */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-[#0f0e17] border border-neutral-800 p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-neutral-800 pb-3 flex-wrap">
              <div className="flex items-center gap-2">
                <Terminal size={15} className="text-[#f7c3b4]" />
                <span className="text-xs font-mono font-bold text-neutral-300">solution.{LANG_EXT[lang] ?? "txt"}</span>
                <span className="text-[10px] font-bold text-neutral-500">typing only · paste disabled</span>
              </div>
              <div className="flex items-center gap-1 bg-neutral-900 p-1 rounded-xl border border-neutral-700 flex-wrap">
                {languages.map((l) => {
                  const unavailable = sandbox ? !sandbox.languages.includes(l) : false
                  return (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLang(l)}
                      title={unavailable ? "Not available in the current sandbox (start Piston for all languages)" : undefined}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${lang === l ? "bg-[#2e2a72] text-white shadow-2xs" : unavailable ? "text-neutral-600" : "text-neutral-400 hover:text-white"
                        }`}
                    >
                      {LANG_LABEL[l] ?? l}
                    </button>
                  )
                })}
              </div>
            </div>

            <DsaCodeEditor
              value={code}
              onChange={setCode}
              language={lang}
              onRun={() => call("run")}
              onViolation={onViolation}
              onTyped={(n) => {
                tally().typed_chars += n
              }}
              disabled={busy !== null}
            />

            {violationNote && (
              <div className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                <AlertTriangle size={12} /> {violationNote}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-neutral-800 gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setCode(starterFor(active, lang))}
                className="text-xs font-mono text-neutral-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={12} />
                <span>Reset to starter</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => call("run")}
                  disabled={busy !== null}
                  className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="Run the examples (⌘/Ctrl + Enter)"
                >
                  {busy === "run" ? <Activity size={14} className="animate-spin" /> : <Play size={14} />}
                  <span>{busy === "run" ? "Running…" : "Run Examples"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => call("submit")}
                  disabled={busy !== null}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="Run all tests including hidden ones and get graded"
                >
                  {busy === "submit" ? <Activity size={14} className="animate-spin" /> : <Send size={14} />}
                  <span>{busy === "submit" ? "Grading…" : "Submit"}</span>
                </button>
              </div>
            </div>
          </div>

          {requestError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800 flex items-center gap-2">
              <AlertTriangle size={14} /> {requestError}
            </div>
          )}

          {/* Console */}
          {run && (
            <div className="p-4 rounded-2xl bg-[#0a0a0f] border border-neutral-800 text-xs font-mono space-y-2">
              <div className="flex items-center justify-between text-neutral-400 border-b border-neutral-800 pb-2 gap-2 flex-wrap">
                <span
                  className={`font-bold flex items-center gap-1.5 ${run.status === "accepted" ? "text-emerald-400" : run.status === "compile_error" ? "text-rose-400" : "text-amber-300"
                    }`}
                >
                  {run.status === "accepted" ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                  {run.status === "compile_error"
                    ? "Compilation / syntax error"
                    : `${run.passed}/${run.total} tests passed${run.status === "accepted" ? " — accepted" : ""}`}
                </span>
                <span>
                  {run.engine} · {run.wall_ms}ms
                </span>
              </div>
              {run.compile_error && <pre className="text-rose-300 whitespace-pre-wrap text-[11px] leading-relaxed">{run.compile_error}</pre>}
              {run.runtime_note && <div className="text-amber-300 text-[11px]">{run.runtime_note}</div>}
              {run.cases
                .filter((c) => !c.passed)
                .slice(0, 6)
                .map((c) => (
                  <div key={c.id} className="text-[11px] text-neutral-300">
                    <span className="text-rose-400">✗</span> {c.name}
                    {c.hidden ? " (hidden)" : ""}: {c.message || c.status}
                  </div>
                ))}
              {run.stdout && (
                <div>
                  <div className="text-neutral-500 text-[10px] uppercase tracking-wider">stdout</div>
                  <pre className="text-neutral-300 whitespace-pre-wrap text-[11px] leading-relaxed">{run.stdout}</pre>
                </div>
              )}
              {run.stderr && !run.compile_error && (
                <div>
                  <div className="text-neutral-500 text-[10px] uppercase tracking-wider">stderr</div>
                  <pre className="text-rose-300 whitespace-pre-wrap text-[11px] leading-relaxed">{run.stderr}</pre>
                </div>
              )}
            </div>
          )}

          {/* Grading */}
          {submitted && (
            <div className="p-5 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="text-xs font-black text-[#2e2a72] uppercase tracking-wider">Submission Score</span>
                <span className="text-2xl font-black text-neutral-900">
                  {submitted.scores.overall}
                  <span className="text-sm text-neutral-400">/100</span>
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(["correctness", "complexity", "quality", "performance"] as const)
                  .filter((k) => k !== "performance" || submitted.tests.perf)
                  .map((k) => (
                    <div key={k} className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-200">
                      <div className="text-[10px] font-bold uppercase text-neutral-500">{k}</div>
                      <div className="text-base font-black text-neutral-900">{submitted.scores[k]}</div>
                    </div>
                  ))}
              </div>
              <div className="text-xs text-neutral-700 space-y-2">
                <div>
                  <span className="font-bold text-neutral-900">Complexity:</span> {submitted.analysis.time_complexity} time,{" "}
                  {submitted.analysis.space_complexity} space{" "}
                  {submitted.analysis.meets_complexity_target ? (
                    <span className="text-emerald-700 font-bold">(meets target)</span>
                  ) : (
                    <span className="text-amber-700 font-bold">(not optimal)</span>
                  )}
                </div>
                {submitted.analysis.verdict && <p className="leading-relaxed">{submitted.analysis.verdict}</p>}
                {submitted.analysis.bugs.length > 0 && (
                  <ul className="list-disc pl-4 text-rose-700 space-y-0.5">
                    {submitted.analysis.bugs.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}
                {submitted.analysis.improvements.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5">
                    {submitted.analysis.improvements.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}
                {submitted.analysis.optimal_hint && (
                  <p className="text-neutral-600">
                    <span className="font-bold">Optimal approach:</span> {submitted.analysis.optimal_hint}
                  </p>
                )}
                {submitted.integrity.flags.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
                    Integrity: {submitted.integrity.flags.join("; ")}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
