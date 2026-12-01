import React, { useState, useMemo, useEffect, useCallback } from "react"
import { Calendar } from "../ui/calendar"
import { EconomicCalendar, type EconomicEvent } from "../ui/economic-calendar"
import {
  Calendar as CalendarIcon,
  Clock,
  Target,
  Sparkles,
  ArrowRight,
  ListTodo,
} from "lucide-react"

/**
 * Priority List — renders the Smart Priority Engine (docs/priority-engine.md, backend GET /generate-plan)
 * in the existing calendar / milestone / card-row components:
 *   • calendar dots + "Next Milestone" come from the ranked events,
 *   • "Milestones for {date}" shows that day's events with rank, score and breakdown,
 *   • "Upcoming Milestones" lists every ranked event in priority order,
 *   • the card row shows today's hourly action plan, skip list and engine notes.
 */

export type DashboardTab =
  | "Priority List"
  | "Mock Interviews"
  | "Preparation"
  | "Job Finding"
  | "Cold Outreaching"

export interface CalendarEvent {
  date: string // YYYY-MM-DD ("" when the engine could not confirm a date)
  title: string
  type: "interview" | "deadline" | "outreach" | "prep"
  time: string
  targetTab?: DashboardTab
  // ── from the priority engine ──
  rank?: number
  score?: number
  eventType?: string
  daysUntil?: number | null
  company?: string | null
  tier?: string | null
  breakdown?: Record<string, number | boolean>
  deferred?: boolean
}

interface PriorityListViewProps {
  onNavigate: (tab: DashboardTab) => void
  userId?: string
  /** Incremented by the page's "Sync with GMail" button → force a fresh ranking. */
  syncRequest?: number
  onSyncDone?: (ok: boolean, count?: number) => void
  /** Ranked events, for the page's ticker strip (null while the first ranking is loading). */
  onEvents?: (events: CalendarEvent[] | null) => void
}

interface ScoredEvent {
  eventType: string
  title: string
  company?: string | null
  company_profile?: { normalized_name: string; tier: string } | null
  date?: string | null
  time?: string | null
  priority_score: number
  score_breakdown: Record<string, number | boolean>
  days_until?: number | null
}

interface PlanResponse {
  sorted_events: ScoredEvent[]
  daily_plan: {
    focus_verdict: string
    reason: string
    hourly_breakdown: { hours: number; task: string; reason: string }[]
    skip_today: string[]
    warning: string
  }
  generated_at: string
  past_events?: string[]
  hours_studied_today?: number
  hours_available_today?: number
  sources?: {
    gmail?: { ok: boolean; emails: number; events: number; method?: string; error?: string | null }
    classroom?: { ok: boolean; courses: number; events: number; error?: string | null }
  }
}

const API = "http://localhost:8000"
const CACHE_MS = 10 * 60 * 1000
// Survives tab switches (the view unmounts) so the plan isn't recomputed every time.
let planCache: { key: string; at: number; data: PlanResponse } | null = null

const EVENT_META: Record<string, { label: string; short: string; type: CalendarEvent["type"]; tab?: DashboardTab }> = {
  placement_drive: { label: "Placement drive", short: "PD", type: "interview", tab: "Mock Interviews" },
  aptitude_test: { label: "Aptitude test", short: "AT", type: "interview", tab: "Mock Interviews" },
  college_exam: { label: "College exam", short: "EX", type: "prep", tab: "Preparation" },
  college_quiz: { label: "College quiz", short: "QZ", type: "prep", tab: "Preparation" },
  internship_deadline: { label: "Internship deadline", short: "IN", type: "deadline", tab: "Job Finding" },
  assignment: { label: "Assignment", short: "AS", type: "deadline", tab: "Preparation" },
}

const localDateStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

