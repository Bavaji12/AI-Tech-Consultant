import json
import os
import sqlite3
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .config import settings
from .embeddings import embed_text, hybrid_similarity

try:
    import psycopg  # type: ignore
except ImportError:
    psycopg = None


class KnowledgeStore:
    """Stores Knowledge Brain articles, vectors, escalations, and crawl runs in PostgreSQL+pgvector or SQLite."""

    def __init__(self, database_url: Optional[str] = None, sqlite_path: Optional[str] = None) -> None:
        self.database_url = (database_url if database_url is not None else settings.database_url).strip()
        self.sqlite_path = sqlite_path or settings.sqlite_path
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
                    cur.execute("CREATE EXTENSION IF NOT EXISTS vector;")
                    cur.execute(
                        """
                        CREATE TABLE IF NOT EXISTS kb_articles (
                            id SERIAL PRIMARY KEY,
                            url TEXT UNIQUE NOT NULL,
                            title TEXT NOT NULL,
                            category TEXT DEFAULT 'General',
                            content_text TEXT NOT NULL,
                            headings_json JSONB DEFAULT '[]'::jsonb,
                            tables_json JSONB DEFAULT '[]'::jsonb,
                            screenshots_json JSONB DEFAULT '[]'::jsonb,
                            content_hash TEXT NOT NULL,
                            crawled_at TIMESTAMPTZ DEFAULT NOW(),
                            updated_at TIMESTAMPTZ DEFAULT NOW()
                        );
                        CREATE TABLE IF NOT EXISTS kb_chunks (
                            id SERIAL PRIMARY KEY,
                            article_id INTEGER NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
                            chunk_index INTEGER NOT NULL,
                            chunk_type TEXT NOT NULL DEFAULT 'text',
                            section_heading TEXT DEFAULT '',
                            content TEXT NOT NULL,
                            token_count INTEGER DEFAULT 0,
                            embedding VECTOR(384) NOT NULL,
                            created_at TIMESTAMPTZ DEFAULT NOW()
                        );
                        CREATE TABLE IF NOT EXISTS kb_escalations (
                            id SERIAL PRIMARY KEY,
                            question TEXT NOT NULL,
                            caller_service TEXT NOT NULL DEFAULT 'user',
                            reason TEXT NOT NULL,
                            top_similarity DOUBLE PRECISION DEFAULT 0.0,
                            status TEXT NOT NULL DEFAULT 'open',
                            resolution_notes TEXT DEFAULT '',
                            created_at TIMESTAMPTZ DEFAULT NOW(),
                            resolved_at TIMESTAMPTZ
                        );
                        CREATE TABLE IF NOT EXISTS kb_crawl_runs (
                            id SERIAL PRIMARY KEY,
                            trigger_type TEXT NOT NULL DEFAULT 'manual',
                            discovered_urls INTEGER DEFAULT 0,
                            processed_articles INTEGER DEFAULT 0,
                            skipped_unchanged INTEGER DEFAULT 0,
                            failed_articles INTEGER DEFAULT 0,
                            screenshots_analyzed INTEGER DEFAULT 0,
                            status TEXT NOT NULL DEFAULT 'completed',
                            started_at TIMESTAMPTZ DEFAULT NOW(),
                            finished_at TIMESTAMPTZ DEFAULT NOW()
                        );
                        """
                    )
                conn.commit()
            return

        with self._connect_sqlite() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS kb_articles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    url TEXT UNIQUE NOT NULL,
                    title TEXT NOT NULL,
                    category TEXT DEFAULT 'General',
                    content_text TEXT NOT NULL,
                    headings_json TEXT DEFAULT '[]',
                    tables_json TEXT DEFAULT '[]',
                    screenshots_json TEXT DEFAULT '[]',
                    content_hash TEXT NOT NULL,
                    crawled_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS kb_chunks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    article_id INTEGER NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
                    chunk_index INTEGER NOT NULL,
                    chunk_type TEXT NOT NULL DEFAULT 'text',
                    section_heading TEXT DEFAULT '',
                    content TEXT NOT NULL,
                    token_count INTEGER DEFAULT 0,
                    embedding_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS kb_escalations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    question TEXT NOT NULL,
                    caller_service TEXT NOT NULL DEFAULT 'user',
                    reason TEXT NOT NULL,
                    top_similarity REAL DEFAULT 0.0,
                    status TEXT NOT NULL DEFAULT 'open',
                    resolution_notes TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    resolved_at TEXT
                );
                CREATE TABLE IF NOT EXISTS kb_crawl_runs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    trigger_type TEXT NOT NULL DEFAULT 'manual',
                    discovered_urls INTEGER DEFAULT 0,
                    processed_articles INTEGER DEFAULT 0,
                    skipped_unchanged INTEGER DEFAULT 0,
                    failed_articles INTEGER DEFAULT 0,
                    screenshots_analyzed INTEGER DEFAULT 0,
                    status TEXT NOT NULL DEFAULT 'completed',
                    started_at TEXT NOT NULL,
                    finished_at TEXT NOT NULL
                );
                """
            )
            conn.commit()

    def get_article_hash(self, url: str) -> Optional[str]:
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT content_hash FROM kb_articles WHERE url = %s", (url,))
                    row = cur.fetchone()
                    return row[0] if row else None
        with self._connect_sqlite() as conn:
            row = conn.execute("SELECT content_hash FROM kb_articles WHERE url = ?", (url,)).fetchone()
            return row["content_hash"] if row else None

    def upsert_article_and_chunks(self, article: Dict[str, Any], chunks: List[Dict[str, Any]]) -> int:
        now = datetime.now(timezone.utc).isoformat()
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO kb_articles (url, title, category, content_text, headings_json, tables_json, screenshots_json, content_hash, updated_at)
                        VALUES (%s, %s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s, NOW())
                        ON CONFLICT (url) DO UPDATE SET
                            title = EXCLUDED.title,
                            category = EXCLUDED.category,
                            content_text = EXCLUDED.content_text,
                            headings_json = EXCLUDED.headings_json,
                            tables_json = EXCLUDED.tables_json,
                            screenshots_json = EXCLUDED.screenshots_json,
                            content_hash = EXCLUDED.content_hash,
                            updated_at = NOW()
                        RETURNING id
                        """,
                        (
                            article["url"],
                            article["title"],
                            article.get("category", "General"),
                            article["content_text"],
                            json.dumps(article.get("headings", [])),
                            json.dumps(article.get("tables", [])),
                            json.dumps(article.get("screenshots", [])),
                            article["content_hash"],
                        ),
                    )
                    article_id = cur.fetchone()[0]
                    cur.execute("DELETE FROM kb_chunks WHERE article_id = %s", (article_id,))
                    for ch in chunks:
                        vec_literal = "[" + ",".join(str(x) for x in ch["embedding"]) + "]"
                        cur.execute(
                            """
                            INSERT INTO kb_chunks (article_id, chunk_index, chunk_type, section_heading, content, token_count, embedding)
                            VALUES (%s, %s, %s, %s, %s, %s, %s::vector)
                            """,
                            (
                                article_id,
                                ch["chunk_index"],
                                ch["chunk_type"],
                                ch["section_heading"],
                                ch["content"],
                                ch["token_count"],
                                vec_literal,
                            ),
                        )
                conn.commit()
                return article_id

        with self._connect_sqlite() as conn:
            existing = conn.execute("SELECT id FROM kb_articles WHERE url = ?", (article["url"],)).fetchone()
            if existing:
                article_id = int(existing["id"])
                conn.execute(
                    """
                    UPDATE kb_articles
                    SET title = ?, category = ?, content_text = ?, headings_json = ?, tables_json = ?, screenshots_json = ?, content_hash = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        article["title"],
                        article.get("category", "General"),
                        article["content_text"],
                        json.dumps(article.get("headings", [])),
                        json.dumps(article.get("tables", [])),
                        json.dumps(article.get("screenshots", [])),
                        article["content_hash"],
                        now,
                        article_id,
                    ),
                )
                conn.execute("DELETE FROM kb_chunks WHERE article_id = ?", (article_id,))
            else:
                cur = conn.execute(
                    """
                    INSERT INTO kb_articles (url, title, category, content_text, headings_json, tables_json, screenshots_json, content_hash, crawled_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        article["url"],
                        article["title"],
                        article.get("category", "General"),
                        article["content_text"],
                        json.dumps(article.get("headings", [])),
                        json.dumps(article.get("tables", [])),
                        json.dumps(article.get("screenshots", [])),
                        article["content_hash"],
                        now,
                        now,
                    ),
                )
                article_id = int(cur.lastrowid)

            for ch in chunks:
                conn.execute(
                    """
                    INSERT INTO kb_chunks (article_id, chunk_index, chunk_type, section_heading, content, token_count, embedding_json, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        article_id,
                        ch["chunk_index"],
                        ch["chunk_type"],
                        ch["section_heading"],
                        ch["content"],
                        ch["token_count"],
                        json.dumps(ch["embedding"]),
                        now,
                    ),
                )
            conn.commit()
            return article_id

    def search_chunks(self, query: str, top_k: int = 5) -> List[Dict[str, Any]]:
        q_vec = embed_text(query)
        if self.use_postgres:
            vec_literal = "[" + ",".join(str(x) for x in q_vec) + "]"
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT c.id, c.article_id, c.chunk_index, c.chunk_type, c.section_heading, c.content,
                               a.title, a.url, a.category,
                               1 - (c.embedding <=> %s::vector) AS cosine_sim
                        FROM kb_chunks c
                        JOIN kb_articles a ON a.id = c.article_id
                        ORDER BY c.embedding <=> %s::vector
                        LIMIT %s
                        """,
                        (vec_literal, vec_literal, max(top_k * 3, 15)),
                    )
                    rows = cur.fetchall()
            scored = []
            for r in rows:
                sim = hybrid_similarity(query, q_vec, r[5], q_vec)  # lexical refine on top of pgvector cosine
                blended = round(0.65 * float(r[9]) + 0.35 * sim, 4)
                scored.append(
                    {
                        "chunk_id": r[0],
                        "article_id": r[1],
                        "chunk_index": r[2],
                        "chunk_type": r[3],
                        "section": r[4],
                        "content": r[5],
                        "title": r[6],
                        "url": r[7],
                        "category": r[8],
                        "similarity": blended,
                    }
                )
            scored.sort(key=lambda x: x["similarity"], reverse=True)
            return scored[:top_k]

        with self._connect_sqlite() as conn:
            rows = conn.execute(
                """
                SELECT c.id, c.article_id, c.chunk_index, c.chunk_type, c.section_heading, c.content, c.embedding_json,
                       a.title, a.url, a.category
                FROM kb_chunks c
                JOIN kb_articles a ON a.id = c.article_id
                """
            ).fetchall()

        scored = []
        for r in rows:
            doc_vec = json.loads(r["embedding_json"])
            sim = hybrid_similarity(query, q_vec, r["content"], doc_vec)
            scored.append(
                {
                    "chunk_id": r["id"],
                    "article_id": r["article_id"],
                    "chunk_index": r["chunk_index"],
                    "chunk_type": r["chunk_type"],
                    "section": r["section_heading"],
                    "content": r["content"],
                    "title": r["title"],
                    "url": r["url"],
                    "category": r["category"],
                    "similarity": sim,
                }
            )
        scored.sort(key=lambda x: x["similarity"], reverse=True)
        return scored[:top_k]

    def list_articles(self, limit: int = 100) -> List[Dict[str, Any]]:
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT a.id, a.url, a.title, a.category, a.tables_json, a.screenshots_json, a.updated_at,
                               COUNT(c.id) AS chunk_count
                        FROM kb_articles a
                        LEFT JOIN kb_chunks c ON c.article_id = a.id
                        GROUP BY a.id
                        ORDER BY a.updated_at DESC
                        LIMIT %s
                        """,
                        (limit,),
                    )
                    rows = cur.fetchall()
            return [
                {
                    "id": r[0],
                    "url": r[1],
                    "title": r[2],
                    "category": r[3],
                    "tables_count": len(r[4] or []),
                    "screenshots_count": len(r[5] or []),
                    "screenshots": r[5] or [],
                    "updated_at": r[6].isoformat() if r[6] else "",
                    "chunk_count": r[7],
                }
                for r in rows
            ]

        with self._connect_sqlite() as conn:
            rows = conn.execute(
                """
                SELECT a.id, a.url, a.title, a.category, a.tables_json, a.screenshots_json, a.updated_at,
                       COUNT(c.id) AS chunk_count
                FROM kb_articles a
                LEFT JOIN kb_chunks c ON c.article_id = a.id
                GROUP BY a.id
                ORDER BY a.updated_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [
            {
                "id": r["id"],
                "url": r["url"],
                "title": r["title"],
                "category": r["category"],
                "tables_count": len(json.loads(r["tables_json"] or "[]")),
                "screenshots_count": len(json.loads(r["screenshots_json"] or "[]")),
                "screenshots": json.loads(r["screenshots_json"] or "[]"),
                "updated_at": r["updated_at"],
                "chunk_count": r["chunk_count"],
            }
            for r in rows
        ]

    def create_escalation(self, question: str, caller_service: str, reason: str, top_similarity: float) -> int:
        now = datetime.now(timezone.utc).isoformat()
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO kb_escalations (question, caller_service, reason, top_similarity)
                        VALUES (%s, %s, %s, %s)
                        RETURNING id
                        """,
                        (question, caller_service, reason, top_similarity),
                    )
                    esc_id = int(cur.fetchone()[0])
                conn.commit()
                return esc_id

        with self._connect_sqlite() as conn:
            cur = conn.execute(
                """
                INSERT INTO kb_escalations (question, caller_service, reason, top_similarity, status, created_at)
                VALUES (?, ?, ?, ?, 'open', ?)
                """,
                (question, caller_service, reason, top_similarity, now),
            )
            conn.commit()
            return int(cur.lastrowid)

    def list_escalations(self) -> List[Dict[str, Any]]:
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT id, question, caller_service, reason, top_similarity, status, resolution_notes, created_at, resolved_at FROM kb_escalations ORDER BY id DESC"
                    )
                    rows = cur.fetchall()
            return [
                {
                    "id": r[0],
                    "question": r[1],
                    "caller_service": r[2],
                    "reason": r[3],
                    "top_similarity": r[4],
                    "status": r[5],
                    "resolution_notes": r[6],
                    "created_at": r[7].isoformat() if r[7] else "",
                    "resolved_at": r[8].isoformat() if r[8] else None,
                }
                for r in rows
            ]

        with self._connect_sqlite() as conn:
            rows = conn.execute("SELECT * FROM kb_escalations ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]

    def resolve_escalation(self, esc_id: int, resolution_notes: str) -> Optional[Dict[str, Any]]:
        now = datetime.now(timezone.utc).isoformat()
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE kb_escalations SET status = 'resolved', resolution_notes = %s, resolved_at = NOW()
                        WHERE id = %s
                        RETURNING id, question, caller_service, reason, top_similarity, status, resolution_notes, created_at, resolved_at
                        """,
                        (resolution_notes, esc_id),
                    )
                    r = cur.fetchone()
                conn.commit()
                if not r:
                    return None
                return {
                    "id": r[0], "question": r[1], "caller_service": r[2], "reason": r[3],
                    "top_similarity": r[4], "status": r[5], "resolution_notes": r[6],
                    "created_at": r[7].isoformat() if r[7] else "",
                    "resolved_at": r[8].isoformat() if r[8] else None,
                }

        with self._connect_sqlite() as conn:
            conn.execute(
                "UPDATE kb_escalations SET status = 'resolved', resolution_notes = ?, resolved_at = ? WHERE id = ?",
                (resolution_notes, now, esc_id),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM kb_escalations WHERE id = ?", (esc_id,)).fetchone()
            return dict(row) if row else None

    def record_crawl_run(self, stats: Dict[str, Any]) -> int:
        now = datetime.now(timezone.utc).isoformat()
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO kb_crawl_runs (trigger_type, discovered_urls, processed_articles, skipped_unchanged, failed_articles, screenshots_analyzed, status)
                        VALUES (%s, %s, %s, %s, %s, %s, %s)
                        RETURNING id
                        """,
                        (
                            stats.get("trigger_type", "manual"),
                            stats.get("discovered_urls", 0),
                            stats.get("processed_articles", 0),
                            stats.get("skipped_unchanged", 0),
                            stats.get("failed_articles", 0),
                            stats.get("screenshots_analyzed", 0),
                            stats.get("status", "completed"),
                        ),
                    )
                    run_id = int(cur.fetchone()[0])
                conn.commit()
                return run_id

        with self._connect_sqlite() as conn:
            cur = conn.execute(
                """
                INSERT INTO kb_crawl_runs (trigger_type, discovered_urls, processed_articles, skipped_unchanged, failed_articles, screenshots_analyzed, status, started_at, finished_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    stats.get("trigger_type", "manual"),
                    stats.get("discovered_urls", 0),
                    stats.get("processed_articles", 0),
                    stats.get("skipped_unchanged", 0),
                    stats.get("failed_articles", 0),
                    stats.get("screenshots_analyzed", 0),
                    stats.get("status", "completed"),
                    now,
                    now,
                ),
            )
            conn.commit()
            return int(cur.lastrowid)

    def get_stats(self) -> Dict[str, Any]:
        if self.use_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT COUNT(*) FROM kb_articles")
                    articles_count = cur.fetchone()[0]
                    cur.execute("SELECT COUNT(*) FROM kb_chunks")
                    chunks_count = cur.fetchone()[0]
                    cur.execute("SELECT COUNT(*) FROM kb_escalations WHERE status = 'open'")
                    open_escalations = cur.fetchone()[0]
                    cur.execute(
                        "SELECT id, trigger_type, discovered_urls, processed_articles, skipped_unchanged, failed_articles, screenshots_analyzed, status, finished_at FROM kb_crawl_runs ORDER BY id DESC LIMIT 10"
                    )
                    runs = [
                        {
                            "id": r[0], "trigger_type": r[1], "discovered_urls": r[2],
                            "processed_articles": r[3], "skipped_unchanged": r[4],
                            "failed_articles": r[5], "screenshots_analyzed": r[6],
                            "status": r[7], "finished_at": r[8].isoformat() if r[8] else "",
                        }
                        for r in cur.fetchall()
                    ]
        else:
            with self._connect_sqlite() as conn:
                articles_count = conn.execute("SELECT COUNT(*) FROM kb_articles").fetchone()[0]
                chunks_count = conn.execute("SELECT COUNT(*) FROM kb_chunks").fetchone()[0]
                open_escalations = conn.execute("SELECT COUNT(*) FROM kb_escalations WHERE status = 'open'").fetchone()[0]
                runs = [dict(r) for r in conn.execute("SELECT * FROM kb_crawl_runs ORDER BY id DESC LIMIT 10").fetchall()]

        return {
            "database_mode": "postgresql+pgvector" if self.use_postgres else "sqlite-vector-fallback",
            "articles_count": int(articles_count),
            "chunks_count": int(chunks_count),
            "open_escalations": int(open_escalations),
            "recent_crawl_runs": runs,
        }
