# Company Intel & Smart Prep Engine (`/prep`) — Complete Implementation & Replication Guide

This guide provides the complete end-to-end technical specification to replicate the **Company Intel & Smart Prep Engine** (Module 3, `http://localhost:5173/prep`) in **RecruitIQ**.

---

## 1. System Overview & Architecture

The **Company Intel & Smart Prep Engine** generates personalized, high-yield company prep packs tailored to specific target companies, job roles, and timelines.

It operates in two input modes:
1. **Manual / Informal Input**: Parses plain queries like `"Google SWE 2 weeks"` or `"Amazon SDE-1 5 days"`.
2. **Email Extraction**: Automatically detects recruitment emails, extracts the hiring companies, roles, and interview deadlines, and generates time-adapted prep packs.
3. **Automated Gmail Sync**: Queries Gmail via Google OAuth for recent recruitment/interview invitations (last 60 days) and surfaces discovery cards for instant prep pack generation.

```mermaid
flowchart TD
    A["User Input (/prep)"] --> B{Input Mode}
    B -->|Manual Text or Pasted Email| C["POST /api/analyze"]
    B -->|Click 'Scan Inbox'| D["POST /api/gmail-scan (OAuth Token)"]
    
    subgraph Gmail Sync Pipeline
        D --> E["Gmail REST API: subject:(interview OR placement...)"]
        E --> F["Extract Unique Companies & Deadlines via Groq"]
        F --> G["Discovery Cards Dashboard"]
        G -->|Click 'Generate Prep Pack'| C
    end

    subgraph Dual-Mode Analysis & Extraction
        C --> H["Mode Detector (EMAIL_SIGNALS Regex)"]
        H -->|Score >= 2 or Formatted Email| I["Email Mode"]
        H -->|Short text / unstructured| J["Manual Mode"]
        I & J --> K["Groq Information Extractor (Company, Role, Timeline)"]
    end
    
    subgraph Parallel Generation Pipeline (asyncio.gather)
        K --> L["Questions Generator (10 Questions: DSA, SysDesign, Behavioral)"]
        K --> M["LeetCode Recommender (8 Problems + Slugs + 'Why')"]
        K --> N["DOs & DON'Ts Engine (6 DOs + 6 DON'Ts)"]
        K --> O["Time-Adapted Strategy Engine (Priorities + Daily Plan)"]
    end
    
    subgraph Frontend Render
        L & M & N & O --> P["Interactive PrepPack Accordion (CompanyPrep.tsx)"]
    end
```

---

## 2. Key Generated Components in a Prep Pack

Each generated prep pack produces four high-value sections:

| Section | Content | Key Attributes |
| :--- | :--- | :--- |
| **Top 10 Questions** | 10 realistic interview questions tailored to the exact company and role. | Tagged with Category (`DSA`, `System Design`, `Behavioral`, `Cultural Fit`) and Difficulty (`Easy`, `Medium`, `Hard`). |
| **8 LeetCode Problems** | 8 curated coding challenges frequently asked by the company. | Tagged with Title, Difficulty, Algorithm Topic, company-specific justification (`why`), and direct LeetCode hyperlink. |
| **DOs & DON'Ts** | 6 company-specific DOs and 6 DON'Ts. | Actionable advice reflecting company culture (e.g. Amazon's Leadership Principles, Google's algorithmic depth). |
| **Prep Strategy** | Time-adapted study roadmap. | Dynamically adapts intensity whether the candidate has 48 hours, 1 week, or 1 month remaining. Lists Priority Focus Areas. |

---

## 3. Directory Layout

```
├── backend/
│   ├── .env
│   ├── main.py                          # Routes /api/analyze and /api/gmail-scan
│   ├── config.py                        # Model configuration & retry limits
│   └── services/
│       ├── prep_service.py              # Mode detection, extraction, and parallel LLM generation
│       ├── gmail_service.py             # Gmail query helper & OAuth integration
│       └── groq_service.py              # Groq LLM client with retries
├── frontend/
│   ├── .env
│   ├── vite.config.ts                   # Proxies /api to http://localhost:8000
│   └── src/
│       ├── App.tsx                      # Route definition (/prep)
│       ├── lib/api.ts                   # analyzeCompany() and gmailScan()
│       ├── context/AuthContext.tsx      # Google OAuth access token provider
│       └── pages/
│           └── CompanyPrep.tsx          # Dual-mode view, accordion sections, prep packs
```

---

## 4. Backend Implementation

### Step 4.1: Mode Detection (`backend/services/prep_service.py`)

Differentiates raw notes from real recruitment emails using regex signals:

