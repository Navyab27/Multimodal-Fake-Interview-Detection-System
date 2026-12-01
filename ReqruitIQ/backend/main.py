"""
main.py — Unified FastAPI backend

Modules:
  ─ Module 1: Smart Priority Engine (Gmail → Groq → Firestore daily plan)
  ─ Module 2: Voice Mock Interview System (scrape questions → AI interviewer → summary)

Auth model (Firebase-native):
  ─ User signs in via Firebase Auth → Google Sign-In popup on the frontend.
  ─ Firebase returns a Google OAuth access token (user.accessToken).
  ─ Frontend sends it to every API call as:
        Authorization: Bearer <google_access_token>
  ─ This backend reads that header and forwards it to gmail_service, which
    uses it directly against the Gmail REST API.
  ─ If the header is absent, Gmail falls back to the mock email corpus.

Run:
    uvicorn main:app --reload

Docs:
    http://localhost:8000/docs
"""
from __future__ import annotations

import asyncio
import logging
import sys
import os
from contextlib import asynccontextmanager
from typing import Any, Optional

from fastapi import Body, FastAPI, File, Form, HTTPException, Query, Request, UploadFile, WebSocket, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from config import APP_ENV, LOG_LEVEL
from models.schemas import (
    ApplyLink,
    ApplyLinksResponse,
    GeneratePlanResponse,
    LogStudyRequest,
    LogStudyResponse,
    ResumeProfile,
    StudentProfile,
    UpdateProfileRequest,
    UploadResumeResponse,
)
from services import apply_service, firebase_service, planner_service, resume_service, study_service, mission_control_service, war_room_service

# ─── Module 2: Voice Interview imports ───────────────────────────────────────
from scraper import scrape_questions
from interviewer import chat as interview_chat, generate_summary, start_interview as interview_start

# ─── Module 4-B: Auto Apply Engine imports ────────────────────────────────────
from services import auto_apply_service

# ─── Module 3: Company Intel + Smart Prep Engine imports ──────────────────────
from services import prep_service

# ─── New Services ────────────────────────────────────────────────────────────
from services import playwright_apply_service, cold_mail_service

# ─────────────────────────────────────────────────────────────────────────────
# Logging
# ─────────────────────────────────────────────────────────────────────────────

