import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict
from urllib.parse import urlparse

from .agents import compare_scope_versions, run_five_agent_pipeline
from .db import ScopeStore

store = ScopeStore()


class MeetingScopeHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: Dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw) if raw else {}

    def log_message(self, format: str, *args: Any) -> None:
        return

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/health":
            key = os.getenv("ANTHROPIC_API_KEY", "").strip()
            self._send_json(
                200,
                {
                    "status": "ok",
                    "service": "task3-meeting-to-scope",
                    "database_mode": "postgresql" if store.use_postgres else "sqlite-fallback",
                    "claude_configured": bool(key and not key.startswith("MY_")),
                    "projects_count": len(store.list_projects()),
                },
            )
            return
        if path == "/api/scope/projects":
            self._send_json(200, {"projects": store.list_projects()})
            return
        self._send_json(404, {"error": f"Not found: {path}"})

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            body = self._read_json()
            if path == "/api/scope/projects":
                name = str(body.get("name", "")).strip()
                client_name = str(body.get("client_name", "")).strip()
                title = str(body.get("title", "Discovery Kickoff Meeting")).strip()
                transcript_text = str(body.get("transcript_text", "")).strip()
                if not name or not client_name or len(transcript_text) < 20:
                    self._send_json(400, {"error": "name, client_name, and transcript_text (>=20 chars) are required"})
                    return
                analysis = run_five_agent_pipeline(name, client_name, transcript_text, model=body.get("model"))
                project = store.create_project_with_analysis(
                    name, client_name, title, transcript_text, str(body.get("meeting_type", "discovery")), analysis
                )
                self._send_json(201, {"project": project})
                return

            m_follow = re.match(r"^/api/scope/projects/(\d+)/followup$", path)
            if m_follow:
                pid = int(m_follow.group(1))
                project = store.get_project(pid)
                if not project:
                    self._send_json(404, {"error": "Project not found"})
                    return
                baseline_id = project.get("approved_analysis_id") or (
                    project["analyses"][0]["id"] if project["analyses"] else None
                )
                if not baseline_id:
                    self._send_json(400, {"error": "No baseline analysis found"})
                    return
                baseline = store.get_analysis(baseline_id)
                transcript_text = str(body.get("transcript_text", "")).strip()
                title = str(body.get("title", "Follow-up Meeting")).strip()
                followup_data = run_five_agent_pipeline(
                    project["name"], project["client_name"], transcript_text, model=body.get("model")
                )
                followup_saved = store.add_followup_analysis(pid, title, transcript_text, followup_data)
                diff = compare_scope_versions(baseline, followup_saved)
                report = store.save_change_report(pid, baseline_id, followup_saved["id"], diff)
                self._send_json(
                    200,
                    {"project": store.get_project(pid), "followup_analysis": followup_saved, "change_report": report},
                )
                return

            m_approve = re.match(r"^/api/scope/analyses/(\d+)/approve$", path)
            if m_approve:
                aid = int(m_approve.group(1))
                status = str(body.get("approval_status", ""))
                if status not in ("approved", "changes_requested"):
                    self._send_json(400, {"error": "approval_status must be approved or changes_requested"})
                    return
                updated = store.approve_analysis(aid, status, str(body.get("reviewer_notes", "")))
                if not updated:
                    self._send_json(404, {"error": "Analysis not found"})
                    return
                self._send_json(200, {"analysis": updated})
                return

            self._send_json(404, {"error": f"Not found: {path}"})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})


def run_server(port: int = int(os.getenv("TASK3_PORT", os.getenv("PORT", "8003")))) -> None:
    server = ThreadingHTTPServer(("127.0.0.1", port), MeetingScopeHandler)
    print(f"Task 3 Meeting to Scope listening on http://127.0.0.1:{port}", flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
