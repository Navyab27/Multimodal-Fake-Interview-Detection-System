"use client";

import React, { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ExternalLink, Building2, MapPin, DollarSign, Briefcase, Sparkles, Check } from "lucide-react";

export interface JobItem {
  id: string;
  company: string;
  role: string;
  pay: string;
  location: string;
  status: "Active" | "Fast Track" | "Referral Ready" | "High Demand";
  applyUrl: string;
  matchScore: string;
  department: string;
  skills: string[];
  description: string;
  /* Resume-matched fields (variant="matched") */
  platform?: string;
  difficulty?: "Easy" | "Medium" | "Hard";
  timeToApply?: string;
  whyFit?: string;
}

const DIFF_STYLE: Record<string, string> = {
  Easy: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Medium: "bg-amber-50 text-amber-700 border-amber-200",
  Hard: "bg-rose-50 text-rose-700 border-rose-200",
};

export const DEFAULT_JOBS: JobItem[] = [
  {
    id: "1",
    company: "Google",
    role: "Senior Software Engineer (L5)",
    pay: "$210,000 - $285,000",
    location: "Mountain View, CA (Hybrid)",
    status: "Active",
    applyUrl: "https://careers.google.com/jobs/results/",
    matchScore: "98% Match",
    department: "Cloud Distributed Systems & Spanner",
    skills: ["Go", "C++", "Distributed Systems", "Spanner", "High-Throughput"],
    description:
      "Design and scale global distributed databases and multi-region query execution layers serving mission-critical planetary workloads.",
  },
  {
    id: "2",
    company: "Meta",
    role: "Staff Infrastructure Engineer (E6)",
    pay: "$230,000 - $315,000",
    location: "Menlo Park, CA (Hybrid)",
    status: "Fast Track",
    applyUrl: "https://www.metacareers.com/jobs/",
    matchScore: "96% Match",
    department: "Core Systems & Global CDN Infrastructure",
    skills: ["C++", "Rust", "Kernel eBPF", "QUIC / TCP", "Low-Latency"],
    description:
      "Architect high-throughput edge routing fabrics, optimizing packet flow and custom network protocols across global hyper-scale data centers.",
  },
  {
    id: "3",
    company: "Stripe",
    role: "Staff Backend Engineer",
    pay: "$225,000 - $295,000",
    location: "San Francisco, CA (or Remote)",
    status: "Referral Ready",
    applyUrl: "https://stripe.com/jobs",
    matchScore: "95% Match",
    department: "Financial Ledger & Real-Time Settlements",
    skills: ["Java", "Ruby", "Postgres", "Idempotency", "Consensus"],
    description:
      "Build mathematically verified ledger pipelines guaranteeing zero double-spends and five-nines availability for hundreds of billions in commerce.",
  },
  {
    id: "4",
    company: "Netflix",
    role: "Senior Distributed Systems Engineer",
    pay: "$240,000 - $330,000",
    location: "Los Gatos, CA (Remote)",
    status: "Active",
    applyUrl: "https://jobs.netflix.com/",
    matchScore: "94% Match",
    department: "Streaming Platform Reliability & Chaos Eng.",
    skills: ["Java", "Kafka", "AWS", "Chaos Engineering", "Observability"],
    description:
      "Scale real-time video delivery and playback telemetry streaming infrastructure serving over 260 million active global subscribers.",
  },
  {
    id: "5",
    company: "OpenAI",
    role: "Full Stack Platform Lead",
    pay: "$250,000 - $350,000",
    location: "San Francisco, CA",
    status: "High Demand",
    applyUrl: "https://openai.com/careers",
    matchScore: "97% Match",
    department: "Developer Platform & Real-Time API Inference",
    skills: ["TypeScript", "Next.js", "Python", "WebSockets", "LLM Serving"],
    description:
      "Lead developer tooling, streaming playgrounds, and enterprise gateway APIs powering real-time reasoning and multimodal model integration.",
  },
  {
    id: "6",
    company: "Amazon",
    role: "Principal Solutions Architect",
    pay: "$220,000 - $290,000",
    location: "Seattle, WA (Hybrid)",
    status: "Active",
    applyUrl: "https://www.amazon.jobs/",
    matchScore: "92% Match",
    department: "AWS Core Compute & Serverless Fabrics",
    skills: ["Distributed Architecture", "Kubernetes", "DynamoDB", "EventBridge"],
    description:
      "Define blueprints and migration architectures for Fortune 50 enterprise platforms deploying high-availability serverless workloads on AWS.",
  },
];

