from typing import Any, Dict, List

from .embeddings import embed_text


def chunk_article(article: Dict[str, Any], max_chars: int = 650, overlap: int = 100) -> List[Dict[str, Any]]:
    chunks: List[Dict[str, Any]] = []
    idx = 0

    sections = article.get("sections") or []
    if not sections and article.get("content_text"):
        sections = [{"heading": "Overview", "text": article["content_text"]}]

    for sec in sections:
        heading = sec.get("heading", "Overview")
        text = sec.get("text", "").strip()
        if not text:
            continue
        start = 0
        while start < len(text):
            end = min(len(text), start + max_chars)
            piece = text[start:end].strip()
            if piece:
                full_content = f"{article['title']} — {heading}: {piece}"
                chunks.append(
                    {
                        "chunk_index": idx,
                        "chunk_type": "text",
                        "section_heading": heading,
                        "content": full_content,
                        "token_count": len(full_content.split()),
                        "embedding": embed_text(full_content),
                    }
                )
                idx += 1
            if end >= len(text):
                break
            start = max(0, end - overlap)

    for t_idx, tbl in enumerate(article.get("tables") or []):
        md = tbl.get("markdown", "").strip()
        if not md:
            continue
        heading = tbl.get("section", f"Table {t_idx + 1}")
        full_content = f"{article['title']} — Table ({heading}):\n{md}"
        chunks.append(
            {
                "chunk_index": idx,
                "chunk_type": "table",
                "section_heading": heading,
                "content": full_content,
                "token_count": len(full_content.split()),
                "embedding": embed_text(full_content),
            }
        )
        idx += 1

    for shot in article.get("screenshots") or []:
        summary = (shot.get("vision_summary") or shot.get("alt") or "").strip()
        if not summary:
            continue
        heading = shot.get("section", "Screenshot")
        full_content = f"{article['title']} — Visual Guide ({heading}): {summary}"
        chunks.append(
            {
                "chunk_index": idx,
                "chunk_type": "screenshot_vision",
                "section_heading": heading,
                "content": full_content,
                "token_count": len(full_content.split()),
                "embedding": embed_text(full_content),
            }
        )
        idx += 1

    return chunks
