import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.agents import compare_scope_versions, run_five_agent_pipeline
from app.db import ScopeStore


class _MockKBHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def do_POST(self):
        if self.path == "/api/v1/query":
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            q = body.get("question", "").lower()
            is_oos = "kubernetes" in q or "cobol" in q
            resp = {
                "question": q,
                "answer": "Documented BD support." if not is_oos else "No docs found.",
                "confidence": 0.05 if is_oos else 0.72,
                "escalated": is_oos,
                "citations": [] if is_oos else [
                    {
                        "title": "Brilliant Directories Documentation",
                        "url": "https://support.brilliantdirectories.com/support/solutions/articles/5000558475",
                        "similarity": 0.72,
                    }
                ],
            }
            payload = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)


class MeetingToScopeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.mock_kb = HTTPServer(("127.0.0.1", 0), _MockKBHandler)
        cls.kb_url = f"http://127.0.0.1:{cls.mock_kb.server_address[1]}"
        cls.thread = threading.Thread(target=cls.mock_kb.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.mock_kb.shutdown()
        cls.mock_kb.server_close()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.store = ScopeStore(database_url="", sqlite_path=os.path.join(self.tmp.name, "scope.db"))

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_five_agent_pipeline_and_proposal_approval_gate(self) -> None:
        transcript = """
        Client (Sarah): We need to import 2,000 member listings via CSV from WordPress.
        Client (Sarah): We also want Stripe recurring membership plans with a 14-day trial.
        Consultant: Agreed for Phase 1. Waiting on Stripe API keys from finance.
        Client (Sarah): Can we launch before January 15?
        """
        result = run_five_agent_pipeline(
            "Metro Chamber Directory", "Metro Chamber", transcript, kb_url=self.kb_url, api_key=""
        )
        self.assertGreaterEqual(len(result["requirements"]), 2)
        self.assertEqual(result["approval_status"], "pending_approval")
        self.assertGreaterEqual(len(result["feasibility"]), 2)
        self.assertTrue(any(f["citations"] for f in result["feasibility"]))
        est = result["estimates"]
        self.assertLessEqual(est["total_low_hours"], est["total_likely_hours"])
        self.assertLessEqual(est["total_likely_hours"], est["total_high_hours"])

        proj = self.store.create_project_with_analysis(
            "Metro Chamber Directory", "Metro Chamber", "Discovery Call", transcript, "discovery", result
        )
        analysis_id = proj["analyses"][0]["id"]
        self.assertEqual(proj["analyses"][0]["approval_status"], "pending_approval")
        approved = self.store.approve_analysis(analysis_id, "approved", "Approved for client delivery.")
        self.assertEqual(approved["approval_status"], "approved")

    def test_followup_scope_diff_change_report(self) -> None:
        t1 = """
        Client: We need CSV member import for 500 businesses.
        Client: We need Google Maps radius search on the homepage.
        """
        t2 = """
        Client: We need CSV member import for 500 businesses.
        Client: We must integrate Zapier webhooks to sync new signups to Salesforce.
        """
        a1 = run_five_agent_pipeline("Demo", "Client A", t1, kb_url=self.kb_url, api_key="")
        a2 = run_five_agent_pipeline("Demo", "Client A", t2, kb_url=self.kb_url, api_key="")
        diff = compare_scope_versions(a1, a2)
        self.assertGreaterEqual(len(diff["added"]), 1)
        self.assertGreaterEqual(len(diff["removed"]), 1)
        self.assertIn("Scope Change Report:", diff["summary"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
