import React, { useState, useRef, useEffect, useCallback, useMemo } from "react"
import { createPortal } from "react-dom"
import { motion, AnimatePresence } from "framer-motion"
import {
  Mic,
  MicOff,
  StopCircle,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
  Camera,
  CameraOff,
  Sparkles,
  CheckCircle2,
  Eye,
  Smartphone,
  Users,
  ExternalLink,
  X,
  Search,
  Activity,
  Send,
  User,
  Bot,
  Play,
  Terminal,
  Code,
  Copy,
  Check,
  Volume2,
  VolumeX,
  Headphones,
  Maximize2,
  Minimize2,
  ChevronDown,
  Upload,
  FileText,
  FileCheck,
  Briefcase,
  Building2,
  Trash2,
  Plus,
  ArrowRight,
  ArrowLeft,
  Brain,
  Clock,
  Award,
  HelpCircle,
  Layers,
  Compass,
  Download,
  CheckCircle,
  History,
  Flame,
  Pause,
  CheckCheck,
  BookOpen,
  Globe,
} from "lucide-react"
import { useProctoring, PROCTOR_LABELS, type ProctorReport } from "./useProctoring"
import DsaSandboxRound, { type DsaRoundSummary } from "./DsaSandboxRound"
import { useIdentityGuard, type IdentityReport } from "./useIdentityGuard"
import IdentityCheckPanel, { FaceMatchPill } from "./IdentityCheckPanel"
import AptitudeQuiz from "./AptitudeQuiz"
import FinalSummary, { type FinalReport } from "./FinalSummary"
import { AlexVoice } from "./alexVoice"
import { AnswerListener } from "./answerListener"
import { encodeWav } from "./voiceAudio"
import { useSyncedHistory } from "./useSyncedHistory"
import { BarVisualizer } from "@/components/ui/bar-visualizer"
import { AnimatedCountdown } from "@/components/ui/animated-countdown"

const POPULAR_ROLES = [
  "Software Engineer (L4/L5)",
  "Senior Backend Engineer",
  "Staff Distributed Systems Eng.",
  "Full Stack Platform Lead",
  "Machine Learning Engineer",
  "Engineering Manager",
]

const ALL_ROLES = [
  "Software Engineer (L4/L5)",
  "Software Engineer (L3/Junior)",
  "Senior Software Engineer (L5/L6)",
  "Staff Software Engineer (L6+)",
  "Principal Software Engineer",
  "Senior Backend Engineer",
  "Backend Engineer",
  "Staff Distributed Systems Eng.",
  "Full Stack Platform Lead",
  "Full Stack Engineer",
  "Senior Full Stack Engineer",
  "Frontend Engineer",
  "Senior Frontend Engineer",
  "Machine Learning Engineer",
  "Senior Machine Learning Engineer",
  "AI / LLM Research Engineer",
  "MLOps Engineer",
  "Data Engineer",
  "Senior Data Engineer",
  "Data Scientist",
  "DevOps Engineer",
  "Site Reliability Engineer (SRE)",
  "Cloud Solutions Architect",
  "Security / AppSec Engineer",
  "iOS Software Engineer",
  "Android Software Engineer",
  "Mobile Platform Lead",
  "Engineering Manager",
  "Director of Engineering",
  "Technical Program Manager (TPM)",
  "Product Manager (Technical)",
  "Quality Assurance & Automation Eng.",
  "Embedded Systems / IoT Engineer",
  "Computer Vision Engineer",
  "Natural Language Processing (NLP) Engineer",
  "Database Architect / DBA",
]

const POPULAR_COMPANIES = [
  "Google",
  "Meta",
  "Amazon",
  "Apple",
  "Microsoft",
  "Netflix",
  "Stripe",
  "OpenAI",
  "PayPal",
  "Paytm",
  "Palantir",
  "Uber",
]

const ALL_COMPANIES = [
  "PayPal",
  "Paytm",
  "Palantir",
  "Palo Alto Networks",
  "PagerDuty",
  "Pinterest",
  "Patreon",
  "Google",
  "Meta",
  "Amazon",
  "Apple",
  "Microsoft",
  "Netflix",
  "Stripe",
  "OpenAI",
  "Uber",
  "Airbnb",
  "X (Twitter)",
  "Spotify",
  "Salesforce",
  "Adobe",
  "Oracle",
  "Nvidia",
  "Datadog",
  "Snowflake",
  "Coinbase",
  "DoorDash",
  "Instacart",
  "Lyft",
  "Reddit",
  "Snap",
  "Dropbox",
  "Atlassian",
  "Shopify",
  "ByteDance",
  "LinkedIn",
  "Cisco",
  "Intel",
  "AMD",
  "Qualcomm",
  "IBM",
  "VMware",
  "Twilio",
  "Zoom",
  "Slack",
  "Square / Block",
  "Robinhood",
  "GitHub",
  "GitLab",
  "MongoDB",
  "Elastic",
  "Cloudflare",
  "CrowdStrike",
  "Splunk",
  "ServiceNow",
  "Workday",
  "Intuit",
  "eBay",
  "Booking.com",
  "Expedia",
  "Zomato",
  "Swiggy",
  "Flipkart",
  "Razorpay",
  "PhonePe",
  "CRED",
  "Meesho",
  "Zerodha",
  "Infosys",
  "TCS",
  "Wipro",
  "HCLTech",
  "Cognizant",
  "Tata 1mg",
  "Ola",
  "Freshworks",
  "BrowserStack",
  "Postman",
  "Hasura",
  "Pine Labs",
  "Policybazaar",
  "Delhivery",
  "Nykaa",
  "Groww",
  "Urban Company",
  "Zepto",
  "Blinkit",
  "Upstox",
  "BharatPe",
  "Lenskart",
  "ShareChat",
  "Zoho",
  "Samsung",
  "Sony",
  "Rakuten",
  "SAP",
  "ARM",
  "Revolut",
  "Monzo",
  "Wise",
  "Adyen",
  "Checkout.com",
  "DeepMind",
  "Anthropic",
  "Mistral AI",
  "Scale AI",
  "Cohere",
  "Perplexity",
  "Databricks",
  "Weights & Biases",
  "Figma",
  "Canva",
  "Notion",
  "Linear",
  "Vercel",
  "Supabase",
]

const ROLE_SKILLS_MAP: Record<string, string[]> = {
  "Software Engineer (L4/L5)": ["Data Structures", "Algorithms", "Concurrency", "System Latency"],
  "Senior Backend Engineer": ["Distributed Caching", "High-Throughput SQL/NoSQL", "Event-Driven Queues", "Microservices"],
  "Staff Distributed Systems Eng.": ["Consensus (Raft/Paxos)", "Partition Tolerance", "Fault Tolerance", "CAP Theorem"],
  "Staff Distributed Systems Engineer": ["Consensus (Raft/Paxos)", "Partition Tolerance", "Fault Tolerance", "CAP Theorem"],
  "Full Stack Platform Lead": ["React Server Components", "GraphQL / tRPC", "Edge Streaming", "Web Vitals & Performance"],
  "Machine Learning Engineer": ["PyTorch Distributed", "Vector Databases (RAG)", "Model Quantization", "Feature Store Pipelines"],
  "Engineering Manager": ["System Architecture", "Cross-Functional Alignment", "Incident Management", "Team Scaling"],
}

function getSkillsForRole(roleName: string): string[] {
  if (ROLE_SKILLS_MAP[roleName]) {
    return ROLE_SKILLS_MAP[roleName]
  }
  const lower = roleName.toLowerCase()
  if (lower.includes("frontend") || lower.includes("ui") || lower.includes("react")) {
    return ["React / Next.js", "State Architecture", "Web Performance & Vitals", "CSS & Responsive Layouts"]
  }
  if (lower.includes("mobile") || lower.includes("ios") || lower.includes("android")) {
    return ["Mobile Architecture", "Offline Sync & Caching", "Memory Management", "Native Platform APIs"]
  }
  if (lower.includes("machine learning") || lower.includes("ml") || lower.includes("ai") || lower.includes("vision") || lower.includes("nlp")) {
    return ["PyTorch / TensorFlow", "Vector DBs & Embeddings", "Model Quantization", "Feature Store Pipelines"]
  }
  if (lower.includes("data") || lower.includes("analytics")) {
    return ["Distributed Data Pipelines", "Apache Spark / Flink", "Data Warehousing", "Schema Design & Modeling"]
  }
  if (lower.includes("security") || lower.includes("appsec")) {
    return ["Threat Modeling", "Authentication & Cryptography", "OWASP & Vulnerability Scans", "Zero Trust Architecture"]
  }
  if (lower.includes("devops") || lower.includes("sre") || lower.includes("infra") || lower.includes("cloud")) {
    return ["Kubernetes & Containers", "Terraform / IaC", "CI/CD & Observability", "Incident Response & SRE"]
  }
  if (lower.includes("product") || lower.includes("program") || lower.includes("tpm")) {
    return ["System Architecture Tradeoffs", "Roadmap & Milestone Delivery", "Technical Feasibility", "Cross-Team Alignment"]
  }
  if (lower.includes("manager") || lower.includes("director") || lower.includes("lead")) {
    return ["System Architecture", "Cross-Functional Alignment", "Engineering Excellence", "Team Scaling & Mentorship"]
  }
  return [
    "System Architecture",
    "Scalability & Performance",
    "Production Reliability",
    "Latency & Throughput Optimization",
  ]
}

type AppState =
  | "idle"
  | "ready"
  | "interviewing"
  | "listening"
  | "processing"
  | "feedback"
  | "summarising"
  | "summary"
  | "error"

interface ChatMessage {
  id: string
  sender: "bot" | "user"
  text: string
  timestamp: string
  feedback?: {
    good?: string
    missing?: string
    improve?: string
  }
  showOpenCodeButton?: boolean
  /** "Are you ready?" prompt — renders Yes / Not yet buttons */
  readyPrompt?: boolean
}

export type InterviewSlide = "setup" | "aptitude" | "dsa" | "tech" | "cultural" | "summary"

export interface InterviewHistoryItem {
  id: string
  company: string
  role: string
  date: string
  timestamp: number
  finalFitScore: number
  hireVerdict: "Strong Hire" | "Hire" | "Leaning Hire" | "No Hire"
  roundScores: {
    aptitude: number
    dsa: number
    tech: number
    cultural: number
  }
  proctoring: {
    tabSwitches: number
    faceVerified: boolean
  }
  notes?: string
  report: FinalReport
}

const INTERVIEW_HISTORY_KEY = "vanta.mock.history.v1"

const SEED_INTERVIEWS: InterviewHistoryItem[] = [
  {
    id: "seed-interview-1",
    company: "Google",
    role: "Software Engineer (L4/L5)",
    date: "Nov 17, 2026 · 4:15 PM",
    timestamp: Date.now() - 2 * 24 * 60 * 60 * 1000,
    finalFitScore: 86.5,
    hireVerdict: "Strong Hire",
    roundScores: {
      aptitude: 88,
      dsa: 85,
      tech: 90,
      cultural: 83,
    },
    proctoring: {
      tabSwitches: 0,
      faceVerified: true,
    },
    notes: "Demonstrated strong distributed caching concepts and crisp STAR behavioral responses.",
    report: {
      fit_score: 86.5,
      skill_score: 87,
      recommendation: "Strong Hire",
      band: "L4 / SDE-II (Strong Hire)",
      weights: { aptitude: 0.2, dsa: 0.25, tech: 0.35, cultural: 0.2 },
      rounds: {
        aptitude: { score: 88, attempted: true, correct: 9, total: 10 },
        dsa: { score: 85, attempted: true, accepted: 2, total: 2, submitted: 2 },
        tech: { score: 90, attempted: true, answered: 3, total_questions: 3, raw_score: 90 },
        cultural: { score: 83, attempted: true, answered: 3, total: 3 },
      },
      integrity: { level: "clear", factor: 1.0, flags: [] },
      notes: ["Completed all 6 rounds with zero proctoring infractions."],
      headline: "Strong hire for Google L4 / SDE-II with high system design and algorithmic depth.",
      strengths: ["Clean algorithmic problem decomposition", "Deep distributed cache concurrency handling", "Clear STAR structure with quantifiable impact"],
      growth_areas: ["Handle network partition edge cases more proactively in system design"],
      next_steps: ["Study Google Spanner consensus semantics", "Practice multi-region failover architecture"],
    },
  },
  {
    id: "seed-interview-2",
    company: "Meta",
    role: "Production Engineer",
    date: "Nov 14, 2026 · 2:30 PM",
    timestamp: Date.now() - 5 * 24 * 60 * 60 * 1000,
    finalFitScore: 78.0,
    hireVerdict: "Hire",
    roundScores: {
      aptitude: 80,
      dsa: 75,
      tech: 82,
      cultural: 76,
    },
    proctoring: {
      tabSwitches: 1,
      faceVerified: true,
    },
    notes: "Good concurrency fundamentals; minor tab switch detected during round 4.",
    report: {
      fit_score: 78.0,
      skill_score: 80,
      recommendation: "Hire",
      band: "E4 Production Engineer (Hire)",
      weights: { aptitude: 0.2, dsa: 0.25, tech: 0.35, cultural: 0.2 },
      rounds: {
        aptitude: { score: 80, attempted: true, correct: 8, total: 10 },
        dsa: { score: 75, attempted: true, accepted: 1, total: 2, submitted: 2 },
        tech: { score: 82, attempted: true, answered: 3, total_questions: 3, raw_score: 82 },
        cultural: { score: 76, attempted: true, answered: 3, total: 3 },
      },
      integrity: { level: "minor", factor: 0.98, flags: ["Single brief tab switch during Round 4 (1s)"] },
      notes: ["Solid performance overall."],
      headline: "Meets Meta E4 engineering bar with solid systems troubleshooting capability.",
      strengths: ["Linux kernel & troubleshooting intuition", "Good operational mindset"],
      growth_areas: ["Graph traversal complexity optimization"],
      next_steps: ["Review Bounded Buffer concurrency patterns in C/C++ or Python"],
    },
  },
  {
    id: "seed-interview-3",
    company: "Stripe",
    role: "Backend Infrastructure Engineer",
    date: "Nov 10, 2026 · 11:00 AM",
    timestamp: Date.now() - 9 * 24 * 60 * 60 * 1000,
    finalFitScore: 91.5,
    hireVerdict: "Strong Hire",
    roundScores: {
      aptitude: 95,
      dsa: 90,
      tech: 94,
      cultural: 88,
    },
    proctoring: {
      tabSwitches: 0,
      faceVerified: true,
    },
    notes: "Flawless API design and idempotent state machine architecture.",
    report: {
      fit_score: 91.5,
      skill_score: 92,
      recommendation: "Strong Hire",
      band: "Senior Backend Infrastructure (Strong Hire)",
      weights: { aptitude: 0.2, dsa: 0.25, tech: 0.35, cultural: 0.2 },
      rounds: {
        aptitude: { score: 95, attempted: true, correct: 10, total: 10 },
        dsa: { score: 90, attempted: true, accepted: 2, total: 2, submitted: 2 },
        tech: { score: 94, attempted: true, answered: 3, total_questions: 3, raw_score: 94 },
        cultural: { score: 88, attempted: true, answered: 3, total: 3 },
      },
      integrity: { level: "clear", factor: 1.0, flags: [] },
      notes: ["Top percentile across technical and architectural depth."],
      headline: "Exemplary performance across idempotency, high availability, and financial ledger accuracy.",
      strengths: ["Idempotent distributed transactions", "Exceptional edge-case handling", "Clear communicator"],
      growth_areas: ["Keep responses slightly more concise in cultural round"],
      next_steps: ["Prepare for executive leadership bar raiser"],
    },
  },
]

export const INTERVIEW_SLIDES = [
  { id: "setup", stepNumber: 1, label: "Role, Company & JD", shortLabel: "Role & JD", title: "Role, Company & JD Calibration" },
  { id: "aptitude", stepNumber: 2, label: "Aptitude Round", shortLabel: "Aptitude", title: "Engineering Aptitude & Systems Logic" },
  { id: "dsa", stepNumber: 3, label: "DSA Round", shortLabel: "DSA", title: "Data Structures & Algorithms Implementation" },
  { id: "tech", stepNumber: 4, label: "Tech Interview", shortLabel: "Tech", title: "Live AI Interviewer & System Design" },
  { id: "cultural", stepNumber: 5, label: "Cultural Fit", shortLabel: "Cultural", title: "Company Culture & STAR Behavioral Evaluation" },
  { id: "summary", stepNumber: 6, label: "Summary", shortLabel: "Summary", title: "Comprehensive Multi-Round Scorecard" },
] as const

interface AptitudeQuestion {
  id: string
  category: string
  question: string
  options: { key: string; text: string }[]
  correctKey: string
  explanation: string
  source?: { site: string; url: string; title?: string }
}

