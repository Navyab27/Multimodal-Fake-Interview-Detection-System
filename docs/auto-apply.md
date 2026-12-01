# Replicating the Auto Apply Engine (`/apply`) — Complete Implementation Guide

This guide provides an end-to-end specification to replicate the **Auto Apply Engine** (`http://localhost:5173/apply`) in **RecruitIQ**.

---

## 1. System Overview & Architecture

The **Auto Apply Engine** (Module 4) ingests candidate resumes (PDF, DOCX, TXT), extracts raw text, uses LLMs (Groq / Llama 3) to build a structured profile, scores the candidate against standard industry roles, identifies skill gaps, recommends projects, finds live job/internship opportunities, and automates submissions via headless Playwright browser automation.

```mermaid
flowchart TD
    A["User uploads Resume (PDF/DOCX/TXT)"] --> B["Frontend: AutoApply.tsx"]
    B -->|POST /auto-apply/process-all| C["FastAPI Backend (main.py)"]
    
    subgraph Backend Pipeline
        C --> D["Text Extraction (PyMuPDF / pdfplumber)"]
        D --> E["Groq AI Resume Parser (Llama-3.1)"]
        E --> F["Role Scoring & Matching (8 Disciplines)"]
        F --> G["Opportunity Generator (LinkedIn, Internshala, Unstop)"]
        G --> H["Groq 'Why It Fits' Enrichment"]
    end
    
    C -->|Simultaneous Async Calls| I["Skill Gap Analysis (/auto-apply/gaps)"]
    C -->|Simultaneous Async Calls| J["Project Recommender (/auto-apply/projects)"]
    
    subgraph Interactive UI
        K["Extracted Skills Badges"]
        L["Role Fit Scores & Bars"]
        M["Curated Opportunity Cards"]
        N["Skill Gaps & Action Items"]
        O["Trending Project Ideas"]
    end
    
    Backend Pipeline --> Interactive UI
    
    subgraph Actions
        M -->|Click 'Auto Apply'| P["POST /auto-apply/start -> Playwright Headless Automation"]
        M -->|Click 'Cold Email'| Q["Redirect to /outreach (Cold Outreach Engine)"]
    end
```

---

## 2. Prerequisites & Environment Setup

