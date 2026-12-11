# AI Tech Consultant

**AI Tech Consultant** is a full-stack multi-application consulting platform built around three connected AI services powered by **Anthropic Claude** and **PostgreSQL (`pgvector`)**:

1. **Task 1 — Knowledge Brain (`task1-knowledge-brain/`, Python + FastAPI + PostgreSQL/pgvector)**
   - Crawls Brilliant Directories help articles from `https://support.brilliantdirectories.com/support/sitemap.xml`.
   - Extracts article text, headings, tables, and embedded screenshots.
   - Processes screenshots with **Claude Vision** (`claude-sonnet-4-5` / `claude-haiku-4-5`) to index visual UI instructions.
   - Chunks content, generates dense vector embeddings, and stores searchable knowledge in PostgreSQL with `pgvector` (plus an automatic local SQLite + vector fallback when running without an external Postgres daemon).
   - Answers questions using Claude grounded strictly in retrieved evidence with explicit source citations and article URLs.
   - Automatically escalates questions when reliable evidence is unavailable (`confidence < threshold` or zero high-similarity matches).
   - Supports scheduled daily knowledge-base updates and exposes REST APIs consumed over HTTP by Tasks 2 and 3.

2. **Task 2 — Inbox Agent (`task2-inbox-agent/`, Node.js + TypeScript + Claude)**
   - Includes **52 realistic Brilliant Directories customer emails** covering billing, DNS/SSL, CSV imports, webhook/API integration, member directory layout, refunds, account security, and custom requests.
   - Classifies every email by **category**, **intent**, **urgency**, and **risk**.
   - Calls the **Task 1 Knowledge Brain REST API** over HTTP (zero duplicated RAG logic) to retrieve grounded evidence and citations.
   - Generates professional email drafts with Claude using **versioned prompts**.
   - Supports human review: **Approve**, **Edit & Approve**, **Reject**, and **Escalate**.
   - Tracks prompt feedback and implements the **20-consecutive-unchanged-draft auto-send eligibility rule**, while keeping sensitive/high-risk categories (billing disputes, refunds, legal/security, account deletion) permanently under mandatory human approval.

3. **Task 3 — Meeting to Scope (`task3-meeting-to-scope/`, Python + FastAPI + Claude)**
   - Multi-agent consulting workflow implementing **5 specialized agents**:
     1. **Transcript Analyst**: extracts requirements, decisions, dependencies, and missing information.
     2. **Product Feasibility Agent**: calls Task 1 Knowledge Brain HTTP API to validate native Brilliant Directories capabilities vs custom work.
     3. **Scope Agent**: builds a structured Scope of Work (in-scope, out-of-scope, deliverables, assumptions).
     4. **Estimation Agent**: produces developer hour estimates (`low`, `likely`, `high` hours) by workstream.
     5. **Proposal and Review Agent**: drafts a client-ready proposal requiring mandatory human approval before delivery.
   - Compares follow-up meeting transcripts against the approved original scope to identify **added**, **removed**, and **modified** requirements and generate **Change Reports**.

4. **Unified Frontend (`frontend/` and root `/src/`)**
   - Responsive React + TypeScript + Tailwind CSS executive consulting workspace with 14 connected screens: Overview Dashboard, Knowledge Brain, Article Ingestion, Escalations, Inbox Agent, Email Review, Feedback and Learning, Meeting Transcripts, Requirements, Scope Builder, Estimates, Proposal Review, Evaluation Results, and Settings.

---

## System Architecture

```mermaid
flowchart LR
    UI["Unified React + Tailwind Dashboard<br/>(Vercel / Port 3000)"]
    GW["API Gateway & Task 2 Inbox Agent<br/>(Node.js + TypeScript, Port 8002 / 3000)"]
    T1["Task 1: Knowledge Brain<br/>(Python FastAPI, Port 8001)"]
    T3["Task 3: Meeting to Scope<br/>(Python FastAPI, Port 8003)"]
    PG[("PostgreSQL + pgvector<br/>(or Local SQLite Vector Store)")]
    CL["Anthropic Claude API<br/>(Text + Vision)"]
    BD["Brilliant Directories Sitemap<br/>support.brilliantdirectories.com"]

    UI --> GW
    UI -->|/api/kb/*| T1
    UI -->|/api/scope/*| T3
    GW -->|HTTP POST /api/v1/query| T1
    T3 -->|HTTP POST /api/v1/query| T1
    T1 --> BD
    T1 --> PG
    GW --> PG
    T3 --> PG
    T1 --> CL
    GW --> CL
    T3 --> CL
```

