# RecruitIQ & VantaOS Database Creation Guide

This guide provides the complete, production-grade database schema and setup instructions for **VantaOS & RecruitIQ**. It supports all core product features:
- **User Profiles & Resumes**
- **Interviews & Multi-Round Scores** (Aptitude, DSA, Technical Voice AI, Cultural Fit, Proctoring)
- **Cold Outreach / Mail Tracks** (Recruiter messaging, follow-up scheduling, reply tracking)
- **Preparation Roadmaps with Completion Status** (Overall progress percentage, milestone checklists)
- **Job Applications & Placement Drives**

---

> **Use `ReqruitIQ/backend/db/schema.sql`** (generated from §2) — the SQL below fails as written on Postgres
> (`roadmaps.days_remaining` is a STORED generated column using `CURRENT_DATE` → *"generation expression is not
> immutable"*). The schema file moves it to the `roadmaps_overview` view, adds the `Borderline` / `Hold` verdicts,
> the `kv_store` table and Row Level Security. Apply + verify in one step:
> `cd ReqruitIQ/backend && .venv/bin/python scripts/setup_supabase.py [--seed]` (needs `SUPABASE_DB_URL` in `.env`),
> or paste `db/schema.sql` into the Supabase SQL Editor. The app writes to these tables via `services/db_service.py`.

## 1. Quick Setup Options

### Option A: Supabase (Recommended for Production)
1. Log in to [Supabase](https://supabase.com) and create or open your project.
2. In the left navigation, open **SQL Editor** (`New query`).
3. Paste the entire SQL script from [Section 2: Complete PostgreSQL / Supabase DDL](#2-complete-postgresql--supabase-ddl) below.
4. Click **Run** (`⌘ + Enter`).
5. Copy your **Project URL** and **Service Role Key** into `ReqruitIQ/backend/.env`:
   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_SECRET_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
   ```

### Option B: Local PostgreSQL via Docker
Run a local PostgreSQL container:
```bash
docker run --name recruit_iq_db \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=recruitiq \
  -p 5432:5432 -d postgres:16
```
Apply the schema:
```bash
psql -h localhost -p 5432 -U postgres -d recruitiq -f schema.sql
```

---

## 2. Complete PostgreSQL / Supabase DDL

```sql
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
    CREATE TYPE hire_verdict_type AS ENUM ('Strong Hire', 'Hire', 'Leaning Hire', 'No Hire');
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
    days_remaining INT GENERATED ALWAYS AS (GREATEST(0, (target_date - CURRENT_DATE))) STORED,
    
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
```

---

## 3. Seed Data (Verification & Demonstration)

Run this SQL snippet to insert a realistic user and verify the cross-pillar tracking:

```sql
-- 1. Insert Demo Student
INSERT INTO users (id, email, name, parsed_profile)
VALUES (
    'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    'alex.chen@university.edu',
    'Alex Chen',
    '{
        "cgpa": 8.85,
        "skills": ["Python", "FastAPI", "React", "TypeScript", "PostgreSQL", "Docker", "Distributed Systems"],
        "target_companies": ["Google", "Meta", "Stripe"],
        "priority_bias": "high_package"
    }'::jsonb
) ON CONFLICT (email) DO NOTHING;

-- 2. Insert Completed Mock Interview with Scores
INSERT INTO interviews (
    id, user_id, company, role, target_level, scheduled_at, duration_minutes, status, 
    tab_switch_count, face_verified, voice_verified, final_fit_score, hire_verdict, executive_summary, completed_at
)
VALUES (
    'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
    'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    'Google',
    'Software Engineer',
    'L4 / SDE-II',
    now() - interval '2 days',
    45,
    'completed',
    1,
    true,
    true,
    86.50,
    'Strong Hire',
    'Candidate showed exceptional depth in distributed caching algorithms and strong structured communication in the cultural round.',
    now() - interval '2 days' + interval '45 minutes'
) ON CONFLICT DO NOTHING;

INSERT INTO interview_scores (interview_id, aptitude_score, dsa_score, tech_score, cultural_score, strengths, critical_gaps)
VALUES (
    'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
    88.00,
    85.00,
    90.00,
    83.00,
    ARRAY['Distributed Systems', 'Dynamic Programming', 'Principled Disagreement / STAR'],
    ARRAY['Edge-case handling in network timeouts', 'BDP latency math under tight constraints']
) ON CONFLICT DO NOTHING;

-- 3. Insert Cold Outreach Mail with Follow-Up Alert
INSERT INTO mail_tracks (
    user_id, company, role, recipient_name, recipient_email, subject, body_snippet, tone, status, follow_up_due_at
)
VALUES (
    'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    'Stripe',
    'Backend Infrastructure Engineer',
    'Sarah Jenkins',
    'sjenkins@stripe.com',
    'Infrastructure Engineering @ Stripe / Alex Chen portfolio',
    'Hi Sarah, I saw Stripe’s recent blog post on active-active ledger replication...',
    'Direct & Confident',
    'sent',
    now() + interval '3 days'
);

-- 4. Insert Roadmap with Milestones & Auto-Calculated Progress
INSERT INTO roadmaps (
    id, user_id, company, role, target_date, days_total, strategy_overview, priority_topics
)
VALUES (
    'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
    'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    'Meta',
    'Software Engineer',
    CURRENT_DATE + 10,
    14,
    'Intensive 14-day Meta SDE-II sprint focusing on Distributed Caching, Sharding, and Behavioral STAR scenarios.',
    ARRAY['Distributed Systems & Sharding', 'Graph Traversal', 'STAR Behavioral Alignment']
) ON CONFLICT DO NOTHING;

-- Insert 3 Milestones: 1 Complete, 1 In-Progress, 1 Pending
INSERT INTO roadmap_milestones (roadmap_id, day_number, order_index, title, category, estimated_hours, is_completed, completed_at)
VALUES 
    ('c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a33', 1, 1, 'Day 1: Meta Systems & Sharding', 'system_design', 2.5, true, now() - interval '1 day'),
    ('c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a33', 2, 2, 'Day 2: LeetCode Graph Traversal (Top 10 Meta)', 'dsa', 2.0, false, null),
    ('c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a33', 3, 3, 'Day 3: Behavioral STAR Stories & Cultural Fit', 'cultural', 1.5, false, null);
```

---

## 4. How the User Tracks All Three (Mails, Interviews, Roadmaps)

Execute this query to see how the platform powers **Today's Action Plan** and the **Unified Activity Dashboard**:

```sql
-- Unified Student Dashboard: Active Roadmaps, Upcoming Interviews, and Pending Mail Follow-Ups
SELECT 
    'Interview' AS category,
    company,
    role,
    status::text AS status,
    scheduled_at AS due_or_scheduled,
    COALESCE(final_fit_score::text || '%', 'Pending') AS score_or_progress
FROM interviews
WHERE user_id = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'

UNION ALL

SELECT 
    'Roadmap' AS category,
    company,
    role,
    status::text AS status,
    target_date::timestamptz AS due_or_scheduled,
    progress_pct::text || '% complete (' || completed_milestones || '/' || total_milestones || ' days)' AS score_or_progress
FROM roadmaps
WHERE user_id = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'

UNION ALL

SELECT 
    'Cold Outreach' AS category,
    company,
    role,
    status::text AS status,
    follow_up_due_at AS due_or_scheduled,
    'Recipient: ' || recipient_name AS score_or_progress
FROM mail_tracks
WHERE user_id = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'

ORDER BY due_or_scheduled ASC;
```

### Result:
| category | company | role | status | due_or_scheduled | score_or_progress |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Interview** | Google | Software Engineer | completed | 2026-11-17 | 86.50% |
| **Cold Outreach** | Stripe | Backend Infrastructure | sent | 2026-11-22 | Recipient: Sarah Jenkins |
| **Roadmap** | Meta | Software Engineer | in_progress | 2026-11-29 | 33.33% complete (1/3 days) |

---

## 5. Backend FastAPI / Python Integration Example

Add this helper to `ReqruitIQ/backend/services/study_service.py` or `prep_service.py` to toggle milestone completion:

```python
from fastapi import APIRouter, HTTPException
import asyncpg

router = APIRouter(prefix="/api/roadmaps", tags=["Roadmaps"])

@router.patch("/{roadmap_id}/milestones/{milestone_id}/toggle")
async def toggle_milestone_completion(roadmap_id: str, milestone_id: str, is_completed: bool, db_pool: asyncpg.Pool):
    """
    Toggle a milestone's completion status.
    The database trigger automatically updates `total_milestones`, `completed_milestones`,
    `progress_pct`, and `status` ('in_progress' or 'completed').
    """
    async with db_pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE roadmap_milestones
            SET 
                is_completed = $1,
                completed_at = CASE WHEN $1 = true THEN now() ELSE null END
            WHERE id = $2 AND roadmap_id = $3
            RETURNING id, is_completed, completed_at
            """,
            is_completed, milestone_id, roadmap_id
        )
        if not row:
            raise HTTPException(status_code=404, detail="Milestone not found")
        
        # Fetch updated roadmap summary
        roadmap = await conn.fetchrow(
            "SELECT id, status, progress_pct, completed_milestones, total_milestones FROM roadmaps WHERE id = $1",
            roadmap_id
        )
        return {
            "milestone": dict(row),
            "roadmap": dict(roadmap)
        }
```
