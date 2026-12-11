import os
from typing import Any, Dict, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .agents import compare_scope_versions, run_five_agent_pipeline
from .db import ScopeStore

store = ScopeStore()


class CreateProjectRequest(BaseModel):
    name: str = Field(min_length=2)
    client_name: str = Field(min_length=2)
    title: str = "Discovery Kickoff Meeting"
    transcript_text: str = Field(min_length=20)
    meeting_type: str = "discovery"
    model: Optional[str] = None


class FollowupRequest(BaseModel):
    title: str = "Follow-up Scope Review Meeting"
    transcript_text: str = Field(min_length=20)
    model: Optional[str] = None


class ApproveProposalRequest(BaseModel):
    approval_status: str = Field(pattern="^(approved|changes_requested)$")
    reviewer_notes: str = ""


app = FastAPI(title="AI Tech Consultant — Task 3 Meeting to Scope", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> Dict[str, Any]:
    key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    projects = store.list_projects()
    return {
        "status": "ok",
        "service": "task3-meeting-to-scope",
        "database_mode": "postgresql" if store.use_postgres else "sqlite-fallback",
        "claude_configured": bool(key and not key.startswith("MY_")),
        "projects_count": len(projects),
    }


@app.get("/api/scope/projects")
def list_projects() -> Dict[str, Any]:
    return {"projects": store.list_projects()}


@app.post("/api/scope/projects")
def create_project(req: CreateProjectRequest) -> Dict[str, Any]:
    analysis = run_five_agent_pipeline(req.name, req.client_name, req.transcript_text, model=req.model)
    project = store.create_project_with_analysis(
        req.name, req.client_name, req.title, req.transcript_text, req.meeting_type, analysis
    )
    return {"project": project}


@app.post("/api/scope/projects/upload")
async def upload_transcript_file(
    name: str = Form(...),
    client_name: str = Form(...),
    title: str = Form("Uploaded Discovery Transcript"),
    file: UploadFile = File(...),
) -> Dict[str, Any]:
    raw = (await file.read()).decode("utf-8", "ignore")
    if len(raw.strip()) < 20:
        raise HTTPException(status_code=400, detail="Uploaded transcript file is too short")
    analysis = run_five_agent_pipeline(name, client_name, raw)
    project = store.create_project_with_analysis(name, client_name, title, raw, "discovery", analysis)
    return {"project": project}


@app.post("/api/scope/projects/{project_id}/followup")
def process_followup(project_id: int, req: FollowupRequest) -> Dict[str, Any]:
    project = store.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    baseline_id = project.get("approved_analysis_id") or (
        project["analyses"][0]["id"] if project["analyses"] else None
    )
    if not baseline_id:
        raise HTTPException(status_code=400, detail="Project has no baseline analysis to compare against")

    baseline = store.get_analysis(baseline_id)
    followup_data = run_five_agent_pipeline(
        project["name"], project["client_name"], req.transcript_text, model=req.model
    )
    followup_saved = store.add_followup_analysis(project_id, req.title, req.transcript_text, followup_data)
    diff = compare_scope_versions(baseline, followup_saved)
    report = store.save_change_report(project_id, baseline_id, followup_saved["id"], diff)
    return {
        "project": store.get_project(project_id),
        "followup_analysis": followup_saved,
        "change_report": report,
    }


@app.post("/api/scope/analyses/{analysis_id}/approve")
def approve_proposal(analysis_id: int, req: ApproveProposalRequest) -> Dict[str, Any]:
    updated = store.approve_analysis(analysis_id, req.approval_status, req.reviewer_notes)
    if not updated:
        raise HTTPException(status_code=404, detail="Analysis not found")
    return {"analysis": updated}
