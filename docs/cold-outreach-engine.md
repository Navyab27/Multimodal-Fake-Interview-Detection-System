# Cold Outreach Engine (`/outreach`) — Complete Implementation & Replication Guide

This guide details the complete technical specification to build, configure, and replicate the **Cold Outreach Engine** (`http://localhost:5173/outreach`) in **RecruitIQ**.

---

## 1. System Overview & Architecture

The **Cold Outreach Engine** automates the creation of hyper-personalized, company-specific cold emails for recruiters and hiring managers. It combines:
1. **Real-Time Company Scraping**: Scrapes live news and hiring signals via DuckDuckGo so the opening lines reference recent company milestones.
2. **Groq AI Generation (Llama 3.1)**: Synthesizes the candidate's parsed resume with company context to generate 3 distinct emails with different tones.
3. **Interactive Frontend Editor**: Provides tabbed tone selection, live subject line preview, an editable body textarea, and recipient email validation.
4. **Direct Gmail API Dispatch**: Sends approved emails straight from the candidate's authentic Gmail account using Google OAuth 2.0 (`https://www.googleapis.com/auth/gmail.send`).

```mermaid
flowchart TD
    A["User triggers from /apply or /outreach"] --> B["Upload Resume or Reuse Session"]
    B --> C["Enter Target Company & Role"]
    C -->|POST /cold-mail/generate| D["FastAPI Backend (main.py)"]
    
    subgraph Intelligent Generation Pipeline
        D --> E["DuckDuckGo Scraper (_fetch_company_context)"]
        E -->|Recent News & Hiring Snippets| F["Context Aggregator"]
        D -->|Parsed Resume Profile| F
        F --> G["Groq LLM (Llama-3.1-8b)"]
        G --> H["JSON Output Extractor (3 Tone Drafts)"]
    end
    
    H --> I["Draft 1: Direct & Confident"]
    H --> J["Draft 2: Story-Driven & Warm"]
    H --> K["Draft 3: Technical & Credibility-First"]
    
    subgraph Frontend Editing & Review
        I & J & K --> L["Tabs Tone Selector (ColdOutreach.tsx)"]
        L --> M["Editable Body Textarea"]
        M --> N["Recipient Email Input"]
    end
    
    N -->|Click 'Send via Gmail'| O["POST /cold-mail/send"]
    
    subgraph Gmail API Dispatch
        O --> P["Retrieve Google OAuth Access Token"]
        P --> Q["Encode MIME Base64URL"]
        Q --> R["Gmail REST API: users/me/messages/send"]
        R --> S["Email Delivered from Candidate's Gmail"]
    end
```

---

## 2. The 3 Tone Blueprints

| Tone | Best For | Core Strategy | Structure |
| :--- | :--- | :--- | :--- |
| **Direct & Confident** | Tier-1 Tech, High-growth Startups, Busy Founders | Front-loads impact metrics, engineering efficiency gains, and a concise 15-minute call ask. | *Context hook $\rightarrow$ Metrics achieved $\rightarrow$ Direct ask.* |
| **Story-Driven & Warm** | Mission-driven orgs, Mid-sized companies, Culture-first teams | Connects candidate's background/passion to company's mission and recent announcements. | *Mission connection $\rightarrow$ Journey story $\rightarrow$ Value add.* |
| **Technical & Credibility-First** | Engineering Directors, Tech Leads, Deep-tech startups | Focuses on tech stack alignment, system architecture, open-source projects, and GitHub links. | *Stack breakdown $\rightarrow$ Project architecture $\rightarrow$ Collaboration invite.* |

---

## 3. Directory Layout

```
├── backend/
│   ├── .env
│   ├── main.py                          # Route endpoints (/cold-mail/*)
│   ├── services/
│   │   ├── cold_mail_service.py         # DuckDuckGo context + Groq generation
│   │   ├── gmail_service.py             # Gmail REST API message creation & sending
│   │   ├── groq_service.py              # LLM wrapper & JSON extractor
│   │   └── auto_apply_service.py        # Session storage for parsed resumes
│   └── services/google_auth_service.py  # Google OAuth web sign-in
├── frontend/
│   ├── .env
│   ├── vite.config.ts                   # Proxies /cold-mail to port 8000
│   └── src/
│       ├── App.tsx                      # Route definition (/outreach)
│       ├── lib/api.ts                   # Axios calls for /cold-mail/generate and /cold-mail/send
│       ├── context/AuthContext.tsx      # Google OAuth token provider
│       └── pages/
│           ├── ColdOutreach.tsx         # Interactive editor & sending UI
│           └── AutoApply.tsx            # One-click hand-off button to /outreach
```

