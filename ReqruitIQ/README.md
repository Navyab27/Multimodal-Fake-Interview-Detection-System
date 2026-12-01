# RecruitIQ: The Intelligent Recruitment OS

**DAAZLING_HACKX** is a cutting-edge, AI-powered platform designed to automate and optimize the campus recruitment preparation journey. It synchronizes your academic and recruitment data (Gmail, Calendar, Classroom) into a unified "Mission Control" center, providing personalized study plans, mock interview simulations, and company-specific intelligence.

---

## 🚀 Key Features

### 📅 Module 1: Smart Priority Engine
- **Autonomous Sync**: Automatically pulls interview invites from Gmail, deadlines from Google Classroom, and events from Google Calendar.
- **AI Planning**: Uses Groq LLMs to analyze your schedule and generate a prioritized, company-weighted daily study plan.
- **Target Tracking**: Focuses prep on the companies you actually care about.

### 🎙️ Module 2: Voice Mock Interview
- **Speech-to-Analysis**: Conduct realistic, voice-based technical and HR interviews.
- **Instant Feedback**: Provides scores and critiques on technical accuracy, confidence, and speech clarity.
- **Dynamic Questions**: Scrapes real-time company-specific questions for every session.

### 🏢 Module 3: Company Intel & Prep
- **Email Extraction**: Paste or sync recruitment emails to instantly identify roles, tiers, and timelines.
- **Prep Packs**: Generates curated lists of LeetCode problems, "DOs & DON'Ts", and strategy guides for specific companies.

### 📄 Module 4: Auto Apply Engine
- **Resume Intelligence**: Parses your resume to identify skill gaps and project opportunities.
- **Opportunity Match**: Curates application links tailored to your profile with personalized "Why it fits" insights.

### ⚔️ Interview Arena (War Room)
- **High-Stakes Simulation**: End-to-end coding and aptitude challenges mapped to specific recruitment drives.
- **AI Evaluation**: Real-time code execution analysis and logic scoring.

### 🛰️ Mission Control
- **Background "Sink"**: Once authorized, the backend autonomously syncs your application statuses and performance metrics across the entire system.

---

## 🏗️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | The VantaOS app in the repository root (React, Vite, Tailwind, GSAP, Framer Motion) |
| **Backend** | FastAPI, Uvicorn, Python 3.11, Google APIs (Gmail, Calendar, Classroom) |
| **Intelligence** | Groq Cloud (gpt-oss), local Whisper / Kokoro / ECAPA / face models |
| **Data & Auth** | Supabase (Postgres via REST), Google OAuth 2.0 web sign-in |

---

## 🛠️ Backend Setup

### Prerequisites
- Python 3.11
- A Supabase project
- A Google Cloud OAuth client (Web application) with the Gmail, Calendar and Classroom APIs enabled

### Steps
1. Copy `backend/.env.example` to `backend/.env` and fill in `GROQ_API_KEY`, `SUPABASE_URL`,
   `SUPABASE_SECRET_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
   (redirect URI `http://localhost:8000/auth/google/callback`).
2. Create the database: paste `backend/db/schema.sql` into the Supabase SQL Editor, or set
   `SUPABASE_DB_URL` and run `.venv/bin/python scripts/setup_supabase.py`.
3. Download the local voice/face models once: `.venv/bin/python setup_voice_models.py`.
4. Start the server: `./run_backend.sh` (creates `.venv` and installs `requirements.txt` on first run).
5. Sign in with Google from the VantaOS app — the backend stores the session in `token.json`.

---

## 📐 Architecture

- **Auth**: Google OAuth web flow on the backend (`/auth/google/*`); the session lives in `token.json`.
- **Sync**: the backend reads Gmail and Classroom with that session to build the Priority List,
  scan interview emails, and send cold emails.
- **Persistence**: Supabase tables for users, interviews, roadmaps, cold emails and applications,
  plus per-section history (`kv_store`) — see `../docs/database.md`.

---

## 📈 Feasibility & Scaling

### 1. Technical Feasibility
The platform leverages **mature, enterprise-grade APIs** (Google OAuth 2.0, Firebase, Groq Cloud). By using the **Direct Sink** model, we offload heavy data processing to the backend, ensuring the frontend remains lightweight and responsive even on low-compute devices.

### 2. Operational Feasibility
DAAZLING_HACKX addresses the "Time-Poverty" of students. By automating data entry via Gmail and Classroom sync, the platform overcomes the biggest hurdle in skill-tracking apps: **User Fatigue**. The system works *for* the user in the background.

### 3. Economic Feasibility
The architecture is designed to be **cost-optimal**:
- **Firebase/Firestore**: Provides a generous free tier for storage and authentication.
- **Groq API**: Offers the industry's lowest latency-to-cost ratio for Llama-3 inference.

### 4. Scalability 🚀
The stateless nature of the FastAPI backend combined with Firestore's NoSQL flexibility allows the system to scale horizontally. New modules (like "Alumni Network" or "Direct Referral Sync") can be plugged in without refactoring the core authentication and sync engines.

---

## 📄 License
Internal use only. Part of the DAAZLING_HACKX recruitment ecosystem.
