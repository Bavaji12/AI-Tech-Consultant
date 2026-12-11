# AI Engineering & Architecture Log

| Date | Area | Decision | Rationale |
| :--- | :--- | :--- | :--- |
| 2026-12-11 | Architecture | Separated Knowledge Brain (Python), Inbox Agent (TypeScript), and Meeting to Scope (Python) behind REST contracts | Meets polyglot capstone spec while ensuring Tasks 2 and 3 consume Task 1 over HTTP with zero duplicated RAG logic. |
| 2026-12-11 | Persistence | PostgreSQL + `pgvector` schema in `shared-docs/db-schema.sql` with automatic SQLite vector fallback | Enables one-command Docker/Render Postgres deployment and reliable local execution/testing in environments without an external Postgres daemon. |
| 2026-12-11 | Knowledge Ingestion | Targeted `.article-body` extraction + table-to-markdown conversion + Claude Vision on article screenshots | Preserves structured pricing/plan tables and UI button labels shown only in Freshdesk screenshots on `support.brilliantdirectories.com`. |
| 2026-12-11 | Inbox Safety | Hard-locked sensitive categories + strict 20-consecutive-unchanged-draft counter per prompt version | Prevents risky auto-replies on billing/refund/security emails and resets eligibility immediately whenever a human edits, rejects, or updates the prompt version. |
| 2026-12-11 | Scope Governance | Explicit 5-agent sequential pipeline with structured JSON contracts & baseline diffing | Keeps every requirement traceable to transcript quotes and Knowledge Brain citations before generating hours or client proposals. |
