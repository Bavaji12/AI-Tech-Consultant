# Inter-Service API Contracts

## Task 1: Knowledge Brain (`:8001`)
- `GET /health` -> `{ status, database_mode, claude_configured, articles_count, chunks_count, open_escalations }`
- `POST /api/v1/crawl` `{ max_articles?: number, process_screenshots?: boolean, trigger?: "manual"|"daily_schedule" }` -> crawl run summary
- `POST /api/v1/articles/ingest` `{ url, title, category, content_text, tables?, screenshots? }` -> ingest single article
- `GET /api/v1/articles` -> list indexed articles with chunk and screenshot counts
- `POST /api/v1/search` `{ query, top_k?: number }` -> ranked chunks with cosine similarity & article URLs
- `POST /api/v1/query` `{ question, top_k?: number, caller?: string, model?: string }` -> Claude-synthesized answer, citations, confidence, escalation status
- `GET /api/v1/escalations` -> list escalations
- `PATCH /api/v1/escalations/{id}` `{ status: "resolved", resolution_notes }` -> resolve escalation
- `POST /api/v1/schedule/daily` -> trigger incremental daily sitemap sync

## Task 2: Inbox Agent (`:8002` / `/api/inbox/*`)
- `GET /api/inbox/emails` -> list emails + active prompt streak telemetry
- `POST /api/inbox/emails` -> ingest new customer email and run classification + Task 1 KB lookup + Claude draft
- `POST /api/inbox/emails/:id/process` `{ model?: string }` -> classify + call Task 1 `/api/v1/query` + generate draft
- `POST /api/inbox/emails/:id/review` `{ action: "approve"|"edit"|"reject"|"escalate", edited_body?, notes? }` -> update email, record feedback, update 20-streak counter
- `GET /api/inbox/prompts` -> list versioned prompts & streak metrics
- `POST /api/inbox/prompts` `{ system_prompt, notes }` -> create & activate new prompt version (resets streak to 0)
- `POST /api/inbox/prompts/optimize` -> generate prompt improvement suggestion from recent human edits

## Task 3: Meeting to Scope (`:8003` / `/api/scope/*`)
- `GET /api/scope/projects` -> list consulting projects, transcripts, analyses, and change reports
- `POST /api/scope/projects` `{ name, client_name, title, transcript_text, meeting_type?: "discovery"|"followup" }` -> run all 5 agents (including HTTP call to Task 1 for feasibility)
- `POST /api/scope/projects/:id/followup` `{ title, transcript_text }` -> run 5 agents + diff against approved original scope -> generate Change Report
- `POST /api/scope/analyses/:id/approve` `{ approval_status: "approved"|"changes_requested", reviewer_notes? }` -> approve or request changes on proposal