logging.basicConfig(
    level=getattr(logging, LOG_LEVEL.upper(), logging.INFO),
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# Helper — extract Google access token from Authorization header
# ─────────────────────────────────────────────────────────────────────────────

def _extract_bearer_token(request: Request) -> Optional[str]:
    """
    Pull the raw Google OAuth access token from the Authorization header.

    Frontend must send:
        Authorization: Bearer <google_access_token>

    Where <google_access_token> is obtained after Firebase Google Sign-In:
        const result = await signInWithPopup(auth, provider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const accessToken = credential.accessToken;  // send this

    Returns None if the header is missing or malformed.
    """
    auth_header: str = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[len("Bearer "):].strip()
        return token if token else None
    return None


# ─────────────────────────────────────────────────────────────────────────────
# Lifespan
# ─────────────────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("[START] AI Placement Assistant - Module 1 v2 starting (env=%s)", APP_ENV)
    # Warm the open-source voice stack (ECAPA, Whisper, Kokoro, Silero) without blocking startup.
    try:
        import threading
        from services import voice_models
        threading.Thread(target=voice_models.warm_up, name="voice-warmup", daemon=True).start()
    except Exception as e:  # noqa: BLE001
        logger.warning("Voice stack unavailable: %s", e)
    yield
    logger.info("[STOP] Shutting down.")


# ─────────────────────────────────────────────────────────────────────────────
# App
# ─────────────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="AI Placement Assistant — Smart Priority Engine + Voice Interview",
    description=(
        "**Module 1 — Smart Priority Engine**\n"
        "Auth: Firebase Google Sign-In popup → Google OAuth access token → "
        "Authorization: Bearer header → Gmail REST API.\n"
        "Pipeline: Gmail emails → Groq event extraction → dynamic company tier "
        "(Groq AI) → priority scoring → Groq daily plan → Firebase Firestore persistence.\n\n"
        "**Module 2 — Voice Mock Interview System**\n"
        "POST /interview/scrape-questions → POST /interview/start → POST /interview/chat → POST /interview/summary"
    ),
    version="2.1.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─────────────────────────────────────────────────────────────────────────────
# Health
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/health", summary="Health check", tags=["System"])
async def health() -> dict:
    return {
        "status": "ok",
        "modules": ["smart-priority-engine", "voice-interview"],
        "version": "2.1.0",
    }


# ─────────────────────────────────────────────────────────────────────────────
# Auth info (no server-side OAuth flow — Firebase handles everything)
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/auth/info", summary="Auth integration guide", tags=["Auth"])
async def auth_info() -> dict:
    """
    Explains how authentication works in this system.
    No server-side OAuth redirect flow is needed — Firebase Auth handles it.
    """
    return {
        "auth_model": "Firebase Google Sign-In (popup)",
        "frontend_steps": [
            "1. import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth'",
            "2. const provider = new GoogleAuthProvider()",
            "3. provider.addScope('https://www.googleapis.com/auth/gmail.readonly')",
            "4. const result = await signInWithPopup(auth, provider)",
            "5. const credential = GoogleAuthProvider.credentialFromResult(result)",
            "6. const accessToken = credential.accessToken  // Google OAuth token",
            "7. Send as: Authorization: Bearer <accessToken> on every API request",
        ],
        "backend_behaviour": (
            "If Authorization header is present and valid, real Gmail emails are fetched. "
            "If absent or the token is expired, mock emails are used — "
            "priority scoring and plan generation still work normally."
        ),
    }


# ── Google sign-in (web OAuth flow; keys in .env — see services/google_auth_service.py) ──

@app.get("/auth/google/login", summary="Start Google sign-in (redirects to Google)", tags=["Auth"])
async def google_login(request: Request, return_to: Optional[str] = None):
    from fastapi.responses import RedirectResponse
    from services import google_auth_service as gauth
    # Come back to the page that started sign-in (Vite may be on :3000, :5173, …), not a fixed URL.
    origin = return_to or request.headers.get("referer")
    front = gauth.safe_return_to(origin) or gauth.frontend_url()
    try:
        return RedirectResponse(gauth.login_url(origin), status_code=307)
    except RuntimeError as e:
        logger.error("Google sign-in unavailable: %s", e)
        return RedirectResponse(f"{front}/?google=error&reason=" + _qs(str(e)), status_code=307)


@app.get("/auth/google/callback", summary="Google OAuth redirect target", tags=["Auth"], include_in_schema=False)
async def google_callback(code: Optional[str] = None, state: Optional[str] = None, error: Optional[str] = None):
    from fastapi.responses import RedirectResponse
    from services import google_auth_service as gauth
    front = gauth.return_to_for(state)
    if error or not code or not state:
        return RedirectResponse(f"{front}/?google=error&reason=" + _qs(error or "Sign-in was cancelled"), status_code=307)
    try:
        profile = await asyncio.to_thread(gauth.handle_callback, code, state)
        if profile.get("email"):
            from services import db_service
            _in_background(db_service.upsert_user(profile["email"], profile.get("name"), profile.get("picture")))
    except Exception as e:  # noqa: BLE001
        logger.exception("Google callback failed: %s", e)
        return RedirectResponse(f"{front}/?google=error&reason=" + _qs(str(e)[:200]), status_code=307)
    return RedirectResponse(f"{front}/?google=connected", status_code=307)


@app.get("/auth/google/status", summary="Is Google configured / connected, and as whom", tags=["Auth"])
async def google_status():
    from services import google_auth_service as gauth
    return await asyncio.to_thread(gauth.status)


@app.post("/auth/google/logout", summary="Disconnect Google (revoke + delete token.json)", tags=["Auth"])
async def google_logout():
    from services import google_auth_service as gauth
    await asyncio.to_thread(gauth.logout)
    return {"connected": False}


def _qs(text: str) -> str:
    from urllib.parse import quote
    return quote(text, safe="")


@app.get("/api/google-token", summary="Get master Google token", tags=["Auth"])
async def get_google_token() -> dict:
    """
    Returns the current active master access token from token.json.
    This allows the frontend to sync with the backend's refresh token flow.
    """
    token_path = os.path.join(os.path.dirname(__file__), "token.json")
    if not os.path.exists(token_path):
        raise HTTPException(status_code=404, detail="Google account not connected. Use Sign in with Google in VantaOS.")
    
    try:
        from google.oauth2.credentials import Credentials
        from google.auth.transport.requests import Request
        
        # Scopes come from services/google_auth_service.py
        creds = Credentials.from_authorized_user_file(token_path)
        
        if creds and not creds.valid:
            if creds.expired and creds.refresh_token:
                creds.refresh(Request())
                with open(token_path, 'w') as f:
                    f.write(creds.to_json())
        
        return {
            "access_token": creds.token,
            "expiry": creds.expiry.isoformat() if creds.expiry else None,
            "refreshed": True if creds.valid else False
        }
    except Exception as e:
        logger.error("Failed to recover master token: %s", e)
        raise HTTPException(status_code=500, detail=f"Failed to recover master token: {str(e)}")


# ─────────────────────────────────────────────────────────────────────────────
# Core endpoint 1 — GET /generate-plan
# ─────────────────────────────────────────────────────────────────────────────

@app.get(
    "/generate-plan",
    summary="Generate prioritised daily plan",
    tags=["Placement Engine"],
    response_model=GeneratePlanResponse,
    status_code=status.HTTP_200_OK,
)
async def generate_plan(
    request: Request,
    user_id: str = Query(
        default="anonymous",
        description=(
            "Firebase Auth user UID — used to look up Firestore profile and study hours. "
            "Pass the value of auth.currentUser.uid from the frontend."
        ),
        min_length=1,
        max_length=128,
    ),
    suggestion: Optional[str] = Query(
        default=None,
        description="A manual task or priority suggestion provided by the user.",
    ),
) -> GeneratePlanResponse:
    """
    Full pipeline:

    **Auth**: Send `Authorization: Bearer <google_access_token>` — the access
    token obtained from `GoogleAuthProvider.credentialFromResult(result).accessToken`
    after Firebase Google Sign-In. Without it, mock emails are used.

    1. Fetch Gmail emails using the Google access token (or mock fallback)
    2. Extract structured events via Groq (concurrent per-email)
    3. Classify company tiers via Groq AI (heuristic fallback if unavailable)
    4. Score & rank events (deterministic priority formula + dynamic bonuses)
    5. Generate hourly daily plan via Groq (deterministic fallback if unavailable)
    6. Persist scored events + plan to Firestore
    7. Return sorted_events + daily_plan JSON
    """
    google_access_token = _extract_bearer_token(request)
    logger.info(
        "GET /generate-plan  user_id=%s  gmail_token=%s",
        user_id,
        "present" if google_access_token else "absent (mock mode)",
    )
    try:
        return await planner_service.generate_plan(
            user_id=user_id,
            google_access_token=google_access_token,
            suggestion=suggestion,
        )
    except Exception as exc:
        logger.exception("Unhandled error in /generate-plan: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate plan: {str(exc)}",
        ) from exc


# ─────────────────────────────────────────────────────────────────────────────
# Core endpoint 2 — POST /log-study
# ─────────────────────────────────────────────────────────────────────────────

@app.post(
    "/log-study",
    summary="Log study hours for a date",
    tags=["Placement Engine"],
    response_model=LogStudyResponse,
    status_code=status.HTTP_201_CREATED,
)
async def log_study(body: LogStudyRequest) -> LogStudyResponse:
    """
    Record today's study hours in Firebase.

    Effect on next `/generate-plan` call:
    - `hours == 0` → +3 urgency bonus on all events
    - Any hours logged → removes the no-study bonus
    """
    logger.info(
        "POST /log-study  user_id=%s  date=%s  hours=%.2f",
        body.user_id, body.date, body.hours_studied,
    )
    try:
        await study_service.log_study_hours(body.user_id, body.date, body.hours_studied)
        return LogStudyResponse(
            user_id=body.user_id,
            date=body.date,
            hours_studied=body.hours_studied,
            message=(
                f"Logged {body.hours_studied:.2f} study hours for {body.date}. "
                "Priority scores will update on the next /generate-plan call."
            ),
        )
    except Exception as exc:
        logger.exception("Unhandled error in /log-study: %s", exc)
        raise HTTPException(status_code=500, detail="Failed to save study log.") from exc


# ─────────────────────────────────────────────────────────────────────────────
# Student profile endpoints
# ─────────────────────────────────────────────────────────────────────────────

@app.get(
    "/profile/{user_id}",
    summary="Get student profile",
    tags=["Student Profile"],
    response_model=Any,
)
async def get_profile(user_id: str) -> Optional[StudentProfile]:
    """
    Fetch the student profile from Firestore.
    Returns None if no profile exists (prevents 404 console noise).
    """
    try:
        raw = await firebase_service.get_student_profile(user_id)
        if not raw:
            return None
        
        # Ensure we have a valid dictionary to work with
        profile_dict = dict(raw)
        
        # Force the user_id from the URL to be the one in the model
        # Remove any existing user_id key to avoid potential conflicts in some Pydantic versions
        profile_dict.pop("user_id", None)
        profile_dict["user_id"] = user_id
        
        try:
            # Return as the model (populate_by_name handles aliases like target_companies -> targetCompanies)
            return StudentProfile(**profile_dict)
        except Exception as p_err:
            logger.warning("Pydantic validation failed for user_id=%s: %s. Falling back to dictionary.", user_id, p_err)
            # Returning as a dict will skip response_model validation if it's too strict
            return profile_dict
            
    except Exception as exc:
        logger.exception("Critical error in get_profile for %s", user_id)
        raise HTTPException(
            status_code=500,
            detail=f"Internal Server Error: {str(exc)}"
        ) from exc


@app.post(
    "/profile/{user_id}",
    summary="Create or update student profile",
    tags=["Student Profile"],
    response_model=StudentProfile,
    status_code=status.HTTP_200_OK,
)
async def upsert_profile(user_id: str, body: UpdateProfileRequest) -> StudentProfile:
    """
    Save or update the student profile in Firestore.

    `targetCompanies` — companies you're targeting. If an email mentions one,
    the event gets a +2 priority bonus.

    `priorityBias` — `high_package` | `learning` | `stability`
    """
    data = body.model_dump()
    data["user_id"] = user_id
    await firebase_service.save_student_profile(user_id, data)
    return StudentProfile(user_id=user_id, **body.model_dump())


# ─────────────────────────────────────────────────────────────────────────────
# Cached plan retrieval
# ─────────────────────────────────────────────────────────────────────────────

@app.get(
    "/plan/{user_id}/{date}",
    summary="Retrieve a cached daily plan",
    tags=["Placement Engine"],
)
async def get_cached_plan(user_id: str, date: str) -> dict:
    """
    Return a previously generated plan from Firestore without re-running
    the full pipeline. Useful for the frontend to reload today's plan.
    """
    plan = await firebase_service.get_daily_plan(user_id, date)
    return {"user_id": user_id, "date": date, "plan": plan}


# ─────────────────────────────────────────────────────────────────────────────
# Module 4 — Resume upload
# ─────────────────────────────────────────────────────────────────────────────

@app.post(
    "/upload-resume",
    summary="Upload resume (PDF or text) and extract structured profile",
    tags=["Resume & Apply"],
    response_model=UploadResumeResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_resume(
    user_id: str = Form(
        ...,
        description="Firebase Auth user UID.",
        min_length=1,
        max_length=128,
    ),
    file: Optional[UploadFile] = File(
        default=None,
        description="PDF resume file (max 5 MB). Provide either this or 'text'.",
    ),
    text: Optional[str] = Form(
        default=None,
        description="Raw resume text. Used if no PDF file is provided.",
    ),
) -> UploadResumeResponse:
    """
    Accepts a PDF **or** raw text resume for a user.

    Pipeline:
    1. Extract text (PyMuPDF → pdfplumber, or use the raw `text` field)
    2. Sanitise + truncate before sending to Groq
    3. Groq parses resume → structured `ResumeProfile`
    4. Profile persisted to `users/{userId}/profile/resume` in Firestore
    5. Structured profile returned in the response

    **File limits**: max 5 MB, PDF only when uploading a file.
    """
    logger.info("POST /upload-resume  user_id=%s  file=%s  text_len=%s",
                user_id,
                file.filename if file else "(none)",
                len(text) if text else 0)

    # ── Validate at least one source provided ────────────────────────────────
    if file is None and not text:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide either a PDF file upload or a 'text' form field.",
        )

    raw_text: str = ""

    if file is not None:
        # ── Validate file type ───────────────────────────────────────────────
        content_type = (file.content_type or "").lower()
        filename_lower = (file.filename or "").lower()
        if "pdf" not in content_type and not filename_lower.endswith(".pdf"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="Only PDF files are accepted. Send 'text' field for plain text resumes.",
            )

        # ── Validate file size (5 MB) ────────────────────────────────────────
        MAX_BYTES = 5 * 1024 * 1024
        pdf_bytes = await file.read()
        if len(pdf_bytes) > MAX_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File exceeds maximum allowed size of 5 MB (got {len(pdf_bytes) / 1024:.1f} KB).",
            )

        try:
            raw_text = resume_service.extract_text_from_pdf(pdf_bytes)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=str(exc),
            ) from exc
    else:
        raw_text = text  # type: ignore[assignment]

    if not raw_text.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Could not extract any text from the provided input.",
        )

    # ── Sanitise ─────────────────────────────────────────────────────────────
    clean_text = resume_service.sanitize_resume_text(raw_text)

    # ── Parse with Groq ───────────────────────────────────────────────────────
    parsed = await resume_service.parse_resume_with_groq(clean_text)
    if not parsed:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Resume parsing via Groq failed. Check GROQ_API_KEY and retry.",
        )

    # ── Store in Firebase ─────────────────────────────────────────────────────
    await resume_service.save_resume_profile(user_id, parsed)

    try:
        profile_model = ResumeProfile(**parsed)
    except Exception as exc:
        logger.warning("ResumeProfile coercion warning: %s — returning raw dict.", exc)
        profile_model = ResumeProfile.model_validate(parsed)

    return UploadResumeResponse(
        user_id=user_id,
        profile=profile_model,
        message=(
            f"Resume parsed and saved for user '{user_id}'. "
            "Call GET /apply-links?user_id={user_id} to generate apply opportunities."
        ),
    )