const dueLabel = (days?: number | null) =>
  days == null ? "Date TBC" : days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`

const tierLabel = (tier?: string | null) => (tier && tier !== "Unknown" ? tier.replace("Tier", "Tier ") : null)


export interface DailyPlanBlock {
  hours: number
  task: string
  reason: string
  tag?: string
  targetTab?: DashboardTab
}


const typeChip = (type: CalendarEvent["type"]) =>
  type === "interview"
    ? "bg-blue-100 text-blue-800"
    : type === "outreach"
      ? "bg-purple-100 text-purple-800"
      : type === "deadline"
        ? "bg-amber-100 text-amber-800"
        : "bg-emerald-100 text-emerald-800"

function breakdownText(b?: Record<string, number | boolean>): string {
  if (!b) return ""
  const parts = [`${b.weight} × ${Number(b.urgency).toFixed(2)} = ${Number(b.base ?? 0).toFixed(2)}`]
  if (b.no_study_bonus) parts.push(`+${Number(b.no_study_bonus).toFixed(2)} not studied yet`)
  if (b.urgency_bonus) parts.push(`+${Number(b.urgency_bonus).toFixed(1)} imminent`)
  if (b.company_bonus) parts.push(`+${Number(b.company_bonus).toFixed(1)} company`)
  if (b.date_unconfirmed) parts.push("date unconfirmed")
  return parts.join("  ")
}

export default function PriorityListView({ onNavigate, userId = "vanta-user", syncRequest = 0, onSyncDone, onEvents }: PriorityListViewProps) {
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(new Date())
  const [selectedDateStr, setSelectedDateStr] = useState<string>(localDateStr(new Date()))
  const [plan, setPlan] = useState<PlanResponse | null>(planCache?.key === userId ? planCache.data : null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadPlan = useCallback(
    async (force = false): Promise<boolean> => {
      if (!force && planCache && planCache.key === userId && Date.now() - planCache.at < CACHE_MS) {
        setPlan(planCache.data)
        return true
      }
      setLoading(true)
      setError(null)
      try {
        const res = await fetch(`${API}/generate-plan?user_id=${encodeURIComponent(userId)}`)
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`)
        planCache = { key: userId, at: Date.now(), data }
        setPlan(data)
        return true
      } catch (e: any) {
        setError(
          e?.message?.includes("Failed to fetch")
            ? "Priority engine offline — start the backend on :8000."
            : e?.message || "Could not compute priorities."
        )
        return false
      } finally {
        setLoading(false)
      }
    },
    [userId]
  )

  useEffect(() => {
    loadPlan(false)
  }, [loadPlan])

  useEffect(() => {
    if (!syncRequest) return
    loadPlan(true).then((ok) => onSyncDone?.(ok, planCache?.data.sorted_events.length))
  }, [syncRequest]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectDate = (date: Date | undefined) => {
    setSelectedDate(date)
    if (date) setSelectedDateStr(localDateStr(date))
  }

  // Ranked engine events → the calendar's event shape (priority order preserved).
  const rankedEvents: CalendarEvent[] = useMemo(() => {
    if (plan && plan.sorted_events && plan.sorted_events.length > 0) {
      const skip = new Set(plan.daily_plan.skip_today.map((s) => s.toLowerCase()))
      return plan.sorted_events.map((e, i) => {
        const meta = EVENT_META[e.eventType] ?? { label: e.eventType, short: "EV", type: "prep" as const }
        return {
          date: e.date && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : "",
          title: e.title,
          type: meta.type,
          time: e.time || "Any time",
          targetTab: meta.tab,
          rank: i + 1,
          score: e.priority_score,
          eventType: meta.label,
          daysUntil: e.days_until,
          company: e.company_profile?.normalized_name ?? e.company ?? null,
          tier: e.company_profile?.tier ?? null,
          breakdown: e.score_breakdown,
          deferred: skip.has(e.title.toLowerCase()),
        }
      })
    }
    return []
  }, [plan])

  useEffect(() => {
    onEvents?.(plan ? rankedEvents : null)
  }, [plan, rankedEvents]) // eslint-disable-line react-hooks/exhaustive-deps

  const todayStr = localDateStr(new Date())
  const getEventsForDate = (dateStr: string) =>
    rankedEvents.filter((ev) => ev.date === dateStr || (!ev.date && dateStr === todayStr))

  const calendarEventMarkers = useMemo(
    () =>
      rankedEvents
        .filter((ev) => ev.date)
        .map((ev) => {
          const parts = ev.date.split("-").map(Number)
          return { date: new Date(parts[0], parts[1] - 1, parts[2]), label: `#${ev.rank} ${ev.title}` }
        }),
    [rankedEvents]
  )

  // Upcoming = every ranked event, highest priority first (the engine's order).
  const upcomingEvents = rankedEvents
  const topDated = rankedEvents.find((ev) => ev.date)
  const dayEvents = getEventsForDate(selectedDateStr)
  const isToday = selectedDateStr === todayStr

  const syncedAt = plan ? new Date(plan.generated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null
  // What each source contributed (Gmail emails scanned, Classroom coursework) — shown under the calendar.
  const gm = plan?.sources?.gmail
  const cl = plan?.sources?.classroom
  const sourceLine = plan?.sources
    ? [
        gm ? (gm.ok ? `Gmail: ${gm.emails} emails scanned, ${gm.events} deadline${gm.events === 1 ? "" : "s"}` : `Gmail: ${gm.error || "not synced"}`) : null,
        cl ? (cl.ok ? `Classroom: ${cl.courses} course${cl.courses === 1 ? "" : "s"}, ${cl.events} due` : `Classroom: ${/disabled/i.test(cl.error || "") ? "API not enabled" : cl.error || "not synced"}`) : null,
      ].filter(Boolean).join(" · ")
    : null
  const sourceHint =
    gm && !gm.ok
      ? "Sign in with Google so the engine can read your placement and college emails."
      : cl && !cl.ok && /disabled/i.test(cl.error || "")
        ? "Classroom isn't connected yet: enable the Google Classroom API in Google Cloud Console for this app, then Re-rank."
        : "Nothing with a date in your recent emails or Classroom coursework. New invites and assignments appear here after a Re-rank."

  // Upcoming Events → the horizontal card carousel row (matching Priority Engine ranking).
  const upcomingEventCards: EconomicEvent[] = useMemo(() => {
    return rankedEvents.map((ev, i) => {
      let badgeText = "★"
      if (ev.company) {
        badgeText = ev.company.slice(0, 1).toUpperCase()
      } else if (ev.eventType) {
        badgeText = ev.eventType.slice(0, 2).toUpperCase()
      }

      const timeLabel = ev.time && ev.time !== "Any time" ? ev.time.split(" - ")[0] : "All Day"
      const dueTxt = ev.daysUntil != null ? dueLabel(ev.daysUntil) : ev.date ? ev.date.slice(5) : "Upcoming"
      const scoreTxt = ev.score != null ? ev.score.toFixed(2) : "10.00"
      const typeTxt =
        ev.eventType === "Placement Drive"
          ? "Placement"
          : ev.eventType?.toLowerCase().includes("aptitude")
          ? "Aptitude"
          : ev.eventType === "Technical Interview"
          ? "Interview"
          : ev.eventType === "Job Deadline" || ev.type === "deadline"
          ? "Deadline"
          : ev.eventType || ev.type || "Event"

      const impactLevel: "high" | "medium" | "low" =
        (ev.score && ev.score >= 14) || i === 0
          ? "high"
          : (ev.score && ev.score >= 9) || i < 3
          ? "medium"
          : "low"

      return {
        countryCode: "us",
        dayLabel: dueTxt,
        time: timeLabel,
        eventName: ev.title,
        actual: dueTxt,
        forecast: scoreTxt,
        prior: typeTxt,
        impact: impactLevel,
        badge: badgeText,
        onClick: () => {
          if (ev.date) {
            const parts = ev.date.split("-").map(Number)
            handleSelectDate(new Date(parts[0], parts[1] - 1, parts[2]))
          }
        },
      } as EconomicEvent
    })
  }, [rankedEvents])

  // Today's Action Plan breakdown computation
  const activeHourlyBreakdown: DailyPlanBlock[] = useMemo(() => {
    if (
      plan &&
      plan.daily_plan &&
      Array.isArray(plan.daily_plan.hourly_breakdown) &&
      plan.daily_plan.hourly_breakdown.length > 0
    ) {
      return plan.daily_plan.hourly_breakdown.map((b, i) => {
        const match = rankedEvents.find(
          (e) =>
            b.task.toLowerCase().includes(e.title.toLowerCase()) ||
            e.title.toLowerCase().includes(b.task.toLowerCase().replace(/^prepare:\s*/i, ""))
        )
        return {
          hours: b.hours,
          task: b.task,
          reason: b.reason,
          tag: match
            ? match.tier
              ? `${match.tier} Priority`
              : match.eventType || "Milestone"
            : i === 0
            ? "Top Focus"
            : "Study Block",
          targetTab:
            match?.targetTab ??
            (b.task.toLowerCase().includes("interview") || b.task.toLowerCase().includes("google")
              ? "Mock Interviews"
              : "Preparation"),
        }
      })
    }
    return []
  }, [plan, rankedEvents])

  const focusVerdict =
    plan?.daily_plan?.focus_verdict || (loading ? "Ranking your deadlines…" : "Nothing ranked yet")

  const focusReason =
    plan?.daily_plan?.reason || ""

  const skipTodayItems: string[] = plan?.daily_plan?.skip_today ?? []

  const hoursAvailable = plan?.hours_available_today ?? 8
  const totalHoursPlanned = activeHourlyBreakdown.reduce((sum, b) => sum + b.hours, 0)

  return (
    <div className="space-y-6">
      {/* 1. CALENDAR SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Calendar Component Card */}
        <div className="lg:col-span-5 xl:col-span-4 p-5 sm:p-6 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
            <div className="flex items-center gap-2">
              <CalendarIcon size={16} className="text-[#2e2a72]" />
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                Priority Calendar
              </span>
            </div>
            <button
              type="button"
              onClick={() => loadPlan(true)}
              disabled={loading}
              title="Re-rank deadlines from your latest emails"
              className="text-[11px] font-semibold text-[#2e2a72] hover:underline cursor-pointer disabled:opacity-60"
            >
              {loading ? "Ranking…" : error ? "Retry" : syncedAt ? `Ranked ${syncedAt} · Re-rank` : "Rank now"}
            </button>
          </div>
          {sourceLine && (
            <p className="text-[11px] font-medium text-neutral-500 -mt-2" title="Sources the priority engine read">
              {sourceLine}
            </p>
          )}

          <div className="flex justify-center pt-1">
            <Calendar
              mode="single"
              selected={selectedDate}
              onSelect={handleSelectDate}
              events={calendarEventMarkers}
              quickNav={true}
              className="w-full max-w-full shadow-2xs border border-neutral-200/70 rounded-2xl"
            />
          </div>

          {/* Quick Date Selectors */}
          <div className="pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const now = new Date()
                handleSelectDate(now)
              }}
              className="px-3 py-1.5 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-bold text-neutral-700 cursor-pointer transition-colors"
            >
              Select Today
            </button>
            {topDated && (
              <button
                type="button"
                onClick={() => {
                  const parts = topDated.date.split("-").map(Number)
                  handleSelectDate(new Date(parts[0], parts[1] - 1, parts[2]))
                }}
                className="px-3 py-1.5 rounded-xl bg-[#EAE9FD] hover:bg-[#dfdcfc] text-xs font-bold text-[#2e2a72] cursor-pointer transition-colors flex items-center gap-1"
                title={topDated.title}
              >
                #1 Priority ({topDated.date.slice(5)})
              </button>
            )}
          </div>

          {/* Calendar Indicators Legend */}
          <div className="pt-3 border-t border-neutral-100 text-[11px] text-neutral-500 space-y-1.5">
            <div className="font-bold text-neutral-700 text-xs mb-1">Indicators:</div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#2e2a72] inline-block" />
              <span>Selected Date Highlight</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#0ea5e9] inline-block" />
              <span>Ranked deadline (hover a day for its rank)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full border border-neutral-400 inline-block" />
              <span>Current Day Ring</span>
            </div>
            <div className="pt-1 text-neutral-400 leading-snug">
              Score = event weight × urgency (1 ÷ days left) + bonuses. Placement drives 10 · aptitude 8 · exams 6 ·
              internships 5 · quizzes 3 · assignments 2.
            </div>
          </div>
        </div>

        {/* Right Column: Day Schedule & Upcoming Milestones */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-5">
          {/* Selected Day Milestones Card */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div className="flex items-center gap-2.5">
                <Target size={18} className="text-[#2e2a72]" />
                <div>
                  <h4 className="text-sm sm:text-base font-extrabold text-neutral-900">
                    Milestones for {selectedDate ? selectedDate.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" }) : selectedDateStr}
                  </h4>
                  <span className="text-[11px] text-neutral-400 font-medium">
                    {selectedDateStr} · {dayEvents.length} scheduled items
                    {isToday && plan && ` · Focus: ${plan.daily_plan.focus_verdict}`}
                  </span>
                </div>
              </div>
            </div>

            {dayEvents.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-xl bg-neutral-50/60 border border-dashed border-neutral-200 space-y-2">
                <Clock size={24} className="mx-auto text-neutral-400" />
                <div className="text-sm font-bold text-neutral-700">
                  {loading
                    ? "Ranking your deadlines…"
                    : error
                      ? error
                      : plan && rankedEvents.length === 0
                        ? "No upcoming deadlines found in your Gmail or Classroom"
                        : "No specific milestones scheduled on this date"}
                </div>
                <p className="text-xs text-neutral-400 max-w-sm mx-auto">
                  {loading
                    ? "Reading recent placement and college emails, scoring every deadline and building today's plan."
                    : plan && rankedEvents.length === 0
                      ? sourceHint
                      : "Click on an indicator dot on the calendar to view scheduled technical screens, recruiter queries, or study sessions."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {dayEvents.map((ev, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-[#fbfbfe] border border-neutral-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-[#2e2a72]/30 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {ev.rank != null && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#2e2a72] text-white">
                            #{ev.rank}
                          </span>
                        )}
                        <span className="text-sm font-extrabold text-neutral-900">{ev.title}</span>
                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${typeChip(ev.type)}`}>
                          {ev.eventType ?? ev.type}
                        </span>
                        {ev.deferred && (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-neutral-200 text-neutral-600">
                            Defer today
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-neutral-500 font-medium flex items-center gap-2 flex-wrap">
                        <Clock size={12} className="text-neutral-400" />
                        <span>{ev.time}</span>
                        <span className="text-neutral-400">· {dueLabel(ev.daysUntil)}</span>
                        {ev.company && (
                          <span className="text-neutral-400">
                            · {ev.company}
                            {tierLabel(ev.tier) ? ` (${tierLabel(ev.tier)})` : ""}
                          </span>
                        )}
                        {ev.score != null && (
                          <span className="font-bold text-[#2e2a72]">· Score {ev.score.toFixed(2)}</span>
                        )}
                      </div>
                      {ev.breakdown && (
                        <div className="text-[11px] font-mono text-neutral-400">{breakdownText(ev.breakdown)}</div>
                      )}
                    </div>

                    {ev.targetTab && (
                      <button
                        type="button"
                        onClick={() => onNavigate(ev.targetTab!)}
                        className="px-4 py-2 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#221f57] transition-all cursor-pointer flex items-center gap-1.5 self-start sm:self-auto shrink-0 shadow-xs"
                      >
                        Launch {ev.targetTab} <ArrowRight size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Today's Action Plan Card */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#0d0c10] border border-neutral-200/80 dark:border-neutral-800 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <div className="flex items-center gap-2.5">
                <ListTodo size={18} className="text-[#2e2a72] dark:text-[#FAD5CA]" />
                <div>
                  <h4 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-neutral-100">
                    Today's Action Plan · {hoursAvailable}h available
                  </h4>
                  <span className="text-[11px] text-neutral-400 font-medium">
                    {totalHoursPlanned}h allocated across {activeHourlyBreakdown.length} high-impact study blocks
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-[#EAE9FD] dark:bg-[#2e2a72]/40 text-[#2e2a72] dark:text-[#FAD5CA]">
                AI Optimized
              </span>
            </div>

            {/* Focus & Strategic Rationale Banner */}
            <div className="p-3.5 rounded-xl bg-[#f8f7ff] dark:bg-[#16151f] border border-[#2e2a72]/15 dark:border-[#2e2a72]/30 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-[#2e2a72] text-white">
                  Today's Focus
                </span>
                <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                  {focusVerdict}
                </span>
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed pt-0.5">
                {focusReason}
              </p>
            </div>

            {/* Hourly Breakdown Blocks Grid */}
            {activeHourlyBreakdown.length === 0 && !loading && (
              <p className="text-xs text-neutral-400">No study blocks yet. They're built from your ranked deadlines.</p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeHourlyBreakdown.map((block, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl border border-neutral-200/70 dark:border-neutral-800/80 bg-[#fbfbfe] dark:bg-[#121118] hover:border-[#2e2a72]/40 dark:hover:border-[#FAD5CA]/40 transition-all flex flex-col justify-between group"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-neutral-200/60 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                        Block {idx + 1} · {block.hours}h
                      </span>
                      {block.tag && (
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-[#EAE9FD] dark:bg-[#2e2a72]/40 text-[#2e2a72] dark:text-[#FAD5CA]">
                          {block.tag}
                        </span>
                      )}
                    </div>
                    <div
                      className="text-xs font-extrabold text-neutral-900 dark:text-neutral-100 line-clamp-1 group-hover:text-[#2e2a72] dark:group-hover:text-[#FAD5CA] transition-colors"
                      title={block.task}
                    >
                      {block.task}
                    </div>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-medium mt-1 leading-snug">
                      {block.reason}
                    </p>
                  </div>

                  <div className="mt-3 pt-2 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-[11px]">
                    <span className="text-neutral-400 font-semibold flex items-center gap-1">
                      <Clock size={11} /> {block.hours} hrs scheduled
                    </span>
                    {block.targetTab && (
                      <button
                        type="button"
                        onClick={() => onNavigate(block.targetTab!)}
                        className="text-xs font-bold text-[#2e2a72] dark:text-[#FAD5CA] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        Launch {block.targetTab} <ArrowRight size={11} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Defer Today (Skip Recommendations) */}
            {skipTodayItems.length > 0 && (
              <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                    Defer Today (Protect Focus):
                  </span>
                  {skipTodayItems.map((skip, i) => (
                    <span
                      key={i}
                      className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"
                    >
                      ✕ {skip}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. UPCOMING EVENTS CAROUSEL (ranked by the priority engine) */}
      <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#0d0c10] border border-neutral-200/80 dark:border-neutral-800 shadow-2xs space-y-2">
        <EconomicCalendar
          title={`Upcoming Events · ${rankedEvents.length} items queued`}
          events={upcomingEventCards}
          columnLabels={["Due", "Score", "Type"]}
          className="p-0 max-w-full"
          layout="grid"
          footer={
            <div className="mt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-neutral-500">
              <div>
                <span className="font-bold text-neutral-800 dark:text-neutral-200">Priority Engine Telemetry:</span>{" "}
                <span>
                  Events are ranked mathematically by urgency (1 ÷ days left), event weight (Placement 10, Aptitude 8, Exams 6), and target company tier.
                </span>
              </div>
              {topDated && (
                <span className="font-semibold text-[#2e2a72] dark:text-[#FAD5CA]">
                  Next Critical Milestone: #{topDated.rank} {topDated.title} ({dueLabel(topDated.daysUntil)})
                </span>
              )}
            </div>
          }
        />
      </div>
    </div>
  )
}
