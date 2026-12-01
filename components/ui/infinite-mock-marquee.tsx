import React from "react";

export interface MockMarqueeItem {
  id: string;
  badge: string;
  company?: string;
  roleOrTopic?: string;
  questionOrProblem: string;
  metric: string;
  statusBadge: string;
}

const MOCK_MARQUEE_ITEMS: MockMarqueeItem[] = [
  {
    id: "mm-1",
    badge: "ALEX AI MOCK",
    company: "Google",
    roleOrTopic: "L5 Software Engineer",
    questionOrProblem: 'System Design: "Scale Distributed Search Index to 100M QPS"',
    metric: "Rubric: Calibrated",
    statusBadge: "Live AI Alex Active",
  },
  {
    id: "mm-2",
    badge: "LIVE CODE RUNNER",
    company: "Meta",
    roleOrTopic: "Staff Backend Engineer",
    questionOrProblem: "LC #146: LRU Cache in O(1) Time · 100% Test Cases Passed",
    metric: "Latency: 28ms",
    statusBadge: "Optimal Solution",
  },
  {
    id: "mm-3",
    badge: "PROCTOR FOCUS",
    company: "Sensors",
    roleOrTopic: "Gaze & Camera Intelligence",
    questionOrProblem: "Integrity Score: 99.4% · 0 Tab Switches · Gaze In-Frame",
    metric: "Focus: 98.4%",
    statusBadge: "Strict Integrity Verified",
  },
  {
    id: "mm-4",
    badge: "BEHAVIORAL STAR",
    company: "Amazon",
    roleOrTopic: "L6 Bar Raiser",
    questionOrProblem: "Customer Obsession & Disagree and Commit Scenario Breakdown",
    metric: "STAR Audio Drill",
    statusBadge: "Bar Raiser Ready",
  },
  {
    id: "mm-5",
    badge: "SYSTEM DESIGN",
    company: "Stripe",
    roleOrTopic: "Infrastructure Lead",
    questionOrProblem: "Zero Double-Spend Idempotency & Distributed Ledger Consensus",
    metric: "Production Rubric",
    statusBadge: "Architecture Pass",
  },
  {
    id: "mm-6",
    badge: "TECH SCREEN",
    company: "Apple",
    roleOrTopic: "Machine Learning Engineer",
    questionOrProblem: "CoreML On-Device Model Quantization & Metal Performance Shaders",
    metric: "5 Rounds Calibrated",
    statusBadge: "Technical Onsite",
  },
  {
    id: "mm-7",
    badge: "ALEX AI MOCK",
    company: "Netflix",
    roleOrTopic: "Senior Distributed Systems",
    questionOrProblem: "Global Video Ingestion Pipeline · Partition Fault Tolerant",
    metric: "Adaptive Follow-ups",
    statusBadge: "Live Audio Screen",
  },
  {
    id: "mm-8",
    badge: "DSA CODING",
    company: "OpenAI",
    roleOrTopic: "Systems / Inference",
    questionOrProblem: "LC #295: Find Median from Data Stream with Dual Heaps",
    metric: "O(log N) Clean Code",
    statusBadge: "Passed All Test Cases",
  },
  {
    id: "mm-9",
    badge: "PROCTOR FOCUS",
    company: "VantaOS Lab",
    roleOrTopic: "Audio Energy Sensor",
    questionOrProblem: "Real-time Ambient Noise & Multi-Voice Detection: Clean",
    metric: "0 Voice Anomalies",
    statusBadge: "Environment Calibrated",
  },
  {
    id: "mm-10",
    badge: "CULTURAL FIT",
    company: "Uber",
    roleOrTopic: "Engineering Manager",
    questionOrProblem: "Incident Management, Sev-1 Drills & Blameless Post-Mortems",
    metric: "Rubric: Exceptional",
    statusBadge: "Leadership Alignment",
  },
];

export function InfiniteMockMarquee({ className = "" }: { className?: string }) {
  // Duplicate list to guarantee seamless infinite loop
  const duplicated = [...MOCK_MARQUEE_ITEMS, ...MOCK_MARQUEE_ITEMS];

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

              <span className="text-white/30 select-none">•</span>

              {/* Metric */}
              <span className="text-white/85 font-medium text-[11.5px]">
                {item.metric}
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

export default InfiniteMockMarquee;