# ─────────────────────────────────────────────────────────────────────────────
# Module 4 — Apply links
# ─────────────────────────────────────────────────────────────────────────────

@app.get(
    "/apply-links",
    summary="Generate dynamic apply links from stored resume profile",
    tags=["Resume & Apply"],
    response_model=ApplyLinksResponse,
    status_code=status.HTTP_200_OK,
)
async def get_apply_links(
    user_id: str = Query(
        ...,
        description="Firebase Auth user UID. Must have uploaded a resume first.",
        min_length=1,
        max_length=128,
    ),
    save: bool = Query(
        default=True,
        description="If true (default), persist generated links to Firestore.",
    ),
) -> ApplyLinksResponse:
    """
    Reads the candidate's stored resume profile and generates apply links.

    Sources:
    - **Groq AI** — 4-6 personalised direct application URLs
    - **Internshala** — skill-matched internship category pages
    - **LinkedIn** — role-based job search URLs (Mumbai, Internship filter)
    - **Unstop** — competitions + internships listing

    Each link is also saved to `users/{userId}/applyLinks/{linkId}` in Firestore
    with `status="not_applied"` — ready for a tracker UI.
    """
    logger.info("GET /apply-links  user_id=%s  save=%s", user_id, save)

    # ── Fetch stored profile ──────────────────────────────────────────────────
    profile = await resume_service.get_resume_profile(user_id)
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                f"No resume profile found for user_id='{user_id}'. "
                "Upload a resume first via POST /upload-resume."
            ),
        )

    # ── Generate links ────────────────────────────────────────────────────────
    try:
        raw_links = await apply_service.generate_apply_links(profile)
    except Exception as exc:
        logger.exception("generate_apply_links failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate apply links. Check server logs.",
        ) from exc

    # ── Optionally persist ────────────────────────────────────────────────────
    if save:
        try:
            await apply_service.save_apply_links(user_id, raw_links)
        except Exception as exc:
            logger.warning("save_apply_links failed (non-fatal): %s", exc)

    link_models = [ApplyLink(**lnk) for lnk in raw_links]
    return ApplyLinksResponse(
        user_id=user_id,
        links=link_models,
        total=len(link_models),
    )


# ─────────────────────────────────────────────────────────────────────────────
# Module 2 — Voice Mock Interview System (Aarit)
# ─────────────────────────────────────────────────────────────────────────────

# ── Pydantic models ──────────────────────────────────────────────────────────

class ScrapeRequest(BaseModel):
    company: str
    role: str

class ScrapeResponse(BaseModel):
    questions: list[str]
    source: str
    count: int


class ChatMessage(BaseModel):
    role: str
    content: str

class StartRequest(BaseModel):
    company: str
    role: str
    questions: list[str]
    jd_text: str = ""
    candidate_name: str = ""

class StartResponse(BaseModel):
    reply: str
    next_question: str
    speech: str
    question_number: int
    total_questions: int

class ChatRequest(BaseModel):
    history: list[ChatMessage]
    user_message: str
    company: str
    role: str
    questions: list[str]
    asked_questions: list[str] = []   # questions already posed (incl. the current one)
    current_question: str = ""        # the question the candidate is responding to
    jd_text: str = ""
    code_snapshot: str = ""           # editor contents during the coding challenge
    code_language: str = ""

class FeedbackDetail(BaseModel):
    good: str = ""
    missing: str = ""
    improve: str = ""

class ChatResponse(BaseModel):
    reply: str
    feedback: Optional[FeedbackDetail] = None
    next_question: str
    intent: str = "answer"            # answer | clarification | repeat | skip | off_topic
    advanced: bool = True             # did the question bank move forward?
    is_complete: bool = False         # no questions left → client should request /summary
    score: Optional[int] = None       # 0-10 live score (answers only)
    speech: str = ""                  # de-duplicated text for TTS
    question_number: int = 0
    total_questions: int = 0


class ImprovementArea(BaseModel):
    area: str
    advice: str

class QuestionReview(BaseModel):
    model_config = {"protected_namespaces": ()}
    question: str
    score: int
    what_was_good: str
    what_was_missing: str
    model_answer_hint: str

class InterviewTurn(BaseModel):
    question: str
    answer: str
    intent: str = "answer"
    score: Optional[int] = None

class SummaryRequest(BaseModel):
    user_id: str = "anonymous"
    history: list[ChatMessage]
    company: str
    role: str
    questions_asked: list[str]
    turns: list[InterviewTurn] = []   # structured Q&A turns (preferred over raw history)
    jd_text: str = ""

class SummaryResponse(BaseModel):
    overall_score: int
    overall_verdict: str
    competency_scores: dict[str, int] = {}
    strengths: list[str]
    weaknesses: list[str]
    improvement_areas: list[ImprovementArea]
    question_reviews: list[QuestionReview]
    final_recommendation: str


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.post(
    "/interview/scrape-questions",
    response_model=ScrapeResponse,
    summary="Scrape & generate interview questions for a company/role",
    tags=["Voice Interview"],
    status_code=status.HTTP_200_OK,
)
async def interview_scrape_endpoint(req: ScrapeRequest):
    """
    Scrapes DuckDuckGo / Bing / Google for real interview questions for the
    given company and role, then refines + supplements them via Groq.

    Call this first to get the question bank before starting `/interview/chat`.
    """
    if not req.company.strip():
        raise HTTPException(status_code=400, detail="company cannot be empty")
    if not req.role.strip():
        raise HTTPException(status_code=400, detail="role cannot be empty")
    result = await scrape_questions(req.company.strip(), req.role.strip())
    return ScrapeResponse(**result)


@app.post(
    "/interview/start",
    response_model=StartResponse,
    summary="Open the interview: Alex's greeting + the first question",
    tags=["Voice Interview"],
    status_code=status.HTTP_200_OK,
)
async def interview_start_endpoint(req: StartRequest):
    """
    Turn 0. Returns Alex's greeting (`reply`), the first question
    (`next_question`) and a de-duplicated `speech` string for TTS.
    Falls back to a templated greeting if the LLM is unavailable.
    """
    if not [q for q in req.questions if q.strip()]:
        raise HTTPException(
            status_code=400,
            detail="questions array cannot be empty — call /interview/scrape-questions first",
        )
    result = await interview_start(
        company=req.company,
        role=req.role,
        questions=req.questions,
        jd_text=req.jd_text,
        candidate_name=req.candidate_name,
    )
    return StartResponse(**result)


