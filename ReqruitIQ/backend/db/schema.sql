-- ============================================================================
-- VantaOS / RecruitIQ — Supabase schema (generated from docs/database.md §2)
-- Apply:  python scripts/setup_supabase.py           (needs SUPABASE_DB_URL in .env)
--    or:  paste this whole file into Supabase → SQL Editor → Run
-- Safe to re-run (IF NOT EXISTS / OR REPLACE everywhere).
--
-- Changes vs. the guide:
--   • roadmaps.days_remaining moved to the roadmaps_overview view — Postgres rejects a STORED
--     generated column that uses CURRENT_DATE ("generation expression is not immutable").
--   • hire_verdict_type also has 'Borderline' and 'Hold' (what the final multi-round report emits).
--   • kv_store (existing generic persistence) included so one script sets up everything.
--   • Row Level Security on every table with no public policies: only the backend's
--     service-role / secret key can read or write; the publishable key gets nothing.
-- ============================================================================
-- ============================================================================
-- RecruitIQ & VantaOS Complete Relational Schema
-- Supports: Users, Interviews, Cold Outreach Mails, Roadmaps with Completion Status
-- ============================================================================

-- 0. Enable UUID generation extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ENUMS
-- ----------------------------------------------------------------------------
DO $$ BEGIN
    CREATE TYPE interview_status AS ENUM ('scheduled', 'in_progress', 'completed', 'cancelled');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE hire_verdict_type AS ENUM ('Strong Hire', 'Hire', 'Leaning Hire', 'Borderline', 'No Hire', 'Hold');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE mail_status AS ENUM (
        'drafted',
        'copied',
        'sent',
        'opened',
        'replied',
        'interview_scheduled',
        'no_reply',
        'bounced'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE roadmap_status AS ENUM (
        'not_started',
        'in_progress',
        'completed',
        'paused',
        'archived'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE application_status AS ENUM (
        'wishlist',
        'applied',
        'assessment',
        'interviewing',
        'offered',
        'rejected'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- ----------------------------------------------------------------------------
-- 2. USERS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    avatar_url TEXT,
    resume_url TEXT,
    resume_raw_text TEXT,
    
    -- Extracted Structured Profile from Resume
    -- { "skills": [...], "projects": [...], "experience": [...], "cgpa": 8.7, "target_companies": [...] }
    parsed_profile JSONB DEFAULT '{}'::jsonb,
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. JOB APPLICATIONS (Connects Outreach & Interviews)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    job_url TEXT,
    status application_status NOT NULL DEFAULT 'wishlist',
    applied_at TIMESTAMPTZ,
    last_updated TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_applications_user ON applications(user_id, status);

-- ----------------------------------------------------------------------------
-- 4. INTERVIEWS & MULTI-ROUND SCORES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS interviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id UUID REFERENCES applications(id) ON DELETE SET NULL,
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    target_level TEXT DEFAULT 'L4 / SDE-II',
    jd_text TEXT,
    
    scheduled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    duration_minutes INT DEFAULT 45,
    status interview_status NOT NULL DEFAULT 'scheduled',
    
    -- Proctoring & Focus Metrics (ReqruitIQ Guard)
    tab_switch_count INT DEFAULT 0,
    face_verified BOOLEAN DEFAULT true,
    voice_verified BOOLEAN DEFAULT true,

    -- Summary Score & Final Verdict
    final_fit_score NUMERIC(5, 2), -- 0.00% to 100.00%
    hire_verdict hire_verdict_type,
    executive_summary TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_interviews_user_status ON interviews(user_id, status);
CREATE INDEX IF NOT EXISTS idx_interviews_scheduled ON interviews(user_id, scheduled_at);

CREATE TABLE IF NOT EXISTS interview_scores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_id UUID UNIQUE NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
    
    -- Round Breakdown (0.00 to 100.00)
    aptitude_score NUMERIC(5, 2) DEFAULT 0.00,
    dsa_score NUMERIC(5, 2) DEFAULT 0.00,
    tech_score NUMERIC(5, 2) DEFAULT 0.00,
    cultural_score NUMERIC(5, 2) DEFAULT 0.00,
    
    -- Detailed telemetry (questions asked, candidate transcript, STAR analysis)
    round_details JSONB DEFAULT '{}'::jsonb,
    strengths TEXT[] DEFAULT ARRAY[]::TEXT[],
    critical_gaps TEXT[] DEFAULT ARRAY[]::TEXT[],
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. MAIL TRACKS (COLD OUTREACH)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mail_tracks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id UUID REFERENCES applications(id) ON DELETE SET NULL,
    
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    recipient_name TEXT,
    recipient_email TEXT NOT NULL,
    
    subject TEXT NOT NULL,
    body_snippet TEXT,
    tone TEXT DEFAULT 'Direct & Confident', -- 'Direct & Confident' | 'Story-Driven' | 'Technical'
    
    status mail_status NOT NULL DEFAULT 'sent',
    is_follow_up BOOLEAN NOT NULL DEFAULT false,
    parent_mail_id UUID REFERENCES mail_tracks(id) ON DELETE SET NULL,
    
    follow_up_due_at TIMESTAMPTZ, -- Follow-up deadline (e.g. 5 days after sent)
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    replied_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mail_tracks_user ON mail_tracks(user_id, status);
CREATE INDEX IF NOT EXISTS idx_mail_tracks_follow_up ON mail_tracks(user_id, follow_up_due_at) 
    WHERE status = 'sent';

-- ----------------------------------------------------------------------------
-- 6. ROADMAPS & MILESTONES (PREPARATION ENGINE WITH COMPLETION STATUS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roadmaps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    interview_id UUID REFERENCES interviews(id) ON DELETE SET NULL,
    
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    
    -- Timeline Tracking
    target_date DATE NOT NULL,
    days_total INT NOT NULL DEFAULT 14,
    -- days_remaining is computed in the roadmaps_overview view (CURRENT_DATE can't be used in a stored column)
    
    -- Dynamic Completion Status & Progress %
    status roadmap_status NOT NULL DEFAULT 'not_started',
    total_milestones INT NOT NULL DEFAULT 0,
    completed_milestones INT NOT NULL DEFAULT 0,
    progress_pct NUMERIC(5, 2) GENERATED ALWAYS AS (
        CASE 
            WHEN total_milestones > 0 THEN ROUND((completed_milestones::numeric / total_milestones::numeric) * 100, 2)
            ELSE 0.00 
        END
    ) STORED,

    strategy_overview TEXT,
    priority_topics TEXT[] DEFAULT ARRAY[]::TEXT[],
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_roadmaps_user_status ON roadmaps(user_id, status);

CREATE TABLE IF NOT EXISTS roadmap_milestones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    roadmap_id UUID NOT NULL REFERENCES roadmaps(id) ON DELETE CASCADE,
    day_number INT NOT NULL, -- e.g. Day 1, Day 2
    order_index INT NOT NULL DEFAULT 0,
    title TEXT NOT NULL, -- e.g. "Distributed Systems & Caching"
    category TEXT NOT NULL DEFAULT 'core_prep', -- 'dsa', 'system_design', 'cultural', 'mock_test'
    estimated_hours NUMERIC(3, 1) DEFAULT 2.0,
    
    -- Sub-tasks checklist: [{"id": "t1", "text": "Read LRU cache spec", "completed": true}, ...]
    tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
    
    -- Completion Status of this Milestone
    is_completed BOOLEAN NOT NULL DEFAULT false,
    completed_at TIMESTAMPTZ,
    notes TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_milestones_roadmap ON roadmap_milestones(roadmap_id, order_index);

-- ----------------------------------------------------------------------------
-- 7. AUTOMATIC ROADMAP PROGRESS & STATUS TRIGGER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION sync_roadmap_progress_trigger()
RETURNS TRIGGER AS $$
DECLARE
    target_roadmap_id UUID;
    total_count INT;
    done_count INT;
    new_status roadmap_status;
BEGIN
    IF TG_OP = 'DELETE' THEN
        target_roadmap_id := OLD.roadmap_id;
    ELSE
        target_roadmap_id := NEW.roadmap_id;
    END IF;

    SELECT COUNT(*), COUNT(*) FILTER (WHERE is_completed = true)
    INTO total_count, done_count
    FROM roadmap_milestones
    WHERE roadmap_id = target_roadmap_id;

    IF total_count = 0 THEN
        new_status := 'not_started'::roadmap_status;
    ELSIF done_count = total_count THEN
        new_status := 'completed'::roadmap_status;
    ELSIF done_count > 0 THEN
        new_status := 'in_progress'::roadmap_status;
    ELSE
        new_status := 'not_started'::roadmap_status;
    END IF;

    UPDATE roadmaps
    SET 
        total_milestones = total_count,
        completed_milestones = done_count,
        status = new_status,
        updated_at = now()
    WHERE id = target_roadmap_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_roadmap_progress ON roadmap_milestones;
CREATE TRIGGER trg_sync_roadmap_progress
AFTER INSERT OR UPDATE OR DELETE ON roadmap_milestones
FOR EACH ROW EXECUTE FUNCTION sync_roadmap_progress_trigger();


-- ----------------------------------------------------------------------------
-- 8. ENUM upgrade for databases created from an older copy of the guide
-- ----------------------------------------------------------------------------
ALTER TYPE hire_verdict_type ADD VALUE IF NOT EXISTS 'Borderline';
ALTER TYPE hire_verdict_type ADD VALUE IF NOT EXISTS 'Hold';

-- ----------------------------------------------------------------------------
-- 9. ROADMAP OVERVIEW (live days_remaining)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW roadmaps_overview AS
SELECT r.*, GREATEST(0, r.target_date - CURRENT_DATE) AS days_remaining
FROM roadmaps r;

-- ----------------------------------------------------------------------------
-- 10. GENERIC KEY-VALUE STORE (used by firebase_service for profiles, study logs, plans…)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kv_store (
    key        TEXT PRIMARY KEY,
    data       JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kv_store_key_prefix_idx ON kv_store (key text_pattern_ops);

-- ----------------------------------------------------------------------------
-- 11. ROW LEVEL SECURITY — backend (service role) only
-- ----------------------------------------------------------------------------
ALTER TABLE users              ENABLE ROW LEVEL SECURITY;
ALTER TABLE applications       ENABLE ROW LEVEL SECURITY;
ALTER TABLE interviews         ENABLE ROW LEVEL SECURITY;
ALTER TABLE interview_scores   ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_tracks        ENABLE ROW LEVEL SECURITY;
ALTER TABLE roadmaps           ENABLE ROW LEVEL SECURITY;
ALTER TABLE roadmap_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE kv_store           ENABLE ROW LEVEL SECURITY;
ALTER VIEW  roadmaps_overview  SET (security_invoker = true);

-- ----------------------------------------------------------------------------
-- 12. API ROLE PRIVILEGES
-- Newer Supabase projects no longer auto-grant table privileges to the Data API roles
-- for tables created in SQL. Without these, every REST call from the backend fails with
-- 42501 "permission denied for table …" and nothing gets saved.
-- service_role (the backend's sb_secret_ key) bypasses RLS; anon/authenticated get nothing
-- because RLS is on with no policies.
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES    IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES    TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;

-- Ask PostgREST (Supabase's REST API) to pick up the new tables immediately.
NOTIFY pgrst, 'reload schema';
