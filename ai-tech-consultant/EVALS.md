# Evaluation Framework — AI Tech Consultant

## Overview

We evaluate all three applications using **60 structured evaluation cases** (20 per task) stored in deterministic JSON datasets:
- `task1-knowledge-brain/evals/cases.json` (20 RAG, table extraction, screenshot/UI, citation, and out-of-scope escalation cases)
- `task2-inbox-agent/evals/cases.json` (20 classification, sensitivity guard, KB grounding, drafting, and 20-streak eligibility cases)
- `task3-meeting-to-scope/evals/cases.json` (20 transcript extraction, feasibility verification, estimation sanity, proposal gating, and follow-up diff cases)

## Model Comparison Methodology

The evaluation runner executes the **actual live pipeline** against two configurable models (for example `claude-sonnet-4-5` vs `claude-haiku-4-5`, or `claude-sonnet-4-5` vs `deterministic-baseline` when testing without external API credits) and records **real measured metrics** in the database (`eval_runs` table):

1. **Quality Score (0.0 – 1.0)**:
   - Task 1: Citation URL validity, ground-truth keyword/fact coverage, and correct escalation on out-of-scope questions.
   - Task 2: Exact category/urgency/risk classification match, sensitive-email human-approval enforcement, and KB citation inclusion.
   - Task 3: Requirement extraction recall, Task 1 feasibility grounding, hour range sanity (`low <= likely <= high`), and diff accuracy (`added`/`removed`/`modified`).
2. **Latency (`latency_ms`)**: Measured end-to-end wall-clock milliseconds per request.
3. **Cost (`estimated_cost_usd`)**: Computed directly from actual input/output token counts using published Anthropic per-million-token pricing.

> **Integrity Policy**: Evaluation results are never fabricated. Runs executed without `ANTHROPIC_API_KEY` are explicitly labeled with the deterministic/offline engine mode (`mode: "offline-baseline"`) and only live Claude API runs record Claude model comparisons.
