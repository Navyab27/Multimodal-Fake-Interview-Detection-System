import React from "react";

export interface PrepMarqueeItem {
  id: string;
  badge: string;
  company?: string;
  roleOrTopic?: string;
  questionOrProblem: string;
  metric: string;
  statusBadge: string;
}

const PREP_MARQUEE_ITEMS: PrepMarqueeItem[] = [
  {
    id: "pm-1",
    badge: "INTERVIEW PACK",
    company: "Google",
    roleOrTopic: "L5 Software Engineer",
    questionOrProblem: 'System Design: "Scale Distributed Search Index to 100M QPS"',
    metric: "10 Curated Questions",
    statusBadge: "14-Day Plan Active",
  },
  {
    id: "pm-2",
    badge: "LEETCODE CURATED",
    company: "Meta",
    roleOrTopic: "LC #42 Hard",
    questionOrProblem: "Trapping Rain Water · Two-Pointer Optimal O(N) Time O(1) Space",
    metric: "Frequency: 94%",
    statusBadge: "Must-Solve DSA",
  },
  {
    id: "pm-3",
    badge: "PREP STRATEGY",
    company: "Apple",
    roleOrTopic: "Machine Learning Engineer",
    questionOrProblem: "CoreML On-Device Quantization & Metal Performance Shaders",
    metric: "5 Interview Rounds",
    statusBadge: "Day 3 of 14 Complete",
  },
  {
    id: "pm-4",
    badge: "SYSTEM DESIGN",
    company: "Stripe",
    roleOrTopic: "Staff Backend Engineer",
    questionOrProblem: "Zero Double-Spend Idempotency & Distributed Ledger Consensus",
    metric: "High-Yield Architecture",
    statusBadge: "Production Rubric",
  },
  {
    id: "pm-5",
    badge: "BEHAVIORAL STAR",
    company: "Amazon",
    roleOrTopic: "Leadership Principles",
    questionOrProblem: "Customer Obsession & Bias for Action Framework Breakdown",
    metric: "STAR Model Answer",
    statusBadge: "Bar Raiser Ready",
  },
  {
    id: "pm-6",
    badge: "LEETCODE CURATED",
    company: "Netflix",
    roleOrTopic: "LC #146 Medium",
    questionOrProblem: "LRU Cache Design · Doubly-Linked List + Hash Map O(1)",
    metric: "Solved in 18 mins",
    statusBadge: "Core Pattern Verified",
  },
  {
    id: "pm-7",
    badge: "DOS & DON'TS",
    company: "Google",
    roleOrTopic: "Googliness & Technical Depth",
    questionOrProblem: "DO: Clarify Ambiguities & State Trade-offs · DON'T: Jump to Code Early",
    metric: "6 Cultural DOs Verified",
    statusBadge: "Interview Mindset",
  },
  {
    id: "pm-8",
    badge: "SYSTEM DESIGN",
    company: "Datadog",
    roleOrTopic: "Distributed Systems Lead",
    questionOrProblem: "High-Throughput Time-Series Ingestion with Kafka & ClickHouse",
    metric: "10M Events/Sec",
    statusBadge: "Architecture Mastery",
  },
  {
    id: "pm-9",
    badge: "LEETCODE CURATED",
    company: "OpenAI",
    roleOrTopic: "LC #295 Hard",
    questionOrProblem: "Find Median from Data Stream · Dual Max/Min Heaps Strategy",
    metric: "Optimal O(log N)",
    statusBadge: "Inference Stack Must",
  },
  {
    id: "pm-10",
    badge: "INTERVIEW PACK",
    company: "Uber",
    roleOrTopic: "Marketplace Algorithms",
    questionOrProblem: "H3 Geospatial Indexing & Low-Latency Dispatch Queue Design",
    metric: "8 Problems Practiced",
    statusBadge: "Onsite Scheduled",
  },
  {
    id: "pm-11",
    badge: "DSA PATTERNS",
    roleOrTopic: "Sliding Window & Monotonic Queue",
    questionOrProblem: "LC #239: Sliding Window Maximum · Deque Optimal Solution",
    metric: "Mastered 14 Patterns",
    statusBadge: "Blind 75 Complete",
  },
  {
    id: "pm-12",
    badge: "PREP STRATEGY",
    company: "Snowflake",
    roleOrTopic: "Database Kernel Engineer",
    questionOrProblem: "Query Optimization, Columnar Storage & Vectorized Execution",
    metric: "100% Roadmap Mastery",
    statusBadge: "Ready for Tech Sync",
  },
];

export function InfinitePrepMarquee({ className = "" }: { className?: string }) {
  // Duplicate list to guarantee seamless infinite loop
  const duplicated = [...PREP_MARQUEE_ITEMS, ...PREP_MARQUEE_ITEMS];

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

export default InfinitePrepMarquee;