function CompanyBadgeLogo({ company }: { company: string }) {
  if (company === "Google") {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-label="Google">
        <path
          fill="#4285F4"
          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.24v3.15C3.26 21.36 7.33 24 12 24z"
        />
        <path
          fill="#FBBC05"
          d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.24C.45 8.16 0 9.94 0 12s.45 3.84 1.24 5.42l4.04-3.15z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.24 6.58l4.04 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
        />
      </svg>
    );
  }
  if (company === "Meta") {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 text-[#0081FB]" fill="currentColor" aria-label="Meta">
        <path d="M12 7.025C10.457 7.025 9.07 7.765 8.016 8.91C6.96 7.765 5.573 7.025 4.03 7.025C1.803 7.025 0 8.874 0 11.15c0 3.178 3.018 6.096 6.027 8.85h3.974c-.95-1.042-1.99-2.16-2.92-3.213C5.074 14.49 3.036 12.57 3.036 11.15c0-.606.483-1.1 1.077-1.1.927 0 1.83.606 2.49 1.66l1.397 2.29h2.001l1.396-2.29c.66-1.054 1.563-1.66 2.49-1.66.594 0 1.077.494 1.077 1.1 0 1.42-2.038 3.34-4.045 5.637-.93 1.053-1.97 2.17-2.92 3.213h3.974C17.982 17.246 21 14.328 21 11.15c0-2.276-1.803-4.125-4.03-4.125-1.543 0-2.93.74-3.986 1.885C11.93 7.765 10.543 7.025 9 7.025z" />
      </svg>
    );
  }
  if (company === "Amazon") {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" aria-label="Amazon">
        <path
          d="M13.9 14.3c-.2.2-.4.3-.7.3-.6 0-.8-.4-.8-1.1V9.7c0-.5-.1-.9-.4-1.2-.4-.4-1-.6-1.8-.6-1.3 0-2.3.6-2.7 1.8l1.3.6c.2-.6.7-.9 1.3-.9.4 0 .7.1.9.3.2.2.3.4.3.8v.5c-.5 0-1.1.1-1.6.2-.8.1-1.4.3-1.8.7-.4.4-.6.9-.6 1.5 0 .6.2 1.1.6 1.5.4.4 1 .6 1.7.6.7 0 1.3-.3 1.7-.8v.7h1.4v-2.2h-.1zm-2.7 1.5c-.3.3-.7.4-1.1.4-.4 0-.7-.1-.9-.3-.2-.2-.3-.5-.3-.8 0-.4.1-.7.4-.9.3-.2.8-.3 1.4-.3.2 0 .4 0 .5.1v1.5z"
          fill="#111111"
        />
        <path
          d="M17.5 17.8C14.7 19.8 10.5 20.3 6.9 19c-.3-.1-.3-.6 0-.7 3.3-1.2 7.1-1.6 9.8-.3.3.1.5.6.8.8z"
          fill="#FF9900"
        />
        <path
          d="M18.4 17.1c-.2-.3-.8-.3-1.2-.2l-1.3.4c-.3.1-.4.4-.2.6.5.6 1.4 1.5 2.1 1.4.3 0 .4-.3.3-.6l-.7-1.6h1z"
          fill="#FF9900"
        />
      </svg>
    );
  }
  if (company === "Stripe") {
    return (
      <div className="w-4 h-4 rounded-[4px] bg-[#635BFF] text-white flex items-center justify-center font-black text-[10px] shrink-0 leading-none shadow-2xs" aria-label="Stripe">
        S
      </div>
    );
  }
  if (company === "OpenAI") {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 fill-current text-neutral-900" aria-label="OpenAI">
        <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.08 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.493zm-9.66-4.215a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.77.77 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.735zM2.34 9.487a4.48 4.48 0 0 1 2.366-1.973V13.2a.766.766 0 0 0 .388.677l5.815 3.355-2.02 1.169a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 9.487zm16.597 3.855l-5.833-3.387L15.124 8.8a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667l-.005-.009zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 10.82V8.493a.08.08 0 0 1 .033-.061l4.84-2.796a4.499 4.499 0 0 1 6.665 4.034v.013zm-10.742-1.92l2.02-1.163a.071.071 0 0 1 .038-.052V2.62a4.504 4.504 0 0 1 7.37 3.014l-.142-.085-4.779-2.759a.77.77 0 0 0-.78 0l-5.843 3.369v-.004zm-1.61 3.42l3.418-1.973 3.423 1.973v3.947l-3.423 1.973-3.418-1.973v-3.947z" />
      </svg>
    );
  }
  if (company === "Netflix") {
    return (
      <svg viewBox="0 0 24 24" className="w-3.5 h-4 shrink-0 fill-[#E50914]" aria-label="Netflix">
        <path d="M5.398 0v24c1.196-.27 2.404-.583 3.623-.938V0H5.398zm9.58 0v19.467c1.197-.47 2.395-.98 3.623-1.523V0h-3.623zm-4.79 3.037L5.398 24c1.23-.293 2.458-.614 3.703-.967l4.79-20v.004h-.002z" />
      </svg>
    );
  }
  return <Building2 size={16} className="text-[#2e2a72]" />;
}