---

## 4. Backend Implementation

### Step 4.1: Dependencies (`backend/requirements.txt`)
```txt
fastapi>=0.115.0
uvicorn[standard]>=0.32.0
httpx>=0.28.0
beautifulsoup4>=4.12.0
groq>=0.11.0
google-auth>=2.36.0
google-auth-oauthlib>=1.2.1
python-dotenv>=1.0.1
```

### Step 4.2: Web Context Extraction & LLM Prompter (`backend/services/cold_mail_service.py`)

#### Web Search via DuckDuckGo:
```python
import httpx
from bs4 import BeautifulSoup
from urllib.parse import quote_plus

async def _fetch_company_context(company: str) -> str:
    """Fetches top 3 news/hiring snippets about the company via DuckDuckGo."""
    query = quote_plus(f"{company} news OR hiring")
    url = f"https://html.duckduckgo.com/html/?q={query}"
    try:
        async with httpx.AsyncClient(timeout=5.0, follow_redirects=True) as client:
            resp = await client.post(
                url,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
                data={"q": f"{company} news OR hiring", "b": "", "kl": "us-en"},
            )
            if resp.status_code != 200:
                return ""
            soup = BeautifulSoup(resp.text, "html.parser")
            snippets = [el.get_text(" ", strip=True) for el in soup.select(".result__snippet") if len(el.get_text()) > 20]
            return "\n".join(snippets[:3])
    except Exception:
        return ""
```

#### Groq Generation Engine:
```python
async def generate_cold_mails(company: str, role: str, profile: dict) -> list[dict]:
    context = await _fetch_company_context(company)
    
    # Profile digest
    skills = profile.get("skills", {})
    tech = (skills.get("technical", []) + skills.get("frameworks", [])) if isinstance(skills, dict) else skills
    summary = f"""
    Skills: {', '.join(tech[:10])}
    Projects: {', '.join(p.get('title', '') for p in profile.get('projects', [])[:3])}
    Experience: {', '.join(f"{e.get('role')} at {e.get('company')}" for e in profile.get('experience', [])[:2])}
    Summary: {profile.get('summary', '')}
    """

    messages = [
        {
            "role": "system",
            "content": (
                "You are an expert career coach and copywriter. Generate exactly 3 distinct cold email drafts "
                "based on the company, role, company context, and candidate profile.\n"
                "Return ONLY a JSON array of objects:\n"
                "[\n"
                '  {"tone": "Direct & Confident", "subject": "...", "body": "..."},\n'
                '  {"tone": "Story-Driven & Warm", "subject": "...", "body": "..."},\n'
                '  {"tone": "Technical & Credibility-First", "subject": "...", "body": "..."}\n'
                "]\n"
                "If 'Company Recent Context' is provided, weave it naturally into the opening lines."
            )
        },
        {
            "role": "user",
            "content": f"Company: {company}\nRole: {role}\nCompany Context:\n{context}\nCandidate:\n{summary}"
        }
    ]

    raw = await _call_groq(messages, model=GROQ_MODEL, temperature=0.7, max_tokens=2048)
    return extract_json(raw) or []
```

### Step 4.3: Gmail Sending Engine (`backend/services/gmail_service.py`)

Constructs standard MIME message and encodes to URL-safe Base64:

```python
import base64
from email.message import EmailMessage
import httpx

_GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"

async def send_email(to_email: str, subject: str, body: str, google_access_token: str) -> bool:
    message = EmailMessage()
    message.set_content(body)
    message["To"] = to_email
    message["Subject"] = subject

    raw_message = base64.urlsafe_b64encode(message.as_bytes()).decode("utf-8")

    async with httpx.AsyncClient() as client:
        resp = await client.post(
            f"{_GMAIL_BASE}/messages/send",
            headers={"Authorization": f"Bearer {google_access_token}"},
            json={"raw": raw_message},
            timeout=20.0
        )
        return resp.status_code == 200
```

### Step 4.4: FastAPI Routing (`backend/main.py`)

