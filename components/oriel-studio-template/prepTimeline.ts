import type { ExperienceItem } from "@/components/ui/timeline-01"
import type { SavedPack } from "./CompanyPrepEngine"

/**
 * Turns a prep pack's daily/weekly plan into Preparation Timeline entries on real calendar dates:
 * Day/Week N starts from the day the pack was created, and the final entry is interview day.
 * Task keys match CompanyPrepEngine's progress keys (`${dayIndex}:${taskIndex}`) so ticking
 * on either view updates the same progress.
 */

const DAY_MS = 86_400_000

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS)
const fmt = (d: Date) => d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
const fmtShort = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "short" })

export interface PrepTimeline {
  pack: SavedPack
  items: ExperienceItem[]
  done: number
  total: number
  pct: number
  span: string
  interviewLabel: string
}

export function buildPrepTimeline(pack: SavedPack): PrepTimeline | null {
  const plan = pack.data.prep_strategy.daily_plan ?? []
  if (!plan.length) return null

  const isWeek = /^week/i.test(plan[0].day)
  const unitDays = isWeek ? 7 : 1
  const start = startOfDay(new Date(pack.createdAt))
  const daysAvailable = pack.data.prep_strategy.days_available ?? plan.length * unitDays
  const interview = addDays(start, Math.max(daysAvailable, isWeek ? 1 : plan.length))
  const today = startOfDay(new Date())
  const doneKeys = new Set(pack.progress.tasks)

  let done = 0
  let total = 0

  const items: ExperienceItem[] = plan.map((d, di) => {
    const from = addDays(start, di * unitDays)
    const to = isWeek ? addDays(from, unitDays - 1) : from
    const end = to.getTime() >= interview.getTime() ? addDays(interview, -1) : to
    const tasks = d.tasks.map((label, ti) => {
      const key = `${di}:${ti}`
      return { key, label, done: doneKeys.has(key) }
    })
    const nDone = tasks.filter((t) => t.done).length
    done += nDone
    total += tasks.length

    const allDone = tasks.length > 0 && nDone === tasks.length
    const isToday = today.getTime() >= from.getTime() && today.getTime() <= end.getTime()
    const overdue = !allDone && today.getTime() > end.getTime()

    const badges = [`${nDone}/${tasks.length} tasks`]
    if (overdue) badges.push("Behind schedule")

    return {
      title: d.focus || d.day,
      company: d.day,
      period: isWeek && end.getTime() !== from.getTime() ? `${fmtShort(from)} – ${fmtShort(end)}` : fmt(from),
      description: "",
      technologies: badges,
      tasks,
      state: allDone ? "done" : isToday ? "today" : "upcoming",
      icon: "calendar",
    }
  })

  const rounds = (pack.data.interview_process ?? []).map((r) => r.round).filter(Boolean)
  items.push({
    title: "Interview Day",
    company: `${pack.company} · ${pack.role}`,
    period: fmt(interview),
    description: rounds.length
      ? `Rounds to expect: ${rounds.join(" → ")}. Light review only — sleep well and walk in fresh.`
      : "Light review only — sleep well and walk in fresh.",
    technologies: pack.data.prep_strategy.priority_areas ?? [],
    state: today.getTime() === interview.getTime() ? "today" : "milestone",
    icon: "flag",
  })

  return {
    pack,
    items,
    done,
    total,
    pct: total ? Math.round((done / total) * 100) : 0,
    span: `${daysAvailable} day${daysAvailable === 1 ? "" : "s"} of prep`,
    interviewLabel: fmt(interview),
  }
}