export function TableWithDialog({
  jobs = DEFAULT_JOBS,
  className = "",
  variant = "default",
  emptyMessage = "No roles to show yet.",
  onColdEmail,
}: {
  jobs?: JobItem[];
  className?: string;
  variant?: "default" | "matched";
  emptyMessage?: React.ReactNode;
  onColdEmail?: (job: JobItem) => void;
}) {
  const [selectedJob, setSelectedJob] = useState<JobItem | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const matched = variant === "matched";

  // Drop selections that no longer exist (e.g. after filtering or a new resume)
  React.useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => jobs.some((j) => j.id === id)));
  }, [jobs]);

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(jobs.map((j) => j.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleToggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const isAllSelected = jobs.length > 0 && selectedIds.length === jobs.length;

  return (
    <div className={`bg-white border border-neutral-200/90 rounded-2xl shadow-sm overflow-hidden ${className}`}>
      <div className="max-h-[480px] overflow-y-auto">
        <Table>
          {/* Fixed Header */}
          <TableHeader className="sticky top-0 bg-white z-10 shadow-xs border-b border-neutral-200/80">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[48px] text-center pl-4">
                <Checkbox
                  checked={isAllSelected}
                  onCheckedChange={(checked) => handleSelectAll(!!checked)}
                  aria-label="Select all jobs"
                />
              </TableHead>
              <TableHead className="font-extrabold text-[#2e2a72] text-xs uppercase tracking-wider min-w-[140px]">
                Company Name
              </TableHead>
              <TableHead className="font-extrabold text-[#2e2a72] text-xs uppercase tracking-wider min-w-[210px]">
                Role
              </TableHead>
              <TableHead className="font-extrabold text-[#2e2a72] text-xs uppercase tracking-wider min-w-[150px]">
                {matched ? "Platform" : "Pay"}
              </TableHead>
              <TableHead className="font-extrabold text-[#2e2a72] text-xs uppercase tracking-wider min-w-[150px]">
                {matched ? "Time to Apply" : "Location"}
              </TableHead>
              <TableHead className="font-extrabold text-[#2e2a72] text-xs uppercase tracking-wider text-center min-w-[110px]">
                {matched ? "Difficulty" : "Status"}
              </TableHead>
              <TableHead className="font-extrabold text-[#2e2a72] text-xs uppercase tracking-wider text-center min-w-[110px]">
                {matched ? "Apply" : "Apply Link"}
              </TableHead>
              <TableHead className="font-extrabold text-[#2e2a72] text-xs uppercase tracking-wider text-center min-w-[110px] pr-4">
                Details
              </TableHead>
            </TableRow>
          </TableHeader>

          {/* Scrollable Body */}
          <TableBody>
            {jobs.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-14 text-center text-xs text-neutral-400 font-semibold">
                  {emptyMessage}
                </TableCell>
              </TableRow>
            )}
            {jobs.map((job) => {
              const isSelected = selectedIds.includes(job.id);

              return (
                <TableRow
                  key={job.id}
                  className={`hover:bg-[#fbfbfe] transition-colors border-b border-neutral-100 ${
                    isSelected ? "bg-[#EAE9FD]/25" : ""
                  }`}
                >
                  {/* Select Checkbox */}
                  <TableCell className="text-center pl-4">
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => handleToggleRow(job.id)}
                      aria-label={`Select ${job.company} ${job.role}`}
                    />
                  </TableCell>

                  {/* Company Name */}
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-neutral-50 border border-neutral-200/80 flex items-center justify-center shrink-0 shadow-2xs">
                        <CompanyBadgeLogo company={job.company} />
                      </div>
                      <span className="font-extrabold text-sm text-neutral-900 tracking-tight">
                        {job.company}
                      </span>
                    </div>
                  </TableCell>

                  {/* Role */}
                  <TableCell>
                    <div>
                      <div className="font-bold text-xs text-neutral-900 leading-tight">
                        {job.role}
                      </div>
                      <div className="text-[11px] text-neutral-400 font-medium truncate max-w-[200px]">
                        {job.department}
                      </div>
                    </div>
                  </TableCell>

                  {/* Pay / Platform */}
                  <TableCell>
                    <div className="font-black text-xs text-[#2e2a72] whitespace-nowrap bg-[#EAE9FD]/60 px-2.5 py-1 rounded-lg inline-block border border-[#2e2a72]/15">
                      {matched ? job.platform : job.pay}
                    </div>
                  </TableCell>

                  {/* Location / Time to Apply */}
                  <TableCell>
                    <div className="flex items-center gap-1.5 text-xs text-neutral-600 font-medium whitespace-nowrap">
                      {matched ? (
                        <span>⏱ {job.timeToApply || "—"}</span>
                      ) : (
                        <>
                          <MapPin size={12} className="text-neutral-400 shrink-0" />
                          <span>{job.location}</span>
                        </>
                      )}
                    </div>
                  </TableCell>

                  {/* Status / Difficulty Badge */}
                  <TableCell className="text-center">
                    {matched ? (
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wider border whitespace-nowrap ${
                          DIFF_STYLE[job.difficulty ?? ""] ?? "bg-neutral-50 text-neutral-600 border-neutral-200"
                        }`}
                      >
                        {job.difficulty ?? "—"}
                      </span>
                    ) : (
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wider border whitespace-nowrap ${
                        job.status === "Active"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : job.status === "Fast Track"
                          ? "bg-blue-50 text-blue-700 border-blue-200"
                          : job.status === "Referral Ready"
                          ? "bg-purple-50 text-purple-700 border-purple-200"
                          : "bg-amber-50 text-amber-700 border-amber-200"
                      }`}
                    >
                      {job.status}
                    </span>
                    )}
                  </TableCell>

                  {/* Apply Link */}
                  <TableCell className="text-center">
                    <a
                      href={job.applyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] active:scale-95 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                    >
                      <span>Apply</span>
                      <ExternalLink size={12} />
                    </a>
                  </TableCell>

                  {/* View Details Dialog Trigger */}
                  <TableCell className="text-center pr-4">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedJob(job)}
                          className="h-8 px-2.5 rounded-xl text-xs font-bold border-neutral-200 text-neutral-700 hover:text-[#2e2a72] hover:bg-[#EAE9FD]/50 transition-all cursor-pointer whitespace-nowrap"
                        >
                          View Details
                        </Button>
                      </DialogTrigger>

                      <DialogContent className="max-w-md bg-white rounded-2xl p-6 shadow-xl border border-neutral-200">
                        <DialogHeader>
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wider bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20">
                              {job.matchScore}
                            </span>
                            <span className="text-xs text-neutral-400 font-semibold">• Direct Pipeline</span>
                          </div>
                          <DialogTitle className="text-lg font-extrabold text-neutral-900 tracking-tight flex items-center gap-2">
                            <CompanyBadgeLogo company={job.company} />
                            <span>{job.company}</span>
                            <span className="text-neutral-400 font-normal">·</span>
                            <span className="text-sm font-bold text-neutral-700">{job.role}</span>
                          </DialogTitle>
                          <DialogDescription className="text-xs text-neutral-500 font-medium">
                            {job.department}
                          </DialogDescription>
                        </DialogHeader>

                        {matched ? (
                        <div className="space-y-4 pt-2 text-xs">
                          <div className="grid grid-cols-3 gap-2.5">
                            {[
                              ["Platform", job.platform],
                              ["Difficulty", job.difficulty],
                              ["Time to Apply", job.timeToApply],
                            ].map(([label, val]) => (
                              <div key={label} className="p-3 rounded-xl bg-neutral-50/70 border border-neutral-200/60">
                                <div className="text-[10px] font-extrabold uppercase tracking-wider text-neutral-400 mb-0.5">
                                  {label}
                                </div>
                                <div className="text-xs font-bold text-[#2e2a72] truncate">{val || "—"}</div>
                              </div>
                            ))}
                          </div>

                          {job.whyFit && (
                            <div>
                              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-neutral-500 mb-1">
                                Why It Fits:
                              </div>
                              <p className="text-xs text-neutral-600 leading-relaxed font-normal">{job.whyFit}</p>
                            </div>
                          )}

                          {job.skills.length > 0 && (
                            <div>
                              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-neutral-500 mb-1.5">
                                Your Matching Skills:
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {job.skills.map((s) => (
                                  <span
                                    key={s}
                                    className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20"
                                  >
                                    {s}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="pt-2 border-t border-neutral-100 flex items-center gap-2">
                            <a
                              href={job.applyUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 py-2.5 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] active:scale-95 transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <span>Apply on {job.platform || "Platform"}</span>
                              <ExternalLink size={13} />
                            </a>
                            {onColdEmail && (
                              <button
                                type="button"
                                onClick={() => onColdEmail(job)}
                                className="px-4 py-2.5 rounded-xl bg-[#EAE9FD] text-[#2e2a72] text-xs font-bold hover:bg-[#dfdcfc] transition-all cursor-pointer"
                              >
                                Cold Email
                              </button>
                            )}
                          </div>
                        </div>
                        ) : (
                        <div className="space-y-4 pt-2 text-xs">
                          {/* Key Compensation Pill Card */}
                          <div className="p-3.5 rounded-xl bg-[#fbfbfe] border border-neutral-200/80 flex items-center justify-between">
                            <div>
                              <div className="text-[10px] font-extrabold uppercase tracking-wider text-neutral-400">
                                Target Compensation
                              </div>
                              <div className="text-base font-black text-[#2e2a72] mt-0.5">
                                {job.pay}
                              </div>
                            </div>
                            <span className="text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Verified Base + Equity
                            </span>
                          </div>

                          {/* Location & Status */}
                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="p-3 rounded-xl bg-neutral-50/70 border border-neutral-200/60">
                              <div className="text-[10px] font-extrabold uppercase tracking-wider text-neutral-400 mb-0.5">
                                Work Location
                              </div>
                              <div className="text-xs font-bold text-neutral-800 flex items-center gap-1">
                                <MapPin size={12} className="text-neutral-400" />
                                <span className="truncate">{job.location}</span>
                              </div>
                            </div>

                            <div className="p-3 rounded-xl bg-neutral-50/70 border border-neutral-200/60">
                              <div className="text-[10px] font-extrabold uppercase tracking-wider text-neutral-400 mb-0.5">
                                Hiring Status
                              </div>
                              <div className="text-xs font-bold text-[#2e2a72]">
                                {job.status}
                              </div>
                            </div>
                          </div>

                          {/* Role Description */}
                          <div>
                            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-neutral-500 mb-1">
                              Role Mission &amp; Scope:
                            </div>
                            <p className="text-xs text-neutral-600 leading-relaxed font-normal">
                              {job.description}
                            </p>
                          </div>

                          {/* Required Competencies */}
                          <div>
                            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-neutral-500 mb-1.5">
                              Core Technical Rubrics:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {job.skills.map((s) => (
                                <span
                                  key={s}
                                  className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20"
                                >
                                  {s}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Apply CTA in Dialog */}
                          <div className="pt-2 border-t border-neutral-100 flex items-center gap-2">
                            <a
                              href={job.applyUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 py-2.5 rounded-xl bg-[#2e2a72] text-white text-xs font-extrabold hover:bg-[#232057] active:scale-95 transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <span>Apply to {job.company}</span>
                              <ExternalLink size={14} />
                            </a>
                          </div>
                        </div>
                        )}
                      </DialogContent>
                    </Dialog>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>

          {/* Fixed Footer */}
          <TableFooter className="sticky bottom-0 bg-white z-10 shadow-inner border-t border-neutral-200">
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={3} className="font-bold text-xs text-neutral-700 pl-4">
                {matched ? "Matched Roles" : "Total Verified Roles"}: {jobs.length}{" "}
                {selectedIds.length > 0 && (
                  <span className="text-[#2e2a72] font-extrabold ml-2">
                    ({selectedIds.length} Selected)
                  </span>
                )}
              </TableCell>
              <TableCell colSpan={3} className="font-extrabold text-xs text-[#2e2a72]">
                {matched
                  ? `${jobs.length} Matching Positions Identified`
                  : "Average Pay: $235,000 / yr"}
              </TableCell>
              <TableCell colSpan={2} className="text-right pr-4">
                {selectedIds.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      const selectedJobs = jobs.filter((j) => selectedIds.includes(j.id));
                      selectedJobs.forEach((j) => window.open(j.applyUrl, "_blank"));
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-[#2e2a72] text-white text-xs font-extrabold hover:bg-[#232057] transition-all cursor-pointer shadow-xs inline-flex items-center gap-1.5"
                  >
                    <span>
                      Apply to Selected ({selectedIds.length})
                    </span>
                    <ExternalLink size={12} />
                  </button>
                ) : (
                  <span className="text-xs text-neutral-400 font-semibold">
                    Select roles for batch apply
                  </span>
                )}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}

export default TableWithDialog;
