import React, { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
  History,
  CheckCircle2,
  Clock,
  Trash2,
  Search,
  X,
  ArrowRight,
  BookOpen,
  Sparkles,
  Filter,
  RotateCcw,
} from "lucide-react"
import type { OutreachResume } from "./ColdOutreachEngine"
import type { Profile } from "./ResumePrepEngine"
import { useSyncedHistory } from "./useSyncedHistory"

/* ─────────────────────────────────────────────────────────────────────────────
 * Company Intel & Smart Prep Engine — Preparation tab (see docs/company-prep.md)
 * Backend: ReqruitIQ/backend (FastAPI)
 *   POST /api/prep/pack     structured form → pack (no extraction call, fastest)
 *   POST /api/analyze       free text or pasted recruiter email → pack(s)
 *   POST /api/gmail-scan    discover interview invites in Gmail
 *   POST /api/prep/answer   on-demand model answer for one question
 *   GET  /api/prep/status   is Gmail connected?
 * ──────────────────────────────────────────────────────────────────────────── */

const API_BASE =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE ||
  "http://localhost:8000"

const PACKS_KEY = "vanta.prep.packs.v1"
const MAX_PACKS = 12

/* ── types ───────────────────────────────────────────────────────────────── */

interface Question {
  question: string
  category: string
  difficulty: string
  hint?: string
}
interface LeetCodeProblem {
  title: string
  slug?: string
  url?: string
  difficulty: string
  topic?: string
  tags?: string[]
  premium?: boolean
  verified?: boolean
  why?: string
}
export interface PlanDay {
  day: string
  focus: string
  tasks: string[]
}
export interface PackData {
  top_questions: Question[]
  leetcode_problems: LeetCodeProblem[]
  dos: string[]
  donts: string[]
  interview_process?: { round: string; focus: string; tip: string }[]
  prep_strategy: {
    strategy: string
    priority_areas: string[]
    daily_plan?: PlanDay[]
    daily_plan_summary?: string
    days_available?: number
  }
  your_edge?: { fit_summary: string; strengths: string[]; gaps: string[]; talking_points: string[] } | null
  personalised?: boolean
  warnings?: string[]
  generated_in_s?: number
  cached?: boolean
}
export interface Progress {
  q: number[]
  lc: string[]
  tasks: string[]
}
export interface SavedPack {
  id: string
  company: string
  role: string
  time_left: string
  createdAt: string
  data: PackData
  progress: Progress
}
interface Answer {
  approach: string
  key_points: string[]
  sample_answer: string
  complexity?: string | null
  pitfalls: string[]
}
interface Discovered {
  company: string
  role?: string
  time_left?: string
  subject?: string
}

/* ── helpers ─────────────────────────────────────────────────────────────── */

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, init)
  } catch {
    throw new Error(`Cannot reach the backend at ${API_BASE}. Is the FastAPI server running?`)
  }
  let body: any = null
  try {
    body = await res.json()
  } catch {
    /* non-JSON */
  }
  if (!res.ok) throw new Error(body?.detail || `Request failed (${res.status})`)
  return body as T
}
const postJSON = <T,>(path: string, data: unknown) =>
  api<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })

