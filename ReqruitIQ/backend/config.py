import os
from dotenv import load_dotenv

load_dotenv(override=True)   # override=True: re-reads .env even if vars already exist in os.environ

# ── Groq ─────────────────────────────────────────────────────────────────────
GROQ_API_KEY: str           = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL: str             = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
GROQ_CLASSIFY_MODEL: str    = os.getenv("GROQ_CLASSIFY_MODEL", "openai/gpt-oss-20b")
# Extra models tried when the ones above are rate-limited (each has its own daily token quota).
GROQ_FALLBACK_MODELS: list[str] = [m.strip() for m in os.getenv("GROQ_FALLBACK_MODELS", "qwen/qwen3.8-27b").split(",") if m.strip()]

# ── Gmail REST API ────────────────────────────────────────────────────────────
# The Google OAuth access token comes from the frontend (Firebase Auth popup).
# No credentials.json or token.json needed on the backend.
GMAIL_MAX_RESULTS: int = int(os.getenv("GMAIL_MAX_RESULTS", "20"))

# ── Firebase ──────────────────────────────────────────────────────────────────
# Path to the service-account credentials JSON downloaded from Firebase console.
# If not present, persistence falls back to Supabase, then to an in-memory store.
FIREBASE_CREDENTIALS_FILE: str = os.getenv("FIREBASE_CREDENTIALS_FILE", "firebase_credentials.json")
FIREBASE_PROJECT_ID: str       = os.getenv("FIREBASE_PROJECT_ID", "")

# ── Supabase ──────────────────────────────────────────────────────────────────
# Postgres-backed persistence, used when Firestore credentials aren't present.
SUPABASE_URL: str            = os.getenv("SUPABASE_URL", "")
SUPABASE_SECRET_KEY: str     = os.getenv("SUPABASE_SECRET_KEY", "")
SUPABASE_PUBLISHABLE_KEY: str = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")

# ── Anthropic (Claude) ──────────────────────────────────────────────────────────
ANTHROPIC_API_KEY: str = os.getenv("ANTHROPIC_API_KEY", "")
CLAUDE_MODEL: str       = os.getenv("CLAUDE_MODEL", "claude-3-5-sonnet-20241022")

# ── App settings ──────────────────────────────────────────────────────────────
APP_ENV: str   = os.getenv("APP_ENV", "development")
LOG_LEVEL: str = os.getenv("LOG_LEVEL", "INFO")

# ── Priority Engine ───────────────────────────────────────────────────────────
EVENT_WEIGHTS: dict[str, int] = {
    "placement_drive":     10,
    "aptitude_test":        8,
    "college_exam":         6,
    "internship_deadline":  5,
    "college_quiz":         3,
    "assignment":           2,
}

# Company-tier bonus — applied ONLY for placement_drive events
TIER_BONUS: dict[str, float] = {
    "Tier1":   3.0,
    "Tier2":   2.0,
    "Tier3":   1.0,
    "Unknown": 0.0,
}

# Bonus when company name matches the student's targetCompanies list
STUDENT_TARGET_MATCH_BONUS: float = 2.0
