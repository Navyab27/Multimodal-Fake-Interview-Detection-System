-- Demo data from docs/database.md §3 (optional): python scripts/setup_supabase.py --seed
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
