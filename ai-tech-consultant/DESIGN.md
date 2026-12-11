# System Design — AI Tech Consultant

## 1. Architectural Principles

1. **Single Source of Truth for Knowledge (No Duplicated RAG)**:
   - Only **Task 1 (Knowledge Brain)** crawls Brilliant Directories docs, parses screenshots, embeds chunks, and queries the vector store.
   - **Task 2 (Inbox Agent)** and **Task 3 (Meeting to Scope)** call Task 1 strictly over HTTP (`POST /api/v1/query` and `POST /api/v1/search`).
2. **Claude-First Orchestration**:
   - All core reasoning, vision extraction on screenshots, email classification/drafting, and 5-agent scope workflows use the Anthropic Claude API (`ANTHROPIC_API_KEY`), kept strictly server-side.
   - When `ANTHROPIC_API_KEY` is absent in a local sandbox, services return explicit degraded/deterministic diagnostic notices rather than silently faking LLM output, and settings allow checking live provider readiness.
3. **Human-in-the-Loop Safety Gates**:
   - **Task 1**: Low-confidence queries (`max_similarity < 0.35` or insufficient evidence) create persistent escalation records rather than hallucinating answers.
   - **Task 2**: Sensitive categories (`billing_dispute`, `refund_request`, `security_access`, `legal_compliance`) are locked under mandatory human review. Routine categories only unlock auto-send eligibility after **20 consecutive unchanged human-approved drafts** under the active prompt version.
   - **Task 3**: Client proposals remain in `pending_approval` state until a human consultant explicitly approves delivery.

---

## 2. Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Frontend (React + TypeScript + Tailwind)"]
        OV["Overview & Settings"]
        KBUI["Knowledge Brain / Ingestion / Escalations"]
        INUI["Inbox Agent / Email Review / Feedback"]
        SCUI["Transcripts / Requirements / Scope / Estimates / Proposals"]
        EVUI["Evaluation Results"]
    end

    subgraph T2["Task 2: Inbox Agent (Node.js + TypeScript)"]
        CLS["Classifier (Category, Intent, Urgency, Risk)"]
        DRF["Claude Draft Generator + Versioned Prompts"]
        STRK["20-Streak Eligibility & Sensitive Guard"]
    end

    subgraph T1["Task 1: Knowledge Brain (Python + FastAPI)"]
        CRW["Sitemap Crawler & HTML/Table Extractor"]
        VIS["Claude Vision Screenshot Analyzer"]
        CHK["Chunker & Embedding Indexer"]
        RAG["pgvector Retriever + Citation & Escalation Engine"]
        SCH["Daily Update Scheduler"]
    end

    subgraph T3["Task 3: Meeting to Scope (Python + FastAPI)"]
        A1["1. Transcript Analyst"]
        A2["2. Product Feasibility Agent"]
        A3["3. Scope Agent"]
        A4["4. Estimation Agent (Low/Likely/High)"]
        A5["5. Proposal & Review Agent + Diff Engine"]
    end

    DB[("PostgreSQL + pgvector\n(SQLite Vector Fallback in Local Dev)")]
    CLAUDE["Anthropic Claude API\n(Messages + Vision)"]

    KBUI --> T1
    INUI --> T2
    SCUI --> T3
    T2 -->|HTTP /api/v1/query| T1
    T3 -->|HTTP /api/v1/query| T1
    T1 --> DB
    T2 --> DB
    T3 --> DB
    T1 --> CLAUDE
    T2 --> CLAUDE
    T3 --> CLAUDE
```

---

## 3. Database Design (PostgreSQL + `pgvector`)

Full DDL is maintained in `shared-docs/db-schema.sql`. Core tables:

- `kb_articles`: crawled Brilliant Directories URLs, title, breadcrumb category, content hash (for incremental daily updates), structured tables JSON, screenshot metadata JSON, crawled timestamp.
- `kb_chunks`: chunk index, chunk type (`text`, `table`, `screenshot_vision`), section heading, chunk text, `embedding VECTOR(384)` (with IVFFlat/HNSW cosine index in PostgreSQL).
- `kb_escalations`: unanswered or low-confidence questions, caller source (`user`, `inbox_agent`, `meeting_scope`), similarity score, resolution notes, status (`open`, `resolved`).
- `kb_crawl_runs`: daily scheduler & manual ingestion audit log (discovered URLs, crawled count, skipped unchanged, failed count, duration).
- `inbox_emails`: 52+ sample and incoming customer emails, classification (`category`, `intent`, `urgency`, `risk_level`, `is_sensitive`), Knowledge Brain citations JSON, generated draft, active `prompt_version`, status (`pending_review`, `approved`, `edited`, `rejected`, `escalated`, `auto_sent`).
- `prompt_versions`: versioned system prompts (`v1.0`, `v1.1`, ...), unchanged approval streak counter, total approvals, total edits, auto-send eligibility flag.
- `inbox_feedback`: human edits, diff notes, rejection reasons, and learned prompt improvements.
- `scope_projects`: project title, client name, approved baseline scope ID.
- `meeting_transcripts`: original or follow-up transcripts, meeting type (`discovery`, `followup`), linked project ID.
- `scope_analyses`: structured outputs from the 5 agents (requirements, decisions, dependencies, missing info, feasibility findings with Task 1 citations, structured SoW, low/likely/high hour estimates, client proposal text, approval status `pending_approval` / `approved` / `changes_requested`).
- `scope_change_reports`: baseline vs follow-up comparison listing `added`, `removed`, and `modified` requirements, hour delta impact, and executive summary.
- `eval_runs`: recorded evaluation results across models (real measured latency, token/cost estimate, pass/fail, rubric scores).

---

## 4. Inter-Service HTTP Contracts

1. **Task 2 & Task 3 -> Task 1**:
   - `POST /api/v1/query` `{ "question": "...", "top_k": 5, "caller": "inbox_agent" }` -> `{ "answer", "confidence", "escalated", "escalation_id", "citations": [{ "article_id", "title", "url", "section", "similarity", "excerpt" }], "model_used", "latency_ms" }`
   - `POST /api/v1/search` `{ "query": "...", "top_k": 5 }` -> `{ "results": [...] }`
2. **Gateway -> Task 1 / Task 2 / Task 3**:
   - All frontend requests hit `/api/*` on the unified server (port 3000 in preview, or configured service URLs on Render), keeping API keys isolated on the server.