```python
import re

EMAIL_SIGNALS = [
    r"dear\s+\w+", r"hi\s+\w+", r"hello\s+\w+",
    r"subject\s*:", r"from\s*:", r"to\s*:", r"date\s*:",
    r"interview\s+(scheduled|invitation|confirmation|round)",
    r"we\s+(are\s+)?pleased\s+to", r"shortlisted",
    r"application\s+(for|to)", r"regarding\s+your",
    r"coding\s+(round|test|challenge)", r"technical\s+interview",
    r"hr\s+round", r"phone\s+screen", r"on-?site",
    r"best\s+regards", r"sincerely", r"thanks\s*(&|and)\s*regards",
]

def detect_mode(input_text: str) -> str:
    text_lower = input_text.lower()
    score = sum(1 for p in EMAIL_SIGNALS if re.search(p, text_lower))
    if score >= 2 or (len(input_text.split("\n")) > 5 and score >= 1):
        return "email"
    return "manual"
```

### Step 4.2: Structured Information Extraction

Uses Groq LLM to pull company, role, and timeline:

```python
async def extract_info(input_text: str, mode: str) -> dict:
    if mode == "email":
        prompt = (
            "Extract interview info from this email. Return JSON:\n"
            '{"companies": [{"company": "Name", "role": "Role or General", "time_left": "time or Not specified"}]}\n\n'
            f"Email:\n{input_text}"
        )
    else:
        prompt = (
            "Extract company, role, and time info from this text. Return JSON:\n"
            '{"company": "Name", "role": "Role or Software Engineer", "time_left": "time or 2 weeks"}\n\n'
            f"Text:\n{input_text}"
        )

    raw = await _call_groq_prep(prompt)
    return parse_json_safe(raw, {"company": "Unknown", "role": "Software Engineer", "time_left": "2 weeks"})
```

### Step 4.3: Parallel Generation Pipeline (`asyncio.gather`)

Running all 4 generators in parallel cuts end-to-end response time from **~60 seconds down to ~12–15 seconds**:

```python
import asyncio

async def generate_company_data(company: str, role: str, time_left: str) -> dict:
    # Execute all 4 generators concurrently
    questions, leetcode, dos_donts, strategy = await asyncio.gather(
        generate_questions(company, role),
        generate_leetcode(company, role),
        generate_dos_donts(company, role),
        generate_strategy(company, role, time_left),
    )

    return {
        "top_questions":     questions,
        "leetcode_problems": leetcode,
        "dos":               dos_donts.get("dos", []),
        "donts":             dos_donts.get("donts", []),
        "prep_strategy":     strategy,
    }
```

#### Individual Generators:
1. **Questions**:
   ```python
   async def generate_questions(company: str, role: str) -> list:
       prompt = (
           f"Generate 10 interview questions for {role} at {company}. Mix of DSA, System Design, Behavioral. "
           'Return JSON array: [{"question": "...", "category": "DSA", "difficulty": "Medium"}]'
       )
       raw = await _call_groq_prep(prompt)
       return parse_json_safe(raw, [])
   ```
2. **LeetCode**:
   ```python
   async def generate_leetcode(company: str, role: str) -> list:
       prompt = (
           f"Recommend 8 LeetCode problems for {role} interview at {company}. "
           'Return JSON array: [{"title": "Two Sum", "difficulty": "Easy", "topic": "Arrays", "why": "..."}]'
       )
       raw = await _call_groq_prep(prompt)
       return parse_json_safe(raw, [])
   ```
3. **DOs & DON'Ts**:
   ```python
   async def generate_dos_donts(company: str, role: str) -> dict:
       prompt = (
           f"Give 6 DOs and 6 DON'Ts for {role} interview at {company}. "
           'Return JSON: {"dos": ["..."], "donts": ["..."]}'
       )
       raw = await _call_groq_prep(prompt)
       return parse_json_safe(raw, {"dos": [], "donts": []})
   ```
4. **Strategy**:
   ```python
   async def generate_strategy(company: str, role: str, time_left: str) -> dict:
       prompt = (
           f"Create a prep strategy for {role} at {company} with {time_left} remaining. "
           'Return JSON: {"strategy": "...", "priority_areas": ["..."], "daily_plan_summary": "..."}'
       )
       raw = await _call_groq_prep(prompt)
       return parse_json_safe(raw, {"strategy": "...", "priority_areas": [], "daily_plan_summary": ""})
   ```

### Step 4.4: Gmail Quick Scan

