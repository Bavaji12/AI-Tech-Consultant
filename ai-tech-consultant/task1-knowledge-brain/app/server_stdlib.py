import hashlib
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict
from urllib.parse import urlparse

from .config import settings
from .db import KnowledgeStore
from .rag import answer_question, ingest_parsed_article, run_sitemap_crawl
from .scheduler import DailyKnowledgeScheduler

store = KnowledgeStore()
scheduler = DailyKnowledgeScheduler(store)


class KnowledgeBrainHandler(BaseHTTPRequestHandler):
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
        if path in ("/health", "/api/v1/stats"):
            key = os.getenv("ANTHROPIC_API_KEY", "").strip()
            self._send_json(
                200,
                {
                    "status": "ok",
                    "service": "task1-knowledge-brain",
                    "claude_configured": bool(key and not key.startswith("MY_")),
                    **store.get_stats(),
                },
            )
            return
        if path == "/api/v1/articles":
            self._send_json(200, {"articles": store.list_articles()})
            return
        if path == "/api/v1/escalations":
            self._send_json(200, {"escalations": store.list_escalations()})
            return
        self._send_json(404, {"error": f"Not found: {path}"})

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            body = self._read_json()
            if path == "/api/v1/crawl":
                res = run_sitemap_crawl(
                    store,
                    max_articles=int(body.get("max_articles", 6)),
                    process_screenshots=bool(body.get("process_screenshots", True)),
                    trigger_type=str(body.get("trigger_type", "manual")),
                )
                self._send_json(200, res)
                return
            if path == "/api/v1/articles/ingest":
                title = str(body["title"])
                content_text = str(body["content_text"])
                digest = hashlib.sha256(f"{title}|{content_text}".encode("utf-8")).hexdigest()
                article = {
                    "url": str(body["url"]),
                    "title": title,
                    "category": str(body.get("category", "General")),
                    "content_text": content_text,
                    "sections": [{"heading": "Overview", "text": content_text}],
                    "headings": body.get("headings", []),
                    "tables": body.get("tables", []),
                    "screenshots": body.get("screenshots", []),
                    "content_hash": digest,
                }
                res = ingest_parsed_article(
                    store,
                    article,
                    process_screenshots=bool(body.get("process_screenshots", False)),
                    force=True,
                )
                self._send_json(200, res)
                return
            if path == "/api/v1/search":
                query = str(body.get("query", "")).strip()
                if len(query) < 2:
                    self._send_json(400, {"error": "query must be at least 2 characters"})
                    return
                top_k = int(body.get("top_k", 5))
                self._send_json(200, {"query": query, "results": store.search_chunks(query, top_k=top_k)})
                return
            if path == "/api/v1/query":
                question = str(body.get("question", "")).strip()
                if len(question) < 2:
                    self._send_json(400, {"error": "question must be at least 2 characters"})
                    return
                res = answer_question(
                    store,
                    question=question,
                    top_k=int(body.get("top_k", 5)),
                    caller=str(body.get("caller", "user")),
                    model=body.get("model"),
                )
                self._send_json(200, res)
                return
            if path == "/api/v1/schedule/daily":
                self._send_json(200, scheduler.trigger_now())
                return
            self._send_json(404, {"error": f"Not found: {path}"})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def do_PATCH(self) -> None:
        path = urlparse(self.path).path
        m = re.match(r"^/api/v1/escalations/(\d+)$", path)
        if not m:
            self._send_json(404, {"error": f"Not found: {path}"})
            return
        try:
            body = self._read_json()
            esc_id = int(m.group(1))
            notes = str(body.get("resolution_notes", "")).strip()
            updated = store.resolve_escalation(esc_id, notes)
            if not updated:
                self._send_json(404, {"error": "Escalation not found"})
                return
            self._send_json(200, {"escalation": updated})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})


def run_server(port: int = settings.port) -> None:
    scheduler.start()
    server = ThreadingHTTPServer(("127.0.0.1", port), KnowledgeBrainHandler)
    print(f"Task 1 Knowledge Brain listening on http://127.0.0.1:{port}", flush=True)
    try:
        server.serve_forever()
    finally:
        scheduler.stop()
        server.server_close()


if __name__ == "__main__":
    run_server()