@app.post(
    "/interview/chat",
    response_model=ChatResponse,
    summary="Send a candidate answer and receive AI interviewer feedback + next question",
    tags=["Voice Interview"],
    status_code=status.HTTP_200_OK,
)
async def interview_chat_endpoint(req: ChatRequest):
    """
    Powers the real-time mock interview loop.

    - `history` — full conversation so far (excluding the system prompt)
    - `user_message` — candidate's latest answer
    - `asked_questions` — questions already covered (prevents repeats)

    Returns `reply` (Alex's response), `feedback` (structured critique),
    and `next_question` (empty string when all questions are exhausted).
    """
    if not req.user_message.strip():
        raise HTTPException(status_code=400, detail="user_message cannot be empty")
    if not req.questions:
        raise HTTPException(
            status_code=400,
            detail="questions array cannot be empty — call /interview/scrape-questions first",
        )

    history_dicts = [msg.model_dump() for msg in req.history]

    try:
        result = await interview_chat(
            history=history_dicts,
            user_message=req.user_message.strip(),
            company=req.company,
            role=req.role,
            questions=req.questions,
            asked_questions=req.asked_questions,
            current_question=req.current_question,
            jd_text=req.jd_text,
            code_snapshot=req.code_snapshot,
            code_language=req.code_language,
        )
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))

    return ChatResponse(**result)


@app.post(
    "/interview/summary",
    response_model=SummaryResponse,
    summary="Generate a detailed post-interview analysis",
    tags=["Voice Interview"],
    status_code=status.HTTP_200_OK,
)
async def interview_summary_endpoint(req: SummaryRequest):
    """
    Generate a detailed post-interview analysis from the full conversation
    history. Call this when the interview ends.

    Returns overall score, strengths, weaknesses, etc.
    Persists the score to the user's performance history for Mission Control.
    """
    if len([m for m in req.history if m.role != "system"]) < 2:
        raise HTTPException(
            status_code=400,
            detail="Not enough interview data to generate a summary.",
        )

    history_dicts = [msg.model_dump() for msg in req.history]

    try:
        # generate_summary is now async
        result = await generate_summary(
            history=history_dicts,
            company=req.company,
            role=req.role,
            questions_asked=req.questions_asked,
            turns=[t.model_dump() for t in req.turns],
            jd_text=req.jd_text,
        )
        
        # Persist the score for Mission Control Burn-up Analytics
        from utils.date_utils import today_utc
        try:
            await firebase_service.log_performance_score(
                req.user_id, today_utc().isoformat(), result["overall_score"]
            )
        except Exception as e:
            logger.warning("Failed to log interview score to performance history: %s", e)

    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))

    return SummaryResponse(**result)


# ── Voice biometrics (anti-impersonation) + live open-source voice ─────────────
# Free & local: SpeechBrain ECAPA-TDNN · faster-whisper · Kokoro-82M · Silero VAD.

def _voice_modules():
    try:
        from services import voice_biometrics_service, voice_models
        return voice_biometrics_service, voice_models
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"Voice stack not installed: {e}")


@app.get("/interview/voice/status", summary="Which open-source voice features are available", tags=["Voice Interview"])
async def interview_voice_status():
    try:
        from services import voice_models
        return voice_models.status()
    except Exception as e:  # noqa: BLE001
        return {"biometrics_available": False, "live_available": False, "loaded": [], "errors": {"import": str(e)}}


@app.post("/interview/voice/enroll", summary="Enroll the candidate's voiceprint (calibration sentence)", tags=["Voice Interview"])
async def interview_voice_enroll(session_id: str = Form(...), audio: UploadFile = File(...)):
    vb, _ = _voice_modules()
    data = await audio.read()
    if not data:
        raise HTTPException(status_code=400, detail="audio is empty")
    try:
        pcm = await asyncio.to_thread(vb.decode_audio, data)
        return await asyncio.to_thread(vb.enroll, session_id, pcm)
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"Could not process enrollment audio: {e}")


@app.post("/interview/voice/verify", summary="Verify that an answer was spoken by the enrolled candidate", tags=["Voice Interview"])
async def interview_voice_verify(
    session_id: str = Form(...),
    audio: UploadFile = File(...),
    turn: Optional[int] = Form(None),
    label: str = Form(""),
):
    vb, _ = _voice_modules()
    data = await audio.read()
    if not data:
        raise HTTPException(status_code=400, detail="audio is empty")
    try:
        pcm = await asyncio.to_thread(vb.decode_audio, data)
        return await asyncio.to_thread(vb.verify, session_id, pcm, turn, label)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"Could not process answer audio: {e}")


@app.get("/interview/voice/report/{session_id}", summary="Voice integrity report for a session", tags=["Voice Interview"])
async def interview_voice_report(session_id: str):
    vb, _ = _voice_modules()
    return vb.report(session_id)


# ── Face verification (anti-impersonation, runs alongside the voice check) ──────

MAX_FACE_FRAME_BYTES = 3 * 1024 * 1024


def _face_module():
    try:
        from services import face_biometrics_service
        return face_biometrics_service
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"Face verification not installed: {e}")


@app.get("/interview/face/status", summary="Is face verification available", tags=["Face Verification"])
async def interview_face_status():
    try:
        from services import face_biometrics_service
        return await asyncio.to_thread(face_biometrics_service.status)
    except Exception as e:  # noqa: BLE001
        return {"available": False, "error": str(e), "models": []}


@app.post("/interview/face/enroll", summary="Enroll the candidate's face from frames captured during voice calibration", tags=["Face Verification"])
async def interview_face_enroll(session_id: str = Form(...), frames: list[UploadFile] = File(...)):
    fb = _face_module()
    if not frames or len(frames) > 30:
        raise HTTPException(status_code=400, detail="send 1-30 frames")
    try:
        images = []
        for f in frames:
            data = await f.read()
            if not data or len(data) > MAX_FACE_FRAME_BYTES:
                continue
            images.append(await asyncio.to_thread(fb.decode_image, data))
        if not images:
            raise HTTPException(status_code=400, detail="no readable frames")
        return await asyncio.to_thread(fb.enroll, session_id, images)
    except HTTPException:
        raise
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"Could not process enrollment frames: {e}")


@app.post("/interview/face/verify", summary="Compare a live webcam frame with the enrolled face", tags=["Face Verification"])
async def interview_face_verify(session_id: str = Form(...), frame: UploadFile = File(...), label: str = Form("")):
    fb = _face_module()
    data = await frame.read()
    if not data or len(data) > MAX_FACE_FRAME_BYTES:
        raise HTTPException(status_code=400, detail="frame is empty or too large")
    try:
        img = await asyncio.to_thread(fb.decode_image, data)
        return await asyncio.to_thread(fb.verify, session_id, img, label[:80])
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"Could not process frame: {e}")


@app.get("/interview/face/report/{session_id}", summary="Face integrity report for a session", tags=["Face Verification"])
async def interview_face_report(session_id: str):
    return _face_module().report(session_id)


# ── Supabase relational store (db/schema.sql, services/db_service.py) ────────────

_bg_tasks: set = set()


def _in_background(coro) -> None:
    """Fire-and-forget DB write that never delays or breaks the request that triggered it."""
    task = asyncio.create_task(coro)
    _bg_tasks.add(task)
    task.add_done_callback(_bg_tasks.discard)


class RoadmapTaskToggle(BaseModel):
    day_index: int
    task_index: int
    completed: bool


@app.get("/api/db/status", summary="Supabase connection + schema status", tags=["Database"])
async def db_status():
    from services import db_service
    return await db_service.status()


@app.patch("/api/roadmaps/{roadmap_id}/tasks", summary="Tick / untick a prep-plan task (milestone + roadmap progress update)", tags=["Database"])
async def roadmap_task_toggle(roadmap_id: str, body: RoadmapTaskToggle):
    from services import db_service
    res = await db_service.set_task_completed(roadmap_id, body.day_index, body.task_index, body.completed)
    if res is None:
        raise HTTPException(status_code=404, detail="Roadmap milestone not found (or database unavailable).")
    return res