```python
async def gmail_scan(access_token: str) -> dict:
    from services.gmail_service import fetch_emails
    
    # 1. Search for interview emails in last 60 days
    emails = await fetch_emails(access_token, query=GMAIL_SEARCH_QUERY, max_results=10)
    if not emails:
        return {"mode": "gmail", "companies": [], "message": "No interview emails found."}

    # 2. Extract unique companies and roles via LLM
    combined = "\n\n---EMAIL SEPARATOR---\n\n".join(
        f"From: {e.sender}\nSubject: {e.subject}\nContent: {e.body[:2500]}" for e in emails
    )
    prompt = (
        "Extract ALL unique companies inviting candidate to interviews/assessments. "
        'Return JSON: {"companies": [{"company": "Name", "role": "Role", "time_left": "time"}]}'
    )
    raw = await _call_groq_prep(prompt + f"\n\nEmails:\n{combined[:8500]}")
    info = parse_json_safe(raw, {"companies": []})

    return {
        "mode": "gmail",
        "companies": info.get("companies", []),
        "emails_scanned": len(emails),
    }
```

### Step 4.5: FastAPI Controllers (`backend/main.py`)

```python
@app.post("/api/analyze", tags=["Company Intel & Prep"])
async def analyze(request: AnalyzeRequest):
    input_text = request.input_text.strip()
    if not input_text:
        raise HTTPException(status_code=400, detail="Input text cannot be empty.")
    mode = prep_service.detect_mode(input_text)
    info = await prep_service.extract_info(input_text, mode)
    if mode == "email":
        return await prep_service.handle_email_mode(info)
    return await prep_service.handle_manual_mode(info)

@app.post("/api/gmail-scan", tags=["Company Intel & Prep"])
async def gmail_scan_endpoint(request: Request, body: Optional[GmailScanRequest] = None):
    token = (body.access_token if body else None) or _extract_bearer_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="Access token required.")
    return await prep_service.gmail_scan(token)
```

---

## 5. Frontend Implementation

### Step 5.1: API Layer (`frontend/src/lib/api.ts`)
```typescript
export const analyzeCompany = (input_text: string) =>
  api.post('/api/analyze', { input_text }).then((r) => r.data);

export const gmailScan = (accessToken?: string) =>
  api.post('/api/gmail-scan', { access_token: accessToken }).then((r) => r.data);
```

### Step 5.2: UI Components (`frontend/src/pages/CompanyPrep.tsx`)

1. **Mode Switcher Tabs**:
   - `Manual Input`: Textarea allowing unstructured text (`"Google SWE 2 weeks"`) or full email text.
   - `Gmail Scan`: "Scan Inbox" button triggering automatic email scanning via OAuth token.
2. **Animated Accordion Sections** (`framer-motion`):
   - Collapsible cards for Questions, LeetCode, DOs/DON'Ts, and Strategy.
3. **LeetCode Direct Hyperlink**:
   - Automatically converts title to URL: `https://leetcode.com/problems/${title.toLowerCase().replace(/\s+/g, '-')}`.
4. **Discovery Cards**:
   - Surfaces scanned companies with a single-click `"Generate Prep Pack"` action.

---

## 6. How to Run & Verify

### 1. Start Services
- **Backend**: `.venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload`
- **Frontend**: `npm run dev` (Port `5173`)

### 2. Manual CLI Verification

#### Test Manual Input:
```bash
curl -X POST http://localhost:8000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"input_text": "Google SWE 2 weeks"}'
```
*Expected: Returns JSON with `mode: "manual"`, 10 `top_questions`, 8 `leetcode_problems`, `dos`, `donts`, and `prep_strategy`.*

#### Test Email Input:
```bash
curl -X POST http://localhost:8000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"input_text": "Subject: Technical Interview at Amazon\nDear candidate, We are pleased to invite you for the SDE-1 interview next Monday."}'
```
*Expected: Returns JSON with `mode: "email"` and extracted companies list with complete prep data.*

### 3. Browser UI Verification
1. Open **[http://localhost:5173/prep](http://localhost:5173/prep)** in your browser.
2. Under **Manual Input**, type: `Microsoft SDE 10 days` and click **Analyze**.
3. View the generated prep pack:
   - Check the 10 interview questions with category badges.
   - Click the external link icon on a LeetCode problem to verify it opens the actual problem on LeetCode.
   - Review DOs & DON'Ts and the tailored strategy.
4. Switch to **Gmail Scan** tab to test inbox discovery.

---

## 7. Performance & Optimization Highlights

| Optimization | Implementation | Impact |
| :--- | :--- | :--- |
| **Concurrency (`asyncio.gather`)** | Fires questions, LeetCode, DOs/DON'Ts, and strategy simultaneously. | Reduces total latency from **~60s** to **~12–15s**. |
| **Fallback Models** | Tries `GROQ_CLASSIFY_MODEL` then `GROQ_MODEL` with exponential backoff. | Prevents 429 rate limit failures from breaking the prep engine. |
| **Robust JSON Sanitization** | `parse_json_safe` regex handles code fences, trailing commas, and single quotes. | Eliminates syntax parse crashes on LLM responses. |
| **Direct LeetCode Slugging** | Normalizes problem title directly into LeetCode search slug. | One-click redirection straight to code editor. |