const APTITUDE_QUESTIONS: AptitudeQuestion[] = [
  {
    id: "apt-1",
    category: "Distributed Systems & Reliability",
    question: "A high-availability cluster has two identical independent server nodes with an annual failure probability of 4% each. What is the overall cluster availability (probability that at least one node is operational)?",
    options: [
      { key: "A", text: "96.00%" },
      { key: "B", text: "99.84%" },
      { key: "C", text: "92.16%" },
      { key: "D", text: "99.16%" },
    ],
    correctKey: "B",
    explanation: "Because the nodes fail independently, the probability that both fail simultaneously is P(Both fail) = 0.04 * 0.04 = 0.0016 (0.16%). Therefore, cluster availability is 1 - 0.0016 = 0.9984 or 99.84%."
  },
  {
    id: "apt-2",
    category: "Throughput & Memory Capacity Estimation",
    question: "A service receives 20,000 write QPS. Each user session payload is 512 bytes and must be cached in Redis with a 1-hour TTL. Accounting for 30% Redis internal overhead, what is the minimum RAM required for this cache?",
    options: [
      { key: "A", text: "~47.9 GB" },
      { key: "B", text: "~12.5 GB" },
      { key: "C", text: "~84.2 GB" },
      { key: "D", text: "~36.8 GB" },
    ],
    correctKey: "A",
    explanation: "In 1 hour (3,600s), total requests = 20,000 * 3,600 = 72,000,000 items. Raw payload = 72M * 512 bytes = 36.864 GB. With 30% overhead: 36.864 * 1.30 = ~47.92 GB RAM."
  },
  {
    id: "apt-3",
    category: "Algorithms & Amortized Cost Analysis",
    question: "In a dynamic resizable array that doubles in capacity whenever full, inserting N elements takes O(N) total work. What is the amortized cost per single insert operation?",
    options: [
      { key: "A", text: "O(log N)" },
      { key: "B", text: "O(1)" },
      { key: "C", text: "O(N)" },
      { key: "D", text: "O(N log N)" },
    ],
    correctKey: "B",
    explanation: "Although occasional doubling resizes take O(k) copy time, the aggregate cost across N insertions is <= 3N operations. Divided across N operations, the amortized cost per insertion is O(1) constant time."
  },
  {
    id: "apt-4",
    category: "Networking & Bandwidth-Delay Product (BDP)",
    question: "A client in Frankfurt communicates with a data center in Virginia with a round-trip time (RTT) of 80ms over a 1 Gbps link. What is the theoretical Bandwidth-Delay Product (in megabytes)?",
    options: [
      { key: "A", text: "10 MB" },
      { key: "B", text: "80 MB" },
      { key: "C", text: "1.25 MB" },
      { key: "D", text: "100 MB" },
    ],
    correctKey: "A",
    explanation: "BDP = Bandwidth * RTT = (1,000,000,000 bits/sec) * (0.08 sec) = 80,000,000 bits. Converting to bytes: 80,000,000 / 8 = 10,000,000 bytes = 10 MB."
  },
  {
    id: "apt-5",
    category: "Quantitative Aptitude · Pipes & Cisterns",
    question: "Pipe A fills a tank in 12 hours and pipe B fills it in 15 hours. If both are opened together, how long will it take to fill the tank?",
    options: [
      { key: "A", text: "6 hours" },
      { key: "B", text: "6 hours 40 minutes" },
      { key: "C", text: "7 hours 30 minutes" },
      { key: "D", text: "13 hours 30 minutes" },
    ],
    correctKey: "B",
    explanation: "Combined rate = 1/12 + 1/15 = 5/60 + 4/60 = 9/60 = 3/20 of the tank per hour, so time = 20/3 hours = 6 hours 40 minutes."
  },
  {
    id: "apt-6",
    category: "Quantitative Aptitude · Problems on Trains",
    question: "A 150 m long train running at 54 km/h crosses a telegraph pole. How long does it take?",
    options: [
      { key: "A", text: "8 seconds" },
      { key: "B", text: "9 seconds" },
      { key: "C", text: "10 seconds" },
      { key: "D", text: "12 seconds" },
    ],
    correctKey: "C",
    explanation: "54 km/h = 54 × 5/18 = 15 m/s. Time = length / speed = 150 / 15 = 10 seconds."
  },
  {
    id: "apt-7",
    category: "Logical Reasoning · Number Series",
    question: "What comes next in the series: 2, 6, 12, 20, 30, ?",
    options: [
      { key: "A", text: "40" },
      { key: "B", text: "42" },
      { key: "C", text: "44" },
      { key: "D", text: "36" },
    ],
    correctKey: "B",
    explanation: "The terms are n(n+1): 1·2, 2·3, 3·4, 4·5, 5·6, so the next is 6·7 = 42 (differences 4, 6, 8, 10, 12)."
  },
  {
    id: "apt-8",
    category: "Quantitative Aptitude · Probability",
    question: "Two fair dice are thrown together. What is the probability that the sum of the numbers is 7?",
    options: [
      { key: "A", text: "1/6" },
      { key: "B", text: "1/12" },
      { key: "C", text: "5/36" },
      { key: "D", text: "7/36" },
    ],
    correctKey: "A",
    explanation: "Favourable outcomes: (1,6), (2,5), (3,4), (4,3), (5,2), (6,1) = 6 of 36 equally likely outcomes, so P = 6/36 = 1/6."
  },
  {
    id: "apt-9",
    category: "Quantitative Aptitude · Percentage",
    question: "The price of an item is increased by 20% and then the new price is decreased by 20%. What is the net change?",
    options: [
      { key: "A", text: "No change" },
      { key: "B", text: "4% increase" },
      { key: "C", text: "4% decrease" },
      { key: "D", text: "2% decrease" },
    ],
    correctKey: "C",
    explanation: "1.20 × 0.80 = 0.96 of the original price, i.e. a net 4% decrease."
  },
  {
    id: "apt-10",
    category: "Algorithms · Complexity",
    question: "What is the worst-case time complexity of binary search on a sorted array of n elements?",
    options: [
      { key: "A", text: "O(1)" },
      { key: "B", text: "O(log n)" },
      { key: "C", text: "O(n)" },
      { key: "D", text: "O(n log n)" },
    ],
    correctKey: "B",
    explanation: "Each comparison halves the remaining search range, so at most ⌊log₂ n⌋ + 1 comparisons are needed: O(log n)."
  },
  {
    id: "apt-11",
    category: "Data Structures · Graph Traversal",
    question: "Which data structure is used to implement breadth-first search (BFS) on a graph?",
    options: [
      { key: "A", text: "Stack" },
      { key: "B", text: "Queue" },
      { key: "C", text: "Priority queue (min-heap)" },
      { key: "D", text: "Hash set only" },
    ],
    correctKey: "B",
    explanation: "BFS visits nodes level by level in FIFO order, which a queue provides. A stack gives depth-first search; a min-heap gives Dijkstra's algorithm."
  },
  {
    id: "apt-12",
    category: "Networking · TCP",
    question: "What is the correct order of segments in a TCP three-way handshake?",
    options: [
      { key: "A", text: "SYN → ACK → SYN-ACK" },
      { key: "B", text: "SYN → SYN-ACK → ACK" },
      { key: "C", text: "ACK → SYN → SYN-ACK" },
      { key: "D", text: "SYN-ACK → SYN → ACK" },
    ],
    correctKey: "B",
    explanation: "The client sends SYN, the server replies SYN-ACK, and the client confirms with ACK, after which the connection is established."
  }
]

interface CulturalQuestion {
  id: string
  title: string
  category: string
  prompt: string
  sampleAnswer: {
    situation: string
    task: string
    action: string
    result: string
  }
  // Present on questions fetched live (backend /questions/cultural)
  value?: { name: string; description: string; source_url?: string } | null
  look_for?: string[]
  sample_source?: "github" | "ai" | null
  source?: { site: string; url: string; title?: string }
}

const CULTURAL_QUESTIONS: CulturalQuestion[] = [
  {
    id: "cult-1",
    title: "Technical Disagreement & Principled Decision Making",
    category: "Influence & Principled Disagreement",
    prompt: "Describe a situation where you had a deep architectural disagreement with a Staff/Principal engineer or Tech Lead. How did you resolve the deadlock while preserving engineering velocity?",
    sampleAnswer: {
      situation: "During the migration of our transaction ledger at high volume (45K QPS), a Principal Engineer insisted on maintaining a synchronous multi-region two-phase commit (2PC), which added 180ms p99 write latency.",
      task: "I needed to propose an alternative that guaranteed strict eventual consistency without sacrificing the user-facing latency budget of <50ms.",
      action: "I built a synthetic benchmark prototype comparing Raft-replicated event streaming with idempotent outbox pattern against 2PC. I presented a data-driven trade-off matrix covering failure domain boundaries and failover recovery windows.",
      result: "The team aligned on the event-sourced outbox pattern. P99 latency dropped by 68% (from 210ms to 42ms) with zero data loss during simulated regional partition drills."
    }
  },
  {
    id: "cult-2",
    title: "High-Severity Production Incident & Blameless Ownership",
    category: "Extreme Ownership & Resilience",
    prompt: "Tell me about a high-severity production outage or broken customer SLA under your watch. How did you triage, communicate, and implement permanent structural safeguards?",
    sampleAnswer: {
      situation: "A bad database schema migration deadlocked connection pools across 12 microservices, causing a 28-minute outage on our core checkout flow during peak traffic.",
      task: "As Incident Commander, I had to restore traffic immediately, communicate transparently with leadership, and eliminate the vulnerability from our CI/CD pipeline.",
      action: "I triggered an automated rollback to the blue cluster snapshot within 4 minutes, issued live status updates every 10 minutes, and subsequently led a blameless post-mortem that identified missing zero-downtime lock timeouts.",
      result: "We implemented automated gh-ost shadow migrations and automated pre-flight connection pressure checks in CI, resulting in zero schema-related outages over the following 18 months."
    }
  },
  {
    id: "cult-3",
    title: "Navigating Ambiguity & Delivering Under Unclear Specs",
    category: "Bias for Action & Autonomy",
    prompt: "Walk me through an engineering project where product requirements were ambiguous, timeline was aggressive, and external dependencies were delayed. How did you ship?",
    sampleAnswer: {
      situation: "We were tasked with delivering a multi-tenant vector similarity search engine for enterprise LLM agents before the upstream model provider finalized their embedding dimensions and token specs.",
      task: "Deliver an extensible ingestion & query API in 6 weeks without risking costly database re-indexing when specs finalized.",
      action: "I decoupled the storage layer with an abstract adapter interface supporting both 768-dim and 1536-dim vector indices behind dynamic feature flags, and established weekly synchronous design alignment with stakeholders.",
      result: "We delivered MVP 10 days ahead of schedule. When the external vendor changed vector embeddings, our adapter enabled a seamless migration with zero client code changes."
    }
  }
]

const introText = (first: string) =>
  `Hello${first ? ` ${first}` : ""}! I am Alex, your Technical Interviewer today. Before we begin, please complete the quick voice and face identity check — the interview starts right after it.`

