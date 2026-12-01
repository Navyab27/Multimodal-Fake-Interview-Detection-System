import React from "react";

export interface MarqueeItem {
  id: string;
  company: string;
  role: string;
  highlightText: string;
  secondaryText?: string;
  pay: string;
  link: string;
}

const TICKER_ITEMS: MarqueeItem[] = [
  {
    id: "t-1",
    company: "Google",
    role: "Staff Distributed Systems",
    highlightText: "Distributed Spanner (p99 < 8ms)",
    secondaryText: "280+ Live Roles",
    pay: "$230k - $320k",
    link: "https://careers.google.com/jobs/results/",
  },
  {
    id: "t-2",
    company: "OpenAI",
    role: "Frontier Model Serving",
    highlightText: "CUDA Kernel & vLLM Inference",
    secondaryText: "Top 1% Fit",
    pay: "$260k - $380k",
    link: "https://openai.com/careers",
  },
  {
    id: "t-3",
    company: "Meta",
    role: "Staff Infrastructure & Edge",
    highlightText: "Kernel eBPF & Low-Latency QUIC",
    secondaryText: "140+ Openings",
    pay: "$240k - $340k",
    link: "https://www.metacareers.com/jobs/",
  },
  {
    id: "t-4",
    company: "Stripe",
    role: "Core Financial Ledger",
    highlightText: "Zero Double-Spend Consensus",
    secondaryText: "Direct Pipeline",
    pay: "$225k - $310k",
    link: "https://stripe.com/jobs",
  },
  {
    id: "t-5",
    company: "Netflix",
    role: "Streaming Playback Telemetry",
    highlightText: "Global Edge CDN Reliability",
    secondaryText: "$250k–$350k Cash",
    pay: "$250k - $350k",
    link: "https://jobs.netflix.com/",
  },
  {
    id: "t-6",
    company: "Amazon AWS",
    role: "Principal Solutions Architect",
    highlightText: "Multi-Region Cloud DynamoDB",
    secondaryText: "320+ Openings",
    pay: "$220k - $300k",
    link: "https://www.amazon.jobs/",
  },
  {
    id: "t-7",
    company: "Figma",
    role: "Real-Time Multiplayer Canvas",
    highlightText: "Wasm & WebGL CRDT Sync Engine",
    secondaryText: "CRDTs Active",
    pay: "$230k - $310k",
    link: "https://www.figma.com/careers/",
  },
  {
    id: "t-8",
    company: "Datadog",
    role: "Stream Ingestion Lead",
    highlightText: "Kafka & ClickHouse Multi-Cluster",
    secondaryText: "110+ Live Roles",
    pay: "$215k - $290k",
    link: "https://careers.datadoghq.com/",
  },
  {
    id: "t-9",
    company: "Snowflake",
    role: "Virtual Warehouses Query Engine",
    highlightText: "Distributed SQL & FoundationDB",
    secondaryText: "Fast-Track",
    pay: "$240k - $330k",
    link: "https://careers.snowflake.com/",
  },
  {
    id: "t-10",
    company: "Apple",
    role: "CoreOS Platform Architecture",
    highlightText: "Darwin Kernel & Concurrency",
    secondaryText: "Referral Ready",
    pay: "$230k - $315k",
    link: "https://jobs.apple.com/",
  },
  {
    id: "t-11",
    company: "Uber",
    role: "Marketplace Dispatch Engine",
    highlightText: "Real-Time Geofence Ring Buffers",
    secondaryText: "96% Match",
    pay: "$220k - $305k",
    link: "https://www.uber.com/careers/",
  },
  {
    id: "t-12",
    company: "Airbnb",
    role: "Distributed Search & Ranking",
    highlightText: "Embedding Caching & Vector Mesh",
    secondaryText: "65+ Openings",
    pay: "$210k - $295k",
    link: "https://careers.airbnb.com/",
  },
];

export function InfiniteJobMarquee({ className = "" }: { className?: string }) {
  // Duplicate list to guarantee seamless, uninterrupted infinite loop
  const duplicated = [...TICKER_ITEMS, ...TICKER_ITEMS];

  return (
    <div className={`w-full overflow-hidden vanta-marquee ${className}`}>
      {/* End-to-End Thin Ticker Bar: Full bleed, no logos, no Live Radar */}
      <div className="relative w-full h-10 sm:h-11 bg-[#2e2a72] border-y border-[#433e8f]/80 shadow-xs flex items-center overflow-hidden group">
        {/* Subtle Edge Fade Masks */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-16 sm:w-24 bg-gradient-to-r from-[#2e2a72] to-transparent z-10" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-16 sm:w-24 bg-gradient-to-l from-[#2e2a72] to-transparent z-10" />

        {/* Infinite Scrolling Track without logos or live radar */}
        <div className="animate-marquee flex items-center gap-6 whitespace-nowrap pl-4">
          {duplicated.map((item, idx) => (
            <a
              key={`${item.id}-${idx}`}
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2.5 text-xs text-white/90 hover:text-white transition-colors cursor-pointer shrink-0 py-1"
            >
              {/* Company Name (pure text, no logo) */}
              <span className="font-extrabold text-white text-[12.5px] tracking-tight">
                {item.company}
              </span>

              <span className="text-white/20 select-none">•</span>

              {/* Role Title */}
              <span className="font-semibold text-white/90 text-xs">
                {item.role}
              </span>

              <span className="text-white/20 select-none">•</span>

              {/* Random Highlight Text in #E2E1F7 */}
              <span
                className="font-bold tracking-tight text-xs"
                style={{ color: "#E2E1F7" }}
              >
                {item.highlightText}
              </span>

              {item.secondaryText && (
                <>
                  <span className="text-white/20 select-none">•</span>
                  <span
                    className="font-semibold text-[11px] px-2 py-0.5 rounded-full bg-white/10"
                    style={{ color: "#E2E1F7" }}
                  >
                    {item.secondaryText}
                  </span>
                </>
              )}

              <span className="text-white/20 select-none">•</span>

              {/* Pay Range in #E2E1F7 */}
              <span
                className="text-[11px] font-bold"
                style={{ color: "#E2E1F7" }}
              >
                {item.pay}
              </span>

              {/* Ticker Separator ✦ in #E2E1F7 */}
              <span
                className="text-xs font-black px-2 select-none"
                style={{ color: "#E2E1F7" }}
              >
                ✦
              </span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

export default InfiniteJobMarquee;
