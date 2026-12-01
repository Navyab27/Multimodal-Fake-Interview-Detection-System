import React, { useState, useRef, useEffect, useCallback } from "react"
import { gsap } from "gsap"
import MockInterviewArena from "./MockInterviewArena"
import PriorityListView from "./PriorityListView"
import ResumePrepEngine, { type ProcessResult } from "./ResumePrepEngine"
import CompanyPrepEngine, { type SavedPack } from "./CompanyPrepEngine"
import { buildPrepTimeline } from "./prepTimeline"
import ColdOutreachEngine, { type OutreachResume, type OutreachTarget } from "./ColdOutreachEngine"
import Timeline from "@/components/ui/timeline-01"
import InfiniteJobMarquee from "@/components/ui/infinite-job-marquee"
import InfiniteOutreachMarquee from "@/components/ui/infinite-outreach-marquee"
import InfinitePrepMarquee from "@/components/ui/infinite-prep-marquee"
import InfiniteMockMarquee from "@/components/ui/infinite-mock-marquee"
import InfinitePriorityMarquee from "@/components/ui/infinite-priority-marquee"
import type { PriorityMarqueeItem } from "../ui/infinite-priority-marquee"
import type { CalendarEvent as PriorityCalendarEvent } from "./PriorityListView"

function Roll({ children }: { children: string }) {
  return (
    <span className="or-roll">
      <span className="or-roll-s">{children}</span>
      <span className="or-roll-t" aria-hidden="true">
        <span>{children}</span>
        <span>{children}</span>
      </span>
    </span>
  )
}

export interface VantaOSDashboardProps {
  isOpen: boolean
  onClose: () => void
  logoUrl?: string
  logoIconUrl?: string
  brand?: string
}

export const DASHBOARD_NAV_TABS = [
  "Priority List",
  "Mock Interviews",
  "Preparation",
  "Job Finding",
  "Cold Outreaching",
] as const

type DashboardTab = (typeof DASHBOARD_NAV_TABS)[number]

const BACKEND = "http://localhost:8000"

