import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Profile } from "./ResumePrepEngine"
import { useSyncedHistory } from "./useSyncedHistory"

/* ─────────────────────────────────────────────────────────────────────────────
 * Cold Outreach Engine — Cold Outreaching tab (see docs/cold-outreach-engine.md)
 * Backend: ReqruitIQ/backend (FastAPI)
 *   POST /auto-apply/upload + /auto-apply/parse   resume → session (if not shared from Job Finding)
 *   POST /cold-mail/generate   3 tone drafts (Groq + live company context)
 *   POST /cold-mail/refine     rewrite: shorter | formal | casual | stronger_cta | follow_up | free text
 *   GET  /cold-mail/status     is direct Gmail sending available?
 *   POST /cold-mail/send       send via Gmail API
 * ──────────────────────────────────────────────────────────────────────────── */

const API_BASE =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE ||
  "http://localhost:8000"

const LOG_KEY = "vanta.outreach.log.v1"
const SENDER_KEY = "vanta.outreach.sender.v1"
const FOLLOW_UP_DAYS = 5
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const PLACEHOLDER_RE = /\[[^\]\n]{2,40}\]/g

export interface OutreachResume {
  sessionId: string
  fileName: string
  profile: Profile
}

export interface OutreachTarget {
  company: string
  role: string
  /** Changes on every hand-off so the same target can be re-applied */
  nonce: number
}

interface Draft {
  tone: string
  subject: string
  body: string
}

type LogStatus = "sent" | "opened" | "copied"
interface LogEntry {
  id: string
  company: string
  role: string
  to: string
  subject: string
  body: string
  tone: string
  status: LogStatus
  isFollowUp: boolean
  createdAt: string
  followedUpAt?: string
}

interface Sender {
  name: string
  linkedin: string
  github: string
  portfolio: string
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

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable */
  }
}

/** Clipboard API with a timeout + execCommand fallback (the API can hang on a permission prompt). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      const ok = await Promise.race([
        navigator.clipboard.writeText(text).then(() => true),
        new Promise<boolean>((r) => setTimeout(() => r(false), 1500)),
      ])
      if (ok) return true
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea")
    ta.value = text
    ta.setAttribute("readonly", "")
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none"
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand("copy")
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

const daysSince =(iso: string) => (Date.now() - new Date(iso).getTime()) / 86_400_000

const gmailComposeUrl = (to: string, subject: string, body: string) =>
  `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`

/* ── atoms ───────────────────────────────────────────────────────────────── */

const inputCls =
  "w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-900 font-semibold text-xs placeholder:text-neutral-400 placeholder:font-medium focus:outline-none focus:border-[#2e2a72] focus:ring-1 focus:ring-[#2e2a72] transition-all"

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="flex items-center justify-between">
        <span className="text-[10px] font-extrabold text-[#2e2a72] uppercase tracking-wider">{label}</span>
        {hint && <span className="text-[10px] text-neutral-400 font-semibold">{hint}</span>}
      </span>
      {children}
    </label>
  )
}

function Card({ step, title, right, children }: { step?: string; title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="p-5 sm:p-6 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          {step && (
            <span className="w-5 h-5 rounded-full bg-[#2e2a72] text-white text-[10px] font-black flex items-center justify-center">
              {step}
            </span>
          )}
          <h4 className="text-xs font-black text-[#2e2a72] uppercase tracking-wider">{title}</h4>
        </div>
        {right}
      </div>
      {children}
    </section>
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

/* ── main ────────────────────────────────────────────────────────────────── */

export interface ColdOutreachEngineProps {
  resume?: OutreachResume | null
  onResume?: (r: OutreachResume) => void
  target?: OutreachTarget | null
  defaultSenderName?: string
}