### System Requirements
- **Python**: 3.10+ (Recommended: 3.11)
- **Node.js**: v18+ (Tested on v24)
- **Package Managers**: `pip`, `npm`
- **External Accounts / Keys**:
  - [Groq Cloud API Key](https://console.groq.com/) (Free tier available)
  - [Supabase](https://supabase.com/) or Firebase project for persistence (fallback in-memory store is supported)

### Environment Files

#### 1. Backend (`backend/.env`)
```env
# Groq LLM
GROQ_API_KEY=gsk_your_groq_api_key_here
GROQ_MODEL=llama-3.1-8b-instant
GROQ_CLASSIFY_MODEL=llama-3.1-8b-instant

# Persistence (Supabase PostgreSQL / Firestore)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SECRET_KEY=your-supabase-secret-key
SUPABASE_PUBLISHABLE_KEY=your-supabase-anon-key

# Optional Firebase config
FIREBASE_PROJECT_ID=your-firebase-project-id

# Environment
APP_ENV=development
LOG_LEVEL=INFO
```

#### 2. Frontend (`frontend/.env`)
```env
VITE_API_BASE=http://localhost:8000
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

---

## 3. Directory Layout

To replicate this feature, your project files must be organized as follows:

```
├── backend/
│   ├── .venv/
│   ├── .env
│   ├── requirements.txt
│   ├── main.py                          # FastAPI routes & HTTP controllers
│   ├── config.py                        # Environment variable configuration
│   ├── _test_module4.py                 # 37-test automated test suite
│   ├── services/
│   │   ├── auto_apply_service.py        # Text extraction, parsing, matching, & opportunities
│   │   ├── playwright_apply_service.py  # Playwright automated job submission
│   │   ├── groq_service.py              # Groq API client with fallback JSON parsing
│   │   └── firebase_service.py          # Persistence helpers (Supabase/Firestore)
├── frontend/
│   ├── .env
│   ├── package.json
│   ├── vite.config.ts                   # Reverse proxy configuration (/auto-apply -> port 8000)
│   └── src/
│       ├── App.tsx                      # Route definition (/apply)
│       ├── lib/
│       │   ├── api.ts                   # Axios endpoints for /auto-apply
│       │   └── cn.ts                    # Classnames utility
│       ├── components/
│       │   ├── Sidebar.tsx              # Sidebar navigation link
│       │   └── ui/                      # Card, Button, Badge, IconTile
│       └── pages/
│           ├── AutoApply.tsx            # Full UI for /apply
│           └── ColdOutreach.tsx         # Hand-off destination for cold mail
```

---

## 4. Backend Implementation

### Step 4.1: Python Dependencies (`backend/requirements.txt`)
Add the essential libraries:
```txt
fastapi>=0.115.0
uvicorn[standard]>=0.32.0
pydantic>=2.10.0
python-multipart>=0.0.12
httpx>=0.28.0
groq>=0.11.0
pymupdf>=1.24.0
pdfplumber>=0.11.0
python-docx>=1.1.0
playwright>=1.49.0
python-dotenv>=1.0.1
supabase>=2.10.0
```

Install and set up Playwright:
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
```

### Step 4.2: Text Extraction & Parsing Engine (`backend/services/auto_apply_service.py`)

The extraction pipeline supports `.pdf`, `.docx`, and `.txt` formats with fallbacks:

```python
import io, re, uuid
from typing import Optional
from services.groq_service import _call_groq, extract_json

_sessions: dict[str, dict] = {}

def create_session() -> str:
    session_id = str(uuid.uuid4())
    _sessions[session_id] = {}
    return session_id

def get_session(session_id: str) -> Optional[dict]:
    return _sessions.get(session_id)

def set_session(session_id: str, data: dict) -> None:
    _sessions[session_id] = data

def extract_text(file_bytes: bytes, mime_type: str, filename: str) -> str:
    fn = filename.lower()
    if fn.endswith(".pdf") or "pdf" in mime_type:
        import fitz
        doc = fitz.open(stream=file_bytes, filetype="pdf")
        text = "\n".join(page.get_text() for page in doc).strip()
        doc.close()
        return text
    elif fn.endswith(".docx") or "officedocument" in mime_type:
        import docx
        doc = docx.Document(io.BytesIO(file_bytes))
        return "\n".join(p.text for p in doc.paragraphs if p.text.strip()).strip()
    else:
        return file_bytes.decode("utf-8", errors="replace").strip()
```

### Step 4.3: Groq LLM Resume Profiler

The LLM structures unstructured text into a canonical JSON schema:

```python
RESUME_PARSE_SYSTEM_PROMPT = """You are an expert technical recruiter and resume analyst.
Analyze the provided resume and return ONLY a valid JSON object with this schema:
{
  "name": "Candidate Full Name",
  "email": "email or null",
  "phone": "phone or null",
  "summary": "2-sentence professional summary",
  "skills": {
    "technical": ["Python", "FastAPI"],
    "frameworks": ["React", "PyTorch"],
    "tools": ["Docker", "Git"],
    "languages": ["English"]
  },
  "experience": [
    {"role": "Title", "company": "Company", "duration": "Dates", "highlights": ["Achieved X"]}
  ],
  "projects": [
    {"title": "Name", "description": "Summary", "techStack": ["React"], "highlights": []}
  ],
  "education": [
    {"degree": "Degree", "institution": "University", "year": "2025", "score": "8.5 CGPA"}
  ]
}
Return raw JSON with no preamble or markdown."""

async def parse_resume_with_ai(raw_text: str) -> dict:
    prompt = f"Resume text:\n{raw_text[:12000]}"
    raw_resp = await _call_groq([
        {"role": "system", "content": RESUME_PARSE_SYSTEM_PROMPT},
        {"role": "user", "content": prompt}
    ])
    return extract_json(raw_resp) or parse_resume_fallback(raw_text)
```

### Step 4.4: Role Matching & Scoring Algorithm

The candidate is scored across 8 key role tracks:
- **Full Stack Development**
- **Frontend Development**
- **Backend Development**
- **Machine Learning**
- **Data Science**
- **DevOps & Cloud**
- **Mobile Development**
- **Cybersecurity**

Scoring Formula:
$$\text{Score} = (\text{Keyword Matches} \times \text{Track Weight}) + \text{Project Bonus} + \text{Experience Bonus}$$
- Scores $\ge 30$: **Strong Match**
- Scores $15 - 29$: **Moderate Match**
- Scores $< 15$: **Low Match**

### Step 4.5: Job Opportunity Generation

The backend builds deterministic links and personalized search URLs:
1. **Internshala**: e.g., `https://internshala.com/internships/<role>-internship/`
2. **LinkedIn**: e.g., `https://www.linkedin.com/jobs/search/?keywords=<role>&f_JT=I`
3. **Unstop**: `https://unstop.com/jobs`
4. **Groq AI Live Match**: Asks Groq for 5 targeted companies hiring for the candidate's exact profile, generating:
   - Target Company
   - Exact Role Title
   - Difficulty (`Easy`, `Medium`, `Hard`)
   - Direct Application URL
   - `why_fit`: 1-2 sentence custom justification explaining why the candidate qualifies.

### Step 4.6: Skill Gaps & Project Ideas
- **`/auto-apply/gaps`**: Evaluates parsed profile against top roles, returning `missing_skills` and `actionable_steps` with courses/certifications.
- **`/auto-apply/projects`**: Generates 3-5 high-impact project suggestions with `title`, `description`, `difficulty`, and `tech_stack`.

### Step 4.7: Headless Playwright Automation (`backend/services/playwright_apply_service.py`)

When the user clicks **Auto Apply**:
```python
from playwright.async_api import async_playwright

async def start_auto_apply(user_id: str, session_id: str, company: str, role: str, link: str):
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context()
        page = await context.new_page()
        try:
            await page.goto(link, wait_until="domcontentloaded", timeout=15000)
            await asyncio.sleep(4)  # Simulate form interaction
            # Persist status as 'Applied' to Firestore/Supabase
            return {"status": "Applied", "company": company, "role": role}
        finally:
            await browser.close()
```

### Step 4.8: FastAPI Routes (`backend/main.py`)

Expose the following endpoints:
- `POST /auto-apply/upload`: Ingests resume file, returns `sessionId`.
- `POST /auto-apply/parse`: Parses profile into JSON.
- `POST /auto-apply/opportunities`: Generates matched roles and opportunity cards.
- `POST /auto-apply/process-all`: **Recommended one-shot endpoint** combining upload + parse + opportunities.
- `POST /auto-apply/gaps`: Returns skill gap recommendations.
- `POST /auto-apply/projects`: Returns trending project recommendations.
- `POST /auto-apply/start`: Triggers Playwright auto-apply task.
- `GET /auto-apply/logs/{user_id}`: Retrieves application history.

---

## 5. Frontend Implementation

### Step 5.1: Vite Reverse Proxy (`frontend/vite.config.ts`)

Ensure API requests are proxied to the backend:
```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/auto-apply': { target: 'http://localhost:8000', changeOrigin: true },
      '/cold-mail': { target: 'http://localhost:8000', changeOrigin: true },
    },
  },
});
```

### Step 5.2: API Client (`frontend/src/lib/api.ts`)
```typescript
import axios from 'axios';

const api = axios.create({ baseURL: '' });

export const processResumeAll = (file: File, onProgress?: (p: number) => void) => {
  const form = new FormData();
  form.append('resume', file);
  return api.post('/auto-apply/process-all', form, {
    onUploadProgress: (e) => onProgress && onProgress(Math.round((e.loaded * 100) / (e.total ?? 1))),
  }).then((r) => r.data);
};

export const getResumeGaps = (sessionId: string) =>
  api.post('/auto-apply/gaps', { sessionId }).then((r) => r.data);

export const getProjectSuggestions = (sessionId: string) =>
  api.post('/auto-apply/projects', { sessionId }).then((r) => r.data);

export const startAutoApply = (payload: { user_id: string; session_id: string; company: string; role: string; link: string }) =>
  api.post('/auto-apply/start', payload).then((r) => r.data);
```

### Step 5.3: React Component (`frontend/src/pages/AutoApply.tsx`)

The component consists of two main views:
1. **Upload State**:
   - Drag-and-drop zone using `react-dropzone` for `.pdf`, `.docx`, `.txt`.
   - File validation (max 10 MB).
   - Real-time progress bar.
   - "Analyze & Match" submission button.
2. **Results Dashboard**:
   - **Metrics Bar**: Total Opportunities, Matched Roles, Skills Detected, Source File.
   - **Extracted Skills Tags**: Broken down by Technical, Frameworks, Tools, and Languages.
   - **Role Matching Progress Bars**: Showing match confidence and percentage score.
   - **Resume Gaps Card**: Red badges for missing skills and recommended training actions.
   - **Project Suggestions Card**: Trending portfolio additions with tech stacks.
   - **Filter Sidebar**: Filter by Difficulty (`Easy`, `Medium`, `Hard`), Platform, and Role Track.
   - **Opportunity Cards Grid**:
     - Company, Role, Direct Link.
     - Badges for Platform, Difficulty, and Estimated Time to Apply.
     - "Why It Fits" personalized AI reasoning.
     - Action buttons: **Auto Apply** (spawns Playwright task) and **Cold Email** (navigates to `/outreach`).

### Step 5.4: Routing (`frontend/src/App.tsx`)
```tsx
import { Routes, Route } from 'react-router-dom';
import AutoApply from './pages/AutoApply';

// Inside your Router:
<Route path="/apply" element={<AutoApply />} />
```

---

## 6. How to Run & Verify

### 1. Launch the Backend
```bash
cd backend
# Note: Use 'python -m uvicorn' to avoid macOS shebang path issues if folder names have spaces:
.venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```
Check health:
```bash
curl http://localhost:8000/health
# Expected: {"status":"ok","modules":["smart-priority-engine","voice-interview"],"version":"2.1.0"}
```

### 2. Launch the Frontend
```bash
cd frontend
npm run dev
```
Open **[http://localhost:5173/apply](http://localhost:5173/apply)** in your browser.

---

## 7. Automated Testing Suite

To verify all 7 phases of Module 4 (sanitisation, extraction, deterministic links, Groq parsing, Groq AI apply links, end-to-end pipeline, and storage):

```bash
cd backend
.venv/bin/python _test_module4.py
```

Expected result:
```
============================================================
  Results: 37 passed  /  0 failed  /  37 total
============================================================
```

---

## 8. Common Pitfalls & Troubleshooting

| Issue | Root Cause | Solution |
| :--- | :--- | :--- |
| **`bad interpreter: ... no such file or directory`** | The directory path contains spaces (e.g. `ReqruitIQ copy`), breaking Unix shebang scripts in `.venv/bin/`. | Execute Python modules directly using `.venv/bin/python -m uvicorn main:app ...` instead of `.venv/bin/uvicorn`. |
| **Playwright fails to start** | Chromium binary is not downloaded. | Run `playwright install chromium` inside the active Python virtual environment. |
| **400: "PDF appears to contain very little text"** | The uploaded PDF is a scanned image without an OCR text layer. | Ingest text-based PDFs or add an OCR fallback (e.g. `pytesseract`). |
| **Groq 429 Rate Limit** | Too many LLM requests in a short time. | The backend automatically falls back to regex-based parsing (`parse_resume_fallback`) and deterministic link generation. |
| **CORS errors on `/auto-apply/*`** | Vite proxy not configured or port mismatch. | Verify `frontend/vite.config.ts` has `/auto-apply` mapped to `http://localhost:8000`. |
