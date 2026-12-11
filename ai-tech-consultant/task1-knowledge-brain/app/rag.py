from typing import Any, Dict, List, Optional

from .chunker import chunk_article
from .claude_client import call_claude_messages
from .config import settings
from .crawler import fetch_and_parse_article, fetch_sitemap_article_urls
from .db import KnowledgeStore
from .vision import analyze_article_screenshots


def ingest_parsed_article(
    store: KnowledgeStore,
    article: Dict[str, Any],
    process_screenshots: bool = True,
    api_key: Optional[str] = None,
    force: bool = False,
) -> Dict[str, Any]:
    existing_hash = store.get_article_hash(article["url"])
    if not force and existing_hash == article["content_hash"]:
        return {"status": "skipped_unchanged", "url": article["url"], "screenshots_analyzed": 0}

    screenshots = article.get("screenshots") or []
    if process_screenshots and screenshots:
        article["screenshots"] = analyze_article_screenshots(
            screenshots, article["title"], max_images=3, api_key=api_key
        )
    chunks = chunk_article(article)
    article_id = store.upsert_article_and_chunks(article, chunks)
    return {
        "status": "processed",
        "article_id": article_id,
        "url": article["url"],
        "title": article["title"],
        "chunks_created": len(chunks),
        "screenshots_analyzed": len(article.get("screenshots") or []),
    }


def run_sitemap_crawl(
    store: KnowledgeStore,
    max_articles: int = 8,
    process_screenshots: bool = True,
    trigger_type: str = "manual",
    sitemap_url: Optional[str] = None,
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    urls = fetch_sitemap_article_urls(sitemap_url or settings.sitemap_url, limit=max_articles)
    processed = 0
    skipped = 0
    failed = 0
    screenshots_analyzed = 0
    articles_summary: List[Dict[str, Any]] = []

    for url in urls:
        try:
            article = fetch_and_parse_article(url)
            res = ingest_parsed_article(
                store, article, process_screenshots=process_screenshots, api_key=api_key
            )
            if res["status"] == "skipped_unchanged":
                skipped += 1
            else:
                processed += 1
                screenshots_analyzed += res.get("screenshots_analyzed", 0)
            articles_summary.append(res)
        except Exception as exc:
            failed += 1
            articles_summary.append({"status": "failed", "url": url, "error": str(exc)})

    run_stats = {
        "trigger_type": trigger_type,
        "discovered_urls": len(urls),
        "processed_articles": processed,
        "skipped_unchanged": skipped,
        "failed_articles": failed,
        "screenshots_analyzed": screenshots_analyzed,
        "status": "completed",
    }
    run_id = store.record_crawl_run(run_stats)
    return {"run_id": run_id, **run_stats, "details": articles_summary}


def answer_question(
    store: KnowledgeStore,
    question: str,
    top_k: int = 5,
    caller: str = "user",
    model: Optional[str] = None,
    api_key: Optional[str] = None,
    similarity_threshold: Optional[float] = None,
) -> Dict[str, Any]:
    threshold = similarity_threshold if similarity_threshold is not None else settings.similarity_threshold
    matches = store.search_chunks(question, top_k=top_k)
    top_sim = matches[0]["similarity"] if matches else 0.0

    # Escalate when evidence is missing or similarity falls below safety threshold
    if not matches or top_sim < threshold:
        reason = (
            "No indexed knowledge chunks matched the question."
            if not matches
            else f"Top evidence similarity ({top_sim:.3f}) is below threshold ({threshold:.3f})."
        )
        esc_id = store.create_escalation(question, caller, reason, top_sim)
        return {
            "question": question,
            "answer": (
                "I do not have sufficiently reliable Brilliant Directories documentation evidence to answer this "
                "question accurately without risking guesswork. I have escalated it for human consultant review."
            ),
            "confidence": round(top_sim, 3),
            "escalated": True,
            "escalation_id": esc_id,
            "escalation_reason": reason,
            "citations": [],
            "model_used": model or settings.claude_model,
            "engine_mode": "escalation-guard",
            "latency_ms": 0.0,
            "cost_usd": 0.0,
        }

    # Build deduplicated citations & prompt context
    evidence_blocks = []
    citations = []
    seen_urls = set()
    for i, m in enumerate(matches, start=1):
        evidence_blocks.append(
            f"[Source {i}] Title: {m['title']} | Section: {m['section']} | Type: {m['chunk_type']} | URL: {m['url']}\n"
            f"Excerpt: {m['content']}"
        )
        if m["url"] not in seen_urls or len(citations) < 3:
            seen_urls.add(m["url"])
            citations.append(
                {
                    "article_id": m["article_id"],
                    "title": m["title"],
                    "url": m["url"],
                    "section": m["section"],
                    "chunk_type": m["chunk_type"],
                    "similarity": m["similarity"],
                    "excerpt": m["content"][:260],
                }
            )

    system_prompt = (
        "You are the Knowledge Brain for Brilliant Directories consulting. "
        "Answer the question strictly using the provided documentation evidence. "
        "Cite sources inline as [Source N] and include the exact article URLs at the end. "
        "If the evidence does not fully answer the question, state explicitly what is missing and recommend escalation."
    )
    user_prompt = f"Question:\n{question}\n\nRetrieved Evidence:\n" + "\n\n".join(evidence_blocks)

    claude_res = call_claude_messages(
        system_prompt=system_prompt,
        user_content=user_prompt,
        model=model,
        max_tokens=700,
        temperature=0.1,
        api_key=api_key,
    )

    if claude_res.get("ok"):
        answer_text = claude_res["text"]
    else:
        # Honest extractive grounded summary when ANTHROPIC_API_KEY is not configured in sandbox
        bullets = "\n".join(
            f"- **{c['title']}** ({c['section']}): {c['excerpt']}... ([Source]({c['url']}))"
            for c in citations[:3]
        )
        answer_text = (
            f"Grounded documentation summary (offline extractive mode — configure ANTHROPIC_API_KEY for full Claude synthesis):\n\n"
            f"{bullets}"
        )

    return {
        "question": question,
        "answer": answer_text,
        "confidence": round(top_sim, 3),
        "escalated": False,
        "escalation_id": None,
        "citations": citations,
        "model_used": claude_res.get("model", model or settings.claude_model),
        "engine_mode": claude_res.get("mode", "offline-extractive"),
        "latency_ms": claude_res.get("latency_ms", 0.0),
        "cost_usd": claude_res.get("cost_usd", 0.0),
        "input_tokens": claude_res.get("input_tokens", 0),
        "output_tokens": claude_res.get("output_tokens", 0),
    }
