import re
from typing import Any, Dict, List, Optional, Tuple

from .clients import call_claude_json, query_knowledge_brain_http


def _extract_lines_matching(transcript: str, patterns: Tuple[str, ...]) -> List[str]:
    results = []
    for raw_line in transcript.splitlines():
        line = re.sub(r"^[A-Za-z0-9_ .'-]+:\s*", "", raw_line.strip())
        if not line or len(line) < 12:
            continue
        low = line.lower()
        if any(re.search(p, low) for p in patterns):
            results.append(line)
    return results


# =========================================================================
# AGENT 1: Transcript Analyst
# =========================================================================
def run_transcript_analyst(
    transcript_text: str, model: Optional[str] = None, api_key: Optional[str] = None
) -> Dict[str, Any]:
    system_prompt = (
        "You are Agent 1 (Transcript Analyst). Extract structured JSON from a client consulting meeting transcript: "
        '{"requirements": [{"id": "REQ-01", "title": "...", "description": "...", "priority": "must|should|nice", "source_quote": "..."}], '
        '"decisions": ["..."], "dependencies": ["..."], "missing_info": ["..."]}. Return valid JSON only.'
    )
    claude = call_claude_json(system_prompt, transcript_text, model=model, api_key=api_key)
    if claude["ok"] and isinstance(claude["data"], dict) and claude["data"].get("requirements"):
        data = claude["data"]
        return {
            "requirements": data.get("requirements", []),
            "decisions": data.get("decisions", []),
            "dependencies": data.get("dependencies", []),
            "missing_info": data.get("missing_info", []),
            "model_used": claude["model"],
            "engine_mode": claude["mode"],
            "latency_ms": claude["latency_ms"],
            "cost_usd": claude["cost_usd"],
        }

    # Deterministic structured extraction when API key is not configured
    req_lines = _extract_lines_matching(
        transcript_text,
        (
            r"\bneed\b", r"\bwant\b", r"\bmust\b", r"\brequire", r"\bimport\b", r"\bstripe\b",
            r"\bwebhook\b", r"\bmap\b", r"\bsearch\b", r"\bdomain\b", r"\bssl\b", r"\bemail\b",
            r"\bexport\b", r"\bplan\b", r"\blead\b", r"\bsso\b", r"\bapi\b", r"\bportal\b",
        ),
    )
    if not req_lines:
        req_lines = [s.strip() for s in re.split(r"[.\n]+", transcript_text) if len(s.strip()) > 20][:5]

    requirements = []
    seen = set()
    for line in req_lines:
        key = line[:60].lower()
        if key in seen:
            continue
        seen.add(key)
        idx = len(requirements) + 1
        title = line[:72].rstrip(".")
        priority = "must" if any(w in line.lower() for w in ("must", "critical", "need", "required")) else "should"
        requirements.append(
            {
                "id": f"REQ-{idx:02d}",
                "title": title,
                "description": line,
                "priority": priority,
                "source_quote": line,
            }
        )

    decisions = _extract_lines_matching(transcript_text, (r"\bdecided\b", r"\bagreed\b", r"\bconfirm", r"\bphase 1\b", r"\bapproved\b"))
    dependencies = _extract_lines_matching(transcript_text, (r"\bdepend", r"\bwaiting on\b", r"\brequire.*key\b", r"\bcloudflare\b", r"\bstripe account\b", r"\bcsv\b"))
    missing_info = _extract_lines_matching(transcript_text, (r"\?", r"\btbd\b", r"\bunclear\b", r"\bneed to check\b", r"\bnot sure\b"))
    if not missing_info:
        missing_info = ["Confirm exact target launch date and DNS registrar credentials."]

    return {
        "requirements": requirements[:12],
        "decisions": decisions[:6] or ["Use Brilliant Directories as the core directory platform."],
        "dependencies": dependencies[:6] or ["Client-provided Stripe API credentials and domain registrar access."],
        "missing_info": missing_info[:6],
        "model_used": claude["model"],
        "engine_mode": claude["mode"],
        "latency_ms": claude["latency_ms"],
        "cost_usd": claude["cost_usd"],
    }


