import json
import os
import time
import urllib.error
import urllib.request
from typing import Any, Dict, Optional

MODEL_PRICING_PER_M = {
    "claude-sonnet-4-5-20250929": {"input": 3.0, "output": 15.0},
    "claude-haiku-4-5-20251001": {"input": 0.80, "output": 4.0},
}


def call_claude_json(
    system_prompt: str,
    user_prompt: str,
    model: Optional[str] = None,
    max_tokens: int = 1200,
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    key = (api_key if api_key is not None else os.getenv("ANTHROPIC_API_KEY", "")).strip()
    chosen_model = model or os.getenv("CLAUDE_MODEL", "claude-sonnet-4-5-20250929")
    started = time.perf_counter()

    if not key or key.startswith("MY_"):
        return {
            "ok": False,
            "mode": "offline-structured",
            "model": chosen_model,
            "data": None,
            "text": "",
            "input_tokens": 0,
            "output_tokens": 0,
            "cost_usd": 0.0,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        }

    payload = {
        "model": chosen_model,
        "max_tokens": max_tokens,
        "temperature": 0.15,
        "system": system_prompt,
        "messages": [{"role": "user", "content": user_prompt}],
    }
    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        text = "\n".join(b.get("text", "") for b in raw.get("content", []) if b.get("type") == "text").strip()
        usage = raw.get("usage", {})
        in_tok = int(usage.get("input_tokens", 0))
        out_tok = int(usage.get("output_tokens", 0))
        pricing = MODEL_PRICING_PER_M.get(chosen_model, {"input": 3.0, "output": 15.0})
        cost = round((in_tok / 1e6) * pricing["input"] + (out_tok / 1e6) * pricing["output"], 6)
        parsed = None
        if "{" in text:
            start = text.find("{")
            end = text.rfind("}") + 1
            try:
                parsed = json.loads(text[start:end])
            except Exception:
                parsed = None
        return {
            "ok": True,
            "mode": "claude-api",
            "model": raw.get("model", chosen_model),
            "data": parsed,
            "text": text,
            "input_tokens": in_tok,
            "output_tokens": out_tok,
            "cost_usd": cost,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        }
    except Exception as exc:
        return {
            "ok": False,
            "mode": "claude-fallback",
            "model": chosen_model,
            "data": None,
            "text": "",
            "input_tokens": 0,
            "output_tokens": 0,
            "cost_usd": 0.0,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
            "error": str(exc),
        }


def query_knowledge_brain_http(
    question: str,
    kb_url: Optional[str] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    base = (kb_url or os.getenv("KNOWLEDGE_BRAIN_URL", "http://127.0.0.1:8001")).rstrip("/")
    req = urllib.request.Request(
        f"{base}/api/v1/query",
        data=json.dumps(
            {
                "question": question,
                "top_k": 4,
                "caller": "meeting_scope",
                "model": model,
            }
        ).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return {
            "question": question,
            "answer": f"Knowledge Brain unreachable: {exc}",
            "confidence": 0.0,
            "escalated": True,
            "citations": [],
        }
