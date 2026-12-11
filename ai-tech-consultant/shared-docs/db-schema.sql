-- AI Tech Consultant — PostgreSQL + pgvector Schema
CREATE EXTENSION IF NOT EXISTS vector;

-- ==========================================
-- Task 1: Knowledge Brain Tables
-- ==========================================
CREATE TABLE IF NOT EXISTS kb_articles (
    id SERIAL PRIMARY KEY,
    url TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    category TEXT DEFAULT 'General',
    content_text TEXT NOT NULL,
    headings_json JSONB DEFAULT '[]'::jsonb,
    tables_json JSONB DEFAULT '[]'::jsonb,
    screenshots_json JSONB DEFAULT '[]'::jsonb,
    content_hash TEXT NOT NULL,
    crawled_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kb_chunks (
    id SERIAL PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL,
    chunk_type TEXT NOT NULL DEFAULT 'text', -- text | table | screenshot_vision
    section_heading TEXT DEFAULT '',
    content TEXT NOT NULL,
    token_count INTEGER DEFAULT 0,
    embedding VECTOR(384) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kb_chunks_article ON kb_chunks(article_id);

CREATE TABLE IF NOT EXISTS kb_escalations (
    id SERIAL PRIMARY KEY,
    question TEXT NOT NULL,
    caller_service TEXT NOT NULL DEFAULT 'user',
    reason TEXT NOT NULL,
    top_similarity DOUBLE PRECISION DEFAULT 0.0,
    status TEXT NOT NULL DEFAULT 'open', -- open | resolved
    resolution_notes TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS kb_crawl_runs (
    id SERIAL PRIMARY KEY,
    trigger_type TEXT NOT NULL DEFAULT 'manual', -- manual | daily_schedule
    discovered_urls INTEGER DEFAULT 0,
    processed_articles INTEGER DEFAULT 0,
    skipped_unchanged INTEGER DEFAULT 0,
    failed_articles INTEGER DEFAULT 0,
    screenshots_analyzed INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'completed',
    started_at TIMESTAMPTZ DEFAULT NOW(),
    finished_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==========================================
-- Task 2: Inbox Agent Tables
-- ==========================================
CREATE TABLE IF NOT EXISTS prompt_versions (
    id SERIAL PRIMARY KEY,
    version TEXT UNIQUE NOT NULL,
    system_prompt TEXT NOT NULL,
    notes TEXT DEFAULT '',
    consecutive_unchanged INTEGER NOT NULL DEFAULT 0,
    auto_send_eligible BOOLEAN NOT NULL DEFAULT FALSE,
    total_approved INTEGER NOT NULL DEFAULT 0,
    total_edited INTEGER NOT NULL DEFAULT 0,
    total_rejected INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inbox_emails (
    id TEXT PRIMARY KEY,
    sender_name TEXT NOT NULL,
    sender_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    received_at TIMESTAMPTZ DEFAULT NOW(),
    category TEXT DEFAULT 'general',
    intent TEXT DEFAULT 'question',
    urgency TEXT DEFAULT 'medium',
    risk_level TEXT DEFAULT 'low',
    is_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
    kb_citations_json JSONB DEFAULT '[]'::jsonb,
    kb_escalated BOOLEAN NOT NULL DEFAULT FALSE,
    draft_subject TEXT DEFAULT '',
    draft_body TEXT DEFAULT '',
    final_body TEXT DEFAULT '',
    prompt_version TEXT DEFAULT 'v1.0',
    status TEXT NOT NULL DEFAULT 'pending_review', -- pending_review | approved | edited | rejected | escalated | auto_sent
    model_used TEXT DEFAULT '',
    latency_ms INTEGER DEFAULT 0,
    reviewed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS inbox_feedback (
    id SERIAL PRIMARY KEY,
    email_id TEXT NOT NULL REFERENCES inbox_emails(id) ON DELETE CASCADE,
    action TEXT NOT NULL, -- approved | edited | rejected | escalated
    prompt_version TEXT NOT NULL,
    reviewer_notes TEXT DEFAULT '',
    original_draft TEXT NOT NULL,
    final_draft TEXT NOT NULL,
    unchanged BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==========================================
-- Task 3: Meeting to Scope Tables
-- ==========================================
CREATE TABLE IF NOT EXISTS scope_projects (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    client_name TEXT NOT NULL,
    approved_analysis_id INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS meeting_transcripts (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES scope_projects(id) ON DELETE CASCADE,
    meeting_type TEXT NOT NULL DEFAULT 'discovery', -- discovery | followup
    title TEXT NOT NULL,
    transcript_text TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scope_analyses (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES scope_projects(id) ON DELETE CASCADE,
    transcript_id INTEGER NOT NULL REFERENCES meeting_transcripts(id) ON DELETE CASCADE,
    requirements_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    decisions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    dependencies_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    missing_info_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    feasibility_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    scope_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    estimates_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    proposal_markdown TEXT NOT NULL DEFAULT '',
    approval_status TEXT NOT NULL DEFAULT 'pending_approval', -- pending_approval | approved | changes_requested
    reviewer_notes TEXT DEFAULT '',
    model_used TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    approved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS scope_change_reports (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES scope_projects(id) ON DELETE CASCADE,
    baseline_analysis_id INTEGER NOT NULL REFERENCES scope_analyses(id) ON DELETE CASCADE,
    followup_analysis_id INTEGER NOT NULL REFERENCES scope_analyses(id) ON DELETE CASCADE,
    added_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    removed_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    modified_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    hours_delta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    summary TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==========================================
-- Evaluation Results Table
-- ==========================================
CREATE TABLE IF NOT EXISTS eval_runs (
    id SERIAL PRIMARY KEY,
    task_name TEXT NOT NULL,
    model_name TEXT NOT NULL,
    engine_mode TEXT NOT NULL,
    total_cases INTEGER NOT NULL,
    passed_cases INTEGER NOT NULL,
    avg_quality DOUBLE PRECISION NOT NULL,
    avg_latency_ms DOUBLE PRECISION NOT NULL,
    total_cost_usd DOUBLE PRECISION NOT NULL,
    details_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