export default function MockInterviewArena({ candidateName = "" }: { candidateName?: string } = {}) {
  // First name of the signed-in user (Google profile / dashboard profile); empty → Alex greets without a name.
  const firstName = candidateName.trim().split(/\s+/)[0] || ""
  const hiName = firstName ? ` ${firstName}` : ""
  const [interviewStage, setInterviewStage] = useState<InterviewSlide>("setup")
  const [activeTab, setActiveTab] = useState<"workspace" | "diagnostics">("workspace")
  const [company, setCompany] = useState("Google")
  const [isCustomCompany, setIsCustomCompany] = useState(false)
  const [customCompanyText, setCustomCompanyText] = useState("")
  const [companySearch, setCompanySearch] = useState("")

  const [role, setRole] = useState("Software Engineer (L4/L5)")
  const [isCustomRole, setIsCustomRole] = useState(false)
  const [customRoleText, setCustomRoleText] = useState("")
  const [roleSearch, setRoleSearch] = useState("")

  // Search indexing and filtering for Roles
  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase()
    if (!q) {
      const defaults = POPULAR_ROLES
      if (role && !defaults.includes(role)) {
        return [role, ...defaults]
      }
      return defaults
    }
    return ALL_ROLES.filter((r) => r.toLowerCase().includes(q)).sort((a, b) => {
      const aStarts = a.toLowerCase().startsWith(q)
      const bStarts = b.toLowerCase().startsWith(q)
      if (aStarts && !bStarts) return -1
      if (!aStarts && bStarts) return 1
      return a.localeCompare(b)
    })
  }, [roleSearch, role])

  // Search indexing and filtering for Companies
  const filteredCompanies = useMemo(() => {
    const q = companySearch.trim().toLowerCase()
    if (!q) {
      const defaults = POPULAR_COMPANIES
      if (company && !defaults.includes(company)) {
        return [company, ...defaults]
      }
      return defaults
    }
    return ALL_COMPANIES.filter((c) => c.toLowerCase().includes(q)).sort((a, b) => {
      const aStarts = a.toLowerCase().startsWith(q)
      const bStarts = b.toLowerCase().startsWith(q)
      if (aStarts && !bStarts) return -1
      if (!aStarts && bStarts) return 1
      return a.localeCompare(b)
    })
  }, [companySearch, company])

  // Job Description Upload & Paste State
  const [jdFileName, setJdFileName] = useState<string | null>(null)
  const [jdFileSize, setJdFileSize] = useState<string | null>(null)
  const [jdText, setJdText] = useState<string>("")
  const [isPasteJdOpen, setIsPasteJdOpen] = useState(false)
  const jdFileInputRef = useRef<HTMLInputElement>(null)

  const activeRoleName = isCustomRole ? (customRoleText.trim() || "Custom Engineering Role") : role
  const activeCompanyName = isCustomCompany ? (customCompanyText.trim() || "Target Enterprise") : company

  const extractedSkills = getSkillsForRole(activeRoleName)

  const handleJdFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setJdFileName(file.name)
    const sizeKb = Math.round(file.size / 1024)
    setJdFileSize(sizeKb > 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`)

    if (file.type.includes("text") || file.name.endsWith(".txt")) {
      const reader = new FileReader()
      reader.onload = (ev) => {
        const content = ev.target?.result as string
        if (content) setJdText(content)
      }
      reader.readAsText(file)
    }
  }

  const handleClearJd = () => {
    setJdFileName(null)
    setJdFileSize(null)
    setJdText("")
    if (jdFileInputRef.current) jdFileInputRef.current.value = ""
  }

  const [state, setState] = useState<AppState>("idle")
  const [questions, setQuestions] = useState<string[]>([])
  const [currentQ, setCurrentQ] = useState("")
  const [asked, setAsked] = useState<string[]>([])
  const [summary, setSummary] = useState<any>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)

  // Aptitude Round State
  const [aptitudeAnswers, setAptitudeAnswers] = useState<Record<string, string>>({})
  const [fetchedAptitude, setFetchedAptitude] = useState<AptitudeQuestion[] | null>(null)
  const [aptitudeFetchKey, setAptitudeFetchKey] = useState<string | null>(null)
  const [aptitudeLoading, setAptitudeLoading] = useState(false)
  const [aptitudeFetchError, setAptitudeFetchError] = useState<string | null>(null)
  const [aptitudeMeta, setAptitudeMeta] = useState<{ engine?: string; profile?: string } | null>(null)
  const [aptitudeTimeLeft, setAptitudeTimeLeft] = useState(15 * 60)
  const [isAptitudeTimerActive, setIsAptitudeTimerActive] = useState(true)
  const [showAptitudeExpl, setShowAptitudeExpl] = useState<Record<string, boolean>>({})

  // Target Countdown Timers for Rounds 2, 3, 4
  // Section timers start only when the candidate opens that section (aptitude: once its questions have loaded).
  const APTITUDE_MINUTES = 25
  const DSA_MINUTES = 45
  const TECH_MINUTES = 45
  const [aptitudeTargetDate, setAptitudeTargetDate] = useState<Date | null>(null)
  const [dsaTargetDate, setDsaTargetDate] = useState<Date | null>(null)
  const [techTargetDate, setTechTargetDate] = useState<Date | null>(null)
  const [dsaReady, setDsaReady] = useState(false)
  const [aptitudeTimeUp, setAptitudeTimeUp] = useState(false)

  // DSA Round (sandbox) summary, reported by <DsaSandboxRound />
  const [dsaSummary, setDsaSummary] = useState<DsaRoundSummary | null>(null)

  // Cultural Fit State
  const [activeCulturalIndex, setActiveCulturalIndex] = useState(0)
  const [culturalAnswers, setCulturalAnswers] = useState<
    Record<string, { situation: string; task: string; action: string; result: string }>
  >({})
  const [fetchedCultural, setFetchedCultural] = useState<CulturalQuestion[] | null>(null)
  const [culturalFetchKey, setCulturalFetchKey] = useState<string | null>(null)
  const [culturalLoading, setCulturalLoading] = useState(false)
  const [culturalFetchError, setCulturalFetchError] = useState<string | null>(null)
  const [culturalMeta, setCulturalMeta] = useState<{ values: { name: string; description: string }[]; valuesUrl: string | null } | null>(null)
  const culturalQuestions: CulturalQuestion[] = fetchedCultural ?? CULTURAL_QUESTIONS

  // Chat Transcript State
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: "intro-1",
      sender: "bot",
      text: introText(firstName),
      timestamp: "Just now",
    },
  ])
  useEffect(() => {
    setChatMessages((prev) =>
      prev.map((m) => (m.id === "intro-1" ? { ...m, text: introText(firstName) } : m)),
    )
  }, [firstName])
  const [textInput, setTextInput] = useState("")
  const [isCameraExpanded, setIsCameraExpanded] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const isMutedRef = useRef(false)
  const [isAlexSpeaking, setIsAlexSpeaking] = useState(false)

  // Alex speaks with ONE voice: Kokoro neural TTS from the backend (see alexVoice.ts).
  // `synthRef.current.cancel()` keeps working everywhere it was used before.
  const alexVoiceRef = useRef<AlexVoice | null>(null)
  if (!alexVoiceRef.current && typeof window !== "undefined") alexVoiceRef.current = new AlexVoice()
  const synthRef = useRef<{ cancel: () => void } | null>({ cancel: () => alexVoiceRef.current?.stop() })
  const recRef = useRef<any>(null)
  const histRef = useRef<any[]>([])
  const questRef = useRef<string[]>([])
  const askedRef = useRef<string[]>([])
  const accRef = useRef("")
  const sendRef = useRef<((s: string) => void) | null>(null)

  // Spoken answers: recorded locally, transcribed by Whisper (/interview/transcribe), live captions while speaking.
  const listenerRef = useRef<AnswerListener | null>(null)
  const [liveCaption, setLiveCaption] = useState("")
  const [micLevel, setMicLevel] = useState(0)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [handsFree, setHandsFree] = useState(true)
  const handsFreeRef = useRef(true)
  handsFreeRef.current = handsFree
  const currentQRef = useRef("")

  // Round 4 progress: exactly TECH_QUESTION_COUNT questions; ends automatically after the last answer.
  const TECH_QUESTION_COUNT = 10
  const [techAnswered, setTechAnswered] = useState(0)
  const [techSkipped, setTechSkipped] = useState(0)
  const [techLiveScores, setTechLiveScores] = useState<number[]>([])
  const [techEndedEarly, setTechEndedEarly] = useState(false)
  const [confirmEndOpen, setConfirmEndOpen] = useState(false)
  const techCompleteRef = useRef(false)
  const chatScrollRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)

  // In-browser Proctoring Engine
  const proctor = useProctoring(videoRef, !!stream)
  const [proctorReport, setProctorReport] = useState<ProctorReport | null>(null)

  // Voice + face anti-impersonation guard (calibrate once, then verified live during the interview)
  const identity = useIdentityGuard({
    videoRef,
    cameraOn: !!stream,
    facesInView: proctor.diagnostics.faces,
    monitoring: interviewStage === "tech" && !["idle", "summarising", "summary"].includes(state),
    candidateName: candidateName.trim(),
  })
  const identityRef = useRef(identity)
  identityRef.current = identity
  const [identityReport, setIdentityReport] = useState<IdentityReport | null>(null)

  // After the identity check: Alex welcomes the candidate and asks "Are you ready?" — the interview starts on "yes".
  const [readyPhase, setReadyPhase] = useState<"none" | "asked" | "started">("none")
  const readyPhaseRef = useRef(readyPhase)
  readyPhaseRef.current = readyPhase

  const [testTabAlert, setTestTabAlert] = useState(false)
  useEffect(() => {
    const handler = () => setTestTabAlert(true)
    window.addEventListener("vanta-test-tab-alert", handler)
    return () => window.removeEventListener("vanta-test-tab-alert", handler)
  }, [])

  // Final multi-round report (Rounds 2-5 → one fit score), computed by backend /interview/final-report
  const [finalReport, setFinalReport] = useState<FinalReport | null>(null)
  const [finalLoading, setFinalLoading] = useState(false)
  const [finalError, setFinalError] = useState<string | null>(null)
  const finalKeyRef = useRef<string | null>(null)

  // ── Mock Interview History State & Persistence ────────────────────────────
  // Saved in this browser and synced to Supabase (backend /api/history/interviews)
  const [interviewHistory, setInterviewHistory, historySynced] = useSyncedHistory<InterviewHistoryItem>(
    "interviews",
    INTERVIEW_HISTORY_KEY,
    { seed: SEED_INTERVIEWS, sortKey: (i) => i.timestamp || 0 },
  )
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [historyFilter, setHistoryFilter] = useState<"all" | "Strong Hire" | "Hire" | "Needs Improvement">("all")
  const [historySearch, setHistorySearch] = useState("")

  const loadInterviewFromHistory = (item: InterviewHistoryItem) => {
    setCompany(item.company)
    setRole(item.role)
    setFinalReport(item.report)
    setInterviewStage("summary")
    setShowHistoryModal(false)
    const main = document.querySelector("main")
    if (main) main.scrollTop = 0
  }

  const retakeInterviewFromHistory = (item: InterviewHistoryItem) => {
    setCompany(item.company)
    setRole(item.role)
    reset()
    setInterviewStage("setup")
    setShowHistoryModal(false)
    const main = document.querySelector("main")
    if (main) main.scrollTop = 0
  }

  const deleteInterviewFromHistory = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setInterviewHistory((prev) => prev.filter((item) => item.id !== id))
  }

  useEffect(() => {
    questRef.current = questions
  }, [questions])
  useEffect(() => {
    askedRef.current = asked
  }, [asked])

  // Scroll chat to bottom when messages update
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight
    }
  }, [chatMessages, state])

  // Connect camera stream to video element
  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream
      videoRef.current.play().catch(() => { })
    }
  }, [stream, activeTab, isCameraExpanded, identity.ready])

  useEffect(() => {
    return () => {
      stopCamera()
    }
  }, [])

  const stopCamera = () => {
    setStream((prev) => {
      if (prev) prev.getTracks().forEach((t) => t.stop())
      return null
    })
  }

  const startCamera = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      setStream(s)
      return s
    } catch (e) {
      console.warn("Camera access denied or unavailable", e)
      return null
    }
  }

  const toggleCamera = async () => {
    if (stream) {
      stopCamera()
    } else {
      await startCamera()
    }
  }

  const speak = useCallback((text: string, onEnd?: () => void) => {
    const voice = alexVoiceRef.current
    if (!text || !voice || isMutedRef.current) {
      setIsAlexSpeaking(false)
      onEnd?.()
      return
    }
    voice.stop()
    voice
      .speak(text, () => setIsAlexSpeaking(true))
      .then((result) => {
        if (result === "unavailable") console.warn("[Alex] Kokoro TTS unavailable — is the backend running on :8000?")
        if (result === "interrupted") return // stopped (tab/round change, candidate started talking) → no follow-up
        setIsAlexSpeaking(false)
        onEnd?.()
      })
  }, [])

  const toggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev
      isMutedRef.current = next
      if (next && synthRef.current) {
        synthRef.current.cancel()
        setIsAlexSpeaking(false)
      } else if (!next && currentQ) {
        speak(currentQ)
      }
      return next
    })
  }

  const getOfflineFeedback = (answer: string) => {
    return {
      good:
        answer.length > 25
          ? "Solid conceptual articulation, clear terminology, and appropriate approach."
          : "Direct answer that answers the prompt.",
      missing:
        "Consider discussing production concurrency, cache invalidation policies, or worst-case complexity.",
      improve:
        "Structure trade-offs explicitly (e.g. read throughput vs memory overhead) before concluding.",
    }
  }

  const sendMessage = async (msg: string) => {
    if (readyPhaseRef.current === "asked") {
      handleReadyReply(msg)
      return
    }
    setState("processing")
    const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

    // Add candidate message to chat transcript
    setChatMessages((prev) => [
      ...prev,
      {
        id: `user-${Date.now()}`,
        sender: "user",
        text: msg,
        timestamp: timeStr,
      },
    ])

    const h = histRef.current
    const qs = questRef.current
    const as = askedRef.current

    try {
      let data: any
      try {
        const res = await fetch("http://localhost:8000/interview/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            history: h,
            user_message: msg,
            company: activeCompanyName,
            role: activeRoleName,
            jd_text: jdText,
            jd_file_name: jdFileName,
            questions: qs,
            asked_questions: as,
            current_question: currentQRef.current,
          }),
        })
        if (!res.ok) throw new Error("Backend offline")
        data = await res.json()
      } catch {
        const nextQ = qs.find((q) => !as.includes(q)) || null
        const offlineFb = getOfflineFeedback(msg)
        data = {
          reply: nextQ
            ? "Good analysis on that approach. Let's dig deeper into the system design implications."
            : "Thanks — that covers the technical discussion.",
          feedback: offlineFb,
          next_question: nextQ,
        }
      }

      const { reply, feedback: fb, next_question } = data
      const newHist = [
        ...h,
        { role: "user", content: msg },
        { role: "assistant", content: reply },
      ]
      histRef.current = newHist

      if (next_question && !as.includes(next_question)) {
        setAsked((p) => [...p, next_question])
      }

      const pf = typeof fb === "object" ? fb : null

      // Count only real answers (clarifications / repeats don't advance the interview).
      const intent: string = data.intent ?? "answer"
      const advanced: boolean = data.advanced ?? true
      const answeredNow = advanced && intent === "answer" ? techAnsweredRef.current + 1 : techAnsweredRef.current
      if (advanced && intent === "answer") setTechAnswered(answeredNow)
      if (advanced && intent === "skip") setTechSkipped((n) => n + 1)
      if (typeof data.score === "number") setTechLiveScores((p) => [...p, data.score])
      const complete = Boolean(data.is_complete) || (advanced && !next_question)
      if (complete) {
        techCompleteRef.current = true
        const closing = `${reply}\n\nThat was the last of the ${qs.length} questions — thank you! Let's move on to the Cultural Fit round.`
        setChatMessages((prev) => [
          ...prev,
          {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text: closing,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            feedback: pf || undefined,
          },
        ])
        setCurrentQ("")
        setState("interviewing")
        const finish = () => {
          if (!techCompleteRef.current) return
          techCompleteRef.current = false
          handleSummaryRef.current({ early: false })
        }
        speak(closing, finish)
        window.setTimeout(finish, 25000) // safety net if the closing line is interrupted
        return
      }

      setChatMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          sender: "bot",
          text: reply,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          feedback: pf || undefined,
        },
      ])

      if (pf) {
        setState("feedback")
        setCurrentQ(next_question || "")
        speak(reply)
      } else {
        const questionToAsk = next_question || ""
        setCurrentQ(questionToAsk)
        setState("interviewing")
        speak(questionToAsk ? `${reply} Next: ${questionToAsk}` : reply, questionToAsk ? autoListen : undefined)
      }
    } catch {
      setState("error")
    }
  }
  sendRef.current = sendMessage
  const techAnsweredRef = useRef(techAnswered)
  techAnsweredRef.current = techAnswered
  currentQRef.current = currentQ
  const interviewStageRef = useRef(interviewStage)
  interviewStageRef.current = interviewStage

  const getQuestionsForRole = (targetRole: string) => getQuestionBankForRole(targetRole).slice(0, TECH_QUESTION_COUNT)

  const getQuestionBankForRole = (targetRole: string) => {
    const lower = ` ${targetRole.toLowerCase()} `
    const has = (...words: string[]) => words.some((w) => new RegExp(`\\b${w}\\b`).test(lower))
    if (has("machine learning", "ml", "ai", "data scientist", "deep learning", "llm")) {
      return [
        "To start, could you describe a real-time machine learning system you designed? How did you balance model accuracy with sub-50ms inference latency?",
        "When scaling deep learning models in production, what trade-offs do you consider between FP16 vs INT8 quantization and continuous batching?",
        "How would you design a feature store and embedding cache so training and online inference stay consistent, and how do you detect and evict stale embeddings?",
        "How do you detect and respond to data drift and concept drift for a model that is already serving production traffic?",
        "Walk me through how you would design an offline and online evaluation pipeline, including A/B testing, for a new ranking model.",
        "How would you architect a retrieval-augmented generation system over millions of internal documents, and how would you measure answer quality?",
        "Your training job's loss suddenly diverges after a code change. How do you debug it systematically?",
        "How do you handle severe class imbalance and noisy labels, and which metrics do you trust in that situation?",
        "Design a batch and streaming pipeline that computes features for both training and real-time inference without training/serving skew.",
        "How would you reduce GPU serving cost for a large model by 50% without a noticeable drop in quality?",
        "How do you version datasets, models and experiments so that any production prediction can be reproduced months later?",
        "Tell me how you would roll out a new model safely: shadow traffic, canaries, guardrail metrics and rollback criteria.",
      ]
    }
    if (has("staff", "principal", "distributed", "systems", "system", "backend", "back-end", "platform", "infrastructure", "sre", "devops")) {
      return [
        "To begin, how do you architect multi-datacenter services to tolerate network partitions while maintaining linearizable consistency guarantees?",
        "Can you walk me through the trade-offs between Paxos, Raft, and Gossip protocols when designing a distributed cluster leader election system?",
        "Design a distributed rate limiter for a multi-region API. How does it behave during a network partition, and what consistency trade-offs would you accept?",
        "How would you design an idempotent payment or order API that is safe under client retries and duplicate message delivery?",
        "Compare event sourcing with a traditional CRUD model. When would you choose the outbox pattern, and how do you guarantee exactly-once side effects?",
        "How do you shard a rapidly growing relational database, and how would you migrate to the new sharding scheme with zero downtime?",
        "Walk me through designing a URL shortener that serves 100,000 reads per second with p99 latency under 20 ms.",
        "A downstream dependency becomes slow and your service starts timing out. How do timeouts, retries with backoff, circuit breakers and bulkheads interact here?",
        "How would you design a distributed job scheduler that guarantees each job runs at least once and never twice concurrently?",
        "What signals do you put on your SLO dashboard, and how do you use error budgets to decide between shipping features and reliability work?",
        "Explain how you would prevent a cache stampede when a very hot key expires under heavy load.",
        "How would you design a multi-tenant system so that one noisy tenant cannot degrade every other tenant?",
      ]
    }
    if (has("frontend", "front-end", "full stack", "fullstack", "ui", "react", "web", "lead")) {
      return [
        "To start off, how do you architect modern web applications to optimize Core Web Vitals (LCP, INP, CLS) across disparate network conditions?",
        "When designing optimistic UI mutations, how do you handle state reconciliation and rollback if server-side validation fails?",
        "How would you design client-side data fetching with stale-while-revalidate caching and request de-duplication for a large single-page application?",
        "How do you decide between server-side rendering, static generation, streaming and client-side rendering for different pages of a product?",
        "How would you structure state management in a large React application, and what belongs in server state versus client state?",
        "Walk me through how you would design a reusable, accessible component library used by several product teams.",
        "A page becomes sluggish when rendering a list of 10,000 rows. How do you diagnose and fix it?",
        "How do you design a front-end architecture so multiple teams can deploy independently, and when are micro-frontends worth it?",
        "What is your strategy for preventing XSS and CSRF, and for handling authentication tokens securely in the browser?",
        "How would you build real-time collaborative editing or live updates, and how do you handle conflicts and reconnects?",
        "How do you test a complex front-end: what do you cover with unit, integration and end-to-end tests, and how do you keep them fast and reliable?",
        "How would you roll out a risky UI change to millions of users, and which metrics would tell you to roll it back?",
      ]
    }
    return [
      "To start off, can you tell me about a high-throughput system you worked on recently? How did you approach the architectural trade-offs?",
      "What are the operational trade-offs between TTL expiration and Least Recently Used (LRU) cache eviction policies under heavy writes?",
      "A production database is showing rising p99 latency. Walk me through how you would find the slow queries and decide between indexing, caching, or schema changes.",
      "How would you design a notification system that sends email, SMS and push notifications reliably to millions of users?",
      "Explain how you would design a REST or gRPC API so that it can evolve without breaking existing clients.",
      "When would you pick a relational database over a document or key-value store? Give a concrete example of each.",
      "How do you approach a production incident you have never seen before, from detection through to the post-mortem?",
      "Design a file upload service that handles multi-gigabyte files, resumable uploads and virus scanning.",
      "How do processes, threads and async I/O differ, and how do you choose a concurrency model for a network service?",
      "How would you design a search feature with autocomplete for a product catalogue of ten million items?",
      "What makes code easy to change six months later? Walk me through how you review a pull request.",
      "How would you break a large monolith into services, and what would you deliberately keep together?",
    ]
  }

  const loadOfflineQuestions = () => {
    const qList = getQuestionsForRole(activeRoleName)
    setQuestions(qList)
    setCurrentQ(qList[0])
    setState("ready")
  }

  const startInterview = async (opts: { afterReady?: boolean } = {}) => {
    setReadyPhase("started")
    setTechAnswered(0)
    setTechSkipped(0)
    setTechLiveScores([])
    setTechEndedEarly(false)
    techCompleteRef.current = false
    setSummary(null)
    setProctorReport(null)
    if (!stream) await startCamera()
    const roleQuestions = questions.length > 0 ? questions : getQuestionsForRole(activeRoleName)
    setQuestions(roleQuestions)
    const firstQ = roleQuestions[0]
    setCurrentQ(firstQ)
    setAsked([firstQ]) // the backend expects asked_questions to include the current question
    askedRef.current = [firstQ]
    // Round 4 timer starts now: identity verified and questions ready.
    setTechTargetDate((prev) => prev ?? new Date(Date.now() + TECH_MINUTES * 60 * 1000))

    const introText = jdFileName
      ? `Alex: Welcome${hiName}! I am your Technical Interviewer for the ${activeRoleName} position at ${activeCompanyName}. I've ingested your Job Description (${jdFileName}) and calibrated the evaluation rubric to focus on ${extractedSkills.slice(0, 3).join(", ")}. This round covers system design, architecture and engineering trade-offs — coding was assessed in the DSA round.\n\nQuestion 1: ${firstQ}`
      : `Alex: Welcome${hiName}! I am your Technical Interviewer for the ${activeRoleName} position at ${activeCompanyName}. We'll focus on conceptual architecture, system design and trade-off questions.\n\nQuestion 1: ${firstQ}`

    const text = opts.afterReady ? `Great, let's begin.\n\nQuestion 1: ${firstQ}` : introText
    setChatMessages((prev) => [
      ...prev,
      {
        id: `q-${Date.now()}`,
        sender: "bot",
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ])
    setState("interviewing")
    speak(opts.afterReady ? `Great, let's begin. Question 1. ${firstQ}` : firstQ, autoListen)
  }

  // ── "Are you ready?" handshake ────────────────────────────────────────────
  const askIfReady = () => {
    const roleQuestions = questions.length > 0 ? questions : getQuestionsForRole(activeRoleName)
    if (questions.length === 0) setQuestions(roleQuestions)
    const welcome =
      `Welcome${firstName ? `, ${firstName}` : ""}! Your voice and face are verified. I'm Alex, your technical interviewer for the ${activeRoleName} role at ${activeCompanyName}. ` +
      `We'll go through ${roleQuestions.length} system design and engineering questions — about ${TECH_MINUTES} minutes, and the timer starts when we begin. ` +
      `Are you ready to start?`
    setReadyPhase("asked")
    setState("ready")
    setChatMessages((prev) => [
      ...prev,
      {
        id: `ready-${Date.now()}`,
        sender: "bot",
        text: welcome,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        readyPrompt: true,
      },
    ])
    // Speak, then listen for the answer hands-free (the buttons / typing work too).
    speak(welcome, () => {
      if (readyPhaseRef.current === "asked") autoListen()
    })
  }

  const handleReadyReply = (reply: string) => {
    const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    setChatMessages((prev) => [...prev, { id: `user-${Date.now()}`, sender: "user", text: reply, timestamp: timeStr }])
    const lower = reply.toLowerCase()
    const negative = /\b(no|not|wait|minute|later|hold on|not yet)\b/.test(lower)
    const affirmative = /\b(yes|yeah|yep|yup|ready|sure|ok|okay|start|begin|go ahead|let'?s go|absolutely|definitely|of course)\b/.test(lower)
    if (affirmative && !negative) {
      startInterview({ afterReady: true })
      return
    }
    const nudge = "No problem — take your time. Say or type \"ready\" whenever you'd like to begin."
    setChatMessages((prev) => [
      ...prev,
      { id: `ready-${Date.now()}`, sender: "bot", text: nudge, timestamp: timeStr, readyPrompt: true },
    ])
    setState("ready")
    speak(nudge, autoListen)
  }

  // ── Spoken answers ─────────────────────────────────────────────────────────
  const startListening = async () => {
    if (!identityRef.current.ready) {
      identityRef.current.setError("Complete the identity check above (read the sentence while facing the camera) before answering.")
      return
    }
    if (listenerRef.current?.isActive || isTranscribing) return
    synthRef.current?.cancel()
    setIsAlexSpeaking(false)
    setTextInput("")
    setLiveCaption("")
    const listener = new AnswerListener({
      onLevel: setMicLevel,
      onCaption: setLiveCaption,
      onAutoStop: (reason) => finishListeningRef.current(reason),
      silenceMs: 4000,
    })
    listenerRef.current = listener
    try {
      await listener.start()
    } catch {
      identityRef.current.setError("Microphone access was blocked — allow the mic to answer by voice, or type your answer below.")
      return
    }
    setState("listening")
  }

  const finishListening = async (reason: "manual" | "silence" | "max" = "manual") => {
    const listener = listenerRef.current
    if (!listener?.isActive) return
    const rec = listener.stop()
    const waitingForReady = readyPhaseRef.current === "asked"
    const backTo = waitingForReady ? "ready" : "interviewing"
    if (!rec.hadSpeech) {
      setLiveCaption("")
      setState(backTo)
      return
    }
    setIsTranscribing(true)
    setState(backTo)
    const label = waitingForReady ? "ready reply" : `answer ${askedRef.current.length + 1}`
    identityRef.current.verifyAnswerAudio(rec.chunks, label) // voice ID on the very same audio
    let text = ""
    try {
      const form = new FormData()
      form.append("audio", encodeWav(rec.chunks), "answer.wav")
      form.append("context", currentQRef.current || "")
      const res = await fetch("http://localhost:8000/interview/transcribe", { method: "POST", body: form })
      const data = await res.json().catch(() => ({}))
      if (res.ok) text = String(data.text || "")
    } catch {
      /* backend unreachable → fall back to the live caption below */
    }
    if (!text.trim()) text = rec.captionText
    setIsTranscribing(false)
    setLiveCaption("")
    if (!text.trim()) {
      const sorry = "Sorry, I couldn't make that out. Could you say that again?"
      setChatMessages((prev) => [
        ...prev,
        { id: `bot-${Date.now()}`, sender: "bot", text: sorry, timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) },
      ])
      speak(sorry, autoListen)
      return
    }
    sendRef.current?.(text.trim())
  }
  const finishListeningRef = useRef(finishListening)
  finishListeningRef.current = finishListening

  const cancelListening = () => {
    listenerRef.current?.cancel()
    setLiveCaption("")
    setMicLevel(0)
    setState(readyPhaseRef.current === "asked" ? "ready" : "interviewing")
  }

  /** Hands-free: after Alex finishes speaking, start listening for the answer. */
  function autoListen() {
    if (!handsFreeRef.current) return
    if (interviewStageRef.current !== "tech" || document.hidden) return
    startListening()
  }

  const stopListening = () => finishListening("manual")

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!textInput.trim()) return
    if (!identityRef.current.ready) {
      identityRef.current.setError("Complete the identity check above (read the sentence while facing the camera) before answering.")
      return
    }
    const txt = textInput.trim()
    setTextInput("")
    sendMessage(txt)
  }

  const handleNextQuestion = () => {
    if (!currentQ) {
      handleSummary({ early: false })
      return
    }
    const promptText = `Question: ${currentQ}`

    setState("interviewing")
    setChatMessages((prev) => [
      ...prev,
      {
        id: `q-${Date.now()}`,
        sender: "bot",
        text: promptText,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ])
    speak(promptText, autoListen)
  }

  const handleSummary = async (opts: { early?: boolean } = {}) => {
    setConfirmEndOpen(false)
    setTechEndedEarly(Boolean(opts.early))
    synthRef.current?.cancel()
    listenerRef.current?.cancel()
    setState("summarising")
    const report = proctor.getReport()
    setProctorReport(report)
    identity.getReport().then(setIdentityReport)
    stopCamera()

    // The tech-round review is produced from the real answers as part of the final report.
    // Flow: Round 4 (tech) → Round 5 (cultural fit) → final summary.
    setSummary(null)
    setState("summary") // tech round finished — never auto-restarts when revisiting Round 4
    setInterviewStage("cultural")
  }
  const handleSummaryRef = useRef(handleSummary)
  handleSummaryRef.current = handleSummary

  // Alex stops talking (and the mic stops) when you leave Round 4 or switch browser tabs.
  const silenceAlex = () => {
    synthRef.current?.cancel()
    setIsAlexSpeaking(false)
    if (listenerRef.current?.isActive) {
      listenerRef.current.cancel()
      setLiveCaption("")
      setMicLevel(0)
      setState((st) => (st === "listening" ? (readyPhaseRef.current === "asked" ? "ready" : "interviewing") : st))
    }
  }
  useEffect(() => {
    if (interviewStage !== "tech") silenceAlex()
  }, [interviewStage]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) silenceAlex()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => {
    synthRef.current?.cancel()
    listenerRef.current?.cancel()
    stopCamera()
    setAsked([])
    setSummary(null)
    setProctorReport(null)
    identity.reset()
    setIdentityReport(null)
    setFinalReport(null)
    finalKeyRef.current = null
    pendingInterviewStartRef.current = false
    setReadyPhase("none")
    setTechAnswered(0)
    setTechSkipped(0)
    setTechLiveScores([])
    setTechEndedEarly(false)
    setConfirmEndOpen(false)
    techCompleteRef.current = false
    // New pipeline → every round timer waits for its section again.
    setAptitudeTargetDate(null)
    setAptitudeTimeUp(false)
    setDsaTargetDate(null)
    setDsaReady(false)
    setTechTargetDate(null)
    pendingInterviewStartRef.current = false
    setCurrentQ("")
    setInterviewStage("setup")
    setState("idle")
    setChatMessages([
      {
        id: "intro-reset",
        sender: "bot",
        text: "Session reset. Complete the voice and face identity check to start a new technical interview.",
        timestamp: "Just now",
      },
    ])
  }

  const handleProceedToAptitude = () => {
    setInterviewStage("aptitude")
  }

  // Round 2: fetch real aptitude MCQs for the company / role (Google results + IndiaBix, see backend /questions/aptitude)
  const aptitudeQuestions: AptitudeQuestion[] = fetchedAptitude ?? APTITUDE_QUESTIONS

  const loadAptitudeQuestions = useCallback(
    async (refresh = false) => {
      const key = `${activeCompanyName}|${activeRoleName}`
      setAptitudeLoading(true)
      setAptitudeFetchError(null)
      try {
        const res = await fetch("http://localhost:8000/questions/aptitude", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ company: activeCompanyName, role: activeRoleName, jd_text: jdText, refresh }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`)
        setFetchedAptitude(data.questions)
        setAptitudeMeta({ engine: data.search_engine, profile: data.profile })
        setAptitudeAnswers({})
        setAptitudeTargetDate(null)
        setAptitudeTimeUp(false)
        setShowAptitudeExpl({})
        setAptitudeFetchKey(key)
      } catch (e: any) {
        setAptitudeFetchError(
          e?.message?.includes("Failed to fetch")
            ? "Backend offline — showing the built-in practice set instead of live questions."
            : `${e?.message || "Could not fetch questions"} — showing the built-in practice set.`
        )
        setAptitudeFetchKey(key)
      } finally {
        setAptitudeLoading(false)
      }
    },
    [activeCompanyName, activeRoleName, jdText]
  )

  useEffect(() => {
    if (interviewStage !== "aptitude" || aptitudeLoading) return
    if (aptitudeFetchKey !== `${activeCompanyName}|${activeRoleName}`) loadAptitudeQuestions(false)
  }, [interviewStage, activeCompanyName, activeRoleName]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleProceedToDsa = () => {
    setInterviewStage("dsa")
  }

  // Round 4 opens with the identity check (voice + face). The interview itself starts
  // automatically once the check passes — see the effect below.
  const pendingInterviewStartRef = useRef(false)
  const handleProceedToTechInterview = async () => {
    setInterviewStage("tech")
    if (questions.length === 0) {
      loadOfflineQuestions()
    }
    if (state === "idle" || state === "ready") pendingInterviewStartRef.current = true
  }

  const handleProceedToCultural = () => {
    setInterviewStage("cultural")
  }

  const handleProceedToSummary = () => {
    setInterviewStage("summary")
  }

  // ── Final report: gather what the candidate actually did in every round ──────────
  const normStar = (v: string) => (v || "").replace(/\s+/g, " ").trim().toLowerCase()
  const buildFinalReport = async (force = false) => {
    const proctorNow = proctorReport ?? proctor.getReport()
    const identityNow = identityReport ?? (await identity.getReport().catch(() => null))
    const payload = {
      company: activeCompanyName,
      role: activeRoleName,
      jd_text: jdText,
      user_id: "vanta-user",
      aptitude: {
        questions: aptitudeQuestions.map((q) => ({
          id: q.id,
          category: q.category,
          correctKey: q.correctKey,
          given: aptitudeAnswers[q.id] ?? null,
        })),
        time_up: aptitudeTimeUp,
      },
      dsa: { problems: dsaSummary?.problems ?? [], results: dsaSummary?.results ?? [] },
      tech: {
        history: histRef.current,
        questions_asked: asked,
        total_questions: questions.length || TECH_QUESTION_COUNT,
        answered_questions: techAnswered,
        skipped_questions: techSkipped,
        live_scores: techLiveScores,
        ended_early: techEndedEarly,
        summary: summary && typeof summary.overall_score === "number" ? summary : null,
      },
      cultural: {
        questions: culturalQuestions.map((q) => {
          const a = culturalAnswers[q.id] || { situation: "", task: "", action: "", result: "" }
          const same = (["situation", "task", "action", "result"] as const).filter(
            (k) => normStar(a[k]).length > 0 && normStar(a[k]) === normStar(q.sampleAnswer[k])
          ).length
          return { id: q.id, prompt: q.prompt, value: q.value?.name ?? q.category, answer: a, example_used: same >= 3 }
        }),
      },
      integrity: {
        proctor: {
          counts: proctorNow.counts,
          tab_switches: proctorNow.counts.tab_switch,
          away_ratio: proctorNow.awayRatio,
          verdict: proctorNow.verdict,
        },
        identity: identityNow,
      },
    }
    const key = JSON.stringify(payload)
    if (!force && key === finalKeyRef.current && finalReport) return
    finalKeyRef.current = key
    setFinalLoading(true)
    setFinalError(null)
    try {
      const res = await fetch("http://localhost:8000/interview/final-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: key,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`)
      setFinalReport(data)
      if (data && typeof data.fit_score === "number") {
        const newItem: InterviewHistoryItem = {
          id: `interview-${Date.now()}`,
          company: activeCompanyName,
          role: activeRoleName,
          date: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "numeric" }),
          timestamp: Date.now(),
          finalFitScore: data.fit_score,
          hireVerdict: (data.recommendation as any) || (data.fit_score >= 80 ? "Strong Hire" : data.fit_score >= 65 ? "Hire" : "No Hire"),
          roundScores: {
            aptitude: data.rounds?.aptitude?.score ?? 0,
            dsa: data.rounds?.dsa?.score ?? 0,
            tech: data.rounds?.tech?.score ?? 0,
            cultural: data.rounds?.cultural?.score ?? 0,
          },
          proctoring: {
            tabSwitches: proctor.tabSwitchCount || (data.rounds?.tech?.tab_switch_count ?? 0),
            faceVerified: Boolean(identity.ready || identity.faceEnrolled),
          },
          report: data,
        }
        setInterviewHistory((prev) => [newItem, ...prev.filter((p) => p.id !== newItem.id)].slice(0, 30))
      }
      const techSummary = data.rounds?.tech?.summary
      if (techSummary && typeof techSummary.overall_score === "number") setSummary(techSummary)
    } catch (e: any) {
      finalKeyRef.current = null
      setFinalError(
        e?.message?.includes("Failed to fetch") ? "Backend offline on :8000 — start it to score the rounds." : e?.message || "Scoring failed"
      )
    } finally {
      setFinalLoading(false)
    }
  }
  const buildFinalReportRef = useRef(buildFinalReport)
  buildFinalReportRef.current = buildFinalReport

  useEffect(() => {
    if (interviewStage === "summary") buildFinalReportRef.current(false)
  }, [interviewStage])

  const handleFillCulturalExemplars = () => {
    const q = culturalQuestions[activeCulturalIndex]
    if (q) setCulturalAnswers((prev) => ({ ...prev, [q.id]: { ...q.sampleAnswer } }))
  }

  // Round 5: real behavioral questions mapped to the company's official values (backend /questions/cultural)
  const loadCulturalQuestions = useCallback(
    async (refresh = false) => {
      const key = `${activeCompanyName}|${activeRoleName}`
      setCulturalLoading(true)
      setCulturalFetchError(null)
      try {
        const res = await fetch("http://localhost:8000/questions/cultural", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ company: activeCompanyName, role: activeRoleName, jd_text: jdText, refresh }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`)
        setFetchedCultural(data.questions)
        setCulturalMeta({ values: data.values || [], valuesUrl: data.values_url || null })
        setCulturalAnswers({})
        setActiveCulturalIndex(0)
        setCulturalFetchKey(key)
      } catch (e: any) {
        setCulturalFetchError(
          e?.message?.includes("Failed to fetch")
            ? "Backend offline — showing the built-in practice questions instead of live ones."
            : `${e?.message || "Could not fetch questions"} — showing the built-in practice questions.`
        )
        setCulturalFetchKey(key)
      } finally {
        setCulturalLoading(false)
      }
    },
    [activeCompanyName, activeRoleName, jdText]
  )

  useEffect(() => {
    if (interviewStage !== "cultural" || culturalLoading) return
    if (culturalFetchKey !== `${activeCompanyName}|${activeRoleName}`) loadCulturalQuestions(false)
  }, [interviewStage, activeCompanyName, activeRoleName]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const at = (min: number) => new Date(Date.now() + min * 60 * 1000)
    if (interviewStage === "aptitude" && !aptitudeTargetDate && !aptitudeLoading && aptitudeFetchKey) setAptitudeTargetDate(at(APTITUDE_MINUTES))
    // DSA: only once the problems are loaded and on screen.
    if (interviewStage === "dsa" && !dsaTargetDate && dsaReady) setDsaTargetDate(at(DSA_MINUTES))
    // Tech: started in startInterview(), i.e. after the identity check passes and questions are ready.
  }, [interviewStage, aptitudeLoading, aptitudeFetchKey, dsaReady]) // eslint-disable-line react-hooks/exhaustive-deps

  // Aptitude Timer Countdown
  useEffect(() => {
    if (interviewStage !== "aptitude" || !isAptitudeTimerActive || aptitudeTimeLeft <= 0) return
    const timer = setInterval(() => {
      setAptitudeTimeLeft((prev) => (prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => clearInterval(timer)
  }, [interviewStage, isAptitudeTimerActive, aptitudeTimeLeft])

  const handleProceedToInterview = async () => {
    setInterviewStage("tech")
    loadOfflineQuestions()
    pendingInterviewStartRef.current = true
  }

  // Identity step needs the camera: turn it on as soon as Round 4 is opened.
  useEffect(() => {
    if (interviewStage === "tech" && !stream && !identity.ready) startCamera()
  }, [interviewStage, identity.ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // Identity verified → Alex welcomes the candidate and asks if they're ready (however Round 4 was opened).
  useEffect(() => {
    if (interviewStage !== "tech" || !identity.ready || readyPhase !== "none") return
    if (state !== "idle" && state !== "ready") return
    pendingInterviewStartRef.current = false
    askIfReady()
  }, [interviewStage, identity.ready, readyPhase]) // eslint-disable-line react-hooks/exhaustive-deps

  // Filtered History for the History Drawer/Modal
  const filteredHistory = useMemo(() => {
    return interviewHistory.filter((item) => {
      if (historyFilter === "Strong Hire" && item.hireVerdict !== "Strong Hire") return false
      if (historyFilter === "Hire" && item.hireVerdict !== "Hire") return false
      if (historyFilter === "Needs Improvement" && ["Strong Hire", "Hire"].includes(item.hireVerdict)) return false
      if (historySearch.trim()) {
        const q = historySearch.toLowerCase()
        return (
          item.company.toLowerCase().includes(q) ||
          item.role.toLowerCase().includes(q) ||
          item.hireVerdict.toLowerCase().includes(q)
        )
      }
      return true
    })
  }, [interviewHistory, historyFilter, historySearch])

  return (
    <div id="mock-arena" className="space-y-6">
      {/* ── MOCK INTERVIEW HISTORY MODAL ── */}
      {showHistoryModal && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-xs animate-fadeIn">
          <div className="max-w-3xl w-full max-h-[88vh] bg-white rounded-3xl border border-neutral-200 shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-5 border-b border-neutral-100 flex items-center justify-between gap-3 bg-neutral-50/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#EAE9FD] text-[#2e2a72] flex items-center justify-center shrink-0">
                  <History size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-neutral-900 tracking-tight">
                      Mock Interview History
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#EAE9FD] text-[#2e2a72]">
                      {interviewHistory.length} saved
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500 font-medium">
                    Review past scores, round-by-round scorecards, and AI hiring verdicts.
                    {historySynced ? " Synced to your account." : " Saved in this browser."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-2 rounded-xl text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer"
                aria-label="Close interview history"
              >
                <X size={18} />
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="px-6 py-3.5 border-b border-neutral-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white">
              {/* Filter Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                {(["all", "Strong Hire", "Hire", "Needs Improvement"] as const).map((tab) => {
                  const isActive = historyFilter === tab
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setHistoryFilter(tab)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                        isActive
                          ? "bg-[#2e2a72] text-white shadow-xs"
                          : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200/70"
                      }`}
                    >
                      {tab === "all" ? "All Interviews" : tab}
                    </button>
                  )
                })}
              </div>

              {/* Search Box */}
              <div className="relative min-w-[200px]">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search by company or role..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-medium text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-[#2e2a72]"
                />
              </div>
            </div>

            {/* History Items Scroll List */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {filteredHistory.length === 0 ? (
                <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-neutral-200">
                  <Award size={28} className="mx-auto text-neutral-300 mb-2" />
                  <p className="text-sm font-bold text-neutral-800">No mock interviews found</p>
                  <p className="text-xs text-neutral-400 mt-1">Complete a mock interview pipeline to see your scores logged here.</p>
                </div>
              ) : (
                filteredHistory.map((item) => {
                  const isStrong = item.hireVerdict === "Strong Hire"
                  const isHire = item.hireVerdict === "Hire"
                  const verdictBg = isStrong
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : isHire
                    ? "bg-blue-50 text-blue-700 border-blue-200"
                    : "bg-rose-50 text-rose-700 border-rose-200"

                  return (
                    <div
                      key={item.id}
                      className="p-4 sm:p-5 rounded-2xl border border-neutral-200/90 hover:border-[#2e2a72]/40 bg-white hover:shadow-sm transition-all space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="font-extrabold text-sm sm:text-base text-neutral-900">
                              {item.company}
                            </span>
                            <span className="text-xs font-semibold text-neutral-500">· {item.role}</span>
                            <span className={`text-[10.5px] font-extrabold px-2 py-0.5 rounded-md border ${verdictBg}`}>
                              {item.hireVerdict}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-400 font-medium">
                            Completed on {item.date}
                          </p>
                        </div>

                        {/* Fit Score Badge */}
                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <div className="text-xl sm:text-2xl font-black text-[#2e2a72] leading-none">
                              {item.finalFitScore}%
                            </div>
                            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                              Fit Score
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* 4-Round Scores Pill Row */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-neutral-100">
                        <div className="p-2 rounded-xl bg-purple-50/60 border border-purple-100 text-center">
                          <div className="text-[10px] font-bold text-purple-700 uppercase">R2 Aptitude</div>
                          <div className="text-xs font-black text-purple-900">{item.roundScores.aptitude}%</div>
                        </div>
                        <div className="p-2 rounded-xl bg-indigo-50/60 border border-indigo-100 text-center">
                          <div className="text-[10px] font-bold text-indigo-700 uppercase">R3 DSA</div>
                          <div className="text-xs font-black text-indigo-900">{item.roundScores.dsa}%</div>
                        </div>
                        <div className="p-2 rounded-xl bg-blue-50/60 border border-blue-100 text-center">
                          <div className="text-[10px] font-bold text-blue-700 uppercase">R4 Tech</div>
                          <div className="text-xs font-black text-blue-900">{item.roundScores.tech}%</div>
                        </div>
                        <div className="p-2 rounded-xl bg-rose-50/60 border border-rose-100 text-center">
                          <div className="text-[10px] font-bold text-rose-700 uppercase">R5 Cultural</div>
                          <div className="text-xs font-black text-rose-900">{item.roundScores.cultural}%</div>
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100">
                        <span className="text-[11px] text-neutral-400 font-medium">
                          {item.proctoring.tabSwitches === 0 ? "✓ Zero tab switches" : `${item.proctoring.tabSwitches} tab switch(es)`} · Face verified
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => deleteInterviewFromHistory(item.id, e)}
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete interview from history"
                          >
                            <Trash2 size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => retakeInterviewFromHistory(item)}
                            className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-neutral-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw size={12} />
                            <span>Retake</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => loadInterviewFromHistory(item)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#2e2a72] hover:bg-[#232057] text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <Award size={12} />
                            <span>View Scorecard</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* TOP ARENA HEADER WITH INTERVIEW HISTORY BUTTON */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-black text-neutral-900 tracking-tight">AI Mock Interview Arena</h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EAE9FD] text-[#2e2a72]">6-Round Pipeline</span>
          </div>
          <p className="text-xs text-neutral-500 font-medium">Real-time adaptive questions, live voice AI Alexander, and proctoring guard.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowHistoryModal(true)}
          className="px-4 py-2 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-800 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shadow-2xs hover:border-[#2e2a72]/40"
        >
          <History size={14} className="text-[#2e2a72]" />
          <span>Interview History</span>
          <span className="px-1.5 py-0.5 rounded-md bg-[#2e2a72] text-white text-[10px] font-black">
            {interviewHistory.length}
          </span>
        </button>
      </div>

      {/* TOP 6-STAGE PROGRESS STEPPER */}
      <div className="vanta-round-stepper w-full rounded-2xl p-2.5 sm:p-3 shadow-md border-2 transition-all">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
          {INTERVIEW_SLIDES.map((slide) => {
            const isActive = interviewStage === slide.id
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() => setInterviewStage(slide.id as InterviewSlide)}
                className={`vanta-round-card flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer border ${isActive ? "is-active" : ""
                  }`}
              >
                <div className="vanta-round-badge w-6 h-6 rounded-full flex items-center justify-center text-xs font-black shrink-0 transition-colors">
                  {slide.stepNumber}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="vanta-round-num text-[9.5px] font-black uppercase tracking-wider truncate">
                      Round {slide.stepNumber}
                    </span>
                    {isActive && (
                      <span className="vanta-round-dot w-1.5 h-1.5 rounded-full animate-pulse shrink-0" />
                    )}
                  </div>
                  <div className="vanta-round-label text-xs font-bold truncate">
                    {slide.shortLabel}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* WINDOW 1: SETUP WINDOW FOR JD & ROLE SELECTION (STEP 1) */}
      {interviewStage === "setup" && (
        <motion.div
          key="setup-window"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className="space-y-6 w-full"
        >
          {/* MAIN STEP 1 CARD: TARGET ENGINEERING ROLE & TARGET COMPANY (MATCHING SCREENSHOT) */}
          <div className="rounded-3xl bg-white border border-neutral-200/80 shadow-[0_2px_12px_rgba(0,0,0,0.03)] p-6 sm:p-9 space-y-8">
            {/* 1. TARGET ENGINEERING ROLE */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <Briefcase size={22} className="text-[#5e4de6] stroke-[2.2]" />
                  <h3 className="text-base sm:text-[17px] font-bold text-neutral-900 tracking-tight">
                    Target Engineering Role
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomRole(!isCustomRole)
                    if (!isCustomRole) setRoleSearch("")
                  }}
                  className="text-xs sm:text-[13.5px] font-semibold text-[#5e4de6] hover:text-[#4f3ec7] cursor-pointer flex items-center gap-1 transition-colors"
                >
                  <span>{isCustomRole ? "← Standard Roles" : "+ Add Custom Role"}</span>
                </button>
              </div>

              {!isCustomRole ? (
                <div className="space-y-3">
                  {/* Search Input for Roles */}
                  <div className="relative">
                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                    <input
                      type="text"
                      value={roleSearch}
                      onChange={(e) => setRoleSearch(e.target.value)}
                      placeholder="Search roles (e.g. Software Engineer, Backend, ML, DevOps, Frontend...)"
                      className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-neutral-200/90 bg-neutral-50/60 text-xs sm:text-[13px] font-medium text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-[#5e4de6] focus:bg-white focus:ring-2 focus:ring-[#5e4de6]/20 transition-all"
                    />
                    {roleSearch && (
                      <button
                        type="button"
                        onClick={() => setRoleSearch("")}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 p-1 cursor-pointer"
                        aria-label="Clear role search"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Filtered Roles Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[220px] overflow-y-auto pr-1">
                    {filteredRoles.map((r) => {
                      const isSelected =
                        role === r ||
                        (r.startsWith("Staff Distributed Systems") && role.startsWith("Staff Distributed Systems"))
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            setRole(r)
                            setIsCustomRole(false)
                          }}
                          className={`min-h-[46px] px-4 py-2.5 rounded-2xl border text-xs sm:text-[13px] transition-all flex items-center justify-between gap-2 cursor-pointer ${
                            isSelected
                              ? "bg-[#f6f4fe] text-[#372b8c] font-bold border-2 border-[#5e4de6] shadow-xs"
                              : "bg-white text-neutral-800 font-semibold border-neutral-200/90 hover:border-neutral-300 hover:bg-neutral-50/70 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                          }`}
                        >
                          <span className="truncate text-left">{r}</span>
                          {isSelected && (
                            <span className="w-5 h-5 rounded-full bg-[#5e4de6] text-white flex items-center justify-center shrink-0 ml-1.5 shadow-xs">
                              <Check size={12} strokeWidth={3.5} />
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>

                  {/* If user typed something not directly in filtered list */}
                  {roleSearch.trim() && !filteredRoles.some(r => r.toLowerCase() === roleSearch.trim().toLowerCase()) && (
                    <div className="flex items-center justify-between pt-1 text-xs">
                      <span className="text-neutral-500">Not seeing your specific role?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setRole(roleSearch.trim())
                          setCustomRoleText(roleSearch.trim())
                          setIsCustomRole(true)
                          setRoleSearch("")
                        }}
                        className="font-bold text-[#5e4de6] hover:underline cursor-pointer"
                      >
                        Use "{roleSearch.trim()}" as custom role →
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 p-3 bg-[#fbfbfe] rounded-2xl border border-[#5e4de6]/30">
                  <input
                    type="text"
                    value={customRoleText}
                    onChange={(e) => setCustomRoleText(e.target.value)}
                    placeholder="e.g. Senior iOS Engineer, DevOps Architect, Founding AI Engineer..."
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-900 font-semibold text-xs focus:outline-none focus:border-[#5e4de6] focus:ring-1 focus:ring-[#5e4de6] transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customRoleText.trim()) {
                        setRole(customRoleText.trim())
                      }
                      setIsCustomRole(false)
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#5e4de6] text-white text-xs font-bold hover:bg-[#4f3ec7] transition-all shrink-0 cursor-pointer"
                  >
                    Set Role
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCustomRole(false)}
                    className="px-3 py-2.5 text-xs font-bold text-neutral-500 hover:text-neutral-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {/* 2. TARGET COMPANY */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <Building2 size={22} className="text-[#5e4de6] stroke-[2.2]" />
                  <h3 className="text-base sm:text-[17px] font-bold text-neutral-900 tracking-tight">
                    Target Company
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomCompany(!isCustomCompany)
                    if (!isCustomCompany) setCompanySearch("")
                  }}
                  className="text-xs sm:text-[13.5px] font-semibold text-[#5e4de6] hover:text-[#4f3ec7] cursor-pointer flex items-center gap-1 transition-colors"
                >
                  <span>{isCustomCompany ? "← Preset Companies" : "+ Add Other Company"}</span>
                </button>
              </div>

              {!isCustomCompany ? (
                <div className="space-y-3">
                  {/* Search Input for Companies */}
                  <div className="relative">
                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                    <input
                      type="text"
                      value={companySearch}
                      onChange={(e) => setCompanySearch(e.target.value)}
                      placeholder="Search company (e.g. Paytm, PayPal, Palantir, Google, Stripe...)"
                      className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-neutral-200/90 bg-neutral-50/60 text-xs sm:text-[13px] font-medium text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-[#5e4de6] focus:bg-white focus:ring-2 focus:ring-[#5e4de6]/20 transition-all"
                    />
                    {companySearch && (
                      <button
                        type="button"
                        onClick={() => setCompanySearch("")}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 p-1 cursor-pointer"
                        aria-label="Clear company search"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Filtered Companies Grid - NO LOGOS */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 max-h-[220px] overflow-y-auto pr-1">
                    {filteredCompanies.map((c) => {
                      const isSelected = company === c
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setCompany(c)
                            setIsCustomCompany(false)
                          }}
                          className={`min-h-[44px] px-3.5 py-2 rounded-2xl border text-xs sm:text-[13px] transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                            isSelected
                              ? "bg-[#f6f4fe] text-[#372b8c] font-bold border-2 border-[#5e4de6] shadow-xs"
                              : "bg-white text-neutral-800 font-semibold border-neutral-200/90 hover:border-neutral-300 hover:bg-neutral-50/70 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                          }`}
                        >
                          <span className="truncate">{c}</span>
                          {isSelected && (
                            <span className="w-4 h-4 rounded-full bg-[#5e4de6] text-white flex items-center justify-center shrink-0 ml-1 shadow-xs">
                              <Check size={10} strokeWidth={3.5} />
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>

                  {/* If user typed something not directly in filtered list */}
                  {companySearch.trim() && !filteredCompanies.some(c => c.toLowerCase() === companySearch.trim().toLowerCase()) && (
                    <div className="flex items-center justify-between pt-1 text-xs">
                      <span className="text-neutral-500">Company not listed above?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCompany(companySearch.trim())
                          setCustomCompanyText(companySearch.trim())
                          setIsCustomCompany(true)
                          setCompanySearch("")
                        }}
                        className="font-bold text-[#5e4de6] hover:underline cursor-pointer"
                      >
                        Select "{companySearch.trim()}" as target company →
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 p-3 bg-[#fbfbfe] rounded-2xl border border-[#5e4de6]/30">
                  <input
                    type="text"
                    value={customCompanyText}
                    onChange={(e) => setCustomCompanyText(e.target.value)}
                    placeholder="e.g. Figma, Datadog, Snowflake, Apple, Uber..."
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-900 font-semibold text-xs focus:outline-none focus:border-[#5e4de6] focus:ring-1 focus:ring-[#5e4de6] transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customCompanyText.trim()) {
                        setCompany(customCompanyText.trim())
                      }
                      setIsCustomCompany(false)
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#5e4de6] text-white text-xs font-bold hover:bg-[#4f3ec7] transition-all shrink-0 cursor-pointer"
                  >
                    Set Company
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCustomCompany(false)}
                    className="px-3 py-2.5 text-xs font-bold text-neutral-500 hover:text-neutral-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* SECONDARY SECTION: JOB DESCRIPTION UPLOAD & PROCEED FOOTER */}
          <div className="rounded-3xl bg-white border border-neutral-200/80 shadow-2xs overflow-hidden">
            <div className="p-6 sm:p-8 space-y-6">
              {/* JD Header and upload row */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-extrabold text-[#2e2a72] uppercase tracking-wider flex items-center gap-1.5">
                        <Upload size={14} />
                        <span>Job Description (Optional)</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsPasteJdOpen(!isPasteJdOpen)}
                        className="text-xs font-bold text-[#2e2a72] hover:underline cursor-pointer flex items-center gap-1"
                      >
                        <FileText size={12} />
                        <span>{isPasteJdOpen ? "Hide Paste Box" : "Paste JD Text"}</span>
                      </button>
                    </div>

                    {/* Hidden File Input */}
                    <input
                      type="file"
                      ref={jdFileInputRef}
                      onChange={handleJdFileUpload}
                      accept=".pdf,.doc,.docx,.txt"
                      className="hidden"
                    />

                    {/* Upload Dropzone Pill Card */}
                    <div
                      onClick={() => jdFileInputRef.current?.click()}
                      className={`w-full p-4 rounded-2xl border-2 border-dashed transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-2 ${jdFileName
                        ? "border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50/70"
                        : "border-[#2e2a72]/30 hover:border-[#2e2a72] bg-[#EAE9FD]/15 hover:bg-[#EAE9FD]/30"
                        }`}
                    >
                      {jdFileName ? (
                        <>
                          <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                            <FileCheck size={18} />
                          </div>
                          <div className="overflow-hidden max-w-full">
                            <div className="text-xs font-extrabold text-neutral-900 truncate">
                              {jdFileName}
                            </div>
                            <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                              {jdFileSize || "Attached"} · Calibrated to Mock Arena
                            </div>
                          </div>
                          <span className="text-[10px] font-bold text-neutral-500 hover:text-neutral-800 underline">
                            Click to replace file
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="w-9 h-9 rounded-full bg-[#EAE9FD] text-[#2e2a72] flex items-center justify-center border border-[#2e2a72]/20">
                            <Upload size={16} />
                          </div>
                          <div>
                            <div className="text-xs font-extrabold text-neutral-900">
                              Upload Job Description File
                            </div>
                            <div className="text-[11px] text-neutral-400 font-medium mt-0.5">
                              PDF, DOCX, or TXT (Max 10MB)
                            </div>
                          </div>
                          <span className="px-3 py-1 rounded-lg bg-white border border-[#2e2a72]/25 text-[#2e2a72] text-[11px] font-black shadow-2xs">
                            Browse File
                          </span>
                        </>
                      )}
                    </div>

                    {/* Expandable Paste Area */}
                    {isPasteJdOpen && (
                      <div className="mt-3 space-y-2">
                        <textarea
                          rows={4}
                          value={jdText}
                          onChange={(e) => {
                            setJdText(e.target.value)
                            if (!jdFileName && e.target.value.trim().length > 30) {
                              setJdFileName("Pasted_Job_Description.txt")
                              setJdFileSize(`${Math.round((e.target.value.length / 1024) * 10) / 10 || 1} KB`)
                            }
                          }}
                          placeholder="Paste job description requirements, responsibilities, and qualifications here..."
                          className="w-full p-3 rounded-xl border border-neutral-200 bg-white text-neutral-900 font-normal text-xs focus:outline-none focus:border-[#2e2a72] focus:ring-1 focus:ring-[#2e2a72] transition-all resize-none"
                        />
                        <div className="flex items-center justify-between text-[10px] font-semibold text-neutral-400">
                          <span>{jdText ? `${jdText.trim().split(/\s+/).length} words` : "No text pasted"}</span>
                          {jdText && <span className="text-emerald-600 font-bold">✓ Job Context Ready</span>}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Extracted Core Competencies Preview */}
                <div className="lg:col-span-5 space-y-3">
                  <div className="text-xs font-extrabold text-[#2e2a72] uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles size={14} />
                    <span>Evaluated Competencies ({activeRoleName})</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {extractedSkills.map((sk) => (
                      <span
                        key={sk}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20"
                      >
                        {sk}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-neutral-500 font-medium leading-relaxed pt-1">
                    Alex will calibrate questioning rubric to evaluate both conceptual architecture and real-time code implementation for these competencies.
                  </p>
                </div>
              </div>
            </div>

            {/* WINDOW 1 ACTION FOOTER: THE PROCEED BUTTON */}
            <div className="vanta-proceed-footer px-6 sm:px-8 py-5 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors">
              <div className="flex items-center gap-2.5 text-xs font-semibold">
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                <span>
                  Ready to calibrate: <strong>{activeRoleName}</strong> simulation at{" "}
                  <strong>{activeCompanyName}</strong>{" "}
                  {jdFileName ? `(${jdFileName})` : "· Standard Rubric"}.
                </span>
              </div>

              <button
                type="button"
                onClick={handleProceedToAptitude}
                className="px-7 py-3 rounded-xl text-xs font-black active:scale-[0.98] transition-all flex items-center justify-center gap-2.5 shadow-md cursor-pointer group"
              >
                <span>Proceed to Aptitude Round</span>
                <ArrowRight size={15} className="group-hover:translate-x-1 transition-transform" />
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* SLIDE 2: APTITUDE ROUND (Quant, Probability & Systems Logic) */}
      {interviewStage === "aptitude" && (
        <motion.div
          key="aptitude-slide"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className="space-y-6 w-full"
        >
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#EAE9FD] text-[#2e2a72] flex items-center justify-center shrink-0 border border-[#2e2a72]/20 shadow-2xs">
                <Brain size={22} className="text-[#2e2a72]" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-white">
                    Round 2 of 6 • Aptitude Round
                  </span>
                  <span className="text-neutral-400 font-bold">•</span>
                  <span className="text-xs text-neutral-600 dark:text-neutral-300 font-bold">
                    {activeCompanyName} • {activeRoleName}
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-neutral-900 tracking-tight mt-0.5">
                  Engineering Aptitude &amp; Systems Logic
                </h2>
              </div>
            </div>

            {/* Timer & Answered Count */}
            <div className="flex items-center gap-3.5 flex-wrap">
              <div className="flex items-center gap-2">
                <AnimatedCountdown
                  targetDate={aptitudeTargetDate ?? undefined}
                  initialStaticTime={{ days: 0, hours: 0, minutes: APTITUDE_MINUTES, seconds: 0 }}
                  onComplete={() => setAptitudeTimeUp(true)}
                  variant="modern"
                  compact={true}
                  size="sm"
                  showDays={false}
                  showHours={false}
                  showMinutes={true}
                  showSeconds={true}
                  className="p-1 rounded-xl shadow-xs"
                  unitClassName="min-w-[3.2rem] px-2 py-1 rounded-lg border-neutral-200"
                  numberClassName="text-base sm:text-lg font-black text-[#2e2a72]"
                  labelClassName="text-[8px] tracking-wider mt-0.5 text-neutral-500 font-bold"
                  ariaLabel="Aptitude Round Countdown"
                />
              </div>
              <div className="text-xs font-bold text-neutral-500">
                Answered {Object.keys(aptitudeAnswers).length}/{aptitudeQuestions.length}
              </div>
            </div>
          </div>

          {/* Live question source banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs text-xs">
            <div className="flex items-center gap-2 font-semibold text-neutral-600">
              {aptitudeLoading ? (
                <>
                  <Activity size={14} className="animate-spin text-[#2e2a72]" />
                  <span>Fetching real {activeCompanyName} aptitude questions for {activeRoleName} from the web…</span>
                </>
              ) : aptitudeFetchError ? (
                <>
                  <AlertTriangle size={14} className="text-amber-600" />
                  <span className="text-amber-800">{aptitudeFetchError}</span>
                </>
              ) : fetchedAptitude ? (
                <>
                  <Globe size={14} className="text-[#2e2a72]" />
                  <span>
                    {fetchedAptitude.length} real questions sourced for the {aptitudeMeta?.profile || "role"} profile
                    {aptitudeMeta?.engine && aptitudeMeta.engine !== "none" ? ` · search: ${aptitudeMeta.engine}` : ""} · each links to its source
                  </span>
                </>
              ) : null}
            </div>
            {!aptitudeLoading && (
              <button
                type="button"
                onClick={() => loadAptitudeQuestions(true)}
                className="px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-[#2e2a72] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <RotateCcw size={12} />
                <span>{aptitudeFetchError ? "Retry live fetch" : "New question set"}</span>
              </button>
            )}
          </div>

          {/* Aptitude questions — one at a time; answers lock on submit */}
          <AptitudeQuiz
            questions={aptitudeQuestions}
            answers={aptitudeAnswers}
            onAnswer={(id, key) => setAptitudeAnswers((prev) => ({ ...prev, [id]: key }))}
            timeUp={aptitudeTimeUp}
            disabled={aptitudeLoading}
          />

          {/* Navigation Footer */}
          <div className="px-6 py-4 bg-white border border-neutral-200/80 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
            <button
              type="button"
              onClick={() => setInterviewStage("setup")}
              className="px-5 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-700 hover:text-neutral-900 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>Back to Role, Company &amp; JD</span>
            </button>

            <button
              type="button"
              onClick={handleProceedToDsa}
              className="px-7 py-3 rounded-xl bg-[#2e2a72] text-white text-xs font-black hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer group"
            >
              <span>Submit &amp; Proceed to DSA Round</span>
              <ArrowRight size={15} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </motion.div>
      )}

      {/* SLIDE 3: DSA ROUND (Coding Challenge & Test Runner) */}
      {interviewStage === "dsa" && (
        <motion.div
          key="dsa-slide"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className="space-y-6 w-full"
        >
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#EAE9FD] text-[#2e2a72] flex items-center justify-center shrink-0 border border-[#2e2a72]/20 shadow-2xs">
                <Code size={22} className="text-[#2e2a72]" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-white">
                    Round 3 of 6 • DSA Round
                  </span>
                  <span className="text-neutral-400 font-bold">•</span>
                  <span className="text-xs text-neutral-600 dark:text-neutral-300 font-bold">
                    {activeCompanyName} • {activeRoleName}
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-neutral-900 tracking-tight mt-0.5">
                  Data Structures &amp; Algorithms · Live Sandbox
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-3.5 flex-wrap">
              {dsaSummary && dsaSummary.submitted > 0 && (
                <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                  {dsaSummary.submitted} submitted · avg {dsaSummary.averageScore}/100
                </span>
              )}
              <AnimatedCountdown
                targetDate={dsaTargetDate ?? undefined}
                initialStaticTime={{ days: 0, hours: 0, minutes: DSA_MINUTES, seconds: 0 }}
                variant="modern"
                compact={true}
                size="sm"
                showDays={false}
                showHours={false}
                showMinutes={true}
                showSeconds={true}
                className="p-1 rounded-xl shadow-xs"
                unitClassName="min-w-[3.2rem] px-2 py-1 rounded-lg border-neutral-200"
                numberClassName="text-base sm:text-lg font-black text-[#2e2a72]"
                labelClassName="text-[8px] tracking-wider mt-0.5 text-neutral-500 font-bold"
                ariaLabel="DSA Round Countdown"
              />
            </div>
          </div>

          {/* Real problems for the role, solved in the Piston code sandbox */}
          <DsaSandboxRound
            company={activeCompanyName}
            role={activeRoleName}
            jdText={jdText}
            onSummaryChange={setDsaSummary}
            onReady={() => setDsaReady(true)}
          />

          {/* Navigation Footer */}
          <div className="px-6 py-4 bg-white border border-neutral-200/80 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
            <button
              type="button"
              onClick={() => setInterviewStage("aptitude")}
              className="px-5 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-700 hover:text-neutral-900 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>Back to Aptitude Round</span>
            </button>

            <button
              type="button"
              onClick={handleProceedToTechInterview}
              className="px-7 py-3 rounded-xl bg-[#2e2a72] text-white text-xs font-black hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer group"
            >
              <span>Submit Code &amp; Proceed to Tech Interview</span>
              <ArrowRight size={15} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </motion.div>
      )}

      {/* SLIDE 4: TECH INTERVIEW (AI Interviewer & Camera — no coding; coding is Round 3) */}
      {interviewStage === "tech" && (
        <motion.div
          key="arena-window"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -14 }}
          className="space-y-6"
        >
          {/* Top Header Bar for Window 2 */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#EAE9FD] text-[#2e2a72] flex items-center justify-center shrink-0 border border-[#2e2a72]/20 shadow-2xs">
                <Code size={22} className="text-[#2e2a72]" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-white">
                    Round 4 of 6 • Tech Interview
                  </span>
                  <span className="text-neutral-400 font-bold">•</span>
                  <span className="text-xs text-neutral-600 dark:text-neutral-300 font-bold">
                    {activeCompanyName} • {activeRoleName}
                  </span>
                  {jdFileName && (
                    <span className="text-xs text-neutral-500 dark:text-neutral-400 font-bold">
                      (JD: {jdFileName})
                    </span>
                  )}
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-neutral-900 tracking-tight mt-0.5">
                  Live AI Interviewer Alex &amp; System Architecture Workspace
                </h2>
              </div>
            </div>

            {/* Quick Actions & Live Session Countdown in Window 2 */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <AnimatedCountdown
                targetDate={techTargetDate ?? undefined}
                initialStaticTime={{ days: 0, hours: 0, minutes: TECH_MINUTES, seconds: 0 }}
                variant="modern"
                compact={true}
                size="sm"
                showDays={false}
                showHours={false}
                showMinutes={true}
                showSeconds={true}
                className="p-1 rounded-xl shadow-xs"
                unitClassName="min-w-[3.2rem] px-2 py-1 rounded-lg border-neutral-200"
                numberClassName="text-base sm:text-lg font-black text-[#2e2a72]"
                labelClassName="text-[8px] tracking-wider mt-0.5 text-neutral-500 font-bold"
                ariaLabel="Tech Interview Session Countdown"
              />

              {(state === "idle" || state === "ready") && (
                <button
                  type="button"
                  disabled={!identity.ready}
                  onClick={() => {
                    if (questions.length === 0) loadOfflineQuestions()
                    startInterview({ afterReady: readyPhase === "asked" })
                  }}
                  title={identity.ready ? undefined : "Complete the voice + face identity check first"}
                  className="px-4 py-2.5 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Sparkles size={14} />
                  <span>{identity.ready ? "Start Interview Session" : "Identity check required"}</span>
                </button>
              )}

              {readyPhase === "started" && ["interviewing", "listening", "feedback", "processing"].includes(state) && (
                <span className="px-3 py-2 rounded-xl bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20 text-xs font-black">
                  Answered {techAnswered}/{questions.length || TECH_QUESTION_COUNT}
                </span>
              )}

              {["interviewing", "listening", "feedback"].includes(state) && !confirmEndOpen && (
                <button
                  type="button"
                  onClick={() => {
                    if (techAnswered >= (questions.length || TECH_QUESTION_COUNT)) handleSummary({ early: false })
                    else setConfirmEndOpen(true)
                  }}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100 transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <StopCircle size={14} />
                  <span>End Interview Early</span>
                </button>
              )}

              {confirmEndOpen && (
                <div className="flex items-center gap-2 flex-wrap p-2 rounded-xl border border-rose-300 bg-rose-50">
                  <span className="text-[11px] font-bold text-rose-800 max-w-[280px] leading-snug">
                    End now? {(questions.length || TECH_QUESTION_COUNT) - techAnswered} unanswered question(s) score 0 and an
                    early-exit penalty is applied to your final score.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSummary({ early: true })}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-black cursor-pointer"
                  >
                    Yes, end interview
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEndOpen(false)}
                    className="px-3 py-1.5 rounded-lg border border-neutral-200 bg-white text-neutral-700 text-xs font-bold cursor-pointer"
                  >
                    Keep going
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Global Tab Switch Alert Notification */}
          <AnimatePresence>
            {(proctor.tabSwitchAlert || testTabAlert) && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="vanta-tab-switch-alert flex items-center justify-between rounded-xl border border-[#5e4de6]/30 bg-[#f8f7fe] p-4 text-[#2e2a72] shadow-lg dark:bg-[#161217] dark:border-[#FAD5CA]/40 dark:text-neutral-100 transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="vanta-tab-switch-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2e2a72] text-white shadow-xs dark:bg-[#FAD5CA] dark:text-[#180d11] transition-colors">
                    <ExternalLink size={20} />
                  </div>
                  <div>
                    <h4 className="vanta-tab-switch-title text-sm font-bold tracking-wide text-[#2e2a72] dark:text-[#FAD5CA]">
                      TAB SWITCH DETECTED!
                    </h4>
                    <p className="vanta-tab-switch-desc text-xs text-[#524e7a] dark:text-[#e5e3eb]">
                      You navigated away from the interview tab for{" "}
                      <strong className="vanta-tab-switch-highlight font-black text-[#2e2a72] dark:text-[#FAD5CA]">
                        {proctor.tabSwitchAlert?.durationSeconds ?? 1}s
                      </strong>
                      . Total tab exits logged:{" "}
                      <strong className="vanta-tab-switch-highlight font-black text-[#2e2a72] dark:text-[#FAD5CA]">
                        {proctor.tabSwitchAlert?.count ?? 1}
                      </strong>
                      .
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    proctor.clearTabSwitchAlert()
                    setTestTabAlert(false)
                  }}
                  className="vanta-tab-switch-close rounded-lg p-1.5 text-[#2e2a72] hover:bg-[#5e4de6]/15 dark:text-[#FAD5CA] dark:hover:bg-[#FAD5CA]/15 transition-colors cursor-pointer"
                  title="Dismiss notification"
                >
                  <X size={18} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* STEP 1 — IDENTITY CHECK: read the sentence aloud while facing the camera → voice + face enrolled.
              STEP 2 — the interview starts only after this passes, and identity is then verified live. */}
          {activeTab === "workspace" && (
            <>
              {!identity.ready && (
                <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-neutral-500 mb-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#2e2a72] text-white text-[10px] font-bold">
                    STEP 1 OF 2
                  </span>
                  <span className="font-extrabold text-neutral-800 dark:text-neutral-200">
                    VERIFY YOUR IDENTITY
                  </span>
                  <span className="text-neutral-300">→</span>
                  <span className="text-neutral-400 font-medium">
                    STEP 2: TECHNICAL INTERVIEW WITH ALEX
                  </span>
                </div>
              )}
              <IdentityCheckPanel
                guard={identity}
                cameraOn={!!stream}
                onStartCamera={startCamera}
                onToggleCamera={toggleCamera}
                videoRef={videoRef}
                proctor={proctor}
              />
            </>
          )}

          {/* MAIN VIEW: BOT CHAT TRANSCRIPT + SMALL PIP CAMERA (shown when identity check is completed) */}
          {activeTab === "workspace" && identity.ready && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* CAMERA + BOT CHAT TRANSCRIPT (coding is assessed in Round 3's sandbox) */}
                <div className="lg:col-span-12 space-y-4">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* 1. SMALL PLAY-IN-WINDOW CAMERA */}
                    <div className="lg:col-span-4 space-y-4">
                      <div className="rounded-2xl border border-neutral-200/90 bg-white shadow-2xs overflow-hidden">
                        <div className="flex items-center justify-between px-4 py-2.5 bg-neutral-50 border-b border-neutral-200">
                          <div className="flex items-center gap-2">
                            <div
                              className={`h-2.5 w-2.5 rounded-full ${stream && proctor.status === "running"
                                ? "bg-emerald-500 animate-pulse"
                                : stream
                                  ? "bg-amber-500"
                                  : "bg-neutral-400"
                                }`}
                            />
                            <span className="text-[11px] font-bold text-neutral-800 uppercase tracking-wide">
                              {stream ? "Proctoring Camera" : "Camera Standby"}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={toggleCamera}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-neutral-200 bg-white hover:bg-neutral-100 flex items-center gap-1 text-neutral-700 cursor-pointer"
                            >
                              {stream ? <CameraOff size={12} /> : <Camera size={12} />}
                              <span>{stream ? "Turn Off" : "Enable"}</span>
                            </button>
                          </div>
                        </div>

                        {/* Small Video Viewport */}
                        <div className="relative aspect-[16/9] w-full bg-black overflow-hidden flex items-center justify-center">
                          {stream ? (
                            <video
                              ref={videoRef}
                              autoPlay
                              playsInline
                              muted
                              className="h-full w-full scale-x-[-1] object-cover"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center p-4 text-center text-neutral-400">
                              <Camera size={26} className="mb-1 text-neutral-500" />
                              <span className="text-xs font-semibold text-neutral-300">Camera Off</span>
                              <button
                                type="button"
                                onClick={startCamera}
                                className="mt-2 px-3 py-1 rounded-lg bg-[#2e2a72] text-white text-[10.5px] font-bold hover:bg-[#232057] transition-all cursor-pointer"
                              >
                                Turn On Camera
                              </button>
                            </div>
                          )}

                          {/* Overlays on top of the small camera */}
                          {stream && (
                            <>
                              {/* Live Instant Warnings */}
                              <div className="absolute inset-x-2 top-2 z-20 flex flex-col gap-1">
                                {proctor.instantWarning === "phone" && (
                                  <div className="flex items-center justify-center gap-1.5 rounded-lg bg-rose-600/95 px-2 py-1 text-white text-[10.5px] font-bold shadow-md">
                                    <Smartphone size={13} className="animate-bounce" />
                                    <span>🚨 PHONE DETECTED IN VIEW</span>
                                  </div>
                                )}
                                {proctor.instantWarning === "multiple_people" && (
                                  <div className="flex items-center justify-center gap-1.5 rounded-lg bg-rose-600/95 px-2 py-1 text-white text-[10.5px] font-bold shadow-md">
                                    <Users size={13} className="animate-bounce" />
                                    <span>🚨 MULTIPLE PEOPLE IN FRAME</span>
                                  </div>
                                )}
                                {proctor.instantWarning === "looking_away" && (
                                  <div className="flex items-center justify-center gap-1.5 rounded-lg bg-amber-500/95 px-2 py-1 text-neutral-950 text-[10.5px] font-bold shadow-md">
                                    <Eye size={13} />
                                    <span>⚠️ LOOKING AWAY FROM SCREEN</span>
                                  </div>
                                )}
                                {proctor.instantWarning === "no_face" && (
                                  <div className="flex items-center justify-center gap-1.5 rounded-lg bg-rose-600/95 px-2 py-1 text-white text-[10.5px] font-bold shadow-md">
                                    <AlertTriangle size={13} />
                                    <span>⚠️ FACE NOT VISIBLE</span>
                                  </div>
                                )}
                              </div>

                              {/* Small Status Pill */}
                              <div className="absolute bottom-2 left-2 z-20 flex items-center gap-1.5 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-mono text-white backdrop-blur-md">
                                <span className="text-emerald-400 font-bold">● LIVE</span>
                                <span>Switches: {proctor.tabSwitchCount}</span>
                              </div>

                              {/* Live face-match result against the enrolled candidate */}
                              <FaceMatchPill guard={identity} />
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 2. CHAT TRANSCRIPT WITH THE BOT */}
                    <div className={identity.ready ? "lg:col-span-8" : "hidden"}>
                      <div className="rounded-2xl border border-neutral-200/90 bg-white shadow-2xs overflow-hidden flex flex-col h-[520px]">
                        {/* Transcript Header */}
                        <div className="px-4 py-3 bg-neutral-50 border-b border-neutral-200 flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-[#2e2a72] text-white flex items-center justify-center text-xs font-black">
                              A
                            </div>
                            <div>
                              <h3 className="text-xs font-black text-neutral-900 leading-tight">
                                Alex (AI Interviewer)
                              </h3>
                              <p className="text-[10px] text-neutral-500 font-semibold truncate max-w-[180px]">
                                {activeCompanyName} · {activeRoleName}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {/* Quick Mute Toggle in Header */}
                            <button
                              type="button"
                              onClick={toggleMute}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${isMuted
                                ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100"
                                : "bg-[#EAE9FD] text-[#2e2a72] border-[#2e2a72]/30 hover:bg-[#dedbfc]"
                                }`}
                              title={isMuted ? "Unmute Alex" : "Mute Alex"}
                            >
                              {isMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                              <span>{isMuted ? "Muted" : "Hearing On"}</span>
                            </button>

                            <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              <span>Online</span>
                            </div>
                          </div>
                        </div>

                        {/* Chat Messages Stream */}
                        <div
                          ref={chatScrollRef}
                          className="flex-1 p-4 overflow-y-auto space-y-3.5 bg-[#fcfcff]"
                        >
                          {chatMessages.map((msg) => (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${msg.sender === "user" ? "items-end" : "items-start"
                                }`}
                            >
                              <div className="flex items-center gap-1.5 mb-1 px-1 text-[10px] text-neutral-400 font-semibold">
                                {msg.sender === "bot" ? (
                                  <>
                                    <Bot size={12} className="text-[#2e2a72]" />
                                    <span>Alex</span>
                                  </>
                                ) : (
                                  <>
                                    <User size={12} className="text-neutral-500" />
                                    <span>You</span>
                                  </>
                                )}
                                <span>•</span>
                                <span>{msg.timestamp}</span>
                              </div>

                              <div
                                className={`p-3.5 rounded-2xl max-w-[92%] text-xs leading-relaxed ${msg.sender === "user"
                                  ? "bg-[#2e2a72] text-white rounded-tr-xs shadow-2xs font-medium"
                                  : "bg-white text-neutral-800 rounded-tl-xs border border-neutral-200/80 shadow-2xs"
                                  }`}
                              >
                                <p>{msg.text}</p>

                                {/* Structured Feedback Breakdown if present */}
                                {msg.feedback && (
                                  <div className="mt-3 pt-2.5 border-t border-neutral-100 space-y-1.5 text-[11px]">
                                    {msg.feedback.good && (
                                      <p className="text-emerald-700 font-semibold">
                                        <strong>✓ Good:</strong> {msg.feedback.good}
                                      </p>
                                    )}
                                    {msg.feedback.missing && (
                                      <p className="text-amber-700 font-semibold">
                                        <strong>! Missing:</strong> {msg.feedback.missing}
                                      </p>
                                    )}
                                    {msg.feedback.improve && (
                                      <p className="text-[#2e2a72] font-semibold">
                                        <strong>→ Tip:</strong> {msg.feedback.improve}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {/* "Are you ready?" quick replies */}
                                {msg.readyPrompt && readyPhase === "asked" && msg.id === [...chatMessages].reverse().find((m) => m.readyPrompt)?.id && (
                                  <div className="flex items-center gap-2 mt-3">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        listenerRef.current?.cancel()
                                        handleReadyReply("Yes, I'm ready.")
                                      }}
                                      className="px-4 py-1.5 rounded-lg bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] cursor-pointer"
                                    >
                                      Yes, I'm ready
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        listenerRef.current?.cancel()
                                        handleReadyReply("Not yet, give me a minute.")
                                      }}
                                      className="px-4 py-1.5 rounded-lg border border-neutral-200 bg-white text-neutral-700 text-xs font-bold hover:bg-neutral-50 cursor-pointer"
                                    >
                                      Give me a minute
                                    </button>
                                  </div>
                                )}

                                {/* Bot Voice Replay Button */}
                                {msg.sender === "bot" && (
                                  <div className="flex items-center gap-3 mt-2">
                                    <button
                                      type="button"
                                      onClick={() => speak(msg.text)}
                                      className="text-[10.5px] font-bold text-[#2e2a72] hover:underline flex items-center gap-1 cursor-pointer"
                                    >
                                      <Volume2 size={12} />
                                      <span>Hear Alex speak</span>
                                    </button>
                                  </div>
                                )}

                              </div>
                            </div>
                          ))}

                          {state === "processing" && (
                            <div className="flex items-center gap-2 text-xs text-neutral-400 italic">
                              <span className="w-2 h-2 rounded-full bg-[#2e2a72] animate-bounce" />
                              <span>Alex is evaluating your response…</span>
                            </div>
                          )}
                        </div>

                        {/* Chat Transcript Input Footer */}
                        <div className="p-3 bg-white border-t border-neutral-200 space-y-2">
                          {/* Alex Live Audio Hearing Bar (Replacing "speak to type" with Audio Hearing & Mute Button) */}
                          <div className="p-2.5 rounded-xl bg-[#f8f7fe] border border-[#2e2a72]/20 flex flex-col sm:flex-row items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-start">
                              {/* Mute Button */}
                              <button
                                type="button"
                                onClick={toggleMute}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${isMuted
                                  ? "bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100"
                                  : "bg-white text-[#2e2a72] border-[#2e2a72]/30 hover:bg-[#EAE9FD] shadow-2xs"
                                  }`}
                                title={isMuted ? "Unmute Alex Audio" : "Mute Alex Audio"}
                              >
                                {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                                <span>{isMuted ? "Unmute Alex" : "Mute Audio"}</span>
                              </button>

                              {/* Replay / Hear Spoken Question */}
                              <button
                                type="button"
                                onClick={() => {
                                  if (isMuted) {
                                    isMutedRef.current = false
                                    setIsMuted(false)
                                  }
                                  if (currentQ) {
                                    speak(currentQ)
                                  } else {
                                    const lastBotMsg = [...chatMessages].reverse().find((m) => m.sender === "bot")
                                    if (lastBotMsg) speak(lastBotMsg.text)
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#EAE9FD] text-[#2e2a72] text-xs font-bold hover:bg-[#dedbfc] transition-all cursor-pointer flex items-center gap-1 border border-[#2e2a72]/20"
                                title="Replay Alex spoken question"
                              >
                                <Headphones size={13} />
                                <span>Hear Spoken Question</span>
                              </button>
                            </div>

                            {/* Frequency Spectrum Bar Visualizer */}
                            <div className="flex-1 w-full sm:max-w-[190px] h-8 flex items-center justify-center">
                              <BarVisualizer
                                state={
                                  isMuted
                                    ? undefined
                                    : isAlexSpeaking
                                      ? "speaking"
                                      : state === "processing"
                                        ? "thinking"
                                        : "listening"
                                }
                                demo={true}
                                barCount={16}
                                minHeight={15}
                                maxHeight={85}
                                centerAlign={true}
                                className="h-8 w-full bg-transparent p-0 rounded-md"
                              />
                            </div>

                            {/* Hearing Status / Next Question Action */}
                            <div className="shrink-0 w-full sm:w-auto flex items-center justify-end gap-2">
                              {state === "feedback" ? (
                                <button
                                  type="button"
                                  onClick={handleNextQuestion}
                                  className="w-full sm:w-auto px-3.5 py-1.5 rounded-xl bg-[#2e2a72] text-white text-xs font-bold hover:bg-[#232057] active:scale-[0.98] transition-all cursor-pointer shadow-sm"
                                >
                                  Next Question →
                                </button>
                              ) : (
                                <span
                                  className={`text-[10.5px] font-bold px-2.5 py-1 rounded-full border ${isMuted
                                    ? "bg-neutral-100 text-neutral-500 border-neutral-200"
                                    : isAlexSpeaking
                                      ? "bg-blue-100 text-blue-800 border-blue-200 animate-pulse"
                                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    }`}
                                >
                                  {isMuted ? "Alex muted" : isAlexSpeaking ? "Alex speaking…" : state === "listening" ? "Listening to you…" : isTranscribing ? "Transcribing…" : "Your turn"}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Voice answer: live captions, mic level, done / cancel */}
                          {state === "listening" ? (
                            <div className="p-3 rounded-xl border-2 border-rose-300 bg-rose-50/60 space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2 text-xs font-black text-rose-700">
                                  <span className="relative flex h-3 w-3">
                                    <span className="absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75 animate-ping" />
                                    <span className="relative inline-flex h-3 w-3 rounded-full bg-rose-600" />
                                  </span>
                                  <Mic size={14} />
                                  <span>Listening — take your time; I'll stop after 4 s of silence</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={cancelListening}
                                    className="px-3 py-1.5 rounded-lg bg-[#2e2a72] hover:bg-[#232057] text-white text-xs font-bold cursor-pointer transition-colors shadow-xs"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => finishListening("manual")}
                                    className="px-3.5 py-1.5 rounded-lg bg-[#2e2a72] hover:bg-[#232057] text-white text-xs font-black cursor-pointer flex items-center gap-1.5 shadow-xs"
                                  >
                                    <CheckCheck size={13} className="text-white" /> Done answering
                                  </button>
                                </div>
                              </div>
                              <div className="h-1.5 rounded-full bg-rose-100 overflow-hidden">
                                <div className="h-full bg-rose-500 transition-[width] duration-100" style={{ width: `${Math.round(micLevel * 100)}%` }} />
                              </div>
                              <p className="text-xs text-neutral-700 min-h-[1.25rem] leading-relaxed">
                                {liveCaption || <span className="text-neutral-400 italic">Start speaking — your words will appear here…</span>}
                              </p>
                            </div>
                          ) : isTranscribing ? (
                            <div className="p-3 rounded-xl border border-[#2e2a72]/20 bg-[#f8f7fe] text-xs font-bold text-[#2e2a72] flex items-center gap-2">
                              <Activity size={14} className="animate-spin" />
                              <span>Transcribing your answer…</span>
                            </div>
                          ) : (
                            (["interviewing", "ready", "feedback"] as AppState[]).includes(state) &&
                            identity.ready && (
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <button
                                  type="button"
                                  onClick={startListening}
                                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  <Mic size={14} /> Answer by voice
                                </button>
                                <label className="flex items-center gap-1.5 text-[11px] font-bold text-neutral-500 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={handsFree}
                                    onChange={(e) => setHandsFree(e.target.checked)}
                                    className="accent-[#2e2a72]"
                                  />
                                  Hands-free (listen automatically after each question)
                                </label>
                              </div>
                            )
                          )}

                          {/* Text Input Form */}
                          <form onSubmit={handleTextSubmit} className="flex gap-2">
                            <input
                              type="text"
                              value={textInput}
                              onChange={(e) => setTextInput(e.target.value)}
                              placeholder="Type technical response to Alex..."
                              className="flex-1 px-3 py-2 rounded-xl border border-neutral-200 text-xs font-medium focus:outline-none focus:border-[#2e2a72]"
                            />
                            <button
                              type="submit"
                              disabled={!textInput.trim() || state === "processing"}
                              className="px-3.5 py-2 rounded-xl bg-[#2e2a72] text-white text-xs font-bold disabled:opacity-40 hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center gap-1 cursor-pointer"
                            >
                              <Send size={13} />
                            </button>
                          </form>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* DIAGNOSTICS VIEW (PROCTOR SENSORS & ASSESSMENT) */}
          {activeTab === "diagnostics" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {/* Phone Detector */}
                <div
                  className={`rounded-2xl border p-4 transition-colors ${proctor.diagnostics.phoneSeen
                    ? "border-rose-400 bg-rose-50"
                    : "border-neutral-200 bg-white"
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase">
                      PHONE SENSOR
                    </span>
                    <Smartphone
                      size={18}
                      className={proctor.diagnostics.phoneSeen ? "text-rose-600" : "text-neutral-400"}
                    />
                  </div>
                  <div className="mt-2 text-base font-extrabold">
                    {proctor.diagnostics.phoneSeen ? (
                      <span className="text-rose-600">🚨 IN FRAME</span>
                    ) : (
                      <span className="text-emerald-600">Clear</span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-500">Pick up phone to test</p>
                </div>

                {/* People Counter */}
                <div
                  className={`rounded-2xl border p-4 transition-colors ${proctor.diagnostics.peopleSeen > 1 || proctor.diagnostics.faces > 1
                    ? "border-rose-400 bg-rose-50"
                    : "border-neutral-200 bg-white"
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase">
                      PEOPLE COUNT
                    </span>
                    <Users
                      size={18}
                      className={
                        proctor.diagnostics.peopleSeen > 1 ? "text-rose-600" : "text-neutral-400"
                      }
                    />
                  </div>
                  <div className="mt-2 text-base font-extrabold">
                    {proctor.diagnostics.peopleSeen > 1 || proctor.diagnostics.faces > 1 ? (
                      <span className="text-rose-600">
                        🚨 {Math.max(proctor.diagnostics.peopleSeen, proctor.diagnostics.faces)} People
                      </span>
                    ) : proctor.diagnostics.faces === 1 ? (
                      <span className="text-emerald-600">1 Person (OK)</span>
                    ) : (
                      <span className="text-amber-600">No Face</span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-500">Have someone enter frame</p>
                </div>

                {/* Gaze / Attention */}
                <div
                  className={`rounded-2xl border p-4 transition-colors ${proctor.diagnostics.isAway
                    ? "border-amber-400 bg-amber-50"
                    : "border-neutral-200 bg-white"
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase">
                      GAZE &amp; POSE
                    </span>
                    <Eye
                      size={18}
                      className={proctor.diagnostics.isAway ? "text-amber-600" : "text-neutral-400"}
                    />
                  </div>
                  <div className="mt-2 text-base font-extrabold">
                    {proctor.diagnostics.isAway ? (
                      <span className="text-amber-600">⚠️ Looking Away</span>
                    ) : (
                      <span className="text-emerald-600">Focused</span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-500">Look away 2s to test</p>
                </div>

                {/* Tab Visibility */}
                <div
                  className={`rounded-2xl border p-4 transition-colors ${proctor.tabSwitchCount > 0
                    ? "border-[#2e2a72]/40 bg-[#EAE9FD]/40 dark:border-[#FAD5CA]/40 dark:bg-[#FAD5CA]/10"
                    : "border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#0d0c10]"
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase">
                      TAB SWITCHES
                    </span>
                    <ExternalLink
                      size={18}
                      className={
                        proctor.tabSwitchCount > 0 ? "text-[#2e2a72] dark:text-[#FAD5CA]" : "text-neutral-400 dark:text-neutral-500"
                      }
                    />
                  </div>
                  <div className="mt-2 text-base font-extrabold">
                    {proctor.tabSwitchCount > 0 ? (
                      <span className="text-[#2e2a72] dark:text-[#FAD5CA]">{proctor.tabSwitchCount} Exits</span>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400">In Focus</span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-500">Switch tabs 3s to test</p>
                </div>
              </div>

              {/* Event Log & Report Button */}
              <div className="p-6 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
                  <h4 className="text-xs font-black text-[#2e2a72] uppercase tracking-wider">
                    PROCTORING VIOLATION LOG ({proctor.events.length} EVENTS)
                  </h4>
                  <button
                    type="button"
                    onClick={() => setProctorReport(proctor.getReport())}
                    className="px-4 py-2 rounded-xl bg-[#EAE9FD] text-[#2e2a72] text-xs font-bold hover:bg-[#dfdcfc] cursor-pointer transition-colors"
                  >
                    Generate Assessment Report
                  </button>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {proctor.events.length === 0 ? (
                    <div className="text-xs text-neutral-400 text-center py-4">
                      No violations logged so far. Focus integrity is clean.
                    </div>
                  ) : (
                    proctor.events.map((e, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-neutral-50 border border-neutral-100 text-xs"
                      >
                        <span className="font-bold text-neutral-800">{PROCTOR_LABELS[e.type]}</span>
                        <span className="font-mono text-[10px] text-neutral-400">
                          {Math.max(1, Math.round(e.durationMs / 1000))}s duration
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Slide 4 Bottom Navigation Footer */}
          <div className="px-6 py-4 bg-white border border-neutral-200/80 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
            <button
              type="button"
              onClick={() => setInterviewStage("dsa")}
              className="px-5 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-700 hover:text-neutral-900 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>Back to DSA Round</span>
            </button>

            <button
              type="button"
              onClick={() => setInterviewStage("cultural")}
              className="px-7 py-3 rounded-xl bg-[#2e2a72] text-white text-xs font-black hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer group"
            >
              <span>Proceed to Cultural Fit Round</span>
              <ArrowRight size={15} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </motion.div>
      )}

      {/* SLIDE 5: CULTURAL FIT (STAR Behavioral Evaluation) */}
      {interviewStage === "cultural" && (
        <motion.div
          key="cultural-slide"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className="space-y-6 w-full"
        >
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#EAE9FD] text-[#2e2a72] flex items-center justify-center shrink-0 border border-[#2e2a72]/20 shadow-2xs">
                <Compass size={22} className="text-[#2e2a72]" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-white">
                    Round 5 of 6 • Cultural Fit &amp; Leadership
                  </span>
                  <span className="text-neutral-400 font-bold">•</span>
                  <span className="text-xs text-neutral-600 dark:text-neutral-300 font-bold">
                    {activeCompanyName} Culture &amp; Behavioral Principles
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-neutral-900 tracking-tight mt-0.5">
                  STAR Method Behavioral Evaluation
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={handleFillCulturalExemplars}
              className="px-4 py-2 rounded-xl bg-[#EAE9FD] text-[#2e2a72] text-xs font-bold hover:bg-[#dfdcfc] transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Sparkles size={14} />
              <span>Show Example STAR Answer</span>
            </button>
          </div>

          {/* Live source banner + the company's official values */}
          <div className="px-4 py-3 rounded-2xl bg-white border border-neutral-200/80 shadow-2xs text-xs space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-neutral-600">
                {culturalLoading ? (
                  <>
                    <Activity size={14} className="animate-spin text-[#2e2a72]" />
                    <span>Fetching {activeCompanyName}&apos;s values and real behavioral questions for {activeRoleName}…</span>
                  </>
                ) : culturalFetchError ? (
                  <>
                    <AlertTriangle size={14} className="text-amber-600" />
                    <span className="text-amber-800">{culturalFetchError}</span>
                  </>
                ) : fetchedCultural ? (
                  <>
                    <Globe size={14} className="text-[#2e2a72]" />
                    <span>
                      {fetchedCultural.length} real behavioral questions
                      {culturalMeta?.values.length ? ` mapped to ${activeCompanyName}'s official values` : " for this role"} · each links to its source
                    </span>
                  </>
                ) : null}
              </div>
              {!culturalLoading && (
                <button
                  type="button"
                  onClick={() => loadCulturalQuestions(true)}
                  className="px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-[#2e2a72] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <RotateCcw size={12} />
                  <span>{culturalFetchError ? "Retry live fetch" : "New question set"}</span>
                </button>
              )}
            </div>
            {culturalMeta && culturalMeta.values.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-neutral-100">
                <span className="text-[10.5px] font-black uppercase tracking-wider text-neutral-400 mr-1">
                  {activeCompanyName} values
                </span>
                {culturalMeta.values.map((v) => (
                  <span
                    key={v.name}
                    title={v.description}
                    className="px-2 py-0.5 rounded-md bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/15 text-[10.5px] font-bold"
                  >
                    {v.name}
                  </span>
                ))}
                {culturalMeta.valuesUrl && (
                  <a
                    href={culturalMeta.valuesUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10.5px] font-bold text-neutral-500 hover:text-[#2e2a72] hover:underline inline-flex items-center gap-0.5"
                  >
                    official page <ExternalLink size={10} />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Question Tabs: One entire row, every question in a single line */}
          <div className={`vanta-cultural-row w-full p-1.5 bg-neutral-100/90 rounded-2xl border border-neutral-200/90 grid grid-cols-3 gap-2 shadow-xs ${culturalLoading ? "opacity-50 pointer-events-none" : ""}`}>
            {culturalQuestions.map((cq, idx) => (
              <button
                key={cq.id}
                type="button"
                onClick={() => setActiveCulturalIndex(idx)}
                className={`w-full min-h-[44px] px-3 sm:px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap overflow-hidden ${activeCulturalIndex === idx
                  ? "bg-[#2e2a72] text-white shadow-sm border border-[#2e2a72]"
                  : "bg-white text-neutral-700 border border-neutral-200/80 hover:bg-neutral-50 shadow-2xs"
                  }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${activeCulturalIndex === idx
                    ? "bg-white/20 text-white"
                    : "bg-neutral-200 text-neutral-700"
                    }`}
                >
                  {idx + 1}
                </span>
                <span className="truncate">{cq.title.split("&")[0].trim()}</span>
              </button>
            ))}
          </div>

          {/* Active Question Prompt Card */}
          {(() => {
            const activeQ = culturalQuestions[Math.min(activeCulturalIndex, culturalQuestions.length - 1)]
            if (!activeQ) return null
            const currentAns = culturalAnswers[activeQ.id] || {
              situation: "",
              task: "",
              action: "",
              result: "",
            }
            return (
              <div className="rounded-3xl bg-white border border-neutral-200/80 shadow-2xs p-6 sm:p-8 space-y-6">
                <div className="space-y-2 border-b border-neutral-100 pb-4">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-neutral-400">
                      Evaluated Competency: {activeQ.category}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-black text-neutral-900 leading-snug">
                    {activeQ.prompt}
                  </h3>
                  {activeQ.value?.description && (
                    <p className="text-xs text-neutral-600">
                      <strong className="text-[#2e2a72]">{activeQ.value.name}:</strong> {activeQ.value.description}
                    </p>
                  )}
                  <div className="flex items-center gap-3 flex-wrap text-[11px] font-bold text-neutral-500">
                    {activeQ.source?.url && (
                      <a href={activeQ.source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-[#2e2a72] hover:underline">
                        Question source: {activeQ.source.site} <ExternalLink size={11} />
                      </a>
                    )}
                    {activeQ.sample_source && (
                      <span>
                        Example answer: {activeQ.sample_source === "ai" ? "AI-written example" : "published sample from the same source"}
                      </span>
                    )}
                  </div>
                  {activeQ.look_for && activeQ.look_for.length > 0 && (
                    <div className="mt-2 p-3 rounded-xl bg-[#fbfbfe] border border-[#2e2a72]/15">
                      <div className="text-[10.5px] font-black uppercase tracking-wider text-[#2e2a72] mb-1">
                        What the interviewer listens for (AI guidance)
                      </div>
                      <ul className="list-disc pl-4 text-xs text-neutral-700 space-y-0.5">
                        {activeQ.look_for.map((b, i) => (
                          <li key={i}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* STAR 4-Field in a Single Row on Desktop */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* Situation */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-[#2e2a72] uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-md bg-[#2e2a72] text-white flex items-center justify-center text-[10px] font-black shrink-0">
                        S
                      </span>
                      <span className="truncate">Situation (Context)</span>
                    </label>
                    <textarea
                      value={currentAns.situation}
                      onChange={(e) => {
                        const val = e.target.value
                        setCulturalAnswers((prev) => ({
                          ...prev,
                          [activeQ.id]: { ...currentAns, situation: val },
                        }))
                      }}
                      rows={5}
                      placeholder="Describe the environment, team size, timeline, and stakes..."
                      className="w-full rounded-xl border border-neutral-200 bg-neutral-50/50 p-3 text-xs text-neutral-800 placeholder-neutral-400 focus:outline-hidden focus:border-[#2e2a72] focus:bg-white transition-all leading-relaxed"
                    />
                  </div>

                  {/* Task */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-[#2e2a72] uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-md bg-[#2e2a72] text-white flex items-center justify-center text-[10px] font-black shrink-0">
                        T
                      </span>
                      <span className="truncate">Task (Challenge)</span>
                    </label>
                    <textarea
                      value={currentAns.task}
                      onChange={(e) => {
                        const val = e.target.value
                        setCulturalAnswers((prev) => ({
                          ...prev,
                          [activeQ.id]: { ...currentAns, task: val },
                        }))
                      }}
                      rows={5}
                      placeholder="What was your direct responsibility and key constraint?"
                      className="w-full rounded-xl border border-neutral-200 bg-neutral-50/50 p-3 text-xs text-neutral-800 placeholder-neutral-400 focus:outline-hidden focus:border-[#2e2a72] focus:bg-white transition-all leading-relaxed"
                    />
                  </div>

                  {/* Action */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-[#2e2a72] uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-md bg-[#2e2a72] text-white flex items-center justify-center text-[10px] font-black shrink-0">
                        A
                      </span>
                      <span className="truncate">Action (Execution)</span>
                    </label>
                    <textarea
                      value={currentAns.action}
                      onChange={(e) => {
                        const val = e.target.value
                        setCulturalAnswers((prev) => ({
                          ...prev,
                          [activeQ.id]: { ...currentAns, action: val },
                        }))
                      }}
                      rows={5}
                      placeholder="What architectural, engineering, or communication decisions did you personally make?"
                      className="w-full rounded-xl border border-neutral-200 bg-neutral-50/50 p-3 text-xs text-neutral-800 placeholder-neutral-400 focus:outline-hidden focus:border-[#2e2a72] focus:bg-white transition-all leading-relaxed"
                    />
                  </div>

                  {/* Result */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-[#2e2a72] uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-md bg-[#2e2a72] text-white flex items-center justify-center text-[10px] font-black shrink-0">
                        R
                      </span>
                      <span className="truncate">Result (Impact)</span>
                    </label>
                    <textarea
                      value={currentAns.result}
                      onChange={(e) => {
                        const val = e.target.value
                        setCulturalAnswers((prev) => ({
                          ...prev,
                          [activeQ.id]: { ...currentAns, result: val },
                        }))
                      }}
                      rows={5}
                      placeholder="What was the measurable outcome? (e.g. latency dropped 35%, 0 regressions, SLA restored)"
                      className="w-full rounded-xl border border-neutral-200 bg-neutral-50/50 p-3 text-xs text-neutral-800 placeholder-neutral-400 focus:outline-hidden focus:border-[#2e2a72] focus:bg-white transition-all leading-relaxed"
                    />
                  </div>
                </div>
              </div>
            )
          })()}

          {/* Navigation Footer */}
          <div className="px-6 py-4 bg-white border border-neutral-200/80 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
            <button
              type="button"
              onClick={() => setInterviewStage("tech")}
              className="px-5 py-2.5 rounded-xl border border-neutral-200 bg-white text-neutral-700 hover:text-neutral-900 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>Back to Tech Interview</span>
            </button>

            <button
              type="button"
              onClick={handleProceedToSummary}
              className="px-7 py-3 rounded-xl bg-[#2e2a72] text-white text-xs font-black hover:bg-[#232057] active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer group"
            >
              <span>Submit &amp; View Overall Interview Summary</span>
              <ArrowRight size={15} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </motion.div>
      )}

      {/* SLIDE 6: COMPREHENSIVE MULTI-ROUND INTERVIEW SUMMARY */}
      {interviewStage === "summary" && (
        <motion.div
          key="summary-slide"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className="space-y-6 w-full"
        >
          <FinalSummary
            report={finalReport}
            loading={finalLoading}
            error={finalError}
            company={activeCompanyName}
            role={activeRoleName}
            onRetry={() => buildFinalReport(true)}
            onGoToRound={(r) => setInterviewStage(r)}
            onReset={reset}
            onModify={() => setInterviewStage("setup")}
          />
        </motion.div>
      )}
    </div>
  )
}
