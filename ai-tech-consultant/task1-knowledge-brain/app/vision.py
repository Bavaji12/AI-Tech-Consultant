import urllib.request
from typing import Any, Dict, List, Optional

from .claude_client import build_vision_content, call_claude_messages
from .crawler import ALLOWED_HOSTS, is_safe_public_url


def _detect_media_type(url: str, content_type_header: str) -> Optional[str]:
    ct = (content_type_header or "").split(";")[0].strip().lower()
    if ct in ("image/png", "image/jpeg", "image/webp", "image/gif"):
        return ct
    lower = url.lower()
    if lower.endswith(".png"):
        return "image/png"
    if lower.endswith(".jpg") or lower.endswith(".jpeg"):
        return "image/jpeg"
    if lower.endswith(".webp"):
        return "image/webp"
    return None


def analyze_screenshot(
    screenshot: Dict[str, str],
    article_title: str,
    api_key: Optional[str] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    url = screenshot.get("url", "")
    alt = screenshot.get("alt", "")
    section = screenshot.get("section", "Overview")

    fallback_summary = (
        f"Visual screenshot in article '{article_title}' under section '{section}'. "
        f"Image description: {alt or 'Admin dashboard configuration screen'}."
    )

    if not url or not is_safe_public_url(url, ALLOWED_HOSTS | {"attachment.freshdesk.com"}):
        return {
            **screenshot,
            "vision_summary": fallback_summary,
            "vision_mode": "metadata-fallback",
        }

    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AITechConsultant-Bot/1.0"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            content_type = resp.headers.get("Content-Type", "")
            img_bytes = resp.read(2 * 1024 * 1024)
        media_type = _detect_media_type(url, content_type)
        if not media_type or not img_bytes:
            return {
                **screenshot,
                "vision_summary": fallback_summary,
                "vision_mode": "metadata-fallback",
            }

        prompt = (
            f"You are indexing a Brilliant Directories documentation screenshot from '{article_title}' "
            f"(section: '{section}'). Extract the exact UI menu paths, button labels, form fields, "
            "toggles, and step-by-step configuration shown in this screenshot in 3-5 concise sentences."
        )
        content = build_vision_content(prompt, img_bytes, media_type)
        res = call_claude_messages(
            system_prompt="Extract precise technical UI instructions from software documentation screenshots.",
            user_content=content,
            model=model,
            max_tokens=300,
            temperature=0.1,
            api_key=api_key,
        )
        if res.get("ok") and res.get("text"):
            return {
                **screenshot,
                "vision_summary": res["text"],
                "vision_mode": "claude-vision",
            }
    except Exception:
        pass

    return {
        **screenshot,
        "vision_summary": fallback_summary,
        "vision_mode": "metadata-fallback",
    }


def analyze_article_screenshots(
    screenshots: List[Dict[str, str]],
    article_title: str,
    max_images: int = 3,
    api_key: Optional[str] = None,
    model: Optional[str] = None,
) -> List[Dict[str, str]]:
    analyzed = []
    for shot in screenshots[:max_images]:
        analyzed.append(analyze_screenshot(shot, article_title, api_key=api_key, model=model))
    return analyzed