@app.get("/api/dashboard/unified", summary="Interviews, roadmaps and outreach follow-ups in one timeline", tags=["Database"])
async def unified_dashboard(user_id: Optional[str] = None):
    from services import db_service
    return await db_service.unified_dashboard(user_id)


# ── Final multi-round report (Rounds 2-5 → one fit score) ──────────────────────

@app.get("/api/history", summary="Past roadmaps, interviews, cold emails and applications (newest first)", tags=["Database"])
async def get_history(user_id: Optional[str] = None, limit: int = 100):
    from services import db_service
    return await db_service.history(user_id, limit)


@app.get("/api/history/{section}", summary="Saved items of one section's history (interviews | roadmaps | outreach)", tags=["Database"])
async def list_section_history(section: str):
    from services import db_service
    if not db_service.valid_history_ref(section):
        raise HTTPException(status_code=404, detail="Unknown history section.")
    items = await db_service.list_history_items(section)
    if items is None:
        raise HTTPException(status_code=503, detail="Supabase unavailable — history is kept in this browser only.")
    return {"section": section, "items": items}


@app.put("/api/history/{section}/{item_id}", summary="Save / update one history item", tags=["Database"])
async def put_section_history(section: str, item_id: str, item: dict = Body(...)):
    from services import db_service
    if not db_service.valid_history_ref(section, item_id):
        raise HTTPException(status_code=400, detail="Invalid history section or item id.")
    if not await db_service.put_history_item(section, item_id, item):
        raise HTTPException(status_code=503, detail="Could not save to Supabase.")
    return {"saved": True}


@app.delete("/api/history/{section}/{item_id}", summary="Delete one history item", tags=["Database"])
async def delete_section_history(section: str, item_id: str):
    from services import db_service
    if not db_service.valid_history_ref(section, item_id):
        raise HTTPException(status_code=400, detail="Invalid history section or item id.")
    if not await db_service.delete_history_item(section, item_id):
        raise HTTPException(status_code=503, detail="Could not delete from Supabase.")
    return {"deleted": True}


@app.post("/interview/final-report", summary="Score every round and compute the overall fit", tags=["Voice Interview"])
async def interview_final_report(payload: dict[str, Any]):
    from services.final_report_service import build_final_report
    from services import db_service
    try:
        report = await build_final_report(payload)
        _in_background(db_service.save_interview_report(payload, report, payload.get("user_id")))
        return report
    except Exception as e:  # noqa: BLE001
        logger.exception("final report failed: %s", e)
        raise HTTPException(status_code=500, detail=f"Could not build the final report: {e}")


# ── Answer transcription: faster-whisper (local), tuned for long technical answers ──

@app.post("/interview/transcribe", summary="Transcribe a spoken interview answer (Whisper)", tags=["Voice Interview"])
async def interview_transcribe(audio: UploadFile = File(...), context: str = Form("")):
    from services import transcription_service
    from services import voice_biometrics_service as vb
    data = await audio.read()
    if not data:
        raise HTTPException(status_code=400, detail="audio is empty")
    if len(data) > 40 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="audio too long (max ~10 minutes)")
    try:
        pcm = await asyncio.to_thread(vb.decode_audio, data)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"Could not decode audio: {e}")
    try:
        return await asyncio.to_thread(transcription_service.transcribe, pcm, context[:2000])
    except FileNotFoundError as e:
        raise HTTPException(status_code=503, detail=f"Whisper model missing: {e}")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Transcription failed: {e}")


# ── Alex's voice: Kokoro-82M neural TTS (the single voice used by the mock interview UI) ──

class TtsRequest(BaseModel):
    text: str
    voice: Optional[str] = None
    speed: float = 1.0


_tts_lock = asyncio.Lock()


@app.post("/interview/tts", summary="Synthesize Alex's speech with Kokoro (returns WAV)", tags=["Voice Interview"])
async def interview_tts(req: TtsRequest):
    import io as _io
    import numpy as _np
    import soundfile as _sf
    from fastapi.responses import Response
    from services import voice_models

    text = " ".join(req.text.split())[:1200]
    if not text:
        raise HTTPException(status_code=400, detail="text is empty")
    try:
        kokoro = voice_models.get_kokoro()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"Kokoro TTS unavailable: {e}")
    voice = req.voice or voice_models.DEFAULT_TTS_VOICE
    try:
        async with _tts_lock:  # one ONNX session — serialise synthesis
            audio, sr = await asyncio.to_thread(kokoro.create, text, voice=voice,
                                                speed=max(0.7, min(1.3, req.speed)), lang="en-us")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"TTS failed: {e}")
    buf = _io.BytesIO()
    _sf.write(buf, _np.clip(audio, -1.0, 1.0), sr, format="WAV", subtype="PCM_16")
    return Response(content=buf.getvalue(), media_type="audio/wav", headers={"Cache-Control": "max-age=3600"})


@app.websocket("/interview/live")
async def interview_live(ws: WebSocket):
    """Full-duplex live interview: mic PCM in → VAD → Whisper → Alex → Kokoro audio out."""
    await ws.accept()
    try:
        from services import voice_models
        from services.live_interview_service import LiveInterviewSession
    except Exception as e:  # noqa: BLE001
        await ws.send_json({"type": "error", "message": f"Live voice stack not installed: {e}"})
        await ws.close()
        return
    st = voice_models.status()
    if not st["live_available"]:
        await ws.send_json({"type": "error", "message": "Live voice models unavailable", **st})
        await ws.close()
        return
    await LiveInterviewSession(ws).run()


# ── DSA coding round: open-source sandbox (Piston) + AI grading ──────────────

class DsaRunRequest(BaseModel):
    problem_id: str = "lru-cache"
    language: str
    code: str

class DsaSubmitRequest(DsaRunRequest):
    integrity: dict[str, Any] = {}   # editor telemetry: paste/drop attempts, typed chars, …


@app.get("/dsa/status", summary="Code sandbox status (Piston or local fallback)", tags=["DSA Round"])
async def dsa_status():
    from services import code_sandbox_service
    return await code_sandbox_service.piston_status()


@app.get("/dsa/problems/{problem_id}", summary="Public problem view (samples only, no hidden tests)", tags=["DSA Round"])
async def dsa_problem(problem_id: str):
    from services import dsa_problems
    if dsa_problems.get_problem(problem_id) is None:
        raise HTTPException(status_code=404, detail="Unknown problem")
    return dsa_problems.public_view(problem_id)


# ── Real interview questions fetched from the web (Round 2 aptitude, Round 3 DSA) ──

class RoundQuestionsRequest(BaseModel):
    company: str
    role: str
    jd_text: str = ""
    refresh: bool = False


async def _round_questions(kind: str, req: RoundQuestionsRequest) -> dict:
    from services import question_fetch_service as qfs
    if not req.company.strip() or not req.role.strip():
        raise HTTPException(status_code=400, detail="company and role are required")
    try:
        data = await qfs.get_round_questions(kind, req.company.strip()[:80], req.role.strip()[:120], req.jd_text[:6000], req.refresh)
    except Exception as e:  # noqa: BLE001
        logger.exception("question fetch (%s) failed: %s", kind, e)
        raise HTTPException(status_code=502, detail=f"Could not fetch {kind} questions: {e}")
    if not data.get("count"):
        raise HTTPException(status_code=502, detail=f"No usable {kind} questions found online — try again or check network.")
    return data


@app.post("/questions/aptitude", summary="Round 2: real aptitude MCQs fetched from Google results + IndiaBix", tags=["Question Bank"])
async def questions_aptitude(req: RoundQuestionsRequest):
    return await _round_questions("aptitude", req)


@app.post("/questions/dsa", summary="Round 3: real LeetCode problems for the role, runnable in the sandbox", tags=["Question Bank"])
async def questions_dsa(req: RoundQuestionsRequest):
    return await _round_questions("dsa", req)


@app.post("/questions/cultural", summary="Round 5: real behavioral questions mapped to the company's official values", tags=["Question Bank"])
async def questions_cultural(req: RoundQuestionsRequest):
    return await _round_questions("cultural", req)