export default function VantaOSDashboard({
  isOpen,
  onClose,
  logoUrl = "/logo.webp",
  logoIconUrl = "/V Logo.webp",
  brand = "VantaOS",
}: VantaOSDashboardProps) {
  // Filled from the signed-in Google account (refreshGoogle) or edited in the profile panel.
  const [fullName, setFullName] = useState("Guest")
  const [username, setUsername] = useState("@guest")
  const [resumeName, setResumeName] = useState("")
  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const [isSaved, setIsSaved] = useState(false)
  const [activeTab, setActiveTab] = useState<DashboardTab>("Mock Interviews")
  // Shared between Job Finding (resume analysis) and Cold Outreaching (email drafts)
  const [resumeResult, setResumeResult] = useState<ProcessResult | null>(null)
  const [outreachResume, setOutreachResume] = useState<OutreachResume | null>(null)
  const [outreachTarget, setOutreachTarget] = useState<OutreachTarget | null>(null)
  // Active prep pack → Preparation Timeline
  const [prepPack, setPrepPack] = useState<SavedPack | null>(null)
  const prepControlRef = useRef<{ toggleTask: (key: string) => void } | null>(null)
  const prepTimeline = prepPack ? buildPrepTimeline(prepPack) : null
  // One resume session shared by Job Finding, Preparation and Cold Outreaching
  const sharedResume: OutreachResume | null = resumeResult
    ? { sessionId: resumeResult.sessionId, fileName: resumeResult.fileName, profile: resumeResult.profile }
    : outreachResume
  const [transitionTone, setTransitionTone] = useState<"dark" | "light">("dark")
  const [isNavigating, setIsNavigating] = useState(false)
  const [gmailSyncStatus, setGmailSyncStatus] = useState<"idle" | "syncing" | "synced">("idle")

  // "Sync with GMail" re-runs the priority engine (it reads Gmail on the backend) — the
  // Priority List reports back when the new ranking has arrived.
  const [gmailSyncNonce, setGmailSyncNonce] = useState(0)
  const [gmailSyncedCount, setGmailSyncedCount] = useState<number | null>(null)
  // Real ranked deadlines (Gmail + Classroom) for the Priority List ticker strip
  const [priorityEvents, setPriorityEvents] = useState<PriorityCalendarEvent[] | null>(null)
  const priorityTicker: PriorityMarqueeItem[] = priorityEvents === null
    ? [{ id: "sync", badge: "PRIORITY ENGINE", questionOrProblem: "Syncing your Gmail and Classroom deadlines…", metric: "", statusBadge: "Syncing" }]
    : priorityEvents.length === 0
      ? [{ id: "none", badge: "PRIORITY ENGINE", questionOrProblem: "No upcoming deadlines in your Gmail or Classroom", metric: "", statusBadge: "All clear" }]
      : priorityEvents.slice(0, 10).map((e, i) => ({
          id: `pe-${i}`,
          badge: (e.eventType || "DEADLINE").toUpperCase(),
          company: e.company || undefined,
          questionOrProblem: e.title,
          metric: e.date
            ? new Date(`${e.date}T00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) + (e.time && e.time !== "Any time" ? ` · ${e.time}` : "")
            : "Date unconfirmed",
          statusBadge: `#${e.rank}${typeof e.score === "number" ? ` · ${e.score.toFixed(1)}` : ""}`,
        }))

  // ── Google sign-in (backend /auth/google/*, keys in backend/.env) ─────────────
  const [google, setGoogle] = useState<{
    configured: boolean
    connected: boolean
    profile?: { email?: string; name?: string; picture?: string } | null
    error?: string
  } | null>(null)
  const [googleNotice, setGoogleNotice] = useState<string | null>(null)
  const refreshGoogle = useCallback(async () => {
    try {
      const r = await fetch(`${BACKEND}/auth/google/status`)
      if (!r.ok) throw new Error()
      const st = await r.json()
      setGoogle(st)
      if (st.connected && st.profile) {
        if (st.profile.name) setFullName(st.profile.name)
        if (st.profile.email) setUsername("@" + String(st.profile.email).split("@")[0])
      }
      if (st.error) setGoogleNotice(st.error)
    } catch {
      setGoogle(null) // backend offline
    }
  }, [])
  useEffect(() => {
    if (!isOpen) return
    refreshGoogle()
    // Returning from Google's consent screen: ?google=connected | ?google=error&reason=…
    const params = new URLSearchParams(window.location.search)
    const g = params.get("google")
    if (g) {
      setGoogleNotice(g === "connected" ? "Google account connected — Gmail sync is on." : `Google sign-in failed: ${params.get("reason") || "unknown error"}`)
      params.delete("google")
      params.delete("reason")
      const qs = params.toString()
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash)
      setActiveTab("Priority List") // the Gmail button + status message live there
    }
  }, [isOpen, refreshGoogle])
  const connectGoogle = () => {
    window.location.href = `${BACKEND}/auth/google/login?return_to=${encodeURIComponent(window.location.origin)}`
  }
  const disconnectGoogle = async () => {
    try {
      await fetch(`${BACKEND}/auth/google/logout`, { method: "POST" })
    } finally {
      setGoogleNotice("Google account disconnected.")
      refreshGoogle()
    }
  }

  const handleSyncGmail = () => {
    if (gmailSyncStatus === "syncing") return
    if (google && !google.configured) {
      setGoogleNotice("Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to backend/.env, then click again.")
      return
    }
    if (google && !google.connected) return connectGoogle()
    setGoogleNotice(null)
    setGmailSyncStatus("syncing")
    setGmailSyncNonce((n) => n + 1)
  }
  const handleGmailSyncDone = (ok: boolean, count?: number) => {
    setGmailSyncStatus(ok ? "synced" : "idle")
    setGmailSyncedCount(ok ? count ?? null : null)
    if (ok) setTimeout(() => setGmailSyncStatus("idle"), 4000)
  }

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("vanta.theme")
      if (saved) return saved === "dark"
    }
    return true
  })

  const toggleDark = () => {
    setIsDark((prev) => {
      const next = !prev
      try {
        localStorage.setItem("vanta.theme", next ? "dark" : "light")
      } catch {}
      return next
    })
  }

  const profileRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const jumpRef = useRef<HTMLDivElement>(null)
  const discRef = useRef<HTMLDivElement>(null)
  const logoRef = useRef<HTMLDivElement>(null)

  // Close profile dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false)
      }
    }
    if (isProfileOpen) {
      document.addEventListener("mousedown", handleClickOutside)
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [isProfileOpen])

  // Close dashboard on ESC
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isProfileOpen) {
          setIsProfileOpen(false)
        } else {
          onClose()
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, isProfileOpen, onClose])

  // Prevent body scroll when dashboard is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden"
    } else {
      document.body.style.overflow = ""
    }
    return () => {
      document.body.style.overflow = ""
    }
  }, [isOpen])

  if (!isOpen) return null

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setResumeName(e.target.files[0].name)
    }
  }

  const handleSave = () => {
    setIsSaved(true)
    setTimeout(() => {
      setIsSaved(false)
      setIsProfileOpen(false)
    }, 650)
  }

  // Signature VantaOS Disc Sweep & Screen Animation (Alternating Black / White)
  const handleTabSwitch = (targetTab: DashboardTab) => {
    if (targetTab === activeTab || isNavigating) return
    setIsNavigating(true)

    // Alternate tone between dark (#0b0b0c) and light (#ffffff)
    const nextTone = transitionTone === "dark" ? "light" : "dark"
    setTransitionTone(nextTone)

    const ov = jumpRef.current
    const disc = discRef.current
    const logoEl = logoRef.current

    if (!ov || !disc || !logoEl) {
      setActiveTab(targetTab)
      setIsNavigating(false)
      return
    }

    const maxDim = Math.max(window.innerWidth, window.innerHeight)
    const isDark = nextTone === "dark"

    // Set colors for this sweep
    disc.style.backgroundColor = isDark ? "#0b0b0c" : "#ffffff"
    const img = logoEl.querySelector("img")
    if (img) {
      img.style.filter = isDark ? "brightness(0) invert(1)" : "none"
    }
    const label = logoEl.querySelector(".vanta-jump-label") as HTMLElement | null
    if (label) {
      label.style.color = isDark ? "#ffffff" : "#0b0b0c"
    }
    const sub = logoEl.querySelector(".vanta-jump-sub") as HTMLElement | null
    if (sub) {
      sub.style.color = isDark ? "#a1a1aa" : "#71717a"
    }

    const marqueeRows = ov.querySelectorAll<HTMLElement>(".vanta-flash-row")

    const tl = gsap.timeline({
      onComplete: () => {
        setIsNavigating(false)
      },
    })

    // 1. Reveal overlay container
    tl.set(ov, { autoAlpha: 1 })

    // 2. Disc sweeps across screen from left
    tl.fromTo(
      disc,
      { x: -2.3 * maxDim, opacity: 1 },
      { x: 0, duration: 0.42, ease: "power3.out" },
      0
    )

    // 3. Staggered marquee rows racing across horizontally
    if (marqueeRows && marqueeRows.length > 0) {
      marqueeRows.forEach((row, i) => {
        tl.fromTo(
          row,
          { xPercent: i % 2 === 0 ? -30 : 15 },
          { xPercent: i % 2 === 0 ? 10 : -35, duration: 0.85, ease: "none" },
          0
        )
      })
    }

    // 4. Logo scales and fades in cleanly
    tl.fromTo(
      logoEl,
      { scale: 0.82, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.35, ease: "power2.out" },
      0.15
    )

    // 5. At apex (0.42s), seamlessly switch the dashboard tab
    tl.call(
      () => {
        setActiveTab(targetTab)
      },
      [],
      0.42
    )

    // 6. Smoothly fade out overlay revealing the new module view
    tl.to(
      ov,
      { autoAlpha: 0, duration: 0.38, ease: "power2.inOut" },
      0.65
    )
  }

  return (
    <div
      className={`fixed inset-0 z-[120] flex flex-col overflow-hidden animate-fadeIn font-sans transition-colors duration-200 ${
        isDark ? "vanta-dark dark bg-[#000000] text-[#f7c3b4]" : "bg-[#fbfbfe] text-neutral-900"
      }`}
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
    >
      {/* Top Bar: Landing Page Style Navigation Bar */}
      <header className={`h-20 px-6 sm:px-10 flex items-center justify-between border-b relative z-20 shrink-0 transition-colors ${
        isDark ? "bg-[#050505] border-[#2c2225]" : "bg-white border-neutral-200/70"
      }`}>
        {/* Left: VantaOS Logo */}
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault()
            onClose()
          }}
          className="flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-85"
          aria-label={`${brand} home`}
          title="Return to landing page"
        >
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={brand}
              className={`h-8 sm:h-9 w-auto object-contain transition-all ${
                isDark ? "brightness-0 invert drop-shadow-[0_0_8px_rgba(255,255,255,0.4)]" : ""
              }`}
            />
          ) : (
            <span className={`text-xl sm:text-2xl font-bold tracking-tight ${
              isDark ? "text-white" : "text-neutral-900"
            }`}>
              {brand}
            </span>
          )}
        </a>

        {/* Center: Nav links (Priority List, Mock Interviews, Preparation, Job Finding, Cold Outreaching) */}
        <nav className="hidden md:flex items-center gap-5 lg:gap-7 absolute left-1/2 -translate-x-1/2">
          {DASHBOARD_NAV_TABS.map((tab) => {
            const isActive = activeTab === tab
            return (
              <button
                key={tab}
                type="button"
                className={`or-rl text-[13.5px] lg:text-[14.5px] transition-colors cursor-pointer bg-transparent border-0 p-0 ${
                  isActive
                    ? isDark
                      ? "font-bold text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.4)]"
                      : "font-bold text-[#0b0b0c]"
                    : isDark
                      ? "font-medium text-white/75 hover:text-white"
                      : "font-medium text-neutral-500 hover:text-neutral-950"
                }`}
                onClick={() => handleTabSwitch(tab)}
              >
                <Roll>{tab}</Roll>
              </button>
            )
          })}
        </nav>

        {/* Right: Theme Toggle + User Profile Chip */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          {/* Dark Mode Toggle Button */}
          <button
            type="button"
            onClick={toggleDark}
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            className={`p-2 sm:px-3 sm:py-2 rounded-full border transition-all cursor-pointer flex items-center gap-2 text-xs font-semibold ${
              isDark
                ? "bg-[#16141a] border-white/20 text-white hover:bg-[#252028] shadow-[0_0_12px_-2px_rgba(255,255,255,0.2)]"
                : "bg-white border-neutral-200 text-neutral-700 hover:bg-neutral-100 shadow-2xs"
            }`}
          >
            {isDark ? (
              <>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-[#f7c3b4]">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
                <span className="hidden sm:inline text-[11.5px] font-bold text-white">Dark</span>
              </>
            ) : (
              <>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-neutral-700">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
                <span className="hidden sm:inline text-[11.5px] font-medium text-neutral-700">Light</span>
              </>
            )}
          </button>

          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setIsProfileOpen((prev) => !prev)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "10px",
                border: isDark ? "1.5px solid rgba(255, 255, 255, 0.22)" : "1.5px solid #2e2a72",
                borderRadius: "9999px",
                padding: "6px 14px 6px 8px",
                backgroundColor: isProfileOpen
                  ? (isDark ? "#201c24" : "#EAE9FD")
                  : (isDark ? "#121014" : "#ffffff"),
                color: isDark ? "#ffffff" : "#2e2a72",
                cursor: "pointer",
                transition: "all 0.2s ease",
              }}
              aria-expanded={isProfileOpen}
              aria-label="Toggle user profile"
            >
              {/* Small Avatar */}
              <div
                style={{
                  width: "32px",
                  height: "32px",
                  borderRadius: "50%",
                  overflow: "hidden",
                  border: isDark ? "1.5px solid rgba(255, 255, 255, 0.25)" : "1.5px solid #2e2a72",
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: isDark ? "#1b171c" : "#f3f4f6",
                }}
              >
                <img
                  src={google?.connected && google.profile?.picture ? google.profile.picture : "/avatar.webp"}
                  alt={fullName}
                  referrerPolicy="no-referrer"
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              </div>

              {/* Name + Handle */}
              <div style={{ display: "flex", flexDirection: "column", textAlign: "left" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <span style={{ fontWeight: 700, fontSize: "13px", color: isDark ? "#ffffff" : "#2e2a72", lineHeight: 1.1 }}>
                    {fullName}
                  </span>
                  <svg
                    viewBox="0 0 24 24"
                    width="12"
                    height="12"
                    fill="none"
                    stroke={isDark ? "#ffffff" : "#2e2a72"}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{
                      transition: "transform 0.2s ease",
                      transform: isProfileOpen ? "rotate(180deg)" : "none",
                    }}
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>
                <span style={{ fontSize: "10.5px", color: isDark ? "rgba(255, 255, 255, 0.7)" : "#6b7280", lineHeight: 1.1 }}>
                  {username}
                </span>
              </div>
            </button>

            {/* Compact Profile Modal Dropdown */}
            {isProfileOpen && (
              <div className={`absolute right-0 top-full mt-2 w-[320px] sm:w-[350px] rounded-2xl border-2 p-5 z-50 animate-fadeIn text-left ${
                isDark
                  ? "bg-[#0d0b0f] border-[#f7c3b4]/40 text-[#f7c3b4] shadow-[0_16px_40px_rgba(0,0,0,0.8)]"
                  : "bg-white border-[#2e2a72] text-neutral-900 shadow-[0_16px_40px_rgba(46,42,114,0.15)]"
              }`}>
                {/* Header */}
                <div className={`flex items-center justify-between pb-3 border-b ${
                  isDark ? "border-[#2c2225] text-[#f7c3b4]" : "border-neutral-100 text-[#2e2a72]"
                }`}>
                  <div className="flex items-center gap-2">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="7" r="4" />
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    </svg>
                    <h3 className={`font-extrabold text-xs tracking-wider uppercase ${
                      isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"
                    }`}>
                      USER PROFILE
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsProfileOpen(false)}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                      isDark
                        ? "text-[#d8c3c0] hover:text-[#f7c3b4] hover:bg-[#25181c]"
                        : "text-neutral-400 hover:text-[#2e2a72] hover:bg-[#EAE9FD]/40"
                    }`}
                    aria-label="Close profile modal"
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>

                {/* Form Content */}
                <div className="pt-3.5 space-y-3.5">
                  {/* Full Name Input */}
                  <div className="space-y-1">
                    <label className={`block text-[10px] font-extrabold uppercase tracking-wider ${
                      isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"
                    }`}>
                      FULL NAME:
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border font-semibold text-xs focus:outline-none transition-all ${
                        isDark
                          ? "bg-[#16141a] border-white/20 text-white focus:border-[#f7c3b4] focus:ring-1 focus:ring-[#f7c3b4]"
                          : "bg-white border-neutral-200 text-neutral-900 focus:border-[#2e2a72] focus:ring-1 focus:ring-[#2e2a72]"
                      }`}
                      placeholder="Your Full Name"
                    />
                  </div>

                  {/* Username Handle Input */}
                  <div className="space-y-1">
                    <label className={`block text-[10px] font-extrabold uppercase tracking-wider ${
                      isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"
                    }`}>
                      USERNAME HANDLE:
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border font-semibold text-xs focus:outline-none transition-all ${
                        isDark
                          ? "bg-[#16141a] border-white/20 text-white focus:border-[#f7c3b4] focus:ring-1 focus:ring-[#f7c3b4]"
                          : "bg-white border-neutral-200 text-neutral-900 focus:border-[#2e2a72] focus:ring-1 focus:ring-[#2e2a72]"
                      }`}
                      placeholder="@handle"
                    />
                  </div>

                  {/* Resume Upload Dropzone */}
                  <div className="space-y-1">
                    <label className={`block text-[10px] font-extrabold uppercase tracking-wider ${
                      isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"
                    }`}>
                      RESUME UPLOAD:
                    </label>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileChange}
                      accept=".pdf,.doc,.docx"
                      className="hidden"
                    />
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className={`w-full p-3 rounded-xl border-2 border-dashed cursor-pointer transition-all flex items-center justify-between gap-2 ${
                        isDark
                          ? "border-[#f7c3b4]/30 hover:border-[#f7c3b4] bg-[#25181c]/40 hover:bg-[#25181c]/70"
                          : "border-[#2e2a72]/30 hover:border-[#2e2a72] bg-[#EAE9FD]/20 hover:bg-[#EAE9FD]/35"
                      }`}
                    >
                      <div className="flex items-center gap-2 overflow-hidden">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={isDark ? "#f7c3b4" : "#2e2a72"} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                          <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                          <polyline points="14 2 14 8 20 8" />
                        </svg>
                        <span className={`text-xs font-bold truncate max-w-[170px] ${isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"}`} title={resumeName}>
                          {resumeName || "Upload resume (PDF)"}
                        </span>
                      </div>
                      <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-lg shrink-0 shadow-2xs border ${
                        isDark
                          ? "bg-[#18151c] border-[#f7c3b4]/40 text-[#f7c3b4]"
                          : "bg-white border-[#2e2a72]/30 text-[#2e2a72]"
                      }`}>
                        Upload
                      </span>
                    </div>
                  </div>

                  {/* Google account */}
                  <div className="space-y-1">
                    <label className={`block text-[10px] font-extrabold uppercase tracking-wider ${
                      isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"
                    }`}>
                      GOOGLE ACCOUNT:
                    </label>
                    <div className={`w-full p-3 rounded-xl border flex items-center justify-between gap-2 text-xs font-bold ${
                      isDark ? "border-[#f7c3b4]/30 text-[#f7c3b4]" : "border-[#2e2a72]/30 text-[#2e2a72]"
                    }`}>
                      <span className="truncate max-w-[170px]">
                        {google === null
                          ? "Backend offline"
                          : !google.configured
                            ? "Keys missing in backend/.env"
                            : google.connected
                              ? google.profile?.email || "Connected"
                              : "Not connected"}
                      </span>
                      {google?.configured && (
                        <button
                          type="button"
                          onClick={google.connected ? disconnectGoogle : connectGoogle}
                          className="text-[10px] font-extrabold underline cursor-pointer shrink-0"
                        >
                          {google.connected ? "Disconnect" : "Connect"}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Save Changes Button */}
                  <div className="pt-1.5">
                    <button
                      type="button"
                      onClick={handleSave}
                      style={{
                        backgroundColor: isDark ? "#f7c3b4" : "#EAE9FD",
                        border: isDark ? "2px solid #f7c3b4" : "2px solid #2e2a72",
                        borderRadius: "9999px",
                        padding: "12px 24px",
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        color: isDark ? "#0b090a" : "#171717",
                        fontSize: "14px",
                        fontWeight: 700,
                        cursor: "pointer",
                        boxSizing: "border-box",
                        lineHeight: 1,
                        transition: "all 0.15s ease",
                      }}
                      className={isDark ? "hover:brightness-105 active:scale-[0.98]" : "hover:bg-[#dfdcfc] active:scale-[0.98]"}
                    >
                      {isSaved ? (
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={isDark ? "#0b090a" : "#171717"} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={isDark ? "#0b090a" : "#171717"} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                        </svg>
                      )}
                      <span>{isSaved ? "Saved Successfully!" : "Save Changes"}</span>
                    </button>
                  </div>

                  {/* Clean Divider Line */}
                  <div style={{ height: "1px", backgroundColor: isDark ? "#2c2225" : "#e5e7eb", margin: "10px 0" }} />

                  {/* Sign out button */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileOpen(false)
                      onClose()
                    }}
                    style={{
                      backgroundColor: isDark ? "#16141a" : "#EAE9FD",
                      border: isDark ? "2px solid rgba(255, 255, 255, 0.2)" : "2px solid #2e2a72",
                      borderRadius: "9999px",
                      padding: "12px 24px",
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      color: isDark ? "#ffffff" : "#171717",
                      fontSize: "14px",
                      fontWeight: 600,
                      cursor: "pointer",
                      boxSizing: "border-box",
                      lineHeight: 1,
                      transition: "all 0.15s ease",
                    }}
                    className={isDark ? "hover:bg-[#251e22] active:scale-[0.98]" : "hover:bg-[#dfdcfc] active:scale-[0.98]"}
                  >
                    <span>Sign out of VantaOS</span>
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={isDark ? "#ffffff" : "#171717"} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                      <polyline points="16 17 21 12 16 7" />
                      <line x1="21" y1="12" x2="9" y2="12" />
                    </svg>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Horizontal Navigation Bar */}
      <div className={`md:hidden flex items-center gap-2 overflow-x-auto px-4 py-2.5 border-b shrink-0 no-scrollbar transition-colors ${
        isDark ? "bg-[#050505] border-[#2c2225]" : "bg-white border-neutral-200/70"
      }`}>
        {DASHBOARD_NAV_TABS.map((tab) => {
          const isActive = activeTab === tab
          return (
            <button
              key={tab}
              type="button"
              onClick={() => handleTabSwitch(tab)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                isActive
                  ? isDark
                    ? "bg-[#f7c3b4] text-[#0b090a] shadow-xs font-black"
                    : "bg-[#2e2a72] text-white shadow-xs"
                  : isDark
                    ? "bg-[#18151c] text-white/80 hover:text-white"
                    : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
              }`}
            >
              {tab}
            </button>
          )
        })}
      </div>

      {/* Main Surface: Dynamic Views for each Dashboard Module */}
      <main
        className={`flex-1 min-h-0 overflow-y-auto p-6 sm:p-10 relative overscroll-contain transition-colors ${
          isDark ? "bg-[#000000]" : "bg-[#fbfbfe]"
        }`}
        style={{
          WebkitOverflowScrolling: "touch",
          overflowY: "auto",
        }}
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
      >
        <div className="max-w-6xl mx-auto space-y-8 animate-fadeIn">
          {/* Active Tab View Header */}
          {activeTab === "Job Finding" ? (
            <div className="w-full space-y-6 pt-2 pb-4">
              {/* Centered Job Finding Header */}
              <div className="flex flex-col items-center text-center space-y-3 max-w-2xl mx-auto">
                <div className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full shadow-2xs ${
                  isDark ? "bg-[#24171a] border border-[#f7c3b4]/30" : "bg-[#EAE9FD] border border-[#2e2a72]/20"
                }`}>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className={`text-xs font-semibold ${isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"}`}>1,400+ Live Tech Roles</span>
                </div>
                <h1 className={`text-3xl sm:text-4xl md:text-5xl font-black tracking-tight ${
                  isDark ? "text-[#f7c3b4]" : "text-neutral-900"
                }`}>
                  Job Finding
                </h1>
                <p className={`text-xs sm:text-sm leading-relaxed ${
                  isDark ? "text-white/90" : "text-neutral-500"
                }`}>
                  Discover high-signal algorithmic matches calibrated to your engineering stack. Upload your resume to unlock instant role-fit scoring, skill gap diagnostics, and direct hiring pipelines.
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById("resume-prep-engine")?.scrollIntoView({ behavior: "smooth", block: "start" })
                    }}
                    className={`px-5 py-2.5 rounded-xl text-xs font-black shadow-md active:scale-[0.98] transition-all flex items-center gap-2 cursor-pointer ${
                      isDark
                        ? "bg-[#f7c3b4] text-[#0b090a] hover:bg-[#fad5ca] shadow-[0_0_20px_-3px_rgba(247,195,180,0.5)]"
                        : "bg-[#2e2a72] text-white hover:bg-[#232057]"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                    <span>Analyze Resume for Matching</span>
                  </button>
                </div>
              </div>

              {/* Below Centered Header: End-to-End Thin Scrolling Marquee */}
              <div className="-mx-6 sm:-mx-10 w-[calc(100%+3rem)] sm:w-[calc(100%+5rem)] overflow-hidden pt-2 pb-1">
                <InfiniteJobMarquee />
              </div>
            </div>
          ) : activeTab === "Cold Outreaching" ? (
            <div className="w-full space-y-6 pt-2 pb-4 font-outfit">
              {/* Centered Cold Outreaching Header */}
              <div className="flex flex-col items-center text-center space-y-3 max-w-2xl mx-auto">
                <div className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full shadow-2xs ${
                  isDark ? "bg-[#24171a] border border-[#f7c3b4]/30" : "bg-[#EAE9FD] border border-[#2e2a72]/20"
                }`}>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className={`text-xs font-semibold ${isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"}`}>Multi-Touch Executive Campaigns</span>
                </div>
                <h1 className={`font-outfit text-3xl sm:text-4xl md:text-5xl font-semibold tracking-[-1.5px] leading-tight ${
                  isDark ? "text-[#f7c3b4]" : "text-[#18280E]"
                }`}>
                  Cold Outreaching
                </h1>
                <p className={`text-xs sm:text-sm leading-relaxed max-w-xl mx-auto ${
                  isDark ? "text-white/90" : "text-neutral-500"
                }`}>
                  AI-written cold emails grounded in your resume and each company's latest news — research engineering decision-makers, craft personalized proof-of-work angles, and track multi-touch follow-ups.
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById("outreach-form")?.scrollIntoView({ behavior: "smooth", block: "start" })
                    }}
                    className={`px-5 py-2.5 rounded-xl text-xs font-black shadow-md active:scale-[0.98] transition-all flex items-center gap-2 cursor-pointer ${
                      isDark
                        ? "bg-[#f7c3b4] text-[#0b090a] hover:bg-[#fad5ca] shadow-[0_0_20px_-3px_rgba(247,195,180,0.5)]"
                        : "bg-[#2e2a72] text-white hover:bg-[#232057]"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    <span>Draft New Campaign</span>
                  </button>
                </div>
              </div>

              {/* Below Centered Header: End-to-End Thin Scrolling Marquee */}
              <div className="-mx-6 sm:-mx-10 w-[calc(100%+3rem)] sm:w-[calc(100%+5rem)] overflow-hidden pt-2 pb-1">
                <InfiniteOutreachMarquee />
              </div>
            </div>
          ) : activeTab === "Preparation" ? (
            <div className="w-full space-y-6 pt-2 pb-4 font-outfit">
              {/* Centered Preparation Header */}
              <div className="flex flex-col items-center text-center space-y-3 max-w-2xl mx-auto">
                <div className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full shadow-2xs ${
                  isDark ? "bg-[#24171a] border border-[#f7c3b4]/30" : "bg-[#EAE9FD] border border-[#2e2a72]/20"
                }`}>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className={`text-xs font-semibold ${isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"}`}>Targeted Company Packs · LeetCode & System Design</span>
                </div>
                <h1 className={`font-outfit text-3xl sm:text-4xl md:text-5xl font-semibold tracking-[-1.5px] leading-tight ${
                  isDark ? "text-[#f7c3b4]" : "text-[#18280E]"
                }`}>
                  Preparation
                </h1>
                <p className={`text-xs sm:text-sm leading-relaxed max-w-xl mx-auto ${
                  isDark ? "text-white/90" : "text-neutral-500"
                }`}>
                  Generate personalized company prep packs, LeetCode challenge sets, system design rubrics, and day-by-day roadmap timelines tailored to any target company.
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById("prep-builder")?.scrollIntoView({ behavior: "smooth", block: "start" })
                    }}
                    className={`px-5 py-2.5 rounded-xl text-xs font-black shadow-md active:scale-[0.98] transition-all flex items-center gap-2 cursor-pointer ${
                      isDark
                        ? "bg-[#f7c3b4] text-[#0b090a] hover:bg-[#fad5ca] shadow-[0_0_20px_-3px_rgba(247,195,180,0.5)]"
                        : "bg-[#2e2a72] text-white hover:bg-[#232057]"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                      <line x1="12" y1="18" x2="12" y2="12" />
                      <line x1="9" y1="15" x2="15" y2="15" />
                    </svg>
                    <span>Build Prep Pack</span>
                  </button>
                </div>
              </div>

              {/* Below Centered Header: End-to-End Thin Scrolling Marquee */}
              <div className="-mx-6 sm:-mx-10 w-[calc(100%+3rem)] sm:w-[calc(100%+5rem)] overflow-hidden pt-2 pb-1">
                <InfinitePrepMarquee />
              </div>
            </div>
          ) : activeTab === "Mock Interviews" ? (
            <div className="w-full space-y-6 pt-2 pb-4 font-outfit">
              {/* Centered Mock Interviews Header */}
              <div className="flex flex-col items-center text-center space-y-3 max-w-2xl mx-auto">
                <div className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full shadow-2xs ${
                  isDark ? "bg-[#24171a] border border-[#f7c3b4]/30" : "bg-[#EAE9FD] border border-[#2e2a72]/20"
                }`}>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className={`text-xs font-semibold ${isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"}`}>
                    Adaptive AI Simulation · Real-time Rubric Calibration
                  </span>
                </div>
                <h1 className={`font-outfit text-3xl sm:text-4xl md:text-5xl font-semibold tracking-[-1.5px] leading-tight ${
                  isDark ? "text-[#f7c3b4]" : "text-[#18280E]"
                }`}>
                  Mock Interviews
                </h1>
                <p className={`text-xs sm:text-sm leading-relaxed max-w-xl mx-auto ${
                  isDark ? "text-white/90" : "text-neutral-500"
                }`}>
                  Adaptive multi-agent mock interview simulation tailored to top-tier engineering rubrics, live coding compiler, and ProctorFocus intelligence.
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById("mock-arena")?.scrollIntoView({ behavior: "smooth", block: "start" })
                    }}
                    className={`px-5 py-2.5 rounded-xl text-xs font-black shadow-md active:scale-[0.98] transition-all flex items-center gap-2 cursor-pointer ${
                      isDark
                        ? "bg-[#f7c3b4] text-[#0b090a] hover:bg-[#fad5ca] shadow-[0_0_20px_-3px_rgba(247,195,180,0.5)]"
                        : "bg-[#2e2a72] text-white hover:bg-[#232057]"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="5 3 19 12 5 21 5 3" />
                    </svg>
                    <span>Start New Simulation</span>
                  </button>
                </div>
              </div>

              {/* Below Centered Header: End-to-End Thin Scrolling Marquee */}
              <div className="-mx-6 sm:-mx-10 w-[calc(100%+3rem)] sm:w-[calc(100%+5rem)] overflow-hidden pt-2 pb-1">
                <InfiniteMockMarquee />
              </div>
            </div>
          ) : (
            <div className="w-full space-y-6 pt-2 pb-4 font-outfit">
              {/* Centered Priority List Header */}
              <div className="flex flex-col items-center text-center space-y-3 max-w-2xl mx-auto">
                <div className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full shadow-2xs ${
                  isDark ? "bg-[#24171a] border border-[#f7c3b4]/30" : "bg-[#EAE9FD] border border-[#2e2a72]/20"
                }`}>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className={`text-xs font-semibold ${isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"}`}>
                    Automated Milestone Engine · Live Calendar Sync
                  </span>
                </div>
                <h1 className={`font-outfit text-3xl sm:text-4xl md:text-5xl font-semibold tracking-[-1.5px] leading-tight ${
                  isDark ? "text-[#f7c3b4]" : "text-[#18280E]"
                }`}>
                  Priority List
                </h1>
                <p className={`text-xs sm:text-sm leading-relaxed max-w-xl mx-auto ${
                  isDark ? "text-white/90" : "text-neutral-500"
                }`}>
                  Every placement and college deadline from your inbox, scored by weight, urgency and company — with today's study plan built around what matters most.
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleSyncGmail}
                    disabled={gmailSyncStatus === "syncing"}
                    className={`px-5 py-2.5 rounded-xl text-xs font-black shadow-md active:scale-[0.98] transition-all flex items-center gap-2 cursor-pointer ${
                      isDark
                        ? "bg-[#f7c3b4] text-[#0b090a] hover:bg-[#fad5ca] shadow-[0_0_20px_-3px_rgba(247,195,180,0.5)]"
                        : "bg-[#2e2a72] text-white hover:bg-[#232057]"
                    } ${gmailSyncStatus === "syncing" ? "opacity-80 cursor-wait" : ""}`}
                  >
                    {gmailSyncStatus === "syncing" ? (
                      <>
                        <svg className="animate-spin w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                        <span>Syncing with GMail...</span>
                      </>
                    ) : gmailSyncStatus === "synced" ? (
                      <>
                        <svg className="w-4 h-4 text-emerald-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span>
                          Synced with GMail{gmailSyncedCount != null ? ` (${gmailSyncedCount} deadline${gmailSyncedCount === 1 ? "" : "s"} ranked)` : ""}
                        </span>
                      </>
                    ) : (
                      <>
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48">
                          <path fill="#4caf50" d="M45,16.2l-5,2.75l-5,4.75L35,40h7c1.657,0,3-1.343,3-3V16.2z"/>
                          <path fill="#1e88e5" d="M3,16.2l3.614,1.71L13,23.7V40H6c-1.657,0-3-1.343-3-3V16.2z"/>
                          <polygon fill="#e53935" points="35,11.2 24,19.45 13,11.2 12,17 13,23.7 24,31.95 35,23.7 36,17"/>
                          <path fill="#c62828" d="M3,12.298V16.2l10,7.5V11.2L8.277,7.658C6.18,6.085,3,7.568,3,10.177C3,10.902,3.376,11.583,3,12.298z"/>
                          <path fill="#fbc02d" d="M45,12.298V16.2l-10,7.5V11.2l4.723-3.542C41.82,6.085,45,7.568,45,10.177C45,10.902,44.624,11.583,45,12.298z"/>
                        </svg>
                        <span>{google?.configured && !google.connected ? "Connect GMail" : "Sync with GMail"}</span>
                      </>
                    )}
                  </button>
                </div>
                {googleNotice && (
                  <p className={`text-[11px] font-semibold ${isDark ? "text-white/80" : "text-neutral-500"}`}>{googleNotice}</p>
                )}
              </div>

              {/* Below Centered Header: End-to-End Thin Scrolling Marquee */}
              <div className="-mx-6 sm:-mx-10 w-[calc(100%+3rem)] sm:w-[calc(100%+5rem)] overflow-hidden pt-2 pb-1">
                <InfinitePriorityMarquee items={priorityTicker} />
              </div>
            </div>
          )}

          {/* Tab 0: Priority List View */}
          {activeTab === "Priority List" && (
            <PriorityListView
              onNavigate={handleTabSwitch}
              userId={username.replace(/^@/, "") || "vanta-user"}
              syncRequest={gmailSyncNonce}
              onSyncDone={handleGmailSyncDone}
              onEvents={setPriorityEvents}
            />
          )}

          {/* Tab 1: Mock Interviews View (ReqruitIQ Dual-Engine: Question Asker + Proctoring Focus Engine) */}
          {activeTab === "Mock Interviews" && (
            <MockInterviewArena candidateName={google?.connected && google.profile?.name ? google.profile.name : fullName === "Guest" ? "" : fullName} />
          )}

          {/* Tab 2: Preparation View */}
          {activeTab === "Preparation" && (
            <div className="space-y-8">
              {/* Company Intel & Smart Prep Engine (ReqruitIQ — see docs/company-prep.md) */}
              <CompanyPrepEngine
                resume={sharedResume}
                onResume={setOutreachResume}
                onActivePackChange={setPrepPack}
                controlRef={prepControlRef}
                onDraftEmail={(company, role) => {
                  setOutreachTarget({ company, role, nonce: Date.now() })
                  handleTabSwitch("Cold Outreaching")
                }}
                timelineSlot={
                  /* Preparation Timeline — the active prep pack's plan laid out on real dates */
                  <div id="prep-timeline" className={`rounded-3xl border shadow-2xs overflow-hidden scroll-mt-6 transition-colors ${
                    isDark ? "bg-[#0d0b0f] border-[#f7c3b4]/15" : "bg-white border-neutral-200/80"
                  }`}>
                    <div className={`px-6 sm:px-10 pt-8 pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-4 ${
                      isDark ? "border-[#2c2225]" : "border-neutral-100"
                    }`}>
                      <div>
                        <div className={`inline-flex items-center gap-2 px-3 py-0.5 rounded-full mb-2 ${
                          isDark ? "bg-[#24171a] border border-[#f7c3b4]/30" : "bg-[#EAE9FD] border border-[#2e2a72]/20"
                        }`}>
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          <span className={`text-[10px] font-black uppercase tracking-wider ${
                            isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"
                          }`}>
                            PREPARATION TIMELINE
                          </span>
                        </div>
                        <h2 className={`text-2xl sm:text-3xl font-bold tracking-tight ${
                          isDark ? "text-[#f7c3b4]" : "text-neutral-900"
                        }`}>
                          {prepTimeline ? `${prepTimeline.pack.company} Preparation Timeline` : "Preparation Timeline"}
                        </h2>
                        <p className={`text-xs sm:text-sm mt-1 max-w-2xl ${
                          isDark ? "text-white/90" : "text-neutral-500"
                        }`}>
                          {prepTimeline
                            ? `${prepTimeline.pack.role} · ${prepTimeline.span} · interview on ${prepTimeline.interviewLabel}. Tick tasks here or in the Prep Strategy below — progress stays in sync.`
                            : "Your day-by-day road to interview day, built from your active prep pack."}
                        </p>
                      </div>
                      {prepTimeline && (
                        <div className="sm:text-right shrink-0">
                          <div className={`text-2xl font-black ${isDark ? "text-[#f7c3b4]" : "text-[#2e2a72]"}`}>{prepTimeline.pct}%</div>
                          <div className={`text-[11px] font-bold ${isDark ? "text-white/80" : "text-neutral-500"}`}>
                            {prepTimeline.done}/{prepTimeline.total} plan tasks done
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="w-full">
                      {prepTimeline ? (
                        <Timeline
                          fullWidth
                          items={prepTimeline.items}
                          onToggleTask={(key) => prepControlRef.current?.toggleTask(key)}
                        />
                      ) : (
                        <div className="px-6 sm:px-10 py-14 text-center">
                          <p className={`text-sm font-extrabold ${isDark ? "text-[#f7c3b4]" : "text-neutral-800"}`}>No timeline yet</p>
                          <p className={`text-xs font-medium mt-1 ${isDark ? "text-white/70" : "text-neutral-400"}`}>
                            Generate a prep pack above and its plan will appear here, mapped to real dates up to your interview.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                }
              />
            </div>
          )}

          {/* Tab 3: Job Finding View */}
          {activeTab === "Job Finding" && (
            <div className="space-y-8">
              {/* Resume Match & Auto Apply Engine (ReqruitIQ — see prep.md) */}
              <div id="resume-prep-engine">
                <ResumePrepEngine
                  userId={username.replace(/^@/, "") || "vanta-user"}
                  initialResult={resumeResult}
                  onResult={setResumeResult}
                  onColdEmail={(opp) => {
                    setOutreachTarget({ company: opp.company, role: opp.title, nonce: Date.now() })
                    handleTabSwitch("Cold Outreaching")
                  }}
                />
              </div>
            </div>
          )}

          {/* Tab 4: Cold Outreaching View (ReqruitIQ Cold Outreach Engine — see docs/cold-outreach-engine.md) */}
          {activeTab === "Cold Outreaching" && (
            <div className="font-outfit">
              <ColdOutreachEngine
                resume={sharedResume}
                onResume={setOutreachResume}
                target={outreachTarget}
                defaultSenderName={fullName}
              />
            </div>
          )}
        </div>
      </main>

      {/* Signature VantaOS Disc Sweep & Screen Animation Overlay */}
      <div
        ref={jumpRef}
        data-c={transitionTone}
        className="fixed inset-0 z-[200] pointer-events-none flex items-center justify-center overflow-hidden"
        style={{
          visibility: "hidden",
          opacity: 0,
        }}
        aria-hidden="true"
      >
        {/* The sweeping disc (alternating black #0b0b0c or white #ffffff) */}
        <div
          ref={discRef}
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width: "max(220vw, 220vh)",
            height: "max(220vw, 220vh)",
            margin: "calc(max(220vw, 220vh) / -2) 0 0 calc(max(220vw, 220vh) / -2)",
            borderRadius: "50%",
            backgroundColor: transitionTone === "dark" ? "#0b0b0c" : "#ffffff",
          }}
        />

        {/* Marquee fast text rows streaming across the sweep */}
        <div
          className="absolute inset-0 flex flex-col justify-center pointer-events-none opacity-20 overflow-hidden"
          style={{ transform: "rotate(-12deg) scale(1.3)", gap: "18px" }}
        >
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="vanta-flash-row whitespace-nowrap text-3xl sm:text-5xl font-black tracking-widest uppercase select-none"
              style={{
                color: transitionTone === "dark" ? "rgba(255,255,255,0.22)" : "rgba(46,42,114,0.18)",
              }}
            >
              {"VANTA OS · CAREER ENGINE · PLACEMENT · MOCK INTERVIEWS · PREPARATION · ".repeat(6)}
            </div>
          ))}
        </div>

        {/* Centered VantaOS Logo Effect */}
        <div
          ref={logoRef}
          className="relative z-10 flex flex-col items-center justify-center gap-3"
        >
          {logoUrl ? (
            <img
              src={logoUrl}
              alt="VantaOS"
              style={{
                height: "64px",
                maxWidth: "280px",
                objectFit: "contain",
                filter: transitionTone === "dark" ? "brightness(0) invert(1)" : "none",
                transition: "filter 0.2s ease",
              }}
            />
          ) : (
            <div
              className="vanta-jump-label"
              style={{
                fontSize: "36px",
                fontWeight: 800,
                letterSpacing: "-0.04em",
                color: transitionTone === "dark" ? "#ffffff" : "#0b0b0c",
              }}
            >
              VANTA OS
            </div>
          )}

          {/* Module Subtitle Badge */}
          <div
            className="vanta-jump-sub"
            style={{
              fontSize: "11px",
              fontWeight: 800,
              letterSpacing: "0.24em",
              textTransform: "uppercase",
              color: transitionTone === "dark" ? "#a1a1aa" : "#71717a",
            }}
          >
            {activeTab}
          </div>
        </div>
      </div>
    </div>
  )
}
