import React, { useCallback, useMemo, useRef, useState } from "react"
import TableWithDialog, { type JobItem } from "@/components/ui/table-with-dialog"

/* ─────────────────────────────────────────────────────────────────────────────
 * Resume Prep Engine — Preparation tab
 * Frontend for the ReqruitIQ Auto Apply Engine (see prep.md).
 * Backend: ReqruitIQ/backend (FastAPI on :8000)
 *   POST /auto-apply/process-all   (multipart "resume")
 *   POST /auto-apply/gaps          { sessionId }
 *   POST /auto-apply/projects      { sessionId }
 *   POST /auto-apply/start         { user_id, session_id, company, role, link }
 * ──────────────────────────────────────────────────────────────────────────── */

const API_BASE =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE ||
  "http://localhost:8000"

const MAX_BYTES = 10 * 1024 * 1024
const ACCEPTED_EXT = [".pdf", ".docx", ".txt"]

type Difficulty = "Easy" | "Medium" | "Hard"

interface Skills {
  technical: string[]
  frameworks: string[]
  tools: string[]
  languages: string[]
}

export interface Profile {
  summary?: string
  skills?: Partial<Skills>
  projects?: { title: string; description?: string; techStack?: string[] }[]
  experience?: { role: string; company?: string; duration?: string }[]
  education?: { degree: string; institution?: string; year?: string; gpa?: string }[]
}

interface MatchedRole {
  category: string
  score: number
  matchedSkills: string[]
  confidence: string
}

export interface Opportunity {
  title: string
  company: string
  link: string
  platform: string
  difficulty: Difficulty
  time_to_apply?: string
  requiredSkills?: string[]
  category: string
  matchScore: number
  matchedSkills: string[]
  why_fit?: string
}

export interface ProcessResult {
  sessionId: string
  fileName: string
  profile: Profile
  matchedRoles: MatchedRole[]
  opportunities: Opportunity[]
  dynamicLinks: { platform: string; url: string }[]
  totalOpportunities: number
}

interface GapResult {
  missing_skills?: string[]
  actionable_steps?: { action: string; reason: string; type: string }[]
}

interface ProjectResult {
  project_suggestions?: { title: string; description: string; tech_stack: string[]; difficulty: string }[]
}

type Async<T> = { status: "idle" | "loading" | "done" | "error"; data?: T; error?: string }

/* ── API helpers ─────────────────────────────────────────────────────────── */

async function readError(res: Response): Promise<string> {
  try {
    const body = await res.json()
    return typeof body?.detail === "string" ? body.detail : `Request failed (${res.status})`
  } catch {
    return `Request failed (${res.status})`
  }
}

async function postJSON<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(await readError(res))
  return res.json()
}

/** XHR so we can report real upload progress (fetch has no upload progress). */
function processResumeAll(file: File, onProgress: (p: number) => void): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const form = new FormData()
    form.append("resume", file)
    const xhr = new XMLHttpRequest()
    xhr.open("POST", `${API_BASE}/auto-apply/process-all`)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded * 100) / e.total))
    }
    xhr.onload = () => {
      let body: any = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body) resolve(body)
      else reject(new Error(body?.detail || `Request failed (${xhr.status})`))
    }
    xhr.onerror = () =>
      reject(new Error(`Cannot reach the backend at ${API_BASE}. Is the FastAPI server running?`))
    xhr.send(form)
  })
}

/* ── Small UI atoms (VantaOS palette) ────────────────────────────────────── */

const DIFF_STYLE: Record<string, string> = {
  Easy: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Medium: "bg-amber-50 text-amber-700 border-amber-200",
  Hard: "bg-rose-50 text-rose-700 border-rose-200",
}

function Chip({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={`inline-flex items-center text-[10.5px] font-bold px-2 py-0.5 rounded-md border ${className || "bg-neutral-50 text-neutral-600 border-neutral-200"}`}
    >
      {children}
    </span>
  )
}

