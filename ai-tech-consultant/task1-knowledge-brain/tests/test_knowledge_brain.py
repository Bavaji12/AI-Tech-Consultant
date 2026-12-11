import os
import tempfile
import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.chunker import chunk_article
from app.crawler import is_safe_public_url, parse_article_html
from app.db import KnowledgeStore
from app.rag import answer_question, ingest_parsed_article


SAMPLE_HTML = """
<html>
  <head><title>How To Import Categories Via CSV File</title></head>
  <body>
    <nav class="breadcrumb"><a href="/support/home">Home</a> > <a href="/support/solutions/1">Member Management</a></nav>
    <h1 class="post-title heading">How To Import Categories Via CSV File</h1>
    <article class="article-body">
      <h2>Preparing Your CSV File</h2>
      <p>Navigate to Members &gt; Member Categories and download the sample CSV template.</p>
      <table>
        <tr><th>Column</th><th>Required</th><th>Description</th></tr>
        <tr><td>top_category</td><td>Yes</td><td>Primary category name</td></tr>
        <tr><td>sub_category</td><td>No</td><td>Optional secondary level</td></tr>
      </table>
      <h2>Uploading Categories</h2>
      <p>Click Import Categories and upload your UTF-8 CSV file.</p>
      <img src="https://s3.amazonaws.com/cdn.freshdesk.com/data/helpdesk/attachments/sample-import.png" alt="Import Categories button in Members menu" />
    </article>
  </body>
</html>
"""


class KnowledgeBrainTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp.name, "test_kb.db")
        self.store = KnowledgeStore(database_url="", sqlite_path=self.db_path)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_ssrf_url_guard(self) -> None:
        self.assertTrue(is_safe_public_url("https://support.brilliantdirectories.com/support/sitemap.xml", {"support.brilliantdirectories.com"}))
        self.assertFalse(is_safe_public_url("http://127.0.0.1:8001/secret"))
        self.assertFalse(is_safe_public_url("http://169.254.169.254/latest/meta-data"))
        self.assertFalse(is_safe_public_url("file:///etc/passwd"))

    def test_html_table_and_screenshot_extraction(self) -> None:
        parsed = parse_article_html(
            SAMPLE_HTML,
            "https://support.brilliantdirectories.com/support/solutions/articles/5000558401-how-to-import-categories-via-csv-file",
        )
        self.assertEqual(parsed["title"], "How To Import Categories Via CSV File")
        self.assertEqual(parsed["category"], "Member Management")
        self.assertEqual(len(parsed["tables"]), 1)
        self.assertIn("top_category", parsed["tables"][0]["markdown"])
        self.assertEqual(len(parsed["screenshots"]), 1)
        self.assertEqual(parsed["screenshots"][0]["section"], "Uploading Categories")

    def test_chunking_ingest_incremental_skip_and_rag_citations(self) -> None:
        parsed = parse_article_html(
            SAMPLE_HTML,
            "https://support.brilliantdirectories.com/support/solutions/articles/5000558401-how-to-import-categories-via-csv-file",
        )
        # Skip network download for fake image during unit test
        res1 = ingest_parsed_article(self.store, parsed, process_screenshots=False)
        self.assertEqual(res1["status"], "processed")
        self.assertGreaterEqual(res1["chunks_created"], 3)

        # Second ingest with identical content must skip unchanged (daily incremental check)
        res2 = ingest_parsed_article(self.store, parsed, process_screenshots=False)
        self.assertEqual(res2["status"], "skipped_unchanged")

        # Query grounded answer with citations
        ans = answer_question(
            self.store,
            "How do I import categories using a CSV file and which column is required?",
            caller="test_suite",
            api_key="",
        )
        self.assertFalse(ans["escalated"])
        self.assertGreaterEqual(len(ans["citations"]), 1)
        self.assertIn("5000558401", ans["citations"][0]["url"])

    def test_escalation_on_out_of_scope_question(self) -> None:
        parsed = parse_article_html(
            SAMPLE_HTML,
            "https://support.brilliantdirectories.com/support/solutions/articles/5000558401-how-to-import-categories-via-csv-file",
        )
        ingest_parsed_article(self.store, parsed, process_screenshots=False)
        ans = answer_question(
            self.store,
            "What is the nuclear fission coolant pressure limit for a Boeing 747 jet engine?",
            caller="inbox_agent",
            api_key="",
        )
        self.assertTrue(ans["escalated"])
        self.assertIsNotNone(ans["escalation_id"])
        escalations = self.store.list_escalations()
        self.assertEqual(len(escalations), 1)
        self.assertEqual(escalations[0]["caller_service"], "inbox_agent")
        resolved = self.store.resolve_escalation(escalations[0]["id"], "Out of scope; replied manually.")
        self.assertEqual(resolved["status"], "resolved")


if __name__ == "__main__":
    unittest.main(verbosity=2)
