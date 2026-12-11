import json
import os
import sqlite3
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

try:
    import psycopg  # type: ignore
except ImportError:
    psycopg = None


class ScopeStore:
    """Stores consulting projects, meeting transcripts, 5-agent scope analyses, and change reports."""

    def __init__(self, database_url: Optional[str] = None, sqlite_path: Optional[str] = None) -> None:
        self.database_url = (database_url if database_url is not None else os.getenv("DATABASE_URL", "")).strip()
        self.sqlite_path = sqlite_path or os.getenv(
            "TASK3_DB_PATH",
            os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "meeting_scope.db"),
        )
        self.use_postgres = bool(self.database_url.startswith("postgres") and psycopg is not None)
        self._init_schema()

    def _connect_sqlite(self) -> sqlite3.Connection:
        os.makedirs(os.path.dirname(self.sqlite_path), exist_ok=True)
        conn = sqlite3.connect(self.sqlite_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _connect_pg(self):
        return psycopg.connect(self.database_url)

    def _init_schema(self) -> None:
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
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
                            meeting_type TEXT NOT NULL DEFAULT 'discovery',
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
                            approval_status TEXT NOT NULL DEFAULT 'pending_approval',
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
                        """
                    )
                conn.commit()
            return

        with self._connect_sqlite() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS scope_projects (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    client_name TEXT NOT NULL,
                    approved_analysis_id INTEGER,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS meeting_transcripts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id INTEGER NOT NULL REFERENCES scope_projects(id) ON DELETE CASCADE,
                    meeting_type TEXT NOT NULL DEFAULT 'discovery',
                    title TEXT NOT NULL,
                    transcript_text TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS scope_analyses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id INTEGER NOT NULL REFERENCES scope_projects(id) ON DELETE CASCADE,
                    transcript_id INTEGER NOT NULL REFERENCES meeting_transcripts(id) ON DELETE CASCADE,
                    requirements_json TEXT NOT NULL,
                    decisions_json TEXT NOT NULL,
                    dependencies_json TEXT NOT NULL,
                    missing_info_json TEXT NOT NULL,
                    feasibility_json TEXT NOT NULL,
                    scope_json TEXT NOT NULL,
                    estimates_json TEXT NOT NULL,
                    proposal_markdown TEXT NOT NULL,
                    approval_status TEXT NOT NULL DEFAULT 'pending_approval',
                    reviewer_notes TEXT DEFAULT '',
                    model_used TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    approved_at TEXT
                );
                CREATE TABLE IF NOT EXISTS scope_change_reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id INTEGER NOT NULL REFERENCES scope_projects(id) ON DELETE CASCADE,
                    baseline_analysis_id INTEGER NOT NULL REFERENCES scope_analyses(id) ON DELETE CASCADE,
                    followup_analysis_id INTEGER NOT NULL REFERENCES scope_analyses(id) ON DELETE CASCADE,
                    added_json TEXT NOT NULL,
                    removed_json TEXT NOT NULL,
                    modified_json TEXT NOT NULL,
                    hours_delta_json TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )
            conn.commit()

    def create_project_with_analysis(
        self, name: str, client_name: str, title: str, transcript_text: str, meeting_type: str, analysis: Dict[str, Any]
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc).isoformat()
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "INSERT INTO scope_projects (name, client_name) VALUES (%s, %s) RETURNING id",
                        (name, client_name),
                    )
                    project_id = int(cur.fetchone()[0])
                    cur.execute(
                        "INSERT INTO meeting_transcripts (project_id, meeting_type, title, transcript_text) VALUES (%s, %s, %s, %s) RETURNING id",
                        (project_id, meeting_type, title, transcript_text),
                    )
                    transcript_id = int(cur.fetchone()[0])
                    analysis_id = self._insert_analysis_pg(cur, project_id, transcript_id, analysis)
                conn.commit()
                return self.get_project(project_id)

        with self._connect_sqlite() as conn:
            cur = conn.execute(
                "INSERT INTO scope_projects (name, client_name, created_at) VALUES (?, ?, ?)",
                (name, client_name, now),
            )
            project_id = int(cur.lastrowid)
            cur = conn.execute(
                "INSERT INTO meeting_transcripts (project_id, meeting_type, title, transcript_text, created_at) VALUES (?, ?, ?, ?, ?)",
                (project_id, meeting_type, title, transcript_text, now),
            )
            transcript_id = int(cur.lastrowid)
            self._insert_analysis_sqlite(conn, project_id, transcript_id, analysis, now)
            conn.commit()
        return self.get_project(project_id)

    def add_followup_analysis(
        self, project_id: int, title: str, transcript_text: str, analysis: Dict[str, Any]
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc).isoformat()
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "INSERT INTO meeting_transcripts (project_id, meeting_type, title, transcript_text) VALUES (%s, 'followup', %s, %s) RETURNING id",
                        (project_id, title, transcript_text),
                    )
                    transcript_id = int(cur.fetchone()[0])
                    analysis_id = self._insert_analysis_pg(cur, project_id, transcript_id, analysis)
                conn.commit()
                return self.get_analysis(analysis_id)

        with self._connect_sqlite() as conn:
            cur = conn.execute(
                "INSERT INTO meeting_transcripts (project_id, meeting_type, title, transcript_text, created_at) VALUES (?, 'followup', ?, ?, ?)",
                (project_id, title, transcript_text, now),
            )
            transcript_id = int(cur.lastrowid)
            analysis_id = self._insert_analysis_sqlite(conn, project_id, transcript_id, analysis, now)
            conn.commit()
        return self.get_analysis(analysis_id)

    def _insert_analysis_pg(self, cur, project_id: int, transcript_id: int, analysis: Dict[str, Any]) -> int:
        cur.execute(
            """
            INSERT INTO scope_analyses (project_id, transcript_id, requirements_json, decisions_json, dependencies_json,
                                        missing_info_json, feasibility_json, scope_json, estimates_json, proposal_markdown,
                                        approval_status, model_used)
            VALUES (%s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s, %s, %s)
            RETURNING id
            """,
            (
                project_id,
                transcript_id,
                json.dumps(analysis["requirements"]),
                json.dumps(analysis["decisions"]),
                json.dumps(analysis["dependencies"]),
                json.dumps(analysis["missing_info"]),
                json.dumps(analysis["feasibility"]),
                json.dumps(analysis["scope"]),
                json.dumps(analysis["estimates"]),
                analysis["proposal_markdown"],
                analysis.get("approval_status", "pending_approval"),
                f"{analysis.get('model_used', '')} ({analysis.get('engine_mode', '')})",
            ),
        )
        return int(cur.fetchone()[0])

    def _insert_analysis_sqlite(self, conn: sqlite3.Connection, project_id: int, transcript_id: int, analysis: Dict[str, Any], now: str) -> int:
        cur = conn.execute(
            """
            INSERT INTO scope_analyses (project_id, transcript_id, requirements_json, decisions_json, dependencies_json,
                                        missing_info_json, feasibility_json, scope_json, estimates_json, proposal_markdown,
                                        approval_status, model_used, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                project_id,
                transcript_id,
                json.dumps(analysis["requirements"]),
                json.dumps(analysis["decisions"]),
                json.dumps(analysis["dependencies"]),
                json.dumps(analysis["missing_info"]),
                json.dumps(analysis["feasibility"]),
                json.dumps(analysis["scope"]),
                json.dumps(analysis["estimates"]),
                analysis["proposal_markdown"],
                analysis.get("approval_status", "pending_approval"),
                f"{analysis.get('model_used', '')} ({analysis.get('engine_mode', '')})",
                now,
            ),
        )
        return int(cur.lastrowid)

    def _map_analysis(self, r: Dict[str, Any]) -> Dict[str, Any]:
        def parse_j(v):
            return json.loads(v) if isinstance(v, str) else v

        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "transcript_id": r["transcript_id"],
            "requirements": parse_j(r["requirements_json"]),
            "decisions": parse_j(r["decisions_json"]),
            "dependencies": parse_j(r["dependencies_json"]),
            "missing_info": parse_j(r["missing_info_json"]),
            "feasibility": parse_j(r["feasibility_json"]),
            "scope": parse_j(r["scope_json"]),
            "estimates": parse_j(r["estimates_json"]),
            "proposal_markdown": r["proposal_markdown"],
            "approval_status": r["approval_status"],
            "reviewer_notes": r.get("reviewer_notes", ""),
            "model_used": r.get("model_used", ""),
            "created_at": r["created_at"].isoformat() if hasattr(r["created_at"], "isoformat") else r["created_at"],
            "approved_at": r["approved_at"].isoformat() if hasattr(r.get("approved_at"), "isoformat") else r.get("approved_at"),
        }

    def get_analysis(self, analysis_id: int) -> Optional[Dict[str, Any]]:
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT row_to_json(a) FROM scope_analyses a WHERE id = %s", (analysis_id,))
                    row = cur.fetchone()
                    return self._map_analysis(row[0]) if row else None
        with self._connect_sqlite() as conn:
            row = conn.execute("SELECT * FROM scope_analyses WHERE id = ?", (analysis_id,)).fetchone()
            return self._map_analysis(dict(row)) if row else None

    def approve_analysis(self, analysis_id: int, status: str, notes: str = "") -> Optional[Dict[str, Any]]:
        now = datetime.now(timezone.utc).isoformat()
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE scope_analyses SET approval_status = %s, reviewer_notes = %s,
                            approved_at = CASE WHEN %s = 'approved' THEN NOW() ELSE approved_at END
                        WHERE id = %s RETURNING project_id
                        """,
                        (status, notes, status, analysis_id),
                    )
                    row = cur.fetchone()
                    if not row:
                        return None
                    if status == "approved":
                        cur.execute(
                            "UPDATE scope_projects SET approved_analysis_id = %s WHERE id = %s",
                            (analysis_id, row[0]),
                        )
                conn.commit()
            return self.get_analysis(analysis_id)

        with self._connect_sqlite() as conn:
            row = conn.execute("SELECT project_id FROM scope_analyses WHERE id = ?", (analysis_id,)).fetchone()
            if not row:
                return None
            conn.execute(
                "UPDATE scope_analyses SET approval_status = ?, reviewer_notes = ?, approved_at = ? WHERE id = ?",
                (status, notes, now if status == "approved" else None, analysis_id),
            )
            if status == "approved":
                conn.execute(
                    "UPDATE scope_projects SET approved_analysis_id = ? WHERE id = ?",
                    (analysis_id, row["project_id"]),
                )
            conn.commit()
        return self.get_analysis(analysis_id)

    def save_change_report(
        self, project_id: int, baseline_id: int, followup_id: int, diff: Dict[str, Any]
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc).isoformat()
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO scope_change_reports (project_id, baseline_analysis_id, followup_analysis_id,
                                                          added_json, removed_json, modified_json, hours_delta_json, summary)
                        VALUES (%s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s)
                        RETURNING id
                        """,
                        (
                            project_id, baseline_id, followup_id,
                            json.dumps(diff["added"]), json.dumps(diff["removed"]),
                            json.dumps(diff["modified"]), json.dumps(diff["hours_delta"]),
                            diff["summary"],
                        ),
                    )
                    rep_id = int(cur.fetchone()[0])
                conn.commit()
                return {"id": rep_id, "project_id": project_id, "baseline_analysis_id": baseline_id, "followup_analysis_id": followup_id, **diff, "created_at": now}

        with self._connect_sqlite() as conn:
            cur = conn.execute(
                """
                INSERT INTO scope_change_reports (project_id, baseline_analysis_id, followup_analysis_id,
                                                  added_json, removed_json, modified_json, hours_delta_json, summary, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    project_id, baseline_id, followup_id,
                    json.dumps(diff["added"]), json.dumps(diff["removed"]),
                    json.dumps(diff["modified"]), json.dumps(diff["hours_delta"]),
                    diff["summary"], now,
                ),
            )
            conn.commit()
            return {"id": int(cur.lastrowid), "project_id": project_id, "baseline_analysis_id": baseline_id, "followup_analysis_id": followup_id, **diff, "created_at": now}

    def get_project(self, project_id: int) -> Optional[Dict[str, Any]]:
        projects = self.list_projects()
        return next((p for p in projects if p["id"] == project_id), None)

    def list_projects(self) -> List[Dict[str, Any]]:
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT id, name, client_name, approved_analysis_id, created_at FROM scope_projects ORDER BY id DESC")
                    projs = cur.fetchall()
                    result = []
                    for p in projs:
                        pid = p[0]
                        cur.execute("SELECT id, project_id, meeting_type, title, transcript_text, created_at FROM meeting_transcripts WHERE project_id = %s ORDER BY id ASC", (pid,))
                        transcripts = [
                            {"id": t[0], "project_id": t[1], "meeting_type": t[2], "title": t[3], "transcript_text": t[4], "created_at": t[5].isoformat()}
                            for t in cur.fetchall()
                        ]
                        cur.execute("SELECT row_to_json(a) FROM scope_analyses a WHERE project_id = %s ORDER BY id ASC", (pid,))
                        analyses = [self._map_analysis(r[0]) for r in cur.fetchall()]
                        cur.execute("SELECT id, project_id, baseline_analysis_id, followup_analysis_id, added_json, removed_json, modified_json, hours_delta_json, summary, created_at FROM scope_change_reports WHERE project_id = %s ORDER BY id DESC", (pid,))
                        reports = [
                            {
                                "id": r[0], "project_id": r[1], "baseline_analysis_id": r[2], "followup_analysis_id": r[3],
                                "added": r[4], "removed": r[5], "modified": r[6], "hours_delta": r[7], "summary": r[8],
                                "created_at": r[9].isoformat(),
                            }
                            for r in cur.fetchall()
                        ]
                        result.append({
                            "id": pid, "name": p[1], "client_name": p[2], "approved_analysis_id": p[3],
                            "created_at": p[4].isoformat(), "transcripts": transcripts, "analyses": analyses, "change_reports": reports,
                        })
                    return result

        with self._connect_sqlite() as conn:
            projs = [dict(r) for r in conn.execute("SELECT * FROM scope_projects ORDER BY id DESC").fetchall()]
            for p in projs:
                pid = p["id"]
                p["transcripts"] = [dict(r) for r in conn.execute("SELECT * FROM meeting_transcripts WHERE project_id = ? ORDER BY id ASC", (pid,)).fetchall()]
                p["analyses"] = [self._map_analysis(dict(r)) for r in conn.execute("SELECT * FROM scope_analyses WHERE project_id = ? ORDER BY id ASC", (pid,)).fetchall()]
                reps = [dict(r) for r in conn.execute("SELECT * FROM scope_change_reports WHERE project_id = ? ORDER BY id DESC", (pid,)).fetchall()]
                p["change_reports"] = [
                    {
                        "id": r["id"], "project_id": r["project_id"],
                        "baseline_analysis_id": r["baseline_analysis_id"],
                        "followup_analysis_id": r["followup_analysis_id"],
                        "added": json.loads(r["added_json"]),
                        "removed": json.loads(r["removed_json"]),
                        "modified": json.loads(r["modified_json"]),
                        "hours_delta": json.loads(r["hours_delta_json"]),
                        "summary": r["summary"],
                        "created_at": r["created_at"],
                    }
                    for r in reps
                ]
        return projs
