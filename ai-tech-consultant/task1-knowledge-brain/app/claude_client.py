import base64
import json
import os
import time
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional


MODEL_PRICING_PER_M = {
    "claude-sonnet-4-5-20250929": {"input": 3.0, "output": 15.0},
    "claude-haiku-4-5-20251001": {"input": 0.80, "output": 4.0},
    "claude-3-5-sonnet-20241022": {"input": 3.0, "output": 15.0},
    "claude-3-5-haiku-20241022": {"input": 0.80, "output": 4.0},
}


def estimate_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    pricing = MODEL_PRICING_PER_M.get(model, {"input": 3.0, "output": 15.0})
    return round(
        (input_tokens / 1_000_000.0) * pricing["input"]
        + (output_tokens / 1_000_000.0) * pricing["output"],
        6,
    )


def call_claude_messages(
    system_prompt: str,
    user_content: Any,
    model: Optional[str] = None,
    max_tokens: int = 1024,
    temperature: float = 0.2,
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    key = (api_key if api_key is not None else os.getenv("ANTHROPIC_API_KEY", "")).strip()
    chosen_model = model or os.getenv("CLAUDE_MODEL", "claude-sonnet-4-5-20250929")
    started = time.perf_counter()

    if not key or key.startswith("MY_"):
        return {
            "ok": False,
            "mode": "offline-extractive",
            "model": chosen_model,
            "text": "",
            "input_tokens": 0,
            "output_tokens": 0,
            "cost_usd": 0.0,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
            "error": "ANTHROPIC_API_KEY not configured",
        }

    payload = {
        "model": chosen_model,
        "max_tokens": max_tokens,
        "temperature": temperature,
        "system": system_prompt,
        "messages": [{"role": "user", "content": user_content}],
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
        blocks: List[Dict[str, Any]] = raw.get("content", [])
        text = "\n".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip()
        usage = raw.get("usage", {})
        in_tok = int(usage.get("input_tokens", 0))
        out_tok = int(usage.get("output_tokens", 0))
        return {
            "ok": True,
            "mode": "claude-api",
            "model": raw.get("model", chosen_model),
            "text": text,
            "input_tokens": in_tok,
            "output_tokens": out_tok,
            "cost_usd": estimate_cost_usd(chosen_model, in_tok, out_tok),
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        }
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", "ignore")
        return {
            "ok": False,
            "mode": "claude-error",
            "model": chosen_model,
            "text": "",
            "input_tokens": 0,
            "output_tokens": 0,
            "cost_usd": 0.0,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
            "error": f"HTTP {err.code}: {detail[:300]}",
        }
    except Exception as exc:
        return {
            "ok": False,
            "mode": "claude-error",
            "model": chosen_model,
            "text": "",
            "input_tokens": 0,
            "output_tokens": 0,
            "cost_usd": 0.0,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
            "error": str(exc),
        }


def build_vision_content(prompt_text: str, image_bytes: bytes, media_type: str) -> List[Dict[str, Any]]:
    encoded = base64.b64encode(image_bytes).decode("ascii")
    return [
        {
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": media_type,
                "data": encoded,
            },
        },
        {"type": "text", "text": prompt_text},
    ]