const SEED_PACKS: SavedPack[] = [
  {
    id: "pack-seed-google",
    company: "Google",
    role: "Software Engineer",
    time_left: "2 weeks",
    createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    progress: {
      q: [0, 1, 2],
      lc: ["lru-cache", "median-of-two-sorted-arrays"],
      tasks: ["task-0-0", "task-0-1", "task-1-0"],
    },
    data: {
      top_questions: [
        { question: "Design a distributed LRU cache with sub-millisecond read latency.", category: "System Design", difficulty: "Hard", hint: "Consider consistent hashing and redis sentinel." },
        { question: "How would you implement Spanner's TrueTime API without atomic clocks?", category: "Distributed Systems", difficulty: "Hard", hint: "Discuss bounded uncertainty windows." },
        { question: "Implement a thread-safe bounded blocking queue.", category: "DSA", difficulty: "Medium", hint: "Use mutex and two condition variables." },
        { question: "Describe a project where you balanced engineering velocity with zero outage tolerance.", category: "Cultural Fit", difficulty: "Medium", hint: "Structure with STAR format." },
        { question: "Explain Google Chubby lock service architecture.", category: "System Design", difficulty: "Hard", hint: "Paxos-based consensus." },
      ],
      leetcode_problems: [
        { title: "LRU Cache", slug: "lru-cache", difficulty: "Medium", topic: "Hash Table, Linked List", tags: ["Google Top 10"] },
        { title: "Median of Two Sorted Arrays", slug: "median-of-two-sorted-arrays", difficulty: "Hard", topic: "Binary Search", tags: ["Google Top 10"] },
        { title: "Word Ladder", slug: "word-ladder", difficulty: "Hard", topic: "BFS, Graph", tags: ["Google Top 10"] },
        { title: "Trapping Rain Water", slug: "trapping-rain-water", difficulty: "Hard", topic: "Two Pointers, Stack", tags: ["Google Top 10"] },
      ],
      dos: [
        "Ask clarifying questions about constraints before writing code.",
        "Talk through Big-O time and space tradeoffs explicitly.",
        "Write clean, modular code with descriptive variable names.",
      ],
      donts: [
        "Do not jump straight into code without agreeing on an algorithm.",
        "Do not ignore edge cases (empty inputs, integer overflow, network failures).",
      ],
      interview_process: [
        { round: "Round 1", focus: "Recruiter screen & resume calibration", tip: "Align projects with Google scale." },
        { round: "Round 2", focus: "Technical phone screen (DSA)", tip: "Aim for optimal solution within 35 minutes." },
        { round: "Round 3-5", focus: "Onsite: 2 Coding + 1 System Design + 1 Googliness", tip: "Demonstrate ownership and intellectual humility." },
      ],
      prep_strategy: {
        strategy: "Focus 60% on Distributed Systems and 40% on Graph/DP LeetCode patterns.",
        priority_areas: ["Consistent Hashing", "Concurrency", "Dynamic Programming", "Googliness STAR"],
        days_available: 11,
        daily_plan: [
          { day: "Day 1-3", focus: "System Design & Distributed Caching", tasks: ["Review Redis LRU spec", "Practice 2 High Scale System Design mocks"] },
          { day: "Day 4-7", focus: "Graph Algorithms & LeetCode Top 20", tasks: ["Solve Word Ladder & Alien Dictionary", "Time complexity analysis"] },
          { day: "Day 8-11", focus: "Concurrency & Googliness Leadership", tasks: ["Implement thread-safe queues", "Rehearse 5 STAR stories"] },
        ],
      },
      personalised: true,
    },
  },
  {
    id: "pack-seed-meta",
    company: "Meta",
    role: "Production Engineer",
    time_left: "3 weeks",
    createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
    progress: {
      q: [0, 1, 2, 3],
      lc: ["task-scheduler", "minimum-remove-to-make-valid-parentheses", "lowest-common-ancestor-of-a-binary-tree"],
      tasks: ["task-0-0", "task-0-1", "task-1-0", "task-1-1"],
    },
    data: {
      top_questions: [
        { question: "How does Linux handle memory overcommit and how does the OOM killer pick a victim?", category: "Domain", difficulty: "Hard", hint: "oom_badness calculation." },
        { question: "Troubleshoot a sudden 10x spike in TCP TIME_WAIT sockets on a web server cluster.", category: "System Design", difficulty: "Medium", hint: "Check connection reuse and keep-alive." },
        { question: "Implement a rate limiter using token bucket algorithm in Python or C++.", category: "DSA", difficulty: "Medium", hint: "Track tokens and last refill timestamp." },
        { question: "Describe an incident where your fix introduced a regression and how you recovered.", category: "Cultural Fit", difficulty: "Medium", hint: "Focus on post-mortem and blameless culture." },
      ],
      leetcode_problems: [
        { title: "Task Scheduler", slug: "task-scheduler", difficulty: "Medium", topic: "Greedy, Heap", tags: ["Meta Top 10"] },
        { title: "Minimum Remove to Make Valid Parentheses", slug: "minimum-remove-to-make-valid-parentheses", difficulty: "Medium", topic: "Stack, String", tags: ["Meta Top 10"] },
        { title: "Lowest Common Ancestor of a Binary Tree", slug: "lowest-common-ancestor-of-a-binary-tree", difficulty: "Medium", topic: "Tree, DFS", tags: ["Meta Top 10"] },
      ],
      dos: [
        "Focus on system observability, monitoring, and failover automation.",
        "Demonstrate deep Linux systems fundamentals.",
      ],
      donts: [
        "Don't neglect coding speed in Meta interviews.",
      ],
      prep_strategy: {
        strategy: "Comprehensive 3-week sprint focusing on Linux kernel, networking, and rapid coding.",
        priority_areas: ["Linux Internals", "TCP/IP Networking", "Automation & Python", "Meta Cultural Values"],
        days_available: 0,
        daily_plan: [
          { day: "Week 1", focus: "Linux Systems & Troubleshooting", tasks: ["Study memory management", "Practice strace/gdb debugging"] },
          { day: "Week 2", focus: "Networking & Distributed Systems", tasks: ["Review BGP, DNS, TCP socket lifecycle", "Design robust CDN architecture"] },
        ],
      },
      personalised: true,
    },
  },
  {
    id: "pack-seed-stripe",
    company: "Stripe",
    role: "Backend Infrastructure",
    time_left: "10 days",
    createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
    progress: {
      q: [0],
      lc: ["design-hit-counter"],
      tasks: ["task-0-0"],
    },
    data: {
      top_questions: [
        { question: "Design an idempotent payment charge API capable of exactly-once delivery.", category: "System Design", difficulty: "Hard", hint: "Idempotency keys + distributed locks." },
        { question: "How do you maintain high availability during schema migrations on a multi-terabyte SQL database?", category: "System Design", difficulty: "Hard", hint: "Online schema migrations / dual writes." },
      ],
      leetcode_problems: [
        { title: "Design Hit Counter", slug: "design-hit-counter", difficulty: "Medium", topic: "Queue, Array", tags: ["Stripe Top 10"] },
        { title: "Basic Calculator II", slug: "basic-calculator-ii", difficulty: "Medium", topic: "Stack, Math", tags: ["Stripe Top 10"] },
      ],
      dos: [
        "Write clean, production-ready, readable code.",
        "Treat financial accuracy and idempotency as first-class citizens.",
      ],
      donts: [
        "Avoid cryptic shortcuts or skipping unit tests.",
      ],
      prep_strategy: {
        strategy: "Heavy emphasis on clean code, unit testing, and idempotent distributed state machines.",
        priority_areas: ["Idempotency", "Database Consistency", "Clean Refactoring", "Stripe Operating Principles"],
        days_available: 5,
        daily_plan: [
          { day: "Day 1-4", focus: "API Idempotency & Financial Ledgers", tasks: ["Implement idempotency layer", "Study double-entry bookkeeping"] },
        ],
      },
      personalised: true,
    },
  },
]

function loadPacks(): SavedPack[] {
  try {
    const raw = localStorage.getItem(PACKS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch {}
  return SEED_PACKS
}

const packTotals = (p: SavedPack) => {
  const tasks = (p.data.prep_strategy.daily_plan ?? []).reduce((n, d) => n + d.tasks.length, 0)
  const total = p.data.top_questions.length + p.data.leetcode_problems.length + tasks
  const done = p.progress.q.length + p.progress.lc.length + p.progress.tasks.length
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0 }
}

const lcUrl = (p: LeetCodeProblem) =>
  p.url || `https://leetcode.com/problems/${(p.slug || p.title).toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-")}/`

const DIFF: Record<string, string> = {
  Easy: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Medium: "bg-amber-50 text-amber-700 border-amber-200",
  Hard: "bg-rose-50 text-rose-700 border-rose-200",
}
const CAT: Record<string, string> = {
  DSA: "bg-[#EAE9FD] text-[#2e2a72] border-[#2e2a72]/20",
  "System Design": "bg-sky-50 text-sky-700 border-sky-200",
  Behavioral: "bg-violet-50 text-violet-700 border-violet-200",
  "Cultural Fit": "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
  Domain: "bg-teal-50 text-teal-700 border-teal-200",
}
const TIME_PRESETS = ["2 days", "1 week", "2 weeks", "1 month"]

/* ── atoms ───────────────────────────────────────────────────────────────── */

const inputCls =
  "w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-900 font-semibold text-xs placeholder:text-neutral-400 placeholder:font-medium focus:outline-none focus:border-[#2e2a72] focus:ring-1 focus:ring-[#2e2a72] transition-all"

function Chip({ children, cls = "" }: { children: React.ReactNode; cls?: string }) {
  return (
    <span className={`inline-flex items-center text-[10px] font-extrabold px-2 py-0.5 rounded-md border whitespace-nowrap ${cls || "bg-neutral-50 text-neutral-600 border-neutral-200"}`}>
      {children}
    </span>
  )
}

function Spinner({ light = false, size = 13 }: { light?: boolean; size?: number }) {
  return (
    <span
      className={`inline-block rounded-full animate-spin border-2 ${light ? "border-white/40 border-t-white" : "border-[#2e2a72]/20 border-t-[#2e2a72]"}`}
      style={{ width: size, height: size }}
    />
  )
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`mt-0.5 w-[18px] h-[18px] rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${
        checked ? "bg-[#2e2a72] border-[#2e2a72] text-white" : "border-neutral-300 hover:border-[#2e2a72] bg-white"
      }`}
    >
      {checked && (
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )}
    </button>
  )
}