```python
from pydantic import BaseModel
from typing import Optional

class ColdMailGenerateRequest(BaseModel):
    company: str
    role: str
    session_id: str

class ColdMailSendRequest(BaseModel):
    to_email: str
    subject: str
    body: str
    access_token: Optional[str] = None

@app.post("/cold-mail/generate", tags=["Cold Outreach"])
async def api_cold_mail_generate(req: ColdMailGenerateRequest):
    session = auto_apply_service.get_session(req.session_id)
    if not session or not session.get("parsedProfile"):
        raise HTTPException(status_code=400, detail="Invalid session ID or no parsed profile found.")
    drafts = await cold_mail_service.generate_cold_mails(req.company, req.role, session["parsedProfile"])
    return {"drafts": drafts}

@app.post("/cold-mail/send", tags=["Cold Outreach"])
async def api_cold_mail_send(body: ColdMailSendRequest):
    success = await gmail_service.send_email(body.to_email, body.subject, body.body, body.access_token)
    if not success:
        raise HTTPException(status_code=500, detail="Failed to send email via Gmail API.")
    return {"status": "success"}
```

---

## 5. Frontend Implementation

### Step 5.1: API Layer (`frontend/src/lib/api.ts`)
```typescript
export const generateColdMail = (payload: { company: string; role: string; session_id: string }) =>
  api.post('/cold-mail/generate', payload).then((r) => r.data);

export const sendColdMail = (payload: { to_email: string; subject: string; body: string; access_token?: string }) =>
  api.post('/cold-mail/send', payload).then((r) => r.data);
```

### Step 5.2: React View (`frontend/src/pages/ColdOutreach.tsx`)

#### Highlights:
1. **Resume Input**: Allows uploading on the spot or reusing the session ID passed from `/apply`.
2. **Form Controls**: Inputs for Target Company and Target Role.
3. **Draft Tabs**: Switch instantly between `Direct & Confident`, `Story-Driven & Warm`, and `Technical & Credibility-First`.
4. **Editable Textarea**: Candidates can personalize and review wording before any transmission occurs.
5. **Send via Gmail**: Integrates with `useAuth().getGoogleToken()` to authorize and send directly.

```tsx
// Inside ColdOutreach.tsx
const handleSend = async () => {
  if (!toEmail) return setError("Please enter recipient email.");
  setSending(true);
  try {
    const token = await getGoogleToken();
    await sendColdMail({
      to_email: toEmail,
      subject: drafts[selectedDraftIndex].subject,
      body: editableBody,
      access_token: token,
    });
    setSendSuccess(true);
  } catch (err: any) {
    setError(err.message);
  } finally {
    setSending(false);
  }
};
```

---

## 6. How to Run & Verify

### 1. Ensure Services are Running
- **Backend**: `.venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload`
- **Frontend**: `npm run dev` (Port `5173`)

### 2. Manual CLI Verification
Run this quick script from `backend/` to verify draft generation:
```bash
cd backend
.venv/bin/python -c "
import asyncio
from services.cold_mail_service import generate_cold_mails

profile = {
    'skills': {'technical': ['Python', 'FastAPI', 'React']},
    'projects': [{'title': 'Resume Screener'}],
    'experience': [{'role': 'ML Intern', 'company': 'AI Labs'}],
    'summary': 'AI Engineer'
}
drafts = asyncio.run(generate_cold_mails('Stripe', 'Backend Engineer', profile))
for d in drafts:
    print(f'[{d[\"tone\"]}] {d[\"subject\"]}\n')
"
```

### 3. End-to-End Browser Flow
1. Navigate to **[http://localhost:5173/outreach](http://localhost:5173/outreach)** (or click the mail icon next to any job on `/apply`).
2. Enter **Company**: `Google` and **Role**: `Software Engineer`.
3. Drop a resume file (`.pdf`, `.docx`, `.txt`).
4. Click **Generate Drafts**.
5. Switch between the 3 tones in the preview pane.
6. Edit the body in the textarea to include your target recruiter's name.
7. Enter a recipient email and click **Send via Gmail**.

---

## 7. Troubleshooting & Permissions

| Issue | Cause | Solution |
| :--- | :--- | :--- |
| **`403 Insufficient Permission` on send** | Google OAuth token does not include the send scope. | Add `https://www.googleapis.com/auth/gmail.send` to your Google OAuth scopes in Google Cloud Console & Firebase provider settings. |
| **Empty Company Context** | DuckDuckGo rate limiting or query blocked. | The code includes a graceful fallback: if scraping returns empty, Groq generates the email based entirely on company name and candidate profile. |
| **`Invalid session ID`** | The resume session expired from in-memory cache. | Drop the resume again in `/outreach` to instantiate a fresh session. |
| **Vite 404 on `/cold-mail/*`** | Vite dev server missing proxy rule. | Verify `frontend/vite.config.ts` includes `'/cold-mail': { target: 'http://localhost:8000', changeOrigin: true }`. |