---

## Repository Structure

```text
ai-tech-consultant/
├── task1-knowledge-brain/   # Python FastAPI RAG + Crawler + Vision + pgvector
├── task2-inbox-agent/       # TypeScript Inbox Agent + 52 Emails + 20-streak rule
├── task3-meeting-to-scope/  # Python FastAPI 5-Agent Scope & Change Report Engine
├── frontend/                # Vercel-ready React + TypeScript + Tailwind UI
├── shared-docs/             # Architecture diagram, SQL DDL, API contracts
├── README.md
├── DESIGN.md
├── EVALS.md
├── AI_LOG.md
└── docker-compose.yml
```

---

## Development Checklist

- [x] Repository structure & architecture documentation (`README.md`, `DESIGN.md`, `shared-docs/`)
- [x] Environment templates (`.env.example`), Docker Compose (`pgvector`), Render (`render.yaml`), Vercel (`vercel.json`)
- [x] Task 1 Knowledge Brain: sitemap crawler, HTML/table/screenshot parser, Claude Vision analyzer, chunker, embeddings, `pgvector`/SQLite store, RAG with citations, escalation workflow, daily scheduler, FastAPI routes, unit & integration tests
- [x] Task 2 Inbox Agent: 52 sample emails, classifier, Task 1 HTTP client, Claude versioned prompt drafts, approval/edit/reject/escalate workflow, 20-consecutive-unchanged-draft rule, sensitive email lock, tests
- [x] Task 3 Meeting to Scope: 5-agent pipeline, Task 1 HTTP feasibility checks, structured scopes, low/likely/high hour estimates, proposal review gate, follow-up scope diff & change reports, tests
- [x] Unified Frontend: all 14 views wired to real backend APIs
- [x] Evaluation harness: 60 real evaluation cases (20 per task) comparing models on measured quality, latency, and cost

---

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# Add your ANTHROPIC_API_KEY in .env
docker compose up --build
```

Services:
- Unified Dashboard: `http://localhost:3000`
- Task 1 Knowledge Brain API: `http://localhost:8001/docs`
- Task 2 Inbox Agent API: `http://localhost:8002/health`
- Task 3 Meeting to Scope API: `http://localhost:8003/docs`
- PostgreSQL + pgvector: `localhost:5432`

---

## Deployment (Vercel + Render)

- **Frontend (`frontend/`)**: Deploy to Vercel using `frontend/vercel.json`. Set `VITE_API_BASE_URL` to the gateway/backend URL.
- **Backends (`render.yaml`)**: Deploy `task1-knowledge-brain`, `task2-inbox-agent`, `task3-meeting-to-scope`, and managed PostgreSQL (`pgvector`) on Render via `render.yaml`.

---

## Verified Tests & Measured Evaluation Results

### Automated Unit & Integration Tests
- **Task 1 (`task1-knowledge-brain/tests/test_knowledge_brain.py`)**: `4/4` passed (`unittest`) — SSRF guard, HTML/table/screenshot parsing, incremental crawl hash skip, RAG citations, and low-similarity escalation.
- **Task 2 (`task2-inbox-agent/tests/inboxAgent.test.ts`)**: `2/2` passed (`tsx --test`) — 52 seeded customer emails, HTTP Knowledge Brain query, 20-consecutive-unchanged-draft auto-send threshold, edit reset, and permanent human lock on sensitive emails.
- **Task 3 (`task3-meeting-to-scope/tests/test_meeting_scope.py`)**: `2/2` passed (`unittest`) — 5-agent pipeline, Task 1 feasibility checks, proposal approval gate, and follow-up scope diff change reports.

### 60-Case Benchmark (`shared-docs/run_evals.py` + `POST /api/evals/run`)
Measured locally in `offline-baseline` mode (before setting `ANTHROPIC_API_KEY`):

| Application | Cases Passed | Avg Quality | Avg Latency |
| :--- | :---: | :---: | :---: |
| Task 1: Knowledge Brain | `18/20` | `0.858` | `203–205 ms` |
| Task 2: Inbox Agent | `15/20` | `0.900` | `198–214 ms` |
| Task 3: Meeting to Scope | `20/20` | `1.000` | `271–272 ms` |

Set `ANTHROPIC_API_KEY` in `.env` and re-run **Run 60-Case Benchmark** inside the **Evaluation Results** tab to compare live `claude-sonnet-4-5-20250929` vs `claude-haiku-4-5-20251001` quality, latency, and token cost.

