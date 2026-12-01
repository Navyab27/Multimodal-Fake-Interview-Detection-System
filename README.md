# VantaOS

The intelligent placement OS: one dashboard for a student's placement season.

- **Priority List**: ranks every deadline from your Gmail and Google Classroom and builds today's study plan.
- **Mock Interviews**: aptitude, DSA, technical voice interview with Alex (AI), cultural round, with face and voice proctoring.
- **Preparation**: company prep packs and day-by-day roadmaps.
- **Job Finding**: resume analysis and role matching.
- **Cold Outreaching**: personalised recruiter emails, sent from your Gmail.

Every section's history is saved to Supabase, under the Google account you sign in with.

## Project layout

```
VantaOS/
├── src/                          Vite entry (main.tsx, App.tsx, index.css) and shared UI pieces
├── components/
│   ├── oriel-studio-template/    The app: landing page, dashboard and every module
│   └── ui/                       Calendar, ticker and countdown components
├── public/                       Images, card art, MediaPipe wasm (face proctoring)
├── design/                       Source art: card originals and the illustration generator
├── docs/                         How each module works, plus the database schema
└── ReqruitIQ/backend/            FastAPI backend: Google sign-in, Gmail/Classroom sync, AI, Supabase
```

## Running locally

**1. Backend** (port 8000). First-time setup (`.env`, database, voice models) is described in [ReqruitIQ/README.md](ReqruitIQ/README.md).

```bash
cd ReqruitIQ/backend && ./run_backend.sh
```

**2. Frontend** (port 3000)

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000 and click **Sign in with Google**.

## Configuration

| File | Holds |
| :--- | :--- |
| `.env` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GROQ_API_KEY` (optional `VITE_API_BASE`, default `http://localhost:8000`) |
| `ReqruitIQ/backend/.env` | Groq, Supabase and Google OAuth keys (see `.env.example`) |

Secrets (`.env`, `token.json`, `google_profile.json`) are git-ignored.

## Docs

- [docs/priority-engine.md](docs/priority-engine.md): how deadlines are scored and ranked
- [docs/alex-interviewer.md](docs/alex-interviewer.md): the AI interviewer and proctoring
- [docs/company-prep.md](docs/company-prep.md): prep packs and roadmaps
- [docs/auto-apply.md](docs/auto-apply.md): resume parsing and job matching
- [docs/cold-outreach.md](docs/cold-outreach.md), [docs/cold-outreach-engine.md](docs/cold-outreach-engine.md): outreach
- [docs/database.md](docs/database.md): Supabase schema and queries