function Panel({
  title,
  subtitle,
  right,
  children,
}: {
  title: string
  subtitle?: string
  right?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="p-5 sm:p-6 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h4 className="text-xs font-black text-[#2e2a72] uppercase tracking-wider">{title}</h4>
          {subtitle && <p className="text-[11px] text-neutral-400 font-semibold mt-0.5">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

function Spinner({ size = 14, light = false }: { size?: number; light?: boolean }) {
  return (
    <span
      className={`inline-block rounded-full animate-spin border-2 ${light ? "border-white/40 border-t-white" : "border-[#2e2a72]/20 border-t-[#2e2a72]"}`}
      style={{ width: size, height: size }}
    />
  )
}

function SkeletonLines({ n = 3 }: { n?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="h-3 rounded bg-neutral-100 animate-pulse" style={{ width: `${90 - i * 15}%` }} />
      ))}
    </div>
  )
}

/* ── Main component ──────────────────────────────────────────────────────── */

export interface ResumePrepEngineProps {
  userId?: string
  /** Called when the user clicks "Cold Email" on an opportunity (e.g. switch to Cold Outreaching tab). */
  onColdEmail?: (opp: Opportunity, sessionId: string) => void
  /** Previously analyzed result (kept by the parent so switching tabs doesn't lose it). */
  initialResult?: ProcessResult | null
  /** Notified whenever a resume is analyzed (or cleared) so other tabs can reuse the session. */
  onResult?: (result: ProcessResult | null) => void
}

export default function ResumePrepEngine({
  userId = "vanta-user",
  onColdEmail,
  initialResult = null,
  onResult,
}: ResumePrepEngineProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [progress, setProgress] = useState(0)
  const [processing, setProcessing] = useState(false)
  const [processError, setProcessError] = useState<string | null>(null)
  const [result, setResult] = useState<ProcessResult | null>(initialResult)
  const [gaps, setGaps] = useState<Async<GapResult>>({ status: "idle" })
  const [projects, setProjects] = useState<Async<ProjectResult>>({ status: "idle" })
  const [filters, setFilters] = useState({ difficulty: "All", platform: "All", category: "All" })

  const acceptFile = useCallback((f: File | undefined) => {
    setFileError(null)
    if (!f) return
    const lower = f.name.toLowerCase()
    if (!ACCEPTED_EXT.some((ext) => lower.endsWith(ext))) {
      setFileError("Unsupported file type. Upload a PDF, DOCX, or TXT resume.")
      return
    }
    if (f.size > MAX_BYTES) {
      setFileError("File is too large. Maximum size is 10 MB.")
      return
    }
    setFile(f)
  }, [])

  const loadInsights = useCallback((sessionId: string) => {
    setGaps({ status: "loading" })
    setProjects({ status: "loading" })
    postJSON<GapResult>("/auto-apply/gaps", { sessionId })
      .then((data) => setGaps({ status: "done", data }))
      .catch((e: Error) => setGaps({ status: "error", error: e.message }))
    postJSON<ProjectResult>("/auto-apply/projects", { sessionId })
      .then((data) => setProjects({ status: "done", data }))
      .catch((e: Error) => setProjects({ status: "error", error: e.message }))
  }, [])

  // Restored from the parent after a tab switch → refetch the AI insights once
  React.useEffect(() => {
    if (initialResult) loadInsights(initialResult.sessionId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const analyze = async () => {
    if (!file || processing) return
    setProcessing(true)
    setProcessError(null)
    setProgress(0)
    try {
      const data = await processResumeAll(file, setProgress)
      setResult(data)
      onResult?.(data)
      setFilters({ difficulty: "All", platform: "All", category: "All" })
      loadInsights(data.sessionId)
    } catch (e) {
      setProcessError((e as Error).message)
    } finally {
      setProcessing(false)
    }
  }

  const reset = () => {
    setResult(null)
    onResult?.(null)
    setFile(null)
    setProgress(0)
    setProcessError(null)
    setGaps({ status: "idle" })
    setProjects({ status: "idle" })
  }

  const platforms = useMemo(
    () => Array.from(new Set(result?.opportunities.map((o) => o.platform) ?? [])),
    [result]
  )
  const categories = useMemo(
    () => Array.from(new Set(result?.opportunities.map((o) => o.category) ?? [])),
    [result]
  )
  const filtered = useMemo(
    () =>
      (result?.opportunities ?? []).filter(
        (o) =>
          (filters.difficulty === "All" || o.difficulty === filters.difficulty) &&
          (filters.platform === "All" || o.platform === filters.platform) &&
          (filters.category === "All" || o.category === filters.category)
      ),
    [result, filters]
  )

  const select = (key: keyof typeof filters, options: string[], label: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-extrabold text-[#2e2a72] uppercase tracking-wider">{label}</span>
      <select
        value={filters[key]}
        onChange={(e) => setFilters((f) => ({ ...f, [key]: e.target.value }))}
        className="px-3 py-2 rounded-xl border border-neutral-200 bg-white text-xs font-semibold text-neutral-800 focus:outline-none focus:border-[#2e2a72] focus:ring-1 focus:ring-[#2e2a72]"
      >
        {["All", ...options].map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  )

  /* ── Extracted jobs → table rows ───────────────────────────────────────── */
  const topMatch = Math.max(1, ...(result?.opportunities.map((o) => o.matchScore) ?? [1]))
  const tableJobs: JobItem[] = useMemo(
    () =>
      filtered.map((o) => ({
        id: `${o.company}-${o.title}`,
        company: o.company,
        role: o.title,
        department: o.category,
        pay: "",
        location: "",
        status: "Active",
        applyUrl: o.link,
        matchScore: `${Math.round((o.matchScore / topMatch) * 100)}% Match`,
        skills: o.matchedSkills ?? [],
        description: o.why_fit ?? "",
        platform: o.platform,
        difficulty: o.difficulty,
        timeToApply: o.time_to_apply,
        whyFit: o.why_fit,
      })),
    [filtered, topMatch]
  )

  const jobsTable = (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2e2a72]" />
            <h3 className="text-sm font-extrabold text-neutral-900 uppercase tracking-wide">Matched Job Directory</h3>
          </div>
          <p className="text-xs text-neutral-400 font-semibold mt-1">
            {result
              ? `${filtered.length} of ${result.opportunities.length} roles extracted from your resume · ranked by fit`
              : "Roles appear here after your resume is analyzed"}
          </p>
        </div>
        {result && (
          <div className="grid grid-cols-3 gap-2 sm:w-[460px]">
            {select("difficulty", ["Easy", "Medium", "Hard"], "Difficulty")}
            {select("platform", platforms, "Platform")}
            {select("category", categories, "Role Track")}
          </div>
        )}
      </div>

      <TableWithDialog
        key={result?.sessionId ?? "empty"}
        variant="matched"
        jobs={tableJobs}
        emptyMessage={
          result
            ? "No roles match these filters."
            : processing
              ? "Analyzing your resume and matching roles…"
              : "Upload your resume above to fill this table with matched roles."
        }
        onColdEmail={(job) => {
          const opp = result?.opportunities.find((o) => `${o.company}-${o.title}` === job.id)
          if (opp && result) onColdEmail?.(opp, result.sessionId)
        }}
      />

      {result && result.dynamicLinks?.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-bold text-neutral-400">More searches:</span>
          {result.dynamicLinks.map((l) => (
            <a
              key={l.platform}
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-bold px-3 py-1 rounded-full bg-white border border-neutral-200 text-[#2e2a72] hover:border-[#2e2a72]"
            >
              {l.platform} ↗
            </a>
          ))}
        </div>
      )}
    </div>
  )

  /* ── Upload state ──────────────────────────────────────────────────────── */
  if (!result) {
    return (
      <div className="space-y-8">
      <div className="rounded-3xl bg-white border border-neutral-200/80 shadow-2xs p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row gap-8 items-stretch">
          <div className="lg:w-[38%] space-y-3">
            <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wider bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20">
              Resume Intelligence
            </span>
            <h3 className="font-extrabold text-xl text-neutral-900 tracking-tight">
              Analyze your resume, find your gaps, get matched.
            </h3>
            <p className="text-xs sm:text-sm text-neutral-500 leading-relaxed">
              We extract your skills, score you across 8 engineering tracks, surface skill gaps with concrete
              next steps, suggest portfolio projects, and line up verified opportunities.
            </p>
            <ul className="text-xs text-neutral-600 font-semibold space-y-1.5 pt-1">
              {["Skill extraction & role fit scores", "Skill gaps + courses to close them", "Trending project ideas", "Matched opportunities with direct application"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#2e2a72]" />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="flex-1 flex flex-col gap-3">
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPTED_EXT.join(",")}
              className="hidden"
              onChange={(e) => {
                acceptFile(e.target.files?.[0])
                e.target.value = ""
              }}
            />
            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                acceptFile(e.dataTransfer.files?.[0])
              }}
              className={`flex-1 min-h-[190px] rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 text-center px-6 cursor-pointer transition-all ${
                dragOver
                  ? "border-[#2e2a72] bg-[#EAE9FD]/50"
                  : "border-[#2e2a72]/25 bg-[#EAE9FD]/15 hover:border-[#2e2a72]/60 hover:bg-[#EAE9FD]/30"
              }`}
            >
              <div className="w-11 h-11 rounded-xl bg-white border border-[#2e2a72]/20 flex items-center justify-center text-[#2e2a72] shadow-2xs">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              </div>
              {file ? (
                <>
                  <p className="text-sm font-extrabold text-[#2e2a72] truncate max-w-full">{file.name}</p>
                  <p className="text-[11px] text-neutral-400 font-semibold">
                    {(file.size / 1024).toFixed(0)} KB · click to replace
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-extrabold text-neutral-800">Drop your resume here, or click to browse</p>
                  <p className="text-[11px] text-neutral-400 font-semibold">PDF, DOCX or TXT · max 10 MB</p>
                </>
              )}
            </div>

            {(fileError || processError) && (
              <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                {fileError || processError}
              </p>
            )}

            {processing && (
              <div className="space-y-1.5">
                <div className="w-full bg-neutral-100 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#2e2a72] h-full rounded-full transition-all duration-300"
                    style={{ width: `${progress < 100 ? progress : 100}%` }}
                  />
                </div>
                <p className="text-[11px] text-neutral-500 font-semibold">
                  {progress < 100 ? `Uploading… ${progress}%` : "Parsing profile, scoring roles & matching opportunities…"}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={analyze}
              disabled={!file || processing}
              className="w-full py-3 rounded-xl bg-[#2e2a72] text-white text-sm font-bold shadow-md hover:bg-[#232057] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {processing && <Spinner light />}
              {processing ? "Analyzing…" : "Analyze & Match"}
            </button>
          </div>
        </div>
      </div>
      {jobsTable}
      </div>
    )
  }

  /* ── Results dashboard ─────────────────────────────────────────────────── */
  const skills = result.profile.skills ?? {}
  const skillGroups: [string, string[]][] = [
    ["Technical", skills.technical ?? []],
    ["Frameworks", skills.frameworks ?? []],
    ["Tools", skills.tools ?? []],
    ["Languages", skills.languages ?? []],
  ]
  const skillCount = skillGroups.reduce((n, [, s]) => n + s.length, 0)
  const topScore = Math.max(1, ...result.matchedRoles.map((r) => r.score))


  return (
    <div className="space-y-5">
      {/* Metrics bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Opportunities", val: String(result.totalOpportunities) },
          { label: "Matched Roles", val: String(result.matchedRoles.length) },
          { label: "Skills Detected", val: String(skillCount) },
          { label: "Source File", val: result.fileName, small: true },
        ].map((k) => (
          <div key={k.label} className="p-4 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs min-w-0">
            <div className={`font-black text-[#2e2a72] truncate ${k.small ? "text-sm pt-2 pb-1" : "text-2xl"}`} title={k.val}>
              {k.val}
            </div>
            <div className="text-xs text-neutral-500 font-semibold mt-1">{k.label}</div>
          </div>
        ))}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={reset}
          className="px-4 py-2 rounded-xl bg-[#EAE9FD] text-[#2e2a72] text-xs font-bold hover:bg-[#dfdcfc] active:scale-[0.98] transition-all"
        >
          ↺ Analyze another resume
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Extracted skills */}
        <Panel title="Extracted Skills" subtitle={result.profile.summary || undefined}>
          <div className="space-y-3">
            {skillGroups.map(([label, list]) =>
              list.length ? (
                <div key={label}>
                  <div className="text-[10px] font-extrabold text-neutral-400 uppercase tracking-wider mb-1.5">{label}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((s) => (
                      <Chip key={s} className="bg-[#EAE9FD]/60 text-[#2e2a72] border-[#2e2a72]/15">
                        {s}
                      </Chip>
                    ))}
                  </div>
                </div>
              ) : null
            )}
            {skillCount === 0 && <p className="text-xs text-neutral-400">No skills detected in this resume.</p>}
          </div>
        </Panel>

        {/* Role fit */}
        <Panel title="Role Fit Scores" subtitle="Keyword matches × track weight + project & experience bonus">
          <div className="space-y-3.5">
            {result.matchedRoles.length === 0 && <p className="text-xs text-neutral-400">No strong role matches yet.</p>}
            {result.matchedRoles.map((r) => (
              <div key={r.category}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-extrabold text-neutral-800">{r.category}</span>
                  <span className="text-[11px] font-bold text-neutral-500">
                    {r.confidence} · {r.score}
                  </span>
                </div>
                <div className="w-full bg-neutral-100 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#2e2a72] h-full rounded-full transition-all duration-700"
                    style={{ width: `${Math.round((r.score / topScore) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>

        {/* Gaps */}
        <Panel title="Skill Gaps & Action Items" subtitle="What to learn next to level up">
          {gaps.status === "loading" && <SkeletonLines n={4} />}
          {gaps.status === "error" && (
            <div className="text-xs text-rose-600 font-semibold flex items-center justify-between gap-3">
              <span>{gaps.error}</span>
              <button type="button" className="underline" onClick={() => loadInsights(result.sessionId)}>
                Retry
              </button>
            </div>
          )}
          {gaps.status === "done" && (
            <div className="space-y-4">
              {!!gaps.data?.missing_skills?.length && (
                <div className="flex flex-wrap gap-1.5">
                  {gaps.data.missing_skills.map((s) => (
                    <Chip key={s} className="bg-rose-50 text-rose-700 border-rose-200">
                      {s}
                    </Chip>
                  ))}
                </div>
              )}
              <div className="space-y-2.5">
                {(gaps.data?.actionable_steps ?? []).map((step, i) => (
                  <div key={i} className="p-3.5 rounded-xl bg-[#fbfbfe] border border-neutral-200/60">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-xs font-extrabold text-neutral-900">{step.action}</span>
                      {step.type && <Chip>{step.type}</Chip>}
                    </div>
                    {step.reason && <p className="text-[11px] text-neutral-500 font-medium mt-1 leading-relaxed">{step.reason}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>

        {/* Projects */}
        <Panel title="Trending Project Ideas" subtitle="Portfolio additions that close your gaps">
          {projects.status === "loading" && <SkeletonLines n={4} />}
          {projects.status === "error" && <p className="text-xs text-rose-600 font-semibold">{projects.error}</p>}
          {projects.status === "done" && (
            <div className="space-y-2.5">
              {(projects.data?.project_suggestions ?? []).map((p, i) => (
                <div key={i} className="p-3.5 rounded-xl bg-[#fbfbfe] border border-neutral-200/60">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs font-extrabold text-neutral-900">{p.title}</span>
                    {p.difficulty && <Chip className={DIFF_STYLE[p.difficulty]}>{p.difficulty}</Chip>}
                  </div>
                  <p className="text-[11px] text-neutral-500 font-medium mt-1 leading-relaxed">{p.description}</p>
                  {!!p.tech_stack?.length && (
                    <div className="flex flex-wrap gap-1 mt-2">
                      {p.tech_stack.map((t) => (
                        <Chip key={t}>{t}</Chip>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {jobsTable}
    </div>
  )
}
