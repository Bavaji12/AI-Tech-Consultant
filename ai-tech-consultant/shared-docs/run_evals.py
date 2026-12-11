import json
import os
import sys
import time
import types
import urllib.request
import importlib.util
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[1]


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def eval_task1(model_name: str, kb_url: str) -> Dict[str, Any]:
    cases = _load_json(ROOT / "task1-knowledge-brain" / "evals" / "cases.json")
    results = []
    passed = 0
    total_quality = 0.0
    total_latency = 0.0
    total_cost = 0.0
    engine_mode = "offline-baseline"

    endpoint = f"{kb_url.rstrip('/')}/api/v1/query"
    for c in cases:
        t0 = time.perf_counter()
        req = urllib.request.Request(
            endpoint,
            data=json.dumps(
                {
                    "question": c["question"],
                    "top_k": 5,
                    "caller": "eval_suite",
                    "model": model_name,
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            res = json.loads(resp.read().decode("utf-8"))
        lat = round((time.perf_counter() - t0) * 1000, 2)
        if res.get("engine_mode") == "claude-api":
            engine_mode = "claude-api"

        if c["should_escalate"]:
            ok = bool(res["escalated"])
            q_score = 1.0 if ok else 0.0
        else:
            has_citations = len(res.get("citations", [])) > 0
            combined = (
                res.get("answer", "")
                + " "
                + " ".join(x.get("excerpt", "") + " " + x.get("title", "") for x in res.get("citations", []))
            ).lower()
            kw = c.get("expected_keywords", [])
            hits = sum(1 for k in kw if k in combined)
            kw_ratio = (hits / len(kw)) if kw else 1.0
            ok = (not res["escalated"]) and has_citations and kw_ratio >= 0.5
            q_score = round((0.5 if (not res["escalated"] and has_citations) else 0.0) + 0.5 * kw_ratio, 3)

        if ok:
            passed += 1
        total_quality += q_score
        total_latency += lat
        total_cost += float(res.get("cost_usd", 0.0))
        results.append(
            {
                "id": c["id"],
                "passed": ok,
                "quality": q_score,
                "latency_ms": lat,
                "escalated": res["escalated"],
                "citations_count": len(res.get("citations", [])),
            }
        )

    n = max(1, len(cases))
    return {
        "task_name": "Task 1: Knowledge Brain",
        "model_name": model_name,
        "engine_mode": engine_mode,
        "total_cases": len(cases),
        "passed_cases": passed,
        "avg_quality": round(total_quality / n, 3),
        "avg_latency_ms": round(total_latency / n, 2),
        "total_cost_usd": round(total_cost, 6),
        "details": results,
    }


def _load_mod(name: str, file_path: Path):
    spec = importlib.util.spec_from_file_location(name, str(file_path))
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def eval_task3(model_name: str, kb_url: str) -> Dict[str, Any]:
    t3_dir = ROOT / "task3-meeting-to-scope" / "app"
    pkg = types.ModuleType("t3_app")
    pkg.__path__ = [str(t3_dir)]
    sys.modules["t3_app"] = pkg
    _load_mod("t3_app.clients", t3_dir / "clients.py")
    agents = _load_mod("t3_app.agents", t3_dir / "agents.py")

    cases = _load_json(ROOT / "task3-meeting-to-scope" / "evals" / "cases.json")
    results = []
    passed = 0
    total_quality = 0.0
    total_latency = 0.0

    for c in cases:
        t0 = time.perf_counter()
        if c["type"] == "discovery":
            out = agents.run_five_agent_pipeline(
                f"Eval {c['id']}", "Eval Client", c["transcript"], kb_url=kb_url, model=model_name
            )
            reqs_ok = len(out["requirements"]) >= c.get("min_reqs", 1)
            est = out["estimates"]
            est_ok = est["total_low_hours"] <= est["total_likely_hours"] <= est["total_high_hours"]
            gate_ok = out["approval_status"] == "pending_approval"
            ok = reqs_ok and est_ok and gate_ok
            q_score = round((0.4 if reqs_ok else 0.0) + (0.3 if est_ok else 0.0) + (0.3 if gate_ok else 0.0), 3)
        else:
            a1 = agents.run_five_agent_pipeline("Eval Diff", "Eval Client", c["baseline"], kb_url=kb_url, model=model_name)
            a2 = agents.run_five_agent_pipeline("Eval Diff", "Eval Client", c["followup"], kb_url=kb_url, model=model_name)
            diff = agents.compare_scope_versions(a1, a2)
            added_ok = len(diff["added"]) >= c.get("expected_added_min", 0)
            rem_ok = len(diff["removed"]) >= c.get("expected_removed_min", 0)
            mod_ok = (len(diff["modified"]) + len(diff["added"])) >= c.get("expected_modified_or_added_min", 0)
            ok = added_ok and rem_ok and mod_ok
            q_score = 1.0 if ok else 0.3

        lat = round((time.perf_counter() - t0) * 1000, 2)
        if ok:
            passed += 1
        total_quality += q_score
        total_latency += lat
        results.append({"id": c["id"], "passed": ok, "quality": q_score, "latency_ms": lat})

    n = max(1, len(cases))
    key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    mode = "claude-api" if (key and not key.startswith("MY_")) else "offline-baseline"
    return {
        "task_name": "Task 3: Meeting to Scope",
        "model_name": model_name,
        "engine_mode": mode,
        "total_cases": len(cases),
        "passed_cases": passed,
        "avg_quality": round(total_quality / n, 3),
        "avg_latency_ms": round(total_latency / n, 2),
        "total_cost_usd": 0.0,
        "details": results,
    }


if __name__ == "__main__":
    kb_url = os.getenv("KNOWLEDGE_BRAIN_URL", "http://127.0.0.1:8001")
    model = sys.argv[1] if len(sys.argv) > 1 else "claude-sonnet-4-5-20250929"
    task = sys.argv[2] if len(sys.argv) > 2 else "all"
    out = []
    if task in ("all", "task1"):
        out.append(eval_task1(model, kb_url))
    if task in ("all", "task3"):
        out.append(eval_task3(model, kb_url))
    print(json.dumps(out))