# =========================================================================
# AGENT 2: Product Feasibility Agent (calls Task 1 Knowledge Brain over HTTP)
# =========================================================================
def run_product_feasibility_agent(
    requirements: List[Dict[str, Any]],
    kb_url: Optional[str] = None,
    model: Optional[str] = None,
) -> List[Dict[str, Any]]:
    findings = []
    for req in requirements:
        question = f"In Brilliant Directories, how feasible is this requirement and is it supported natively? {req['description']}"
        kb_res = query_knowledge_brain_http(question, kb_url=kb_url, model=model)
        citations = kb_res.get("citations", [])
        confidence = float(kb_res.get("confidence", 0.0))
        escalated = bool(kb_res.get("escalated", False))

        low_desc = req["description"].lower()
        if any(w in low_desc for w in ("kubernetes", "cobol", "blockchain", "transcoding", "mobile app native sso")):
            feasibility = "custom_extension"
            notes = "Requires external microservice or custom API bridge outside core BD admin settings."
        elif escalated or not citations:
            feasibility = "needs_verification"
            notes = kb_res.get("escalation_reason") or "Insufficient Knowledge Brain evidence; flagged for technical review."
        elif confidence >= 0.42:
            feasibility = "native_bd"
            notes = f"Supported via documented Brilliant Directories features ({citations[0]['title']})."
        else:
            feasibility = "configurable_bd"
            notes = f"Achievable via Brilliant Directories configuration & custom settings ({citations[0]['title']})."

        findings.append(
            {
                "req_id": req["id"],
                "title": req["title"],
                "feasibility": feasibility,
                "confidence": round(confidence, 3),
                "escalated": escalated,
                "notes": notes,
                "citations": [
                    {"title": c["title"], "url": c["url"], "similarity": c["similarity"]}
                    for c in citations[:2]
                ],
            }
        )
    return findings