export default function ColdOutreachEngine({
  resume: sharedResume = null,
  onResume,
  target,
  defaultSenderName = "",
}: ColdOutreachEngineProps) {
  /* resume */
  const [resume, setResume] = useState<OutreachResume | null>(sharedResume)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  /* target form */
  const [company, setCompany] = useState(target?.company ?? "")
  const [role, setRole] = useState(target?.role ?? "")
  const [recipientName, setRecipientName] = useState("")
  const [recipientTitle, setRecipientTitle] = useState("")
  const [toEmail, setToEmail] = useState("")
  const [note, setNote] = useState("")
  const [length, setLength] = useState<"short" | "medium" | "long">("medium")
  const [sender, setSender] = useState<Sender>(() =>
    load(SENDER_KEY, { name: defaultSenderName, linkedin: "", github: "", portfolio: "" })
  )
  const [showSender, setShowSender] = useState(false)

  /* drafts */
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [history, setHistory] = useState<Record<number, Draft[]>>({})
  const [active, setActive] = useState(0)
  const [context, setContext] = useState<string[]>([])
  const [source, setSource] = useState<"ai" | "template" | null>(null)
  const [generating, setGenerating] = useState(false)
  const [refining, setRefining] = useState<string | null>(null)
  const [customInstr, setCustomInstr] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [followUpOf, setFollowUpOf] = useState<string | null>(null)

  /* delivery */
  const [gmailConnected, setGmailConnected] = useState<boolean | null>(null)
  const [sending, setSending] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)
  // Saved in this browser and synced to Supabase (backend /api/history/outreach)
  const [log, setLog, logSynced] = useSyncedHistory<LogEntry>("outreach", LOG_KEY, {
    sortKey: (e) => Date.parse(e.createdAt) || 0,
  })

  const studioRef = useRef<HTMLDivElement>(null)

  useEffect(() => save(SENDER_KEY, sender), [sender])
  useEffect(() => {
    if (sharedResume) setResume(sharedResume)
  }, [sharedResume])
  useEffect(() => {
    if (!target) return
    setCompany(target.company)
    setRole(target.role)
    setDrafts([])
    setFollowUpOf(null)
  }, [target?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api<{ gmail_connected: boolean }>("/cold-mail/status")
      .then((s) => setGmailConnected(s.gmail_connected))
      .catch(() => setGmailConnected(false))
  }, [])

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), 2600)
    return () => clearTimeout(t)
  }, [flash])

  /* ── resume upload (when not shared from Job Finding) ── */
  const uploadResume = async (file?: File) => {
    if (!file) return
    setUploadError(null)
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) return setUploadError("Upload a PDF, DOCX or TXT resume.")
    if (file.size > 10 * 1024 * 1024) return setUploadError("File is too large. Maximum size is 10 MB.")
    setUploading(true)
    try {
      const form = new FormData()
      form.append("resume", file)
      const up = await api<{ sessionId: string }>("/auto-apply/upload", { method: "POST", body: form })
      const parsed = await postJSON<{ profile: Profile }>("/auto-apply/parse", { sessionId: up.sessionId })
      const r = { sessionId: up.sessionId, fileName: file.name, profile: parsed.profile }
      setResume(r)
      onResume?.(r)
    } catch (e) {
      setUploadError((e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  /* ── generation ── */
  const canGenerate = !!resume && company.trim() && role.trim() && !generating

  const generate = async () => {
    if (!resume) return setError("Upload your resume first (or analyze it in Job Finding).")
    if (!company.trim() || !role.trim()) return setError("Enter the target company and role.")
    setGenerating(true)
    setError(null)
    setFollowUpOf(null)
    try {
      const res = await postJSON<{ drafts: Draft[]; context: string[]; source: "ai" | "template" }>(
        "/cold-mail/generate",
        {
          session_id: resume.sessionId,
          profile: resume.profile, // survives backend restarts
          company: company.trim(),
          role: role.trim(),
          recipient_name: recipientName.trim(),
          recipient_title: recipientTitle.trim(),
          sender_name: sender.name.trim(),
          links: { linkedin: sender.linkedin, github: sender.github, portfolio: sender.portfolio },
          custom_note: note,
          length,
        }
      )
      if (!res.drafts?.length) throw new Error("No drafts were generated. Please try again.")
      setDrafts(res.drafts)
      setHistory({})
      setContext(res.context ?? [])
      setSource(res.source)
      setActive(0)
      requestAnimationFrame(() => studioRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGenerating(false)
    }
  }

  const draft = drafts[active]
  const updateDraft = (patch: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, i) => (i === active ? { ...d, ...patch } : d)))

  const refine = async (instruction: string, label: string) => {
    if (!draft || refining) return
    setRefining(label)
    setError(null)
    try {
      const out = await postJSON<{ subject: string; body: string }>("/cold-mail/refine", {
        subject: draft.subject,
        body: draft.body,
        instruction,
        session_id: resume?.sessionId,
      })
      setHistory((h) => ({ ...h, [active]: [...(h[active] ?? []), draft] }))
      updateDraft(out)
      if (instruction !== "follow_up") setCustomInstr("")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setRefining(null)
    }
  }

  const undo = () => {
    const stack = history[active]
    if (!stack?.length) return
    updateDraft(stack[stack.length - 1])
    setHistory((h) => ({ ...h, [active]: stack.slice(0, -1) }))
  }

  /* ── delivery ── */
  const placeholders = useMemo(
    () => (draft ? Array.from(new Set(`${draft.subject}\n${draft.body}`.match(PLACEHOLDER_RE) ?? [])) : []),
    [draft]
  )
  const emailValid = EMAIL_RE.test(toEmail.trim())
  const words = draft ? draft.body.trim().split(/\s+/).filter(Boolean).length : 0

  const record = (status: LogStatus) => {
    if (!draft) return
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      company: company.trim(),
      role: role.trim(),
      to: toEmail.trim(),
      subject: draft.subject,
      body: draft.body,
      tone: draft.tone,
      status,
      isFollowUp: !!followUpOf,
      createdAt: new Date().toISOString(),
    }
    setLog((l) => {
      const next = followUpOf
        ? l.map((e) => (e.id === followUpOf ? { ...e, followedUpAt: entry.createdAt } : e))
        : l
      return [entry, ...next].slice(0, 200)
    })
    if (followUpOf) setFollowUpOf(null)
  }

  const sendGmail = async () => {
    if (!draft) return
    if (!emailValid) return setError("Enter a valid recipient email to send.")
    setSending(true)
    setError(null)
    try {
      await postJSON("/cold-mail/send", {
        to_email: toEmail.trim(),
        subject: draft.subject,
        body: draft.body,
        company: company.trim() || undefined,
        role: role.trim() || undefined,
        recipient_name: recipientName.trim() || undefined,
        tone: draft.tone,
      })
      record("sent")
      setFlash(`Sent to ${toEmail.trim()} ✓`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  const openInGmail = () => {
    if (!draft) return
    window.open(gmailComposeUrl(toEmail.trim(), draft.subject, draft.body), "_blank", "noopener")
    record("opened")
    setFlash("Opened in Gmail — mark it as sent in the log once you hit send.")
  }

  const copy = async () => {
    if (!draft) return
    if (await copyText(`Subject: ${draft.subject}\n\n${draft.body}`)) {
      record("copied")
      setFlash("Copied subject + body to clipboard")
    } else {
      setError("Clipboard access was blocked by the browser — select the text and copy manually.")
    }
  }

  /* ── follow-ups from the log ── */
  const startFollowUp = async (entry: LogEntry) => {
    setCompany(entry.company)
    setRole(entry.role)
    setToEmail(entry.to)
    setFollowUpOf(entry.id)
    setRefining("Follow-up")
    setError(null)
    try {
      const out = await postJSON<{ subject: string; body: string }>("/cold-mail/refine", {
        subject: entry.subject,
        body: entry.body,
        instruction: "follow_up",
        session_id: resume?.sessionId,
      })
      setDrafts([{ tone: "Follow-up", ...out }])
      setHistory({})
      setActive(0)
      setContext([])
      setSource("ai")
      requestAnimationFrame(() => studioRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }))
    } catch (e) {
      setFollowUpOf(null)
      setError((e as Error).message)
    } finally {
      setRefining(null)
    }
  }

  const markSent = (id: string) => setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "sent" } : e)))
  const removeEntry = (id: string) => setLog((l) => l.filter((e) => e.id !== id))

  /* ── KPIs from the real log ── */
  const kpis = useMemo(() => {
    const sent = log.filter((e) => e.status === "sent")
    const due = log.filter(
      (e) => e.status === "sent" && !e.isFollowUp && !e.followedUpAt && daysSince(e.createdAt) >= FOLLOW_UP_DAYS
    )
    return {
      sent: sent.length,
      companies: new Set(log.map((e) => e.company.toLowerCase())).size,
      pending: log.filter((e) => e.status !== "sent").length,
      due: due.length,
    }
  }, [log])

  const onKeyGenerate = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) generate()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resume, company, role, recipientName, recipientTitle, note, length, sender]
  )

  /* ── render ── */
  return (
    <div className="space-y-6 font-outfit" onKeyDown={onKeyGenerate}>
      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Emails Sent", val: kpis.sent },
          { label: "Companies Reached", val: kpis.companies },
          { label: "Awaiting Send", val: kpis.pending, hint: "opened in Gmail / copied" },
          { label: "Follow-ups Due", val: kpis.due, hint: `no reply after ${FOLLOW_UP_DAYS}+ days`, warn: kpis.due > 0 },
        ].map((k) => (
          <div key={k.label} className="p-4 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
            <div className={`text-2xl font-black ${k.warn ? "text-amber-600" : "text-[#2e2a72]"}`}>{k.val}</div>
            <div className="text-xs text-neutral-500 font-semibold mt-1">{k.label}</div>
            {k.hint && <div className="text-[10px] text-neutral-400 font-medium">{k.hint}</div>}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* ── Left: inputs ── */}
        <div className="lg:col-span-5 space-y-5" id="outreach-form">
          <Card step="1" title="Your Resume">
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
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#EAE9FD]/30 border border-[#2e2a72]/15">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-[#2e2a72] truncate" title={resume.fileName}>
                    {resume.fileName}
                  </div>
                  <div className="text-[10.5px] text-neutral-500 font-semibold">
                    Parsed ·{" "}
                    {[
                      ...(resume.profile.skills?.technical ?? []),
                      ...(resume.profile.skills?.frameworks ?? []),
                    ].slice(0, 4).join(", ") || "profile ready"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="text-[10.5px] font-extrabold px-2.5 py-1 rounded-lg bg-white border border-[#2e2a72]/30 text-[#2e2a72] shrink-0 hover:bg-[#EAE9FD]/50"
                >
                  {uploading ? <Spinner size={10} /> : "Replace"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  uploadResume(e.dataTransfer.files?.[0])
                }}
                disabled={uploading}
                className="w-full p-5 rounded-xl border-2 border-dashed border-[#2e2a72]/25 hover:border-[#2e2a72]/60 bg-[#EAE9FD]/15 hover:bg-[#EAE9FD]/30 transition-all flex flex-col items-center gap-1.5 text-center"
              >
                {uploading ? (
                  <>
                    <Spinner />
                    <span className="text-xs font-bold text-[#2e2a72]">Parsing your resume…</span>
                  </>
                ) : (
                  <>
                    <span className="text-xs font-extrabold text-neutral-800">Drop your resume or click to upload</span>
                    <span className="text-[10.5px] text-neutral-400 font-semibold">
                      PDF, DOCX, TXT · or analyze it in Job Finding to reuse it here
                    </span>
                  </>
                )}
              </button>
            )}
            {uploadError && <p className="mt-2 text-xs font-semibold text-rose-600">{uploadError}</p>}
          </Card>

          <Card step="2" title="Target">
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Company *">
                  <input className={inputCls} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Stripe" />
                </Field>
                <Field label="Role *">
                  <input className={inputCls} value={role} onChange={(e) => setRole(e.target.value)} placeholder="Backend Engineer Intern" />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Recipient Name">
                  <input className={inputCls} value={recipientName} onChange={(e) => setRecipientName(e.target.value)} placeholder="Priya" />
                </Field>
                <Field label="Their Title">
                  <input className={inputCls} value={recipientTitle} onChange={(e) => setRecipientTitle(e.target.value)} placeholder="Engineering Manager" />
                </Field>
              </div>
              <Field label="Recipient Email" hint={toEmail && !emailValid ? "invalid email" : undefined}>
                <input
                  type="email"
                  className={`${inputCls} ${toEmail && !emailValid ? "border-rose-300" : ""}`}
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="priya@stripe.com"
                />
              </Field>
              <Field label="Anything to mention?" hint="optional">
                <textarea
                  className={`${inputCls} resize-none`}
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Met at PyCon, referred by Alex, interested in the payments team"
                />
              </Field>
              <Field label="Length">
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-neutral-100">
                  {(["short", "medium", "long"] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLength(l)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold capitalize transition-all ${
                        length === l ? "bg-white text-[#2e2a72] shadow-2xs" : "text-neutral-500 hover:text-neutral-800"
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </Field>

              <div className="rounded-xl border border-neutral-200/80">
                <button
                  type="button"
                  onClick={() => setShowSender((s) => !s)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-[10px] font-extrabold text-[#2e2a72] uppercase tracking-wider"
                >
                  <span>Your signature & links {sender.name && <span className="normal-case text-neutral-400 font-semibold">· {sender.name}</span>}</span>
                  <span className={`transition-transform ${showSender ? "rotate-180" : ""}`}>▾</span>
                </button>
                {showSender && (
                  <div className="px-3.5 pb-3.5 space-y-2.5">
                    {(
                      [
                        ["name", "Your name"],
                        ["linkedin", "linkedin.com/in/you"],
                        ["github", "github.com/you"],
                        ["portfolio", "yoursite.dev"],
                      ] as [keyof Sender, string][]
                    ).map(([k, ph]) => (
                      <input
                        key={k}
                        className={inputCls}
                        value={sender[k]}
                        placeholder={ph}
                        onChange={(e) => setSender((s) => ({ ...s, [k]: e.target.value }))}
                      />
                    ))}
                    <p className="text-[10px] text-neutral-400 font-medium">Saved in this browser and added under your signature.</p>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={generate}
                disabled={!canGenerate}
                className="w-full py-3 rounded-xl bg-[#2e2a72] text-white text-sm font-bold shadow-md hover:bg-[#232057] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {generating && <Spinner light />}
                {generating ? "Researching company & writing…" : drafts.length ? "Regenerate 3 Drafts" : "Generate 3 Drafts"}
              </button>
              <p className="text-[10px] text-neutral-400 font-semibold text-center">⌘/Ctrl + Enter to generate</p>
            </div>
          </Card>
        </div>

        {/* ── Right: draft studio ── */}
        <div className="lg:col-span-7 scroll-mt-6" ref={studioRef}>
          <Card
            step="3"
            title={followUpOf ? "Follow-up Draft" : "Draft Studio"}
            right={
              source === "template" ? (
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                  AI unavailable · template
                </span>
              ) : source === "ai" ? (
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20">
                  AI-personalised
                </span>
              ) : null
            }
          >
            {error && (
              <p className="mb-4 text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">{error}</p>
            )}

            {!draft ? (
              <div className="py-16 text-center">
                {generating || refining ? (
                  <div className="flex flex-col items-center gap-3">
                    <Spinner size={22} />
                    <p className="text-xs font-bold text-neutral-500">
                      {refining ? "Writing your follow-up…" : "Scanning recent company news and drafting 3 tones…"}
                    </p>
                  </div>
                ) : (
                  <>
                    <p className="text-sm font-extrabold text-neutral-800">Your drafts will appear here</p>
                    <p className="text-xs text-neutral-400 font-medium mt-1 max-w-sm mx-auto">
                      Three tones — Direct & Confident, Story-Driven & Warm, Technical & Credibility-First — each grounded
                      in your resume and the company's latest news.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {/* tone tabs */}
                {drafts.length > 1 && (
                  <div className="flex gap-1 p-1 rounded-xl bg-neutral-100 overflow-x-auto no-scrollbar">
                    {drafts.map((d, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActive(i)}
                        className={`flex-1 px-3 py-2 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all ${
                          active === i ? "bg-white text-[#2e2a72] shadow-2xs" : "text-neutral-500 hover:text-neutral-800"
                        }`}
                      >
                        {d.tone}
                      </button>
                    ))}
                  </div>
                )}

                {context.length > 0 && (
                  <details className="group rounded-xl bg-[#fbfbfe] border border-neutral-200/60 px-3.5 py-2.5">
                    <summary className="cursor-pointer text-[10.5px] font-extrabold text-neutral-500 uppercase tracking-wider list-none flex items-center justify-between">
                      <span>Personalised with {context.length} live signals about {company}</span>
                      <span className="group-open:rotate-180 transition-transform">▾</span>
                    </summary>
                    <ul className="mt-2 space-y-1.5">
                      {context.map((c, i) => (
                        <li key={i} className="text-[11px] text-neutral-600 leading-relaxed">• {c}</li>
                      ))}
                    </ul>
                  </details>
                )}

                <Field label="Subject">
                  <input className={inputCls} value={draft.subject} onChange={(e) => updateDraft({ subject: e.target.value })} />
                </Field>
                <Field label="Body" hint={`${words} words · ~${Math.max(1, Math.round(words / 200 * 60))}s read`}>
                  <textarea
                    className={`${inputCls} font-medium leading-relaxed resize-y min-h-[260px]`}
                    value={draft.body}
                    onChange={(e) => updateDraft({ body: e.target.value })}
                  />
                </Field>

                {placeholders.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    <span>Fill in before sending:</span>
                    {placeholders.map((p) => (
                      <code key={p} className="px-1.5 py-0.5 rounded bg-white border border-amber-200">{p}</code>
                    ))}
                  </div>
                )}

                {/* refine */}
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      ["shorter", "Shorter"],
                      ["formal", "More formal"],
                      ["casual", "Friendlier"],
                      ["stronger_cta", "Stronger ask"],
                      ["follow_up", "Turn into follow-up"],
                    ].map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        disabled={!!refining}
                        onClick={() => refine(k, label)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#EAE9FD]/60 text-[#2e2a72] text-[11px] font-bold hover:bg-[#EAE9FD] disabled:opacity-50 flex items-center gap-1"
                      >
                        {refining === label && <Spinner size={9} />}
                        {label}
                      </button>
                    ))}
                    {!!history[active]?.length && (
                      <button
                        type="button"
                        onClick={undo}
                        disabled={!!refining}
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-neutral-600 text-[11px] font-bold hover:bg-neutral-50"
                      >
                        ↺ Undo
                      </button>
                    )}
                  </div>
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (customInstr.trim()) refine(customInstr.trim(), "custom")
                    }}
                  >
                    <input
                      className={inputCls}
                      value={customInstr}
                      onChange={(e) => setCustomInstr(e.target.value)}
                      placeholder="Ask AI to edit… e.g. mention my Docker experience"
                    />
                    <button
                      type="submit"
                      disabled={!customInstr.trim() || !!refining}
                      className="px-3.5 rounded-xl bg-[#EAE9FD] text-[#2e2a72] text-xs font-bold hover:bg-[#dfdcfc] disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                    >
                      {refining === "custom" && <Spinner size={10} />}
                      Apply
                    </button>
                  </form>
                </div>

                {/* send */}
                <div className="pt-3 border-t border-neutral-100 flex flex-wrap gap-2">
                  {gmailConnected ? (
                    <button
                      type="button"
                      onClick={sendGmail}
                      disabled={sending || !emailValid}
                      title={!emailValid ? "Enter a valid recipient email" : undefined}
                      className="flex-1 min-w-[150px] py-2.5 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {sending && <Spinner light size={11} />}
                      {sending ? "Sending…" : "Send via Gmail"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={openInGmail}
                    className={`flex-1 min-w-[150px] py-2.5 rounded-xl text-xs font-bold active:scale-[0.98] transition-all ${
                      gmailConnected
                        ? "bg-[#EAE9FD] text-[#2e2a72] hover:bg-[#dfdcfc]"
                        : "bg-[#2e2a72] text-white hover:bg-[#232057]"
                    }`}
                  >
                    Open in Gmail ↗
                  </button>
                  <button
                    type="button"
                    onClick={copy}
                    className="px-4 py-2.5 rounded-xl border border-neutral-200 text-neutral-700 text-xs font-bold hover:text-[#2e2a72] hover:bg-[#EAE9FD]/40 transition-all"
                  >
                    Copy
                  </button>
                </div>
                {gmailConnected === false && (
                  <p className="text-[10.5px] text-neutral-400 font-medium">
                    Direct sending is off — Gmail isn't connected on the backend. "Open in Gmail" opens a pre-filled compose
                    window instead.
                  </p>
                )}
                {flash && (
                  <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2">{flash}</p>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* ── Outreach log ── */}
      <Card
        title="Outreach Log"
        right={<span className="text-[11px] font-bold text-neutral-400">{log.length} total · {logSynced ? "synced to your account" : "stored in this browser"}</span>}
      >
        {log.length === 0 ? (
          <p className="text-xs text-neutral-400 font-semibold py-6 text-center">
            Emails you send, open in Gmail, or copy will be tracked here with follow-up reminders.
          </p>
        ) : (
          <div className="divide-y divide-neutral-100 max-h-[420px] overflow-y-auto -mx-2">
            {log.map((e) => {
              const due =
                e.status === "sent" && !e.isFollowUp && !e.followedUpAt && daysSince(e.createdAt) >= FOLLOW_UP_DAYS
              return (
                <div key={e.id} className="px-2 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-extrabold text-neutral-900">{e.company}</span>
                      <span className="text-[11px] text-neutral-500 font-semibold">· {e.role}</span>
                      {e.isFollowUp && (
                        <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">Follow-up</span>
                      )}
                      {due && (
                        <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">Follow-up due</span>
                      )}
                    </div>
                    <div className="text-[11px] text-neutral-500 truncate">
                      {e.subject} {e.to && <span className="text-neutral-400">→ {e.to}</span>}
                    </div>
                    <div className="text-[10px] text-neutral-400 font-semibold">
                      {new Date(e.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {e.tone}
                      {e.followedUpAt && " · followed up"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                        e.status === "sent"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-neutral-50 text-neutral-500 border-neutral-200"
                      }`}
                    >
                      {e.status === "sent" ? "Sent" : e.status === "opened" ? "In Gmail" : "Copied"}
                    </span>
                    {e.status !== "sent" && (
                      <button type="button" onClick={() => markSent(e.id)} className="text-[11px] font-bold px-2 py-1 rounded-lg text-[#2e2a72] hover:bg-[#EAE9FD]/60">
                        Mark sent
                      </button>
                    )}
                    {e.status === "sent" && !e.isFollowUp && !e.followedUpAt && (
                      <button
                        type="button"
                        onClick={() => startFollowUp(e)}
                        disabled={!!refining}
                        className={`text-[11px] font-bold px-2 py-1 rounded-lg ${due ? "bg-[#2e2a72] text-white hover:bg-[#232057]" : "text-[#2e2a72] hover:bg-[#EAE9FD]/60"}`}
                      >
                        Follow up
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeEntry(e.id)}
                      className="text-[11px] font-bold px-1.5 py-1 rounded-lg text-neutral-400 hover:text-rose-600"
                      aria-label="Remove from log"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