function Section({
  title,
  count,
  defaultOpen = true,
  right,
  children,
}: {
  title: string
  count?: string
  defaultOpen?: boolean
  right?: React.ReactNode
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
      <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 text-left min-w-0">
          <span className={`text-neutral-400 text-xs transition-transform ${open ? "rotate-90" : ""}`}>▶</span>
          <h4 className="text-xs font-black text-[#2e2a72] uppercase tracking-wider">{title}</h4>
          {count && <span className="text-[11px] font-bold text-neutral-400">{count}</span>}
        </button>
        {right}
      </div>
      {open && <div className="px-5 sm:px-6 pb-5">{children}</div>}
    </section>
  )
}

/* ── question row with lazy model answer ─────────────────────────────────── */

function QuestionRow({
  q,
  index,
  done,
  onToggle,
  company,
  role,
  resume,
}: {
  q: Question
  index: number
  done: boolean
  onToggle: () => void
  company: string
  role: string
  resume: OutreachResume | null
}) {
  const [showHint, setShowHint] = useState(false)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const loadAnswer = async () => {
    setOpen((o) => !o)
    if (answer || loading) return
    setLoading(true)
    setErr(null)
    try {
      setAnswer(
        await postJSON<Answer>("/api/prep/answer", {
          question: q.question,
          category: q.category,
          company,
          role,
          session_id: resume?.sessionId,
          profile: resume?.profile,
        })
      )
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  const isCode = q.category === "DSA"

  return (
    <div className={`p-3.5 rounded-xl border transition-colors ${done ? "bg-[#fbfbfe] border-neutral-200/60" : "bg-white border-neutral-200/80"}`}>
      <div className="flex items-start gap-3">
        <Check checked={done} onChange={onToggle} label={`Mark question ${index + 1} practiced`} />
        <div className="flex-1 min-w-0">
          <p className={`text-[13px] font-bold leading-snug ${done ? "text-neutral-400 line-through decoration-neutral-300" : "text-neutral-900"}`}>
            <span className="text-neutral-400 mr-1">{index + 1}.</span>
            {q.question}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            <Chip cls={CAT[q.category]}>{q.category}</Chip>
            <Chip cls={DIFF[q.difficulty]}>{q.difficulty}</Chip>
            {q.hint && (
              <button type="button" onClick={() => setShowHint((s) => !s)} className="text-[11px] font-bold text-neutral-500 hover:text-[#2e2a72] px-1">
                {showHint ? "Hide" : "What they're testing"}
              </button>
            )}
            <button
              type="button"
              onClick={loadAnswer}
              className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#EAE9FD]/70 text-[#2e2a72] hover:bg-[#EAE9FD] flex items-center gap-1"
            >
              {loading && <Spinner size={9} />}
              {open ? "Hide answer" : "Model answer"}
            </button>
          </div>
          {showHint && q.hint && <p className="mt-2 text-[11.5px] text-neutral-600 leading-relaxed">💡 {q.hint}</p>}

          {open && (
            <div className="mt-3 p-3.5 rounded-xl bg-[#fbfbfe] border border-neutral-200/60 space-y-2.5">
              {loading && <p className="text-[11px] font-semibold text-neutral-500">Writing a {company}-calibrated answer…</p>}
              {err && <p className="text-[11px] font-semibold text-rose-600">{err}</p>}
              {answer && (
                <>
                  {answer.approach && (
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#2e2a72] mb-0.5">Approach</div>
                      <p className="text-xs text-neutral-700 leading-relaxed">{answer.approach}</p>
                    </div>
                  )}
                  {answer.key_points.length > 0 && (
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#2e2a72] mb-0.5">Key points</div>
                      <ul className="text-xs text-neutral-700 space-y-0.5 list-disc pl-4">
                        {answer.key_points.map((k, i) => (
                          <li key={i}>{k}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {answer.sample_answer && (
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#2e2a72] mb-0.5">
                        {isCode ? "Solution" : "Sample answer"}
                      </div>
                      {isCode ? (
                        <pre className="text-[11px] leading-relaxed bg-[#0b0b0c] text-neutral-100 rounded-lg p-3 overflow-x-auto whitespace-pre">
                          {answer.sample_answer}
                        </pre>
                      ) : (
                        <p className="text-xs text-neutral-700 leading-relaxed whitespace-pre-line">{answer.sample_answer}</p>
                      )}
                    </div>
                  )}
                  {answer.complexity && (
                    <p className="text-[11px] font-bold text-neutral-600">⏱ {answer.complexity}</p>
                  )}
                  {answer.pitfalls.length > 0 && (
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-rose-600 mb-0.5">Pitfalls</div>
                      <ul className="text-xs text-neutral-700 space-y-0.5 list-disc pl-4">
                        {answer.pitfalls.map((k, i) => (
                          <li key={i}>{k}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ── main ────────────────────────────────────────────────────────────────── */

export interface CompanyPrepEngineProps {
  resume?: OutreachResume | null
  onResume?: (r: OutreachResume) => void
  /** Hand off to the Cold Outreaching tab with this company/role */
  onDraftEmail?: (company: string, role: string) => void
  /** Notified whenever the active pack (or its progress) changes — drives the Preparation Timeline */
  onActivePackChange?: (pack: SavedPack | null) => void
  /** Lets the parent tick plan tasks (e.g. from the timeline) so progress stays in one place */
  controlRef?: React.MutableRefObject<{ toggleTask: (key: string) => void } | null>
  /** Preparation timeline slot rendered directly above the active prep pack */
  timelineSlot?: React.ReactNode
}

export default function CompanyPrepEngine({
  resume = null,
  onResume,
  onDraftEmail,
  onActivePackChange,
  controlRef,
  timelineSlot,
}: CompanyPrepEngineProps) {
  const [mode, setMode] = useState<"quick" | "paste" | "gmail">("quick")
  const [company, setCompany] = useState("")
  const [role, setRole] = useState("Software Engineer")
  const [timeLeft, setTimeLeft] = useState("2 weeks")
  const [pasted, setPasted] = useState("")
  const [personalise, setPersonalise] = useState(true)

  const [loading, setLoading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Saved in this browser and synced to Supabase (backend /api/history/roadmaps)
  const [packs, setPacks, packsSynced] = useSyncedHistory<SavedPack>("roadmaps", PACKS_KEY, {
    seed: SEED_PACKS,
    sortKey: (p) => Date.parse(p.createdAt) || 0,
  })
  const [activeId, setActiveId] = useState<string | null>(() => loadPacks()[0]?.id ?? null)
  const [catFilter, setCatFilter] = useState("All")
  const [gmailConnected, setGmailConnected] = useState<boolean | null>(null)
  const [discovered, setDiscovered] = useState<Discovered[] | null>(null)
  const [scanMsg, setScanMsg] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const packRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api<{ gmail_connected: boolean }>("/api/prep/status")
      .then((s) => setGmailConnected(s.gmail_connected))
      .catch(() => setGmailConnected(false))
  }, [])

  const active = packs.find((p) => p.id === activeId) ?? null
  const usePersonal = personalise && !!resume

  /* ── pack lifecycle ── */
  const addPacks = (items: { company: string; role: string; time_left: string; data: PackData }[]) => {
    const now = new Date().toISOString()
    const fresh: SavedPack[] = items.map((it) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: now,
      progress: { q: [], lc: [], tasks: [] },
      ...it,
    }))
    setPacks((prev) => {
      // replace an existing pack for the same company+role (keeps the list tidy)
      const keys = new Set(fresh.map((f) => `${f.company}|${f.role}`.toLowerCase()))
      return [...fresh, ...prev.filter((p) => !keys.has(`${p.company}|${p.role}`.toLowerCase()))].slice(0, MAX_PACKS)
    })
    setActiveId(fresh[0]?.id ?? null)
    setCatFilter("All")
    requestAnimationFrame(() => packRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }))
  }

  const personalBody = () => (usePersonal ? { session_id: resume!.sessionId, profile: resume!.profile } : {})

  const buildQuick = async (c = company, r = role, t = timeLeft, refresh = false) => {
    if (!c.trim()) return setError("Enter a company to prepare for.")
    setLoading(`Building your ${c} pack…`)
    setError(null)
    try {
      let res: any
      try {
        res = await postJSON<{ company: string; role: string; time_left: string } & PackData>("/api/prep/pack", {
          company: c.trim(),
          role: r.trim() || "Software Engineer",
          time_left: t.trim() || "2 weeks",
          refresh,
          ...personalBody(),
        })
      } catch (err: any) {
        if (err?.message?.includes("404") || err?.message?.includes("Not Found")) {
          const manualRes = await postJSON<any>("/api/analyze", {
            input_text: `${c.trim()} ${r.trim() || "Software Engineer"} ${t.trim() || "2 weeks"}`,
            ...personalBody(),
          })
          if (manualRes.mode === "email" && manualRes.companies?.[0]?.data) {
            res = { company: manualRes.companies[0].company, role: manualRes.companies[0].role, time_left: manualRes.companies[0].time_left, ...manualRes.companies[0].data }
          } else {
            res = manualRes
          }
        } else {
          throw err
        }
      }
      const { company: rc, role: rr, time_left: rt, mode: _m, ...data } = res
      addPacks([{ company: rc || c, role: rr || r, time_left: rt || t, data: data as PackData }])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(null)
    }
  }

  const buildFromText = async () => {
    if (!pasted.trim()) return setError("Paste a recruiter email or type something like “Amazon SDE-1 5 days”.")
    setLoading("Reading your text and building packs…")
    setError(null)
    try {
      const res = await postJSON<any>("/api/analyze", { input_text: pasted, ...personalBody() })
      if (res.mode === "email") {
        const ok = (res.companies ?? []).filter((c: any) => c.data)
        if (!ok.length) throw new Error("Couldn't find a company interview in that email. Try the quick form instead.")
        addPacks(ok.map((c: any) => ({ company: c.company, role: c.role, time_left: c.time_left, data: c.data })))
      } else {
        const { company: rc, role: rr, time_left: rt, mode: _m, ...data } = res
        addPacks([{ company: rc, role: rr, time_left: rt, data }])
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(null)
    }
  }

  const scanGmail = async () => {
    setLoading("Scanning your inbox for interview invites…")
    setError(null)
    setDiscovered(null)
    try {
      const res = await postJSON<{ companies: Discovered[]; message?: string }>("/api/gmail-scan", {})
      setDiscovered(res.companies ?? [])
      setScanMsg(res.message ?? null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(null)
    }
  }

  const uploadResume = async (file?: File) => {
    if (!file) return
    setUploading(true)
    setError(null)
    try {
      const form = new FormData()
      form.append("resume", file)
      const up = await api<{ sessionId: string }>("/auto-apply/upload", { method: "POST", body: form })
      const parsed = await postJSON<{ profile: Profile }>("/auto-apply/parse", { sessionId: up.sessionId })
      onResume?.({ sessionId: up.sessionId, fileName: file.name, profile: parsed.profile })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  const toggle = (kind: keyof Progress, key: number | string) => {
    if (!active) return
    // Plan tasks are also tracked in Supabase (roadmap_milestones → roadmaps.progress_pct via trigger).
    const roadmapId = (active.data as PackData & { roadmap_id?: string | null }).roadmap_id
    if (kind === "tasks" && roadmapId && typeof key === "string" && key.includes(":")) {
      const [di, ti] = key.split(":").map(Number)
      const completed = !(active.progress.tasks as string[]).includes(key)
      fetch(`${API_BASE}/api/roadmaps/${roadmapId}/tasks`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day_index: di, task_index: ti, completed }),
      }).catch(() => {
        /* offline / DB unavailable — local progress still saved */
      })
    }
    setPacks((ps) =>
      ps.map((p) => {
        if (p.id !== active.id) return p
        const list = p.progress[kind] as (number | string)[]
        const next = list.includes(key) ? list.filter((x) => x !== key) : [...list, key]
        return { ...p, progress: { ...p.progress, [kind]: next } }
      })
    )
  }

  useEffect(() => {
    onActivePackChange?.(active)
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  if (controlRef) controlRef.current = { toggleTask: (key: string) => toggle("tasks", key) }

  const removePack = (id: string) => {
    setPacks((ps) => ps.filter((p) => p.id !== id))
    if (activeId === id) setActiveId(packs.find((p) => p.id !== id)?.id ?? null)
  }

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(active?.data.top_questions.map((q) => q.category) ?? []))],
    [active]
  )

  const totals = active ? packTotals(active) : null

  // ── Preparation History State & Handlers ──
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [historyTab, setHistoryTab] = useState<"all" | "in_progress" | "completed">("all")
  const [historySearch, setHistorySearch] = useState("")

  const inProgressPacks = useMemo(() => packs.filter((p) => packTotals(p).pct < 100), [packs])
  const completedPacks = useMemo(() => packs.filter((p) => packTotals(p).pct === 100), [packs])

  const filteredHistoryPacks = useMemo(() => {
    return packs.filter((p) => {
      const t = packTotals(p)
      if (historyTab === "in_progress" && t.pct === 100) return false
      if (historyTab === "completed" && t.pct < 100) return false
      if (historySearch.trim()) {
        const q = historySearch.toLowerCase()
        return p.company.toLowerCase().includes(q) || p.role.toLowerCase().includes(q)
      }
      return true
    })
  }, [packs, historyTab, historySearch])

  const togglePackCompletion = (p: SavedPack, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    const t = packTotals(p)
    if (t.pct === 100) {
      setPacks((ps) =>
        ps.map((item) => (item.id === p.id ? { ...item, progress: { q: [], lc: [], tasks: [] } } : item))
      )
    } else {
      const allQ = p.data.top_questions.map((_, i) => i)
      const allLc = p.data.leetcode_problems.map((lc) => lc.slug || lc.title)
      const allTasks = (p.data.prep_strategy.daily_plan ?? []).flatMap((d, di) =>
        d.tasks.map((_, ti) => `${di}:${ti}`)
      )
      setPacks((ps) =>
        ps.map((item) => (item.id === p.id ? { ...item, progress: { q: allQ, lc: allLc, tasks: allTasks } } : item))
      )
    }
  }

  /* ── render ── */
  return (
    <div className="space-y-6">
      {/* ── PREPARATION HISTORY MODAL ── */}
      {showHistoryModal && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-xs animate-fadeIn">
          <div className="max-w-3xl w-full max-h-[88vh] bg-white rounded-3xl border border-neutral-200 shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-5 border-b border-neutral-100 flex items-center justify-between gap-3 bg-neutral-50/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#EAE9FD] text-[#2e2a72] flex items-center justify-center shrink-0">
                  <History size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-neutral-900 tracking-tight">
                      Preparation Roadmaps History
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#EAE9FD] text-[#2e2a72]">
                      {packs.length} roadmaps
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500 font-medium">
                    Review past prep packs, track daily task completion, and resume studying.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-2 rounded-xl text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer"
                aria-label="Close prep history"
              >
                <X size={18} />
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="px-6 py-3.5 border-b border-neutral-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white">
              {/* Filter Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                {(["all", "in_progress", "completed"] as const).map((tab) => {
                  const isActive = historyTab === tab
                  const count =
                    tab === "all"
                      ? packs.length
                      : tab === "in_progress"
                      ? inProgressPacks.length
                      : completedPacks.length
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setHistoryTab(tab)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                        isActive
                          ? "bg-[#2e2a72] text-white shadow-xs"
                          : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200/70"
                      }`}
                    >
                      {tab === "all" ? "All Roadmaps" : tab === "in_progress" ? "In Progress" : "Completed"} ({count})
                    </button>
                  )
                })}
              </div>

              {/* Search Box */}
              <div className="relative min-w-[200px]">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search by company or role..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-medium text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-[#2e2a72]"
                />
              </div>
            </div>

            {/* History Cards List */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {filteredHistoryPacks.length === 0 ? (
                <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-neutral-200">
                  <BookOpen size={28} className="mx-auto text-neutral-300 mb-2" />
                  <p className="text-sm font-bold text-neutral-800">No prep roadmaps found</p>
                  <p className="text-xs text-neutral-400 mt-1">Generate a prep pack to track your interview study milestones.</p>
                </div>
              ) : (
                filteredHistoryPacks.map((p) => {
                  const t = packTotals(p)
                  const isDone = t.pct === 100
                  const isActive = p.id === activeId

                  return (
                    <div
                      key={p.id}
                      className={`p-4 sm:p-5 rounded-2xl border transition-all space-y-3 ${
                        isActive
                          ? "border-[#2e2a72] bg-white shadow-sm ring-1 ring-[#2e2a72]/20"
                          : "border-neutral-200/90 bg-white hover:border-[#2e2a72]/40"
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="font-extrabold text-sm sm:text-base text-neutral-900">
                              {p.company}
                            </span>
                            <span className="text-xs font-semibold text-neutral-500">· {p.role}</span>
                            <span
                              className={`text-[10.5px] font-extrabold px-2 py-0.5 rounded-md border ${
                                isDone
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-[#EAE9FD] text-[#2e2a72] border-[#2e2a72]/20"
                              }`}
                            >
                              {isDone ? "✓ Completed" : `⏳ In Progress (${t.pct}%)`}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-400 font-medium">
                            Timeline: {p.time_left} · Created{" "}
                            {new Date(p.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
                          </p>
                        </div>

                        {/* Progress Badge */}
                        <div className="text-right shrink-0">
                          <div className="text-xl sm:text-2xl font-black text-[#2e2a72] leading-none">
                            {t.pct}%
                          </div>
                          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                            Mastery
                          </span>
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="w-full bg-neutral-100 h-2 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            isDone ? "bg-emerald-500" : "bg-[#2e2a72]"
                          }`}
                          style={{ width: `${t.pct}%` }}
                        />
                      </div>

                      {/* Metrics Pill Row */}
                      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-neutral-100 text-center">
                        <div className="p-2 rounded-xl bg-neutral-50/70 border border-neutral-100">
                          <div className="text-[10px] font-bold text-neutral-400 uppercase">Questions</div>
                          <div className="text-xs font-black text-neutral-800">
                            {p.progress.q.length}/{p.data.top_questions.length}
                          </div>
                        </div>
                        <div className="p-2 rounded-xl bg-neutral-50/70 border border-neutral-100">
                          <div className="text-[10px] font-bold text-neutral-400 uppercase">LeetCode</div>
                          <div className="text-xs font-black text-neutral-800">
                            {p.progress.lc.length}/{p.data.leetcode_problems.length}
                          </div>
                        </div>
                        <div className="p-2 rounded-xl bg-neutral-50/70 border border-neutral-100">
                          <div className="text-[10px] font-bold text-neutral-400 uppercase">Plan Tasks</div>
                          <div className="text-xs font-black text-neutral-800">
                            {p.progress.tasks.length}/
                            {(p.data.prep_strategy.daily_plan ?? []).reduce((n, d) => n + d.tasks.length, 0)}
                          </div>
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100">
                        <span className="text-[11px] text-neutral-400 font-medium truncate max-w-[300px]">
                          {p.data.prep_strategy.strategy ? p.data.prep_strategy.strategy.slice(0, 50) + "..." : ""}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              removePack(p.id)
                            }}
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete roadmap"
                          >
                            <Trash2 size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => togglePackCompletion(p, e)}
                            className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-neutral-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 size={12} className={isDone ? "text-emerald-600" : "text-neutral-400"} />
                            <span>{isDone ? "Re-open" : "Mark Complete"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveId(p.id)
                              setShowHistoryModal(false)
                              packRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-[#2e2a72] hover:bg-[#232057] text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <BookOpen size={12} />
                            <span>Open Roadmap</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── TOP PREPARATION HEADER WITH HISTORY BUTTON ── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-black text-neutral-900 tracking-tight">
              Company Intel & Smart Prep Engine
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EAE9FD] text-[#2e2a72]">
              Study Roadmaps
            </span>
          </div>
          <p className="text-xs text-neutral-500 font-medium">
            Company-specific question banks, LeetCode verification, culture rubrics, and milestone completion tracking.
          </p>
        </div>
      </div>
      {/* ── Builder ── */}
      <div className="rounded-3xl bg-white border border-neutral-200/80 shadow-2xs p-6 sm:p-8" id="prep-builder">
        <div className="flex flex-col lg:flex-row gap-8">
          <div className="lg:w-[34%] space-y-3">
            <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wider bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20">
              Company Intel
            </span>
            <h3 className="font-extrabold text-xl text-neutral-900 tracking-tight">Build a prep pack for any interview.</h3>
            <p className="text-xs sm:text-sm text-neutral-500 leading-relaxed">
              Likely questions with model answers, real LeetCode problems the company asks, its interview rounds and
              culture, and a day-by-day plan sized to the time you have.
            </p>

            <div className="p-3 rounded-xl bg-[#fbfbfe] border border-neutral-200/70 space-y-2">
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.docx,.txt"
                className="hidden"
                onChange={(e) => {
                  uploadResume(e.target.files?.[0])
                  e.target.value = ""
                }}
              />
              {resume ? (
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <Check checked={personalise} onChange={() => setPersonalise((p) => !p)} label="Personalise with resume" />
                  <span className="text-xs">
                    <span className="font-extrabold text-neutral-800">Personalise with my resume</span>
                    <span className="block text-[10.5px] text-neutral-500 font-semibold truncate">{resume.fileName}</span>
                  </span>
                </label>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-neutral-500 font-semibold">Add your resume for a personalised “Your Edge” section.</span>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading}
                    className="text-[10.5px] font-extrabold px-2.5 py-1 rounded-lg bg-white border border-[#2e2a72]/30 text-[#2e2a72] shrink-0"
                  >
                    {uploading ? <Spinner size={10} /> : "Upload"}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex-1 space-y-4">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-neutral-100">
              {(
                [
                  ["quick", "Quick form"],
                  ["paste", "Paste text / email"],
                  ["gmail", "Scan Gmail"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setMode(k)
                    setError(null)
                  }}
                  className={`py-2 rounded-lg text-[11.5px] font-bold transition-all ${
                    mode === k ? "bg-white text-[#2e2a72] shadow-2xs" : "text-neutral-500 hover:text-neutral-800"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === "quick" && (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  buildQuick()
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-[10px] font-extrabold text-[#2e2a72] uppercase tracking-wider">Company *</span>
                    <input className={inputCls} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Google" />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-[10px] font-extrabold text-[#2e2a72] uppercase tracking-wider">Role</span>
                    <input className={inputCls} value={role} onChange={(e) => setRole(e.target.value)} placeholder="Software Engineer" />
                  </label>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] font-extrabold text-[#2e2a72] uppercase tracking-wider">Time until interview</span>
                  <div className="flex flex-wrap gap-1.5 items-center">
                    {TIME_PRESETS.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTimeLeft(t)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                          timeLeft === t
                            ? "bg-[#2e2a72] text-white border-[#2e2a72]"
                            : "bg-white text-neutral-600 border-neutral-200 hover:border-[#2e2a72]/40"
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                    <input
                      className={`${inputCls} !w-32 !py-1.5`}
                      value={TIME_PRESETS.includes(timeLeft) ? "" : timeLeft}
                      onChange={(e) => setTimeLeft(e.target.value || "2 weeks")}
                      placeholder="or e.g. 10 days"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={!!loading || !company.trim()}
                  className="w-full py-3 rounded-xl bg-[#2e2a72] text-white text-sm font-bold shadow-md hover:bg-[#232057] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading && <Spinner light />}
                  {loading ?? "Generate Prep Pack"}
                </button>
              </form>
            )}

            {mode === "paste" && (
              <div className="space-y-3">
                <textarea
                  className={`${inputCls} resize-y min-h-[150px] font-medium leading-relaxed`}
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder={"“Amazon SDE-1 in 5 days”\n\n— or paste a full recruiter / interview invitation email. Every company mentioned gets its own pack."}
                />
                <button
                  type="button"
                  onClick={buildFromText}
                  disabled={!!loading || !pasted.trim()}
                  className="w-full py-3 rounded-xl bg-[#2e2a72] text-white text-sm font-bold shadow-md hover:bg-[#232057] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading && <Spinner light />}
                  {loading ?? "Analyze & Build"}
                </button>
              </div>
            )}

            {mode === "gmail" && (
              <div className="space-y-3">
                {gmailConnected === false ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold leading-relaxed">
                    Gmail isn't connected yet. Use <span className="font-bold">Sign in with Google</span> (landing page or the
                    profile menu) to enable inbox scanning — or use{" "}
                    <button type="button" className="underline" onClick={() => setMode("paste")}>
                      Paste text / email
                    </button>{" "}
                    meanwhile.
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={scanGmail}
                    disabled={!!loading || gmailConnected === null}
                    className="w-full py-3 rounded-xl bg-[#2e2a72] text-white text-sm font-bold shadow-md hover:bg-[#232057] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {loading && <Spinner light />}
                    {loading ?? "Scan inbox (last 60 days)"}
                  </button>
                )}
                {discovered && (
                  <div className="space-y-2">
                    {scanMsg && <p className="text-[11px] text-neutral-500 font-semibold">{scanMsg}</p>}
                    {discovered.map((d, i) => (
                      <div key={i} className="p-3 rounded-xl border border-neutral-200/80 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-neutral-900">{d.company}</div>
                          <div className="text-[11px] text-neutral-500 truncate">
                            {d.role || "Role not specified"} · {d.time_left || "time not specified"}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!!loading}
                          onClick={() =>
                            buildQuick(d.company, d.role || "Software Engineer", d.time_left && !/not/i.test(d.time_left) ? d.time_left : "2 weeks")
                          }
                          className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-[#EAE9FD] text-[#2e2a72] hover:bg-[#dfdcfc] shrink-0"
                        >
                          Generate pack
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {error && (
              <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">{error}</p>
            )}
          </div>
        </div>
      </div>

      {/* ── My Prep Packs (Roadmaps with Completion Tracking) ── */}
      {packs.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-lg text-neutral-900 tracking-tight">My Preps & Roadmaps</h3>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-extrabold bg-[#EAE9FD] text-[#2e2a72]">
                  {completedPacks.length}/{packs.length} completed
                </span>
              </div>
              <p className="text-xs text-neutral-500 font-medium">
                Mastery = questions practiced + problems solved + plan tasks done. {packsSynced ? "Synced to your account." : "Saved in this browser."}
              </p>
            </div>

            {/* Status Tabs & History Trigger */}
            <div className="flex items-center gap-1.5 self-start sm:self-auto flex-wrap">
              {(["all", "in_progress", "completed"] as const).map((tab) => {
                const isActive = historyTab === tab
                const count =
                  tab === "all"
                    ? packs.length
                    : tab === "in_progress"
                    ? inProgressPacks.length
                    : completedPacks.length
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setHistoryTab(tab)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      isActive
                        ? "bg-[#2e2a72] text-white shadow-xs"
                        : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200/70"
                    }`}
                  >
                    {tab === "all" ? "All Roadmaps" : tab === "in_progress" ? "In Progress" : "Completed"} ({count})
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => setShowHistoryModal(true)}
                className="ml-1 text-xs font-bold text-[#2e2a72] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>View Full History</span>
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
            {filteredHistoryPacks.map((p) => {
              const t = packTotals(p)
              const isActive = p.id === activeId
              const isDone = t.pct === 100
              return (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setActiveId(p.id)
                    setCatFilter("All")
                  }}
                  onKeyDown={(e) => e.key === "Enter" && setActiveId(p.id)}
                  className={`min-w-[240px] max-w-[280px] p-4 rounded-2xl border cursor-pointer transition-all text-left relative group ${
                    isActive
                      ? "bg-white border-[#2e2a72] shadow-md ring-1 ring-[#2e2a72]/20"
                      : "bg-white border-neutral-200/80 hover:border-[#2e2a72]/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-extrabold text-sm text-neutral-900 truncate">{p.company}</span>
                    <span
                      className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                        isDone
                          ? "text-emerald-700 bg-emerald-50 border border-emerald-200"
                          : "text-[#2e2a72] bg-[#EAE9FD]"
                      }`}
                    >
                      {isDone ? "✓ Complete" : `${t.pct}%`}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-500 font-medium truncate">{p.role} · {p.time_left}</p>

                  {/* Progress Bar */}
                  <div className="w-full bg-neutral-100 h-1.5 rounded-full overflow-hidden mt-2.5">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isDone ? "bg-emerald-500" : "bg-[#2e2a72]"
                      }`}
                      style={{ width: `${t.pct}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between mt-2 pt-1 border-t border-neutral-100 text-[10px]">
                    <span className="text-neutral-400 font-semibold">{t.done}/{t.total} items</span>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={(e) => togglePackCompletion(p, e)}
                        className="p-1 rounded text-neutral-400 hover:text-emerald-600 hover:bg-emerald-50"
                        title={isDone ? "Re-open roadmap" : "Mark as completed"}
                      >
                        <CheckCircle2 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          removePack(p.id)
                        }}
                        className="p-1 rounded text-neutral-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Delete roadmap"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Preparation Timeline (rendered above Active Pack) ── */}
      {timelineSlot}

      {/* ── Active pack ── */}
      <div ref={packRef} className="scroll-mt-6">
        {!active ? (
          !loading && (
            <div className="p-10 rounded-2xl bg-white border border-dashed border-neutral-300 text-center">
              <p className="text-sm font-extrabold text-neutral-800">No prep pack yet</p>
              <p className="text-xs text-neutral-400 font-medium mt-1">Generate one above — try “Google · Software Engineer · 2 weeks”.</p>
            </div>
          )
        ) : (
          <div className="space-y-4">
            {/* pack header */}
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    {active.data.personalised && <Chip cls="bg-[#EAE9FD] text-[#2e2a72] border-[#2e2a72]/20">Personalised</Chip>}
                    {active.data.prep_strategy.days_available != null && (
                      <Chip>{active.data.prep_strategy.days_available} day{active.data.prep_strategy.days_available === 1 ? "" : "s"} to go</Chip>
                    )}
                    <span className="text-[10.5px] text-neutral-400 font-semibold">
                      {active.data.cached ? "from cache" : active.data.generated_in_s != null ? `generated in ${active.data.generated_in_s}s` : ""} ·{" "}
                      {new Date(active.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
                    </span>
                  </div>
                  <h3 className="text-xl font-extrabold text-neutral-900 tracking-tight truncate">
                    {active.company} <span className="text-neutral-400 font-semibold">· {active.role}</span>
                  </h3>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={(e) => togglePackCompletion(active, e)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      totals && totals.pct === 100
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                        : "bg-[#2e2a72] text-white hover:bg-[#232057] shadow-2xs"
                    }`}
                  >
                    <CheckCircle2 size={13} className={totals && totals.pct === 100 ? "text-emerald-600" : "text-white"} />
                    <span>{totals && totals.pct === 100 ? "Completed ✓ (Re-open)" : "Mark Roadmap Complete"}</span>
                  </button>
                  {onDraftEmail && (
                    <button
                      type="button"
                      onClick={() => onDraftEmail(active.company, active.role)}
                      className="px-3.5 py-2 rounded-xl bg-[#EAE9FD] text-[#2e2a72] text-xs font-bold hover:bg-[#dfdcfc]"
                    >
                      Draft cold email
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!!loading}
                    onClick={() => buildQuick(active.company, active.role, active.time_left, true)}
                    className="px-3.5 py-2 rounded-xl border border-neutral-200 text-neutral-700 text-xs font-bold hover:text-[#2e2a72] hover:bg-[#EAE9FD]/40 flex items-center gap-1.5"
                  >
                    {loading && <Spinner size={10} />}
                    Regenerate
                  </button>
                  <button
                    type="button"
                    onClick={() => removePack(active.id)}
                    className="px-2.5 py-2 rounded-xl text-neutral-400 hover:text-rose-600 text-xs font-bold"
                    aria-label="Delete pack"
                  >
                    ✕
                  </button>
                </div>
              </div>
              {totals && (
                <div className="mt-4">
                  <div className="flex justify-between text-[11px] font-bold text-neutral-500 mb-1">
                    <span>Mastery</span>
                    <span className="text-[#2e2a72]">{totals.pct}% · {totals.done}/{totals.total}</span>
                  </div>
                  <div className="w-full bg-neutral-100 h-2 rounded-full overflow-hidden">
                    <div className="bg-[#2e2a72] h-full rounded-full transition-all duration-500" style={{ width: `${totals.pct}%` }} />
                  </div>
                </div>
              )}
              {!!active.data.warnings?.length && (
                <p className="mt-3 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                  Some sections came back incomplete ({active.data.warnings.join(", ")}) — hit Regenerate to retry.
                </p>
              )}
            </div>

            {/* your edge */}
            {active.data.your_edge && (
              <Section title="Your Edge" count="from your resume">
                {active.data.your_edge.fit_summary && (
                  <p className="text-xs text-neutral-700 leading-relaxed mb-4">{active.data.your_edge.fit_summary}</p>
                )}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(
                    [
                      ["Strengths", active.data.your_edge.strengths],
                      ["Gaps to close", active.data.your_edge.gaps],
                      ["Talking points", active.data.your_edge.talking_points],
                    ] as [string, string[]][]
                  ).map(([label, items]) => (
                    <div key={label} className="vanta-contrast-box rounded-2xl border-2 border-[#2E2A72] overflow-hidden bg-white dark:bg-[#0d0c10] shadow-xs">
                      <div className="vanta-contrast-header bg-[#2E2A72] text-white px-4 py-2.5">
                        <div className="text-xs font-black uppercase tracking-wider text-white">{label}</div>
                      </div>
                      <div className="p-4 sm:p-5">
                        <ul className="space-y-2 text-xs text-neutral-900 dark:text-white font-medium">
                          {items.map((s, i) => (
                            <li key={i} className="flex items-start gap-2 leading-relaxed">
                              <span className="vanta-contrast-bullet text-[#2E2A72] font-black text-sm leading-none shrink-0">•</span>
                              <span className="vanta-box-text">{s}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ))}
                </div>
              </Section>
            )}

            {/* interview process */}
            {!!active.data.interview_process?.length && (
              <Section title="Interview Process" count={`${active.data.interview_process.length} rounds`}>
                <ol className="relative border-l-2 border-[#EAE9FD] ml-2 space-y-4">
                  {active.data.interview_process.map((r, i) => (
                    <li key={i} className="pl-5 relative">
                      <span className="absolute -left-[9px] top-0.5 w-4 h-4 rounded-full bg-[#2e2a72] text-white text-[9px] font-black flex items-center justify-center">
                        {i + 1}
                      </span>
                      <div className="text-xs font-extrabold text-neutral-900">{r.round}</div>
                      {r.focus && <p className="text-[11.5px] text-neutral-600 leading-relaxed">{r.focus}</p>}
                      {r.tip && <p className="text-[11px] text-[#2e2a72] font-semibold mt-0.5">Tip: {r.tip}</p>}
                    </li>
                  ))}
                </ol>
              </Section>
            )}

            {/* questions */}
            <Section
              title="Top Interview Questions"
              count={`${active.progress.q.length}/${active.data.top_questions.length} practiced`}
              right={
                categories.length > 2 && (
                  <div className="hidden sm:flex gap-1 flex-wrap justify-end">
                    {categories.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCatFilter(c)}
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                          catFilter === c ? "bg-[#2e2a72] text-white" : "text-neutral-500 hover:bg-neutral-100"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                )
              }
            >
              <div className="space-y-2.5">
                {active.data.top_questions.map((q, i) =>
                  catFilter === "All" || q.category === catFilter ? (
                    <QuestionRow
                      key={`${active.id}-${i}`}
                      q={q}
                      index={i}
                      done={active.progress.q.includes(i)}
                      onToggle={() => toggle("q", i)}
                      company={active.company}
                      role={active.role}
                      resume={usePersonal ? resume : null}
                    />
                  ) : null
                )}
              </div>
            </Section>

            {/* leetcode */}
            <Section title="LeetCode Problems" count={`${active.progress.lc.length}/${active.data.leetcode_problems.length} solved`}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {active.data.leetcode_problems.map((p) => {
                  const key = p.slug || p.title
                  const done = active.progress.lc.includes(key)
                  return (
                    <div key={key} className={`p-3.5 rounded-xl border flex items-start gap-3 ${done ? "bg-[#fbfbfe] border-neutral-200/60" : "bg-white border-neutral-200/80"}`}>
                      <Check checked={done} onChange={() => toggle("lc", key)} label={`Mark ${p.title} solved`} />
                      <div className="flex-1 min-w-0">
                        <a
                          href={lcUrl(p)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`text-[13px] font-bold hover:text-[#2e2a72] hover:underline ${done ? "text-neutral-400 line-through" : "text-neutral-900"}`}
                        >
                          {p.title} ↗
                        </a>
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          <Chip cls={DIFF[p.difficulty]}>{p.difficulty}</Chip>
                          {(p.tags?.length ? p.tags.slice(0, 2) : p.topic ? [p.topic] : []).map((t) => (
                            <Chip key={t}>{t}</Chip>
                          ))}
                          {p.premium && <Chip cls="bg-amber-50 text-amber-700 border-amber-200">Premium</Chip>}
                        </div>
                        {p.why && <p className="text-[11px] text-neutral-500 leading-relaxed mt-1.5">{p.why}</p>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </Section>

            {/* dos & donts */}
            <Section title="DOs & DON'Ts" count={`for ${active.company}`}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(
                  [
                    ["DO", active.data.dos, "✓"],
                    ["DON'T", active.data.donts, "✕"],
                  ] as [string, string[], string][]
                ).map(([label, items, icon]) => (
                  <div key={label} className="vanta-contrast-box rounded-2xl border-2 border-[#2E2A72] overflow-hidden bg-white dark:bg-[#0d0c10] shadow-xs">
                    <div className="vanta-contrast-header bg-[#2E2A72] text-white px-4 py-2.5">
                      <div className="text-xs font-black uppercase tracking-wider text-white">{label}</div>
                    </div>
                    <div className="p-4 sm:p-5">
                      <ul className="space-y-2.5">
                        {items.map((s, i) => (
                          <li key={i} className="flex items-start gap-2 text-xs text-neutral-900 dark:text-white font-medium leading-relaxed">
                            <span className="vanta-contrast-bullet text-[#2E2A72] font-black text-sm leading-none shrink-0">{icon}</span>
                            <span className="vanta-box-text">{s}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ))}
              </div>
            </Section>

            {/* strategy */}
            <Section
              title="Prep Strategy"
              count={
                active.data.prep_strategy.daily_plan?.length
                  ? `${active.progress.tasks.length}/${active.data.prep_strategy.daily_plan.reduce((n, d) => n + d.tasks.length, 0)} tasks`
                  : undefined
              }
            >
              <p className="text-xs text-neutral-700 leading-relaxed">{active.data.prep_strategy.strategy}</p>
              {!!active.data.prep_strategy.priority_areas?.length && (
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {active.data.prep_strategy.priority_areas.map((a) => (
                    <Chip key={a} cls="bg-[#EAE9FD] text-[#2e2a72] border-[#2e2a72]/20">{a}</Chip>
                  ))}
                </div>
              )}
              {active.data.prep_strategy.daily_plan?.length ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 mt-4">
                  {active.data.prep_strategy.daily_plan.map((d, di) => (
                    <div key={di} className="p-3.5 rounded-xl bg-[#fbfbfe] border border-neutral-200/60">
                      <div className="flex items-baseline gap-2 mb-2">
                        <span className="text-[10.5px] font-black uppercase tracking-wider text-[#2e2a72]">{d.day}</span>
                        <span className="text-xs font-bold text-neutral-800">{d.focus}</span>
                      </div>
                      <ul className="space-y-1.5">
                        {d.tasks.map((t, ti) => {
                          const key = `${di}:${ti}`
                          const done = active.progress.tasks.includes(key)
                          return (
                            <li key={ti} className="flex items-start gap-2">
                              <Check checked={done} onChange={() => toggle("tasks", key)} label={`Mark task done: ${t}`} />
                              <span className={`text-[11.5px] leading-relaxed ${done ? "text-neutral-400 line-through" : "text-neutral-700"}`}>{t}</span>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                active.data.prep_strategy.daily_plan_summary && (
                  <p className="text-xs text-neutral-600 mt-3">{active.data.prep_strategy.daily_plan_summary}</p>
                )
              )}
            </Section>
          </div>
        )}
      </div>
    </div>
  )
}