@app.get("/questions/status", summary="Which search backends are configured", tags=["Question Bank"])
async def questions_status():
    from services import question_fetch_service as qfs
    return {"search_backends": qfs.search_backends(),
            "google_configured": bool(qfs.GOOGLE_CSE_API_KEY and qfs.GOOGLE_CSE_ID) or bool(qfs.SERPAPI_KEY)}


@app.post("/dsa/run", summary="Compile & run the sample tests in the sandbox", tags=["DSA Round"])
async def dsa_run(req: DsaRunRequest):
    from services import code_sandbox_service
    if not req.code.strip():
        raise HTTPException(status_code=400, detail="Write some code first.")
    try:
        return await code_sandbox_service.run_tests(req.problem_id, req.language, req.code, include_hidden=False, include_perf=False)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))


@app.post("/dsa/submit", summary="Run all tests (incl. hidden + performance) and get an AI-graded score", tags=["DSA Round"])
async def dsa_submit(req: DsaSubmitRequest):
    from services import code_sandbox_service
    if not req.code.strip():
        raise HTTPException(status_code=400, detail="Write some code first.")
    try:
        return await code_sandbox_service.evaluate_submission(req.problem_id, req.language, req.code, req.integrity)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))


# ─────────────────────────────────────────────────────────────────────────────
# Module 7: Autonomous Mission Control
# ─────────────────────────────────────────────────────────────────────────────

@app.get(
    "/mission-control/status/{user_id}",
    summary="Get mission control dashboard summary",
    tags=["Mission Control"],
    response_model=Any,
)
async def get_mission_control_status(user_id: str):
    """
    Returns Kanban board, Performance history, and Urgency Action center data.
    """
    try:
        return await mission_control_service.get_mission_control_summary(user_id)
    except Exception as exc:
        logger.exception("Failed /mission-control/status: %s", exc)
        raise HTTPException(status_code=500, detail="Failed to fetch Mission Control data.")


@app.post(
    "/mission-control/sync/{user_id}",
    summary="Sync Gmail status changes and update Kanban board",
    tags=["Mission Control"],
)
async def sync_mission_control(request: Request, user_id: str):
    """
    Scans Gmail for application status updates and updates Firestore.
    """
    token = _extract_bearer_token(request)
    try:
        return await mission_control_service.sync_applications(user_id, token)
    except Exception as exc:
        logger.exception("Failed /mission-control/sync: %s", exc)
        raise HTTPException(status_code=500, detail="Sync failed.")

# ─────────────────────────────────────────────────────────────────────────────
# Module 7: The War Room
# ─────────────────────────────────────────────────────────────────────────────
class WarRoomGenerateRequest(BaseModel):
    company: str
    role: str

class WarRoomEvaluateRequest(BaseModel):
    company: str
    aptitude_score: int
    total_aptitude: int
    coding_problem: str
    code: str
    explanation: str

@app.post(
    "/api/war-room/generate",
    summary="Generate War Room Assessment",
    tags=["War Room"],
    status_code=status.HTTP_200_OK,
)
async def generate_war_room(req: WarRoomGenerateRequest):
    if not req.company or not req.role:
        raise HTTPException(status_code=400, detail="company and role are required")
    try:
        data = await war_room_service.generate_war_room_tasks(req.company, req.role)
        if not data:
            raise HTTPException(status_code=500, detail="Failed to generate tasks.")
        return data
    except Exception as exc:
        logger.exception("Failed /api/war-room/generate: %s", exc)
        raise HTTPException(status_code=500, detail="Generation failed.")

@app.post(
    "/api/war-room/evaluate",
    summary="Evaluate War Room Assessment",
    tags=["War Room"],
    status_code=status.HTTP_200_OK,
)
async def evaluate_war_room(req: WarRoomEvaluateRequest):
    try:
        data = await war_room_service.evaluate_war_room(req.model_dump())
        if not data:
            raise HTTPException(status_code=500, detail="Failed to evaluate.")
        return data
    except Exception as exc:
        logger.exception("Failed /api/war-room/evaluate: %s", exc)
        raise HTTPException(status_code=500, detail="Evaluation failed.")

# ── Pydantic models ───────────────────────────────────────────────────────────

class AutoApplyUploadResponse(BaseModel):
    sessionId: str
    fileName: str
    textLength: int
    preview: str
    message: str

class AutoApplyParseRequest(BaseModel):
    sessionId: str

