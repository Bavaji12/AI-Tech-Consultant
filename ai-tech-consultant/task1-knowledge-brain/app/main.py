from contextlib import asynccontextmanager
import os
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .chunker import chunk_article
from .config import settings
from .crawler import parse_article_html
from .db import KnowledgeStore
from .rag import answer_question, ingest_parsed_article, run_sitemap_crawl
from .scheduler import DailyKnowledgeScheduler

store = KnowledgeStore()
scheduler = DailyKnowledgeScheduler(store)


class CrawlRequest(BaseModel):
    max_articles: int = Field(default=6, ge=1, le=50)
    process_screenshots: bool = True
    trigger_type: str = "manual"


class IngestArticleRequest(BaseModel):
    url: str
    title: str
    category: str = "General"
    content_text: str
    headings: List[str] = []
    tables: List[Dict[str, Any]] = []
    screenshots: List[Dict[str, str]] = []
    process_screenshots: bool = False


class SearchRequest(BaseModel):
    query: str = Field(min_length=2)
    top_k: int = Field(default=5, ge=1, le=20)


class QueryRequest(BaseModel):
    question: str = Field(min_length=2)
    top_k: int = Field(default=5, ge=1, le=15)
    caller: str = "user"
    model: Optional[str] = None


class ResolveEscalationRequest(BaseModel):
    resolution_notes: str = Field(min_length=2)


@asynccontextmanager
async def lifespan(_: FastAPI):
    scheduler.start()
    yield
    scheduler.stop()


app = FastAPI(title="AI Tech Consultant — Task 1 Knowledge Brain", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> Dict[str, Any]:
    stats = store.get_stats()
    key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    return {
        "status": "ok",
        "service": "task1-knowledge-brain",
        "claude_configured": bool(key and not key.startswith("MY_")),
        **stats,
    }


@app.get("/api/v1/stats")
def get_stats() -> Dict[str, Any]:
    return health()


@app.get("/api/v1/articles")
def list_articles(limit: int = 100) -> Dict[str, Any]:
    return {"articles": store.list_articles(limit=limit)}


@app.post("/api/v1/crawl")
def crawl_sitemap(req: CrawlRequest) -> Dict[str, Any]:
    try:
        return run_sitemap_crawl(
            store,
            max_articles=req.max_articles,
            process_screenshots=req.process_screenshots,
            trigger_type=req.trigger_type,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/v1/articles/ingest")
def ingest_article(req: IngestArticleRequest) -> Dict[str, Any]:
    import hashlib

    digest = hashlib.sha256(f"{req.title}|{req.content_text}".encode("utf-8")).hexdigest()
    article = {
        "url": req.url,
        "title": req.title,
        "category": req.category,
        "content_text": req.content_text,
        "sections": [{"heading": "Overview", "text": req.content_text}],
        "headings": req.headings,
        "tables": req.tables,
        "screenshots": req.screenshots,
        "content_hash": digest,
    }
    return ingest_parsed_article(store, article, process_screenshots=req.process_screenshots, force=True)


@app.post("/api/v1/search")
def search_knowledge(req: SearchRequest) -> Dict[str, Any]:
    return {"query": req.query, "results": store.search_chunks(req.query, top_k=req.top_k)}


@app.post("/api/v1/query")
def query_knowledge(req: QueryRequest) -> Dict[str, Any]:
    return answer_question(
        store,
        question=req.question,
        top_k=req.top_k,
        caller=req.caller,
        model=req.model,
    )


@app.get("/api/v1/escalations")
def list_escalations() -> Dict[str, Any]:
    return {"escalations": store.list_escalations()}


@app.patch("/api/v1/escalations/{escalation_id}")
def resolve_escalation(escalation_id: int, req: ResolveEscalationRequest) -> Dict[str, Any]:
    updated = store.resolve_escalation(escalation_id, req.resolution_notes)
    if not updated:
        raise HTTPException(status_code=404, detail="Escalation not found")
    return {"escalation": updated}


@app.post("/api/v1/schedule/daily")
def trigger_daily_schedule() -> Dict[str, Any]:
    return scheduler.trigger_now()