# =========================================================================
# AGENT 3: Scope Agent
# =========================================================================
def run_scope_agent(
    project_name: str,
    requirements: List[Dict[str, Any]],
    feasibility: List[Dict[str, Any]],
    decisions: List[str],
    dependencies: List[str],
    model: Optional[str] = None,
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    feas_map = {f["req_id"]: f for f in feasibility}
    in_scope = []
    out_of_scope = []
    deliverables = []

    for req in requirements:
        f = feas_map.get(req["id"], {})
        status = f.get("feasibility", "configurable_bd")
        entry = {
            "req_id": req["id"],
            "title": req["title"],
            "feasibility": status,
            "priority": req.get("priority", "should"),
        }
        if status == "custom_extension" and req.get("priority") == "nice":
            out_of_scope.append(f"{req['id']}: {req['title']} (deferred external engineering)")
        else:
            in_scope.append(entry)
            deliverables.append(f"Configured & QA-verified implementation for {req['id']} ({req['title']})")

    if not out_of_scope:
        out_of_scope = [
            "Custom native iOS/Android mobile app binaries unless explicitly contracted in Phase 2.",
            "Ongoing paid media / SEO copywriting beyond technical sitemap setup.",
        ]

    system_prompt = (
        "You are Agent 3 (Scope Agent). Refine the Scope of Work JSON with keys: "
        '{"executive_summary": "...", "assumptions": ["..."], "risks": ["..."]}. Valid JSON only.'
    )
    claude = call_claude_json(
        system_prompt,
        f"Project: {project_name}\nIn Scope: {in_scope}\nDecisions: {decisions}\nDependencies: {dependencies}",
        model=model,
        api_key=api_key,
    )
    extra = claude["data"] if (claude["ok"] and isinstance(claude["data"], dict)) else {}

    return {
        "project_name": project_name,
        "executive_summary": extra.get(
            "executive_summary",
            f"Structured Brilliant Directories implementation scope for {project_name} covering {len(in_scope)} verified deliverables.",
        ),
        "in_scope": in_scope,
        "out_of_scope": out_of_scope,
        "deliverables": deliverables,
        "assumptions": extra.get(
            "assumptions",
            [
                "Client provides clean UTF-8 CSV exports and active Stripe/Google Maps API keys prior to sprint kickoff.",
                "All native Brilliant Directories workflows follow documented configuration paths.",
            ],
        ),
        "risks": extra.get(
            "risks",
            [
                "DNS propagation and SSL issuance may take up to 24 hours depending on registrar TTL.",
                "Unverified requirements flagged by Knowledge Brain require sandbox validation.",
            ],
        ),
    }


# =========================================================================
# AGENT 4: Estimation Agent (low, likely, high hours)
# =========================================================================
def run_estimation_agent(
    in_scope: List[Dict[str, Any]],
    model: Optional[str] = None,
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    items = []
    for item in in_scope:
        feas = item.get("feasibility", "configurable_bd")
        if feas == "native_bd":
            low, likely, high = 2, 4, 6
        elif feas == "configurable_bd":
            low, likely, high = 4, 7, 11
        elif feas == "needs_verification":
            low, likely, high = 6, 10, 16
        else:
            low, likely, high = 12, 18, 28

        items.append(
            {
                "req_id": item["req_id"],
                "title": item["title"],
                "feasibility": feas,
                "low_hours": low,
                "likely_hours": likely,
                "high_hours": high,
            }
        )

    # Include standard QA & launch readiness buffer
    items.append(
        {
            "req_id": "QA-01",
            "title": "End-to-End QA, DNS/SSL Cutover & Client Training",
            "feasibility": "native_bd",
            "low_hours": 4,
            "likely_hours": 6,
            "high_hours": 10,
        }
    )

    total_low = sum(i["low_hours"] for i in items)
    total_likely = sum(i["likely_hours"] for i in items)
    total_high = sum(i["high_hours"] for i in items)

    return {
        "line_items": items,
        "total_low_hours": total_low,
        "total_likely_hours": total_likely,
        "total_high_hours": total_high,
        "hourly_rate_usd": 145,
        "estimated_budget_range_usd": [total_low * 145, total_high * 145],
    }


# =========================================================================
# AGENT 5: Proposal & Review Agent + Follow-up Diff Engine
# =========================================================================
def run_proposal_agent(
    project_name: str,
    client_name: str,
    analyst: Dict[str, Any],
    feasibility: List[Dict[str, Any]],
    scope: Dict[str, Any],
    estimates: Dict[str, Any],
    model: Optional[str] = None,
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    req_lines = "\n".join(
        f"- **{r['req_id']} ({r['feasibility']})**: {r['title']} — {r['notes']}"
        for r in feasibility
    )
    est_lines = "\n".join(
        f"| {i['req_id']} | {i['title']} | {i['low_hours']}h | {i['likely_hours']}h | {i['high_hours']}h |"
        for i in estimates["line_items"]
    )

    fallback_md = f"""# Consulting Proposal: {project_name}
**Prepared for:** {client_name}
**Status:** Pending Human Consultant Approval

## 1. Executive Summary
{scope['executive_summary']}

## 2. Feasibility & Knowledge Brain Verification
{req_lines}

## 3. Effort Estimate (Hours)
| ID | Workstream | Low | Likely | High |
| :--- | :--- | ---: | ---: | ---: |
{est_lines}

**Total Effort:** {estimates['total_low_hours']}h (Low) / {estimates['total_likely_hours']}h (Likely) / {estimates['total_high_hours']}h (High)

## 4. Key Decisions & Open Questions
- **Decisions:** {'; '.join(analyst['decisions'])}
- **Dependencies:** {'; '.join(analyst['dependencies'])}
- **Missing Info Needed Before Kickoff:** {'; '.join(analyst['missing_info'])}
"""

    claude = call_claude_json(
        'You are Agent 5 (Proposal & Review Agent). Polish this proposal into crisp executive Markdown inside JSON {"proposal_markdown": "..."}. Keep all numbers and citations intact.',
        fallback_md,
        model=model,
        api_key=api_key,
    )
    proposal_md = fallback_md
    if claude["ok"] and isinstance(claude["data"], dict) and claude["data"].get("proposal_markdown"):
        proposal_md = claude["data"]["proposal_markdown"]

    return {
        "proposal_markdown": proposal_md,
        "approval_status": "pending_approval",
        "model_used": claude["model"],
        "engine_mode": claude["mode"],
    }


def run_five_agent_pipeline(
    project_name: str,
    client_name: str,
    transcript_text: str,
    kb_url: Optional[str] = None,
    model: Optional[str] = None,
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    analyst = run_transcript_analyst(transcript_text, model=model, api_key=api_key)
    feasibility = run_product_feasibility_agent(analyst["requirements"], kb_url=kb_url, model=model)
    scope = run_scope_agent(
        project_name,
        analyst["requirements"],
        feasibility,
        analyst["decisions"],
        analyst["dependencies"],
        model=model,
        api_key=api_key,
    )
    estimates = run_estimation_agent(scope["in_scope"], model=model, api_key=api_key)
    proposal = run_proposal_agent(
        project_name, client_name, analyst, feasibility, scope, estimates, model=model, api_key=api_key
    )
    return {
        "requirements": analyst["requirements"],
        "decisions": analyst["decisions"],
        "dependencies": analyst["dependencies"],
        "missing_info": analyst["missing_info"],
        "feasibility": feasibility,
        "scope": scope,
        "estimates": estimates,
        "proposal_markdown": proposal["proposal_markdown"],
        "approval_status": proposal["approval_status"],
        "model_used": proposal["model_used"],
        "engine_mode": proposal["engine_mode"],
    }


def _norm_tokens(text: str) -> set:
    return set(re.findall(r"[a-z0-9]{3,}", text.lower())) - {"the", "and", "for", "with", "that", "this", "from", "into"}


def compare_scope_versions(
    baseline_analysis: Dict[str, Any],
    followup_analysis: Dict[str, Any],
) -> Dict[str, Any]:
    base_reqs = baseline_analysis.get("requirements", [])
    next_reqs = followup_analysis.get("requirements", [])

    matched_base = set()
    matched_next = set()
    modified = []

    for ni, nr in enumerate(next_reqs):
        ntok = _norm_tokens(nr["title"] + " " + nr["description"])
        best_bi = None
        best_jaccard = 0.0
        for bi, br in enumerate(base_reqs):
            if bi in matched_base:
                continue
            btok = _norm_tokens(br["title"] + " " + br["description"])
            union = len(ntok | btok)
            score = (len(ntok & btok) / union) if union else 0.0
            if score > best_jaccard:
                best_jaccard = score
                best_bi = bi

        if best_bi is not None and best_jaccard >= 0.34:
            matched_base.add(best_bi)
            matched_next.add(ni)
            br = base_reqs[best_bi]
            if best_jaccard < 0.88 or nr.get("priority") != br.get("priority"):
                modified.append(
                    {
                        "baseline_req_id": br["id"],
                        "followup_req_id": nr["id"],
                        "before": br["description"],
                        "after": nr["description"],
                        "similarity": round(best_jaccard, 2),
                    }
                )

    added = [nr for ni, nr in enumerate(next_reqs) if ni not in matched_next]
    removed = [br for bi, br in enumerate(base_reqs) if bi not in matched_base]

    b_est = baseline_analysis.get("estimates", {})
    f_est = followup_analysis.get("estimates", {})
    hours_delta = {
        "low_delta": int(f_est.get("total_low_hours", 0)) - int(b_est.get("total_low_hours", 0)),
        "likely_delta": int(f_est.get("total_likely_hours", 0)) - int(b_est.get("total_likely_hours", 0)),
        "high_delta": int(f_est.get("total_high_hours", 0)) - int(b_est.get("total_high_hours", 0)),
    }

    summary = (
        f"Scope Change Report: {len(added)} added, {len(removed)} removed, "
        f"{len(modified)} modified requirement(s). "
        f"Likely effort impact: {hours_delta['likely_delta']:+d} hours."
    )

    return {
        "added": added,
        "removed": removed,
        "modified": modified,
        "hours_delta": hours_delta,
        "summary": summary,
    }