class AutoApplyOpportunitiesRequest(BaseModel):
    sessionId: str


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.post(
    "/auto-apply/upload",
    response_model=AutoApplyUploadResponse,
    summary="Upload a resume file (PDF / DOCX / TXT) and start a session",
    tags=["Auto Apply Engine"],
    status_code=status.HTTP_200_OK,
)
async def auto_apply_upload(
    resume: UploadFile = File(..., description="Resume file — PDF, DOCX, or TXT (max 10 MB)"),
) -> AutoApplyUploadResponse:
    """
    Step 1 of the auto-apply flow.

    Extracts text from the uploaded resume and creates an in-memory session.
    Returns a `sessionId` to use in subsequent calls:
    - `POST /auto-apply/parse`  (AI profile extraction)
    - `POST /auto-apply/opportunities`  (role matching + links)

    Or skip straight to `POST /auto-apply/process-all` for a single-shot call.
    """
    MAX_BYTES = 10 * 1024 * 1024  # 10 MB — same as backend_4
    file_bytes = await resume.read()
    if len(file_bytes) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="File is too large. Maximum size is 10 MB.")
    if not file_bytes:
        raise HTTPException(status_code=400, detail="No file uploaded. Please upload a PDF or DOCX file.")

    try:
        text = auto_apply_service.extract_text(
            file_bytes,
            resume.content_type or "",
            resume.filename or "resume",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    session_id = auto_apply_service.create_session()
    auto_apply_service.set_session(session_id, {
        "fileName":     resume.filename,
        "fileSize":     len(file_bytes),
        "rawText":      text,
        "parsedProfile": None,
        "opportunities": None,
        "createdAt":    __import__("datetime").datetime.utcnow().isoformat(),
    })

    logger.info("[auto-apply/upload] session=%s file=%s len=%d", session_id[:8], resume.filename, len(text))
    return AutoApplyUploadResponse(
        sessionId=session_id,
        fileName=resume.filename or "",
        textLength=len(text),
        preview=text[:500] + ("..." if len(text) > 500 else ""),
        message="Resume uploaded and text extracted successfully.",
    )


@app.post(
    "/auto-apply/parse",
    summary="Parse uploaded resume into a structured profile via Groq AI",
    tags=["Auto Apply Engine"],
    status_code=status.HTTP_200_OK,
)
async def auto_apply_parse(body: AutoApplyParseRequest) -> dict:
    """
    Step 2 — Parse the extracted resume text with Groq AI (or regex fallback).

    Requires a valid `sessionId` from `POST /auto-apply/upload`.
    Returns a structured profile with skills, projects, experience, and education.
    """
    session = auto_apply_service.get_session(body.sessionId)
    if session is None:
        raise HTTPException(status_code=400, detail="Invalid session ID. Please upload your resume first.")
    if not session.get("rawText"):
        raise HTTPException(status_code=400, detail="No resume text found for this session.")

    logger.info("[auto-apply/parse] session=%s", body.sessionId[:8])
    parsed_profile = await auto_apply_service.parse_resume_with_ai(session["rawText"])

    session["parsedProfile"] = parsed_profile
    auto_apply_service.set_session(body.sessionId, session)

    return {"sessionId": body.sessionId, "profile": parsed_profile, "message": "Resume parsed successfully."}


@app.post(
    "/auto-apply/opportunities",
    summary="Match profile to roles and generate personalized apply opportunities",
    tags=["Auto Apply Engine"],
    status_code=status.HTTP_200_OK,
)
async def auto_apply_opportunities(body: AutoApplyOpportunitiesRequest) -> dict:
    """
    Step 3 — Match the parsed profile against role categories and generate
    curated application links with personalized 'why it fits' explanations.

    Requires session to have been parsed first via `POST /auto-apply/parse`.
    """
    session = auto_apply_service.get_session(body.sessionId)
    if session is None:
        raise HTTPException(status_code=400, detail="Invalid session ID. Please upload your resume first.")
    if not session.get("parsedProfile"):
        raise HTTPException(status_code=400, detail="Resume not parsed yet. Please parse your resume first.")

    profile = session["parsedProfile"]
    logger.info("[auto-apply/opportunities] session=%s", body.sessionId[:8])

    matched_roles = auto_apply_service.match_roles(profile)
    logger.info("   matched %d categories: %s", len(matched_roles),
                [(r["category"], r["score"]) for r in matched_roles])

    opportunities = auto_apply_service.generate_opportunities(matched_roles, profile)
    opportunities = await auto_apply_service.generate_fit_explanations(profile, opportunities)

    all_skills = (
        (profile.get("skills") or {}).get("technical", [])
        + (profile.get("skills") or {}).get("frameworks", [])
    )
    dynamic_links = auto_apply_service.generate_dynamic_search_urls(
        all_skills, matched_roles[0]["category"] if matched_roles else "Software Engineering"
    )

    session["opportunities"] = opportunities
    session["matchedRoles"]  = matched_roles
    session["dynamicLinks"]  = dynamic_links
    auto_apply_service.set_session(body.sessionId, session)

    return {
        "sessionId":          body.sessionId,
        "matchedRoles":       matched_roles,
        "opportunities":      opportunities,
        "dynamicLinks":       dynamic_links,
        "totalOpportunities": len(opportunities),
        "message":            f"Found {len(opportunities)} personalized opportunities.",
    }


@app.get(
    "/auto-apply/results/{session_id}",
    summary="Retrieve cached auto-apply results for a session",
    tags=["Auto Apply Engine"],
    status_code=status.HTTP_200_OK,
)
def auto_apply_results(session_id: str) -> dict:
    """
    Fetch the cached profile, matched roles, and opportunities for a session
    without re-running the pipeline.
    """
    session = auto_apply_service.get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found. It may have expired.")
    return {
        "sessionId":    session_id,
        "fileName":     session.get("fileName"),
        "profile":      session.get("parsedProfile"),
        "opportunities": session.get("opportunities"),
        "matchedRoles": session.get("matchedRoles"),
        "dynamicLinks": session.get("dynamicLinks"),
        "createdAt":    session.get("createdAt"),
    }


@app.post(
    "/auto-apply/process-all",
    summary="One-shot: upload + parse + generate opportunities in a single call",
    tags=["Auto Apply Engine"],
    status_code=status.HTTP_200_OK,
)
async def auto_apply_process_all(
    resume: UploadFile = File(..., description="Resume file — PDF, DOCX, or TXT (max 10 MB)"),
) -> dict:
    """
    Convenience endpoint that combines all three steps:
    1. Extract text from resume file
    2. Parse with Groq AI (or regex fallback)
    3. Match roles + generate personalized opportunities

    Returns the complete result in one response — ideal for the frontend's
    streamlined single-file-upload flow.
    """
    MAX_BYTES = 10 * 1024 * 1024
    file_bytes = await resume.read()
    if len(file_bytes) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="File is too large. Maximum size is 10 MB.")
    if not file_bytes:
        raise HTTPException(status_code=400, detail="No file uploaded.")

    session_id = auto_apply_service.create_session()
    logger.info("[auto-apply/process-all] session=%s file=%s", session_id[:8], resume.filename)

    # Step 1 — Extract text
    try:
        text = auto_apply_service.extract_text(
            file_bytes,
            resume.content_type or "",
            resume.filename or "resume",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    logger.info("   Step 1 done — %d chars extracted", len(text))

    # Step 2 — Parse with AI
    parsed_profile = await auto_apply_service.parse_resume_with_ai(text)
    logger.info("   Step 2 done — profile parsed")

    # Step 3 — Match roles
    matched_roles = auto_apply_service.match_roles(parsed_profile)
    logger.info("   Step 3 done — %d role categories matched", len(matched_roles))

    # Step 4 — Generate opportunities
    opportunities = auto_apply_service.generate_opportunities(matched_roles, parsed_profile)

    # Step 5 — Generate fit explanations
    opportunities = await auto_apply_service.generate_fit_explanations(parsed_profile, opportunities)
    logger.info("   Step 5 done — %d opportunities generated", len(opportunities))

    # Dynamic search links
    all_skills = (
        (parsed_profile.get("skills") or {}).get("technical", [])
        + (parsed_profile.get("skills") or {}).get("frameworks", [])
    )
    dynamic_links = auto_apply_service.generate_dynamic_search_urls(
        all_skills, matched_roles[0]["category"] if matched_roles else "Software Engineering"
    )

    auto_apply_service.set_session(session_id, {
        "fileName":     resume.filename,
        "rawText":      text,
        "parsedProfile": parsed_profile,
        "opportunities": opportunities,
        "matchedRoles":  matched_roles,
        "dynamicLinks":  dynamic_links,
        "createdAt":    __import__("datetime").datetime.utcnow().isoformat(),
    })

    return {
        "sessionId":          session_id,
        "fileName":           resume.filename,
        "textPreview":        text[:300],
        "profile":            parsed_profile,
        "matchedRoles":       matched_roles,
        "opportunities":      opportunities,
        "dynamicLinks":       dynamic_links,
        "totalOpportunities": len(opportunities),
    }


@app.post(
    "/auto-apply/gaps",
    summary="Analyze resume gaps and recommend actionable steps",
    tags=["Auto Apply Engine"],
    status_code=status.HTTP_200_OK,
)
async def get_auto_apply_gaps(body: AutoApplyParseRequest) -> dict:
    """Analyze the parsed profile for skill gaps and suggest courses."""
    try:
        return await auto_apply_service.analyze_resume_gaps(body.sessionId)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception("analyze_resume_gaps failed: %s", exc)
        raise HTTPException(status_code=500, detail="Failed to analyze resume gaps.")


@app.post(
    "/auto-apply/projects",
    summary="Suggest trending project ideas based on profile",
    tags=["Auto Apply Engine"],
    status_code=status.HTTP_200_OK,
)
async def get_auto_apply_projects(body: AutoApplyParseRequest) -> dict:
    """Ask Groq for 3-5 trending project ideas based on current skills and modern roles."""
    try:
        return await auto_apply_service.suggest_projects(body.sessionId)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception("suggest_projects failed: %s", exc)
        raise HTTPException(status_code=500, detail="Failed to suggest projects.")

class AutoApplyStartRequest(BaseModel):
    user_id: str
    session_id: str
    company: str
    role: str
    link: str

class ColdMailGenerateRequest(BaseModel):
    company: str
    role: str
    session_id: Optional[str] = None
    # Fallback when the in-memory session was lost (e.g. server restart)
    profile: Optional[dict] = None
    recipient_name: str = ""
    recipient_title: str = ""
    sender_name: str = ""
    links: Optional[dict] = None
    custom_note: str = ""
    length: str = "medium"

class ColdMailRefineRequest(BaseModel):
    subject: str
    body: str
    instruction: str
    session_id: Optional[str] = None

class ColdMailSendRequest(BaseModel):
    to_email: str
    subject: str
    body: str
    access_token: Optional[str] = None
    # Optional context so the sent mail is tracked properly (mail_tracks)
    company: Optional[str] = None
    role: Optional[str] = None
    recipient_name: Optional[str] = None
    tone: Optional[str] = None
    user_id: Optional[str] = None

@app.post("/auto-apply/start", tags=["Auto Apply Engine"])
async def api_auto_apply_start(req: AutoApplyStartRequest):
    session = auto_apply_service.get_session(req.session_id)
    profile = session.get("parsedProfile") if session else None
    
    res = await playwright_apply_service.start_auto_apply(
        user_id=req.user_id,
        session_id=req.session_id,
        company=req.company,
        role=req.role,
        link=req.link,
        profile=profile
    )
    from services import db_service
    _in_background(db_service.save_application(req.company, req.role, req.link, "applied", req.user_id))
    return res

@app.get("/auto-apply/logs/{user_id}", tags=["Auto Apply Engine"])
async def get_auto_apply_logs(user_id: str):
    return await firebase_service.get_applications(user_id)

def _cold_mail_profile(session_id: Optional[str], inline: Optional[dict] = None) -> Optional[dict]:
    session = auto_apply_service.get_session(session_id) if session_id else None
    if session and session.get("parsedProfile"):
        return session["parsedProfile"]
    return inline or None


@app.post("/cold-mail/generate", tags=["Cold Outreach"])
async def generate_cold_mail(req: ColdMailGenerateRequest):
    if not req.company.strip() or not req.role.strip():
        raise HTTPException(status_code=400, detail="Company and role are required.")
    profile = _cold_mail_profile(req.session_id, req.profile)
    if not profile:
        raise HTTPException(
            status_code=400,
            detail="Resume session expired or missing. Please upload your resume again.",
        )
    try:
        return await cold_mail_service.generate_cold_mails(
            req.company,
            req.role,
            profile,
            recipient_name=req.recipient_name,
            recipient_title=req.recipient_title,
            sender_name=req.sender_name,
            links=req.links,
            custom_note=req.custom_note,
            length=req.length,
        )
    except Exception:
        logger.exception("Failed to generate cold mails.")
        raise HTTPException(status_code=500, detail="Failed to generate cold mails.")


@app.post("/cold-mail/refine", tags=["Cold Outreach"])
async def refine_cold_mail(req: ColdMailRefineRequest):
    """Rewrite a draft: presets shorter | formal | casual | stronger_cta | follow_up, or free text."""
    try:
        return await cold_mail_service.refine_draft(
            req.subject, req.body, req.instruction, _cold_mail_profile(req.session_id)
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception("Failed to refine cold mail.")
        raise HTTPException(status_code=502, detail=str(exc) or "Failed to refine draft.")


@app.get("/cold-mail/status", tags=["Cold Outreach"])
async def cold_mail_status():
    """Tells the UI whether direct Gmail sending is available (master token.json present & valid)."""
    from services.gmail_service import _get_master_token
    return {
        "gmail_connected": bool(_get_master_token()),
        "llm_configured": bool(os.environ.get("GROQ_API_KEY", "").strip()),
    }

@app.post("/cold-mail/send", tags=["Cold Outreach"])
async def api_cold_mail_send(request: Request, body: ColdMailSendRequest):
    import re as _re
    from services.gmail_service import send_email, _get_master_token
    if not _re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", body.to_email.strip()):
        raise HTTPException(status_code=400, detail="Please enter a valid recipient email address.")
    if not body.subject.strip() or not body.body.strip():
        raise HTTPException(status_code=400, detail="Subject and body cannot be empty.")
    token = body.access_token or _extract_bearer_token(request)
    if not token and not _get_master_token():
        raise HTTPException(
            status_code=401,
            detail="Gmail is not connected. Use Sign in with Google in VantaOS to enable direct sending.",
        )

    success = await send_email(
        to_email=body.to_email,
        subject=body.subject,
        body=body.body,
        google_access_token=token
    )
    if not success:
        raise HTTPException(status_code=500, detail="Failed to send email. Check credentials/permissions.")
    from services import db_service
    _in_background(db_service.save_sent_mail(
        body.to_email.strip(), body.subject, body.body, company=body.company, role=body.role,
        recipient_name=body.recipient_name, tone=body.tone, handle=body.user_id,
    ))
    return {"status": "success"}


# ─────────────────────────────────────────────────────────────────────────────
# Module 3 — Company Intel + Smart Prep Engine  (ported from backend-3)
# ─────────────────────────────────────────────────────────────────────────────

# ── Pydantic models ───────────────────────────────────────────────────────────

class AnalyzeRequest(BaseModel):
    input_text: str
    # Optional resume personalisation (session from /auto-apply/* or inline profile)
    session_id: Optional[str] = None
    profile: Optional[dict] = None
    refresh: bool = False

class PrepPackRequest(BaseModel):
    company: str
    role: str = "Software Engineer"
    time_left: str = "2 weeks"
    session_id: Optional[str] = None
    profile: Optional[dict] = None
    refresh: bool = False

class PrepAnswerRequest(BaseModel):
    question: str
    category: str = "DSA"
    company: str
    role: str = "Software Engineer"
    session_id: Optional[str] = None
    profile: Optional[dict] = None

class GmailScanRequest(BaseModel):
    access_token: Optional[str] = None


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.post(
    "/api/analyze",
    summary="Detect email vs manual input, extract company/role, generate full prep pack",
    tags=["Company Intel & Prep"],
    status_code=status.HTTP_200_OK,
)
async def analyze(request: AnalyzeRequest) -> dict:
    """
    Dual-mode intelligent prep engine.

    - **Email mode** — paste a recruitment/interview email; the system detects
      it automatically, extracts all companies mentioned, and generates a
      full prep pack for each.
    - **Manual mode** — paste plain text like "Google SWE 2 weeks"; the system
      extracts company, role, and timeline and generates a targeted prep pack.

    Returns:
      - `top_questions` — 10 interview questions (DSA / System Design / Behavioral)
      - `leetcode_problems` — 8 recommended LeetCode problems
      - `dos` / `donts` — company-specific DOs and DON'Ts
      - `prep_strategy` — time-adapted preparation strategy
    """
    input_text = request.input_text.strip()
    if not input_text:
        raise HTTPException(status_code=400, detail="Input text cannot be empty.")

    mode = prep_service.detect_mode(input_text)
    logger.info("[prep/analyze] mode=%s len=%d", mode, len(input_text))

    info = await prep_service.extract_info(input_text, mode)
    logger.info("[prep/analyze] extracted: %s", str(info)[:200])

    profile = _cold_mail_profile(request.session_id, request.profile)
    if mode == "email":
        return await prep_service.handle_email_mode(info, profile)
    else:
        return await prep_service.handle_manual_mode(info, profile, refresh=request.refresh)


@app.post("/api/prep/pack", tags=["Company Intel & Prep"])
async def prep_pack(req: PrepPackRequest) -> dict:
    """Structured input (no extraction call) → full prep pack. Fastest path for the dashboard form."""
    if not req.company.strip():
        raise HTTPException(status_code=400, detail="Company is required.")
    profile = _cold_mail_profile(req.session_id, req.profile)
    pack = await prep_service.handle_manual_mode(
        {"company": req.company, "role": req.role, "time_left": req.time_left}, profile, refresh=req.refresh
    )
    # Persist as a roadmap (+ one milestone per plan entry) so completion is tracked in Supabase.
    from services import db_service
    try:
        strategy = pack.get("prep_strategy") or {}
        pack["roadmap_id"] = await db_service.save_roadmap(
            pack.get("company") or req.company, pack.get("role") or req.role,
            prep_service.parse_days(req.time_left), strategy,
        )
    except Exception as e:  # noqa: BLE001
        logger.warning("roadmap persistence skipped: %s", e)
    return pack


@app.post("/api/prep/answer", tags=["Company Intel & Prep"])
async def prep_answer(req: PrepAnswerRequest) -> dict:
    """On-demand model answer / approach for one question in a prep pack."""
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question is required.")
    profile = _cold_mail_profile(req.session_id, req.profile)
    return await prep_service.generate_answer(req.question, req.category, req.company, req.role, profile)


@app.get("/api/prep/status", tags=["Company Intel & Prep"])
async def prep_status() -> dict:
    return {
        "gmail_connected": prep_service.gmail_connected(),
        "llm_configured": bool(os.environ.get("GROQ_API_KEY", "").strip()),
    }


@app.post(
    "/api/gmail-scan",
    summary="Scan Gmail for interview emails and generate prep packs for each company",
    tags=["Company Intel & Prep"],
    status_code=status.HTTP_200_OK,
)
async def gmail_scan_endpoint(request: Request, body: Optional[GmailScanRequest] = None) -> dict:
    """
    Scans the authenticated user's Gmail for placement/interview emails
    (last 60 days), extracts all unique companies via Groq, and generates
    a complete prep pack for each.

    Unifies Auth: Pulls Google OAuth token from 'Authorization: Bearer' header
    (Firebase-native) or from the JSON body 'access_token' field.
    """
    token = (body.access_token if body else None) or _extract_bearer_token(request)
    
    logger.info("[prep/gmail-scan] starting scan for authorized user")
    return await prep_service.gmail_scan(token)


# ─────────────────────────────────────────────────────────────────────────────
# Global exception handler
# ─────────────────────────────────────────────────────────────────────────────

@app.exception_handler(Exception)
async def global_exception_handler(request: Any, exc: Exception) -> JSONResponse:
    if isinstance(exc, HTTPException):
        from fastapi.responses import JSONResponse
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
        
    logger.exception("Unhandled exception on %s: %s", request.url, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred."},
    )
