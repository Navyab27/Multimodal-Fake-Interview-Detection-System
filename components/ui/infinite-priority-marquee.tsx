import React from "react";

export interface PriorityMarqueeItem {
  id: string;
  badge: string;
  company?: string;
  roleOrTopic?: string;
  questionOrProblem: string;
  metric: string;
  statusBadge: string;
}

const PRIORITY_MARQUEE_ITEMS: PriorityMarqueeItem[] = [
  {
    id: "prm-1",
    badge: "GMAIL SYNC",
    company: "Google",
    roleOrTopic: "L5 Software Engineer",
    questionOrProblem: "Technical Mock & System Design Round Synced from Calendar Invite",
    metric: "Nov 18 · 4:00 PM",
    statusBadge: "Invite Synced",
  },
  {
    id: "prm-2",
    badge: "INTERVIEW MILESTONE",
    company: "Meta",
    roleOrTopic: "Staff Distributed Systems",
    questionOrProblem: "LRU Cache Doubly-Linked List & Recruiter Follow-up Scheduled",
    metric: "Nov 18 · 6:00 PM",
    statusBadge: "Confirmed on Calendar",
  },
  {
    id: "prm-3",
    badge: "PREP SPRINT",
    company: "Stripe",
    roleOrTopic: "Staff Backend Engineer",
    questionOrProblem: "Concurrency & Zero Double-Spend Idempotency Architecture Review",
    metric: "Nov 19 · 11:00 AM",
    statusBadge: "Study Pack Active",
  },
  {
    id: "prm-4",
    badge: "GMAIL SYNC",
    company: "Netflix",
    roleOrTopic: "Senior Distributed Systems",
    questionOrProblem: "Architecture Technical Screen Calendar Invite Added",
    metric: "Nov 21 · 2:00 PM",
    statusBadge: "Calendar Updated",
  },
  {
    id: "prm-5",
    badge: "DEADLINE",
    company: "VantaOS Lab",
    roleOrTopic: "Systems Engineering",
    questionOrProblem: "Application Window Deadline & Recruiter Queue Closing",
    metric: "Nov 23 · 11:59 PM",
    statusBadge: "Pending Submission",
  },
  {
    id: "prm-6",
    badge: "MACRO SIGNAL",
    company: "US Markets",
    roleOrTopic: "Economic Calendar",
    questionOrProblem: "30-Year Mortgage Rate & Tech Hiring Index Volatility Released",
    metric: "Impact: High",
    statusBadge: "Live Index Feed",
  },
  {
    id: "prm-7",
    badge: "GMAIL SYNC",
    company: "OpenAI",
    roleOrTopic: "Inference Systems",
    questionOrProblem: "Interview Confirmation Synced from recruiter@openai.com",
    metric: "Synced via Gmail",
    statusBadge: "Verified Invite",
  },
  {
    id: "prm-8",
    badge: "OUTREACH",
    company: "Apple",
    roleOrTopic: "Machine Learning Lead",
    questionOrProblem: "Cold Outreach Follow-up Sequence Milestone Triggered",
    metric: "Stage 2 Follow-up",
    statusBadge: "Ready to Send",
  },
];

export function InfinitePriorityMarquee({ className = "", items }: { className?: string; items?: PriorityMarqueeItem[] }) {
  // Duplicate list to guarantee seamless infinite loop
  const list = items ?? PRIORITY_MARQUEE_ITEMS;
  // Repeat short lists so the strip is always wider than the screen.
  const base = list.length ? Array.from({ length: Math.max(1, Math.ceil(6 / list.length)) }, () => list).flat() : [];
  const duplicated = [...base, ...base];

  return (
    <div className={`w-full overflow-hidden font-outfit vanta-marquee ${className}`}>
      {/* End-to-End Thin Ticker Bar: Full bleed, Outfit font */}
      <div className="relative w-full h-10 sm:h-11 bg-[#2e2a72] border-y border-[#433e8f]/80 shadow-xs flex items-center overflow-hidden group">
        {/* Subtle Edge Fade Masks */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-16 sm:w-24 bg-gradient-to-r from-[#2e2a72] to-transparent z-10" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-16 sm:w-24 bg-gradient-to-l from-[#2e2a72] to-transparent z-10" />

        {/* Infinite Scrolling Track in Outfit Font */}
        <div className="animate-marquee flex items-center gap-7 whitespace-nowrap pl-4">
          {duplicated.map((item, idx) => (
            <div
              key={`${item.id}-${idx}`}
              className="inline-flex items-center gap-2.5 text-xs text-white/90 hover:text-white transition-colors shrink-0 py-1 select-none"
            >
              {/* Category Pill in #E2E1F7 */}
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase border border-white/20 bg-white/10"
                style={{ color: "#E2E1F7" }}
              >
                {item.badge}
              </span>

              {/* Company & Role/Topic (if applicable) */}
              {item.company && (
                <>
                  <span className="font-extrabold text-white text-[12px] tracking-tight">
                    {item.company}
                  </span>
                  <span className="text-white/30 select-none">•</span>
                </>
              )}

              {item.roleOrTopic && (
                <>
                  <span className="text-white/80 font-medium text-[11.5px]">
                    {item.roleOrTopic}
                  </span>
                  <span className="text-white/30 select-none">•</span>
                </>
              )}

              {/* Question / Problem / Topic in #E2E1F7 */}
              <span
                className="font-bold text-xs tracking-tight"
                style={{ color: "#E2E1F7" }}
              >
                {item.questionOrProblem}
              </span>

              {item.metric && (
                <>
                  <span className="text-white/30 select-none">•</span>
                  {/* Metric */}
                  <span className="text-white/85 font-medium text-[11.5px]">
                    {item.metric}
                  </span>
                </>
              )}

              {/* Status Pill in #E2E1F7 */}
              <span
                className="px-2 py-0.5 rounded-md text-[10.5px] font-bold border border-[#E2E1F7]/30 bg-white/10"
                style={{ color: "#E2E1F7" }}
              >
                {item.statusBadge}
              </span>

              {/* Separator ✦ in #E2E1F7 */}
              <span
                className="text-xs font-black px-1.5 select-none"
                style={{ color: "#E2E1F7" }}
              >
                ✦
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default InfinitePriorityMarquee;
