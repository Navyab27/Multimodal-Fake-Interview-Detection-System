import React from "react";

export interface OutreachMarqueeItem {
  id: string;
  badge: string;
  company?: string;
  target?: string;
  subjectOrAction: string;
  deliverabilityOrMetric: string;
  statusBadge: string;
}

const OUTREACH_MARQUEE_ITEMS: OutreachMarqueeItem[] = [
  {
    id: "cm-1",
    badge: "COLD OUTREACH",
    company: "Stripe",
    target: "Head of Financial Ledger",
    subjectOrAction: 'Subj: "Zero Double-Spend Consensus Architecture Spec"',
    deliverabilityOrMetric: "100% Primary Inbox",
    statusBadge: "Meeting Booked ☕",
  },
  {
    id: "cm-2",
    badge: "PROOF-OF-WORK",
    company: "OpenAI",
    target: "Inference Performance Lead",
    subjectOrAction: 'Subj: "CUDA Kernel Latency Teardown & vLLM Benchmarks"',
    deliverabilityOrMetric: "92 Words (High Signal)",
    statusBadge: "Direct Inbox Verified",
  },
  {
    id: "cm-3",
    badge: "DELIVERABILITY SHIELD",
    subjectOrAction: "SPF · DKIM · DMARC Domain Authentication Passed",
    deliverabilityOrMetric: "Zero Spamhaus Flags",
    statusBadge: "100% Primary Inbox Placement",
  },
  {
    id: "cm-4",
    badge: "MULTI-TOUCH SEQUENCE",
    company: "Google",
    target: "Director of Spanner",
    subjectOrAction: "Step 2 (+3d): Distributed Spanner Replication Teardown",
    deliverabilityOrMetric: "68% Open Rate",
    statusBadge: "Active Sequence",
  },
  {
    id: "cm-5",
    badge: "AI PERSONALIZATION",
    subjectOrAction: "Groq Llama 3.3 70B Grounded on Candidate Resume + Target Tech Stack",
    deliverabilityOrMetric: "3.4x Response Multiplier",
    statusBadge: "Zero Fluff Guarantee",
  },
  {
    id: "cm-6",
    badge: "EXECUTIVE OUTBOUND",
    company: "Netflix",
    target: "Director of Streaming CDN",
    subjectOrAction: 'Subj: "Playback Telemetry Chaos Engineering Teardown"',
    deliverabilityOrMetric: "Delivered 10:15 AM Window",
    statusBadge: "Step 1 Delivered",
  },
  {
    id: "cm-7",
    badge: "FOLLOW-UP CADENCE",
    subjectOrAction: "Day 1: Technical Angle → Day 4: Proof-of-Work → Day 8: Graceful Bump",
    deliverabilityOrMetric: "38.6% Reply Rate",
    statusBadge: "Auto-Cadence Active",
  },
  {
    id: "cm-8",
    badge: "COLD OUTREACH",
    company: "Datadog",
    target: "VP Core Observability",
    subjectOrAction: 'Subj: "ClickHouse & Kafka Multi-Cluster Scaling Angle"',
    deliverabilityOrMetric: "Spam Score: 0/10",
    statusBadge: "Technical Sync Scheduled",
  },
  {
    id: "cm-9",
    badge: "PROOF-OF-WORK",
    company: "Figma",
    target: "Multiplayer Engine Lead",
    subjectOrAction: 'Subj: "WebAssembly CRDT Sync Architecture Prototype"',
    deliverabilityOrMetric: "Custom Builder Tone",
    statusBadge: "Warm Referral Received",
  },
  {
    id: "cm-10",
    badge: "ANTI-SPAM SHIELD",
    subjectOrAction: "0 Spam Trigger Words · Clean Plain-Text MIME Structure",
    deliverabilityOrMetric: "RFC 5322 Compliant",
    statusBadge: "Spam Filters Bypassed",
  },
  {
    id: "cm-11",
    badge: "EXECUTIVE OUTBOUND",
    company: "Apple",
    target: "Director CoreOS Architecture",
    subjectOrAction: 'Subj: "Darwin Low-Level Concurrency Frameworks"',
    deliverabilityOrMetric: "Target Recipient Verified",
    statusBadge: "Positive Reply Received",
  },
  {
    id: "cm-12",
    badge: "GMAIL INTEGRATION",
    subjectOrAction: "One-Click Draft Export & Authenticated Direct Send API",
    deliverabilityOrMetric: "OAuth 2.0 Secure",
    statusBadge: "Ready to Send",
  },
];

export function InfiniteOutreachMarquee({ className = "" }: { className?: string }) {
  // Duplicate list to guarantee seamless infinite loop
  const duplicated = [...OUTREACH_MARQUEE_ITEMS, ...OUTREACH_MARQUEE_ITEMS];

  return (
    <div className={`w-full overflow-hidden font-outfit vanta-marquee ${className}`}>
      {/* End-to-End Thin Ticker Bar: Full bleed, no logos, no Live Radar, Outfit font */}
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

              {/* Company & Target (if applicable) */}
              {item.company && (
                <>
                  <span className="font-extrabold text-white text-[12px] tracking-tight">
                    {item.company}
                  </span>
                  <span className="text-white/30 select-none">•</span>
                  <span className="text-white/80 font-medium text-[11.5px]">
                    {item.target}
                  </span>
                  <span className="text-white/30 select-none">•</span>
                </>
              )}

              {/* Subject or Cold Outreaching Action in #E2E1F7 */}
              <span
                className="font-bold text-xs tracking-tight"
                style={{ color: "#E2E1F7" }}
              >
                {item.subjectOrAction}
              </span>

              <span className="text-white/30 select-none">•</span>

              {/* Deliverability / Metric */}
              <span className="text-white/85 font-medium text-[11.5px]">
                {item.deliverabilityOrMetric}
              </span>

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

export default InfiniteOutreachMarquee;
