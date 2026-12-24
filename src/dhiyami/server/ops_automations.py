"""Scheduled Research, Security & Custom-Tool Automations for Dhiyami.

Persists jobs in ``~/.dhiyami/ops_automations.json`` and runs a lightweight
daemon loop that executes due jobs safely without overlapping. Supports:
- ``arxiv_digest``: Runs ``arxiv_search`` and optionally saves new papers to the Research Vault.
- ``cve_watch``: Runs ``cve_lookup`` for a keyword/product and optionally saves CVEs to the Vault.
- ``hf_watch``: Runs ``hf_model_search`` to track trending/new models in a topic.
- ``custom_tool``: Runs any enabled non-confirmation custom tool from ``custom_tools.py``.
"""

from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dhiyami.core.paths import get_config_dir

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_STOP = threading.Event()
_THREAD: threading.Thread | None = None
_ALLOWED_KINDS = {"arxiv_digest", "cve_watch", "hf_watch", "custom_tool"}
_MIN_INTERVAL_MIN = 15
_MAX_HISTORY = 30

PRESETS: list[dict[str, Any]] = [
    {
        "preset_id": "daily_llm_arxiv",
        "name": "Daily LLM & Agents arXiv Digest",
        "kind": "arxiv_digest",
        "interval_minutes": 1440,
        "save_to_vault": True,
        "config": {"query": "large language model agent reasoning", "category": "cs.AI", "max_results": 5},
    },
    {
        "preset_id": "daily_ai_sec_arxiv",
        "name": "AI Security & Red-Teaming Papers",
        "kind": "arxiv_digest",
        "interval_minutes": 1440,
        "save_to_vault": True,
        "config": {"query": "LLM security prompt injection adversarial", "category": "cs.CR", "max_results": 5},
    },
    {
        "preset_id": "cve_python_stack",
        "name": "CVE Watch: Python AI Stack",
        "kind": "cve_watch",
        "interval_minutes": 720,
        "save_to_vault": True,
        "config": {"keyword": "pytorch", "limit": 5},
    },
    {
        "preset_id": "hf_trending_llms",
        "name": "Trending Open-Weight Models (HF)",
        "kind": "hf_watch",
        "interval_minutes": 720,
        "save_to_vault": True,
        "config": {"query": "instruct", "sort": "trendingScore", "limit": 5},
    },
]


def _store_path() -> Path:
    return get_config_dir() / "ops_automations.json"


def _load_raw() -> list[dict[str, Any]]:
    path = _store_path()
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return [x for x in data if isinstance(x, dict)]
    except (OSError, ValueError) as exc:
        logger.warning("Failed to load ops_automations.json: %s", exc)
    return []


def _save_raw(items: list[dict[str, Any]]) -> None:
    path = _store_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(items, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def list_jobs() -> list[dict[str, Any]]:
    with _LOCK:
        return _load_raw()


def list_presets() -> list[dict[str, Any]]:
    return [dict(p) for p in PRESETS]


def create_job(
    *,
    name: str,
    kind: str,
    interval_minutes: int = 1440,
    config: dict[str, Any] | None = None,
    save_to_vault: bool = True,
    enabled: bool = True,
) -> dict[str, Any]:
    clean_name = str(name or "").strip()
    if not clean_name:
        raise ValueError("Automation name is required.")
    clean_kind = str(kind or "").strip().lower()
    if clean_kind not in _ALLOWED_KINDS:
        raise ValueError(f"Unsupported kind '{kind}'. Use one of: {sorted(_ALLOWED_KINDS)}.")
    interval = max(_MIN_INTERVAL_MIN, min(10080, int(interval_minutes or 1440)))
    now = time.time()
    job = {
        "id": uuid.uuid4().hex[:10],
        "name": clean_name[:120],
        "kind": clean_kind,
        "interval_minutes": interval,
        "config": config if isinstance(config, dict) else {},
        "save_to_vault": bool(save_to_vault),
        "enabled": bool(enabled),
        "created_at": now,
        "last_run_at": None,
        "last_run_iso": None,
        "last_ok": None,
        "last_summary": "",
        "history": [],
    }
    with _LOCK:
        jobs = _load_raw()
        jobs.append(job)
        _save_raw(jobs)
    return job


def install_preset(preset_id: str) -> dict[str, Any]:
    preset = next((p for p in PRESETS if p["preset_id"] == preset_id), None)
    if preset is None:
        raise KeyError(f"Unknown preset '{preset_id}'.")
    return create_job(
        name=preset["name"],
        kind=preset["kind"],
        interval_minutes=int(preset["interval_minutes"]),
        config=dict(preset["config"]),
        save_to_vault=bool(preset.get("save_to_vault", True)),
        enabled=True,
    )


def update_job(job_id: str, updates: dict[str, Any]) -> dict[str, Any]:
    with _LOCK:
        jobs = _load_raw()
        target = next((j for j in jobs if j.get("id") == job_id), None)
        if target is None:
            raise KeyError(f"Automation '{job_id}' not found.")
        if "enabled" in updates:
            target["enabled"] = bool(updates["enabled"])
        if "save_to_vault" in updates:
            target["save_to_vault"] = bool(updates["save_to_vault"])
        if "interval_minutes" in updates:
            target["interval_minutes"] = max(_MIN_INTERVAL_MIN, min(10080, int(updates["interval_minutes"])))
        if "name" in updates and str(updates["name"]).strip():
            target["name"] = str(updates["name"]).strip()[:120]
        if "config" in updates and isinstance(updates["config"], dict):
            target["config"] = updates["config"]
        _save_raw(jobs)
        return dict(target)


def delete_job(job_id: str) -> bool:
    with _LOCK:
        jobs = _load_raw()
        kept = [j for j in jobs if j.get("id") != job_id]
        if len(kept) == len(jobs):
            return False
        _save_raw(kept)
    return True


def _execute_job_payload(job: dict[str, Any]) -> tuple[bool, str, dict[str, Any]]:
    from dhiyami.server import custom_tools, research_vault, specialist_tools

    kind = job.get("kind", "")
    cfg = job.get("config") or {}
    save_vault = bool(job.get("save_to_vault", True))
    saved_count = 0

    existing_urls = set()
    if save_vault:
        existing_urls = {str(i.get("url", "")) for i in research_vault.list_items(limit=500) if i.get("url")}

    if kind == "arxiv_digest":
        res = specialist_tools.arxiv_search(
            str(cfg.get("query", "")),
            int(cfg.get("max_results") or 5),
            cfg.get("category"),
        )
        if not res.get("ok"):
            return False, str(res.get("error", "arXiv failed")), res
        papers = res.get("papers") or []
        if save_vault:
            for p in papers:
                u = str(p.get("url") or p.get("pdf") or "")
                if u and u in existing_urls:
                    continue
                research_vault.save_item(
                    title=str(p.get("title", "Untitled paper")),
                    kind="paper",
                    content=str(p.get("summary", "")),
                    url=u,
                    tags=["aiml", "digest", "arxiv"],
                )
                saved_count += 1
        return True, f"Fetched {len(papers)} paper(s); saved {saved_count} new to Vault.", res

    if kind == "cve_watch":
        res = specialist_tools.cve_lookup(
            cve_id=cfg.get("cve_id"),
            keyword=cfg.get("keyword"),
            limit=int(cfg.get("limit") or 5),
        )
        if not res.get("ok"):
            return False, str(res.get("error", "CVE lookup failed")), res
        cves = res.get("cves") or []
        if save_vault:
            for c in cves:
                refs = c.get("references") or []
                u = str(refs[0]) if refs else ""
                title = f"{c.get('id')} ({c.get('severity')})"
                if u and u in existing_urls:
                    continue
                research_vault.save_item(
                    title=title,
                    kind="cve",
                    content=str(c.get("description", "")),
                    url=u,
                    tags=["cyber", "cve", "digest"],
                )
                saved_count += 1
        return True, f"Checked {len(cves)} CVE(s); saved {saved_count} new to Vault.", res

    if kind == "hf_watch":
        res = specialist_tools.hf_model_search(
            str(cfg.get("query", "")),
            int(cfg.get("limit") or 5),
            str(cfg.get("sort") or "trendingScore"),
        )
        if not res.get("ok"):
            return False, str(res.get("error", "HF lookup failed")), res
        models = res.get("models") or []
        if save_vault:
            for m in models:
                u = str(m.get("url") or "")
                if u and u in existing_urls:
                    continue
                research_vault.save_item(
                    title=str(m.get("id", "model")),
                    kind="repo",
                    content=f"{m.get('pipeline_tag') or 'model'} · {m.get('downloads', 0)} downloads · {m.get('likes', 0)} likes",
                    url=u,
                    tags=["aiml", "huggingface", "digest"],
                )
                saved_count += 1
        return True, f"Found {len(models)} model(s); saved {saved_count} new to Vault.", res

    if kind == "custom_tool":
        tname = str(cfg.get("tool_name", ""))
        defn = custom_tools.get_tool(tname)
        if defn is None or not defn.get("enabled", True):
            return False, f"Custom tool '{tname}' missing or disabled.", {}
        if defn.get("needs_confirm"):
            return False, f"Refused unattended run: '{tname}' requires confirmation.", {}
        out = custom_tools.execute_tool(defn, cfg.get("args") or {})
        ok = bool(out.get("ok", False))
        return ok, f"Ran '{tname}' ({out.get('elapsed_ms', 0)} ms): ok={ok}", out

    return False, f"Unsupported automation kind '{kind}'.", {}


def run_job_now(job_id: str) -> dict[str, Any]:
    with _LOCK:
        jobs = _load_raw()
        target = next((j for j in jobs if j.get("id") == job_id), None)
        if target is None:
            raise KeyError(f"Automation '{job_id}' not found.")
        snapshot = dict(target)

    t0 = time.time()
    try:
        ok, summary, data = _execute_job_payload(snapshot)
    except Exception as exc:
        ok, summary, data = False, str(exc), {"error": str(exc)}
    now = time.time()
    iso = datetime.fromtimestamp(now, tz=timezone.utc).isoformat(timespec="seconds")
    entry = {
        "ts": now,
        "iso": iso,
        "ok": ok,
        "elapsed_ms": int((now - t0) * 1000),
        "summary": summary,
    }

    with _LOCK:
        jobs = _load_raw()
        for j in jobs:
            if j.get("id") == job_id:
                j["last_run_at"] = now
                j["last_run_iso"] = iso
                j["last_ok"] = ok
                j["last_summary"] = summary
                hist = list(j.get("history") or [])
                hist.insert(0, entry)
                j["history"] = hist[:_MAX_HISTORY]
                break
        _save_raw(jobs)

    return {"ok": ok, "job_id": job_id, "summary": summary, "elapsed_ms": entry["elapsed_ms"], "data": data}


def run_due_jobs() -> list[dict[str, Any]]:
    now = time.time()
    due_ids: list[str] = []
    for job in list_jobs():
        if not job.get("enabled", True):
            continue
        last = float(job.get("last_run_at") or 0)
        interval_s = max(_MIN_INTERVAL_MIN, int(job.get("interval_minutes") or 1440)) * 60
        if last == 0 or (now - last) >= interval_s:
            due_ids.append(str(job["id"]))
    results: list[dict[str, Any]] = []
    for jid in due_ids:
        results.append(run_job_now(jid))
    return results


def _loop() -> None:
    while not _STOP.wait(60):
        try:
            run_due_jobs()
        except Exception as exc:
            logger.debug("ops_automations loop error: %s", exc)


def start() -> None:
    global _THREAD
    if _THREAD is not None and _THREAD.is_alive():
        return
    _STOP.clear()
    _THREAD = threading.Thread(target=_loop, name="ops-automations", daemon=True)
    _THREAD.start()


def stop() -> None:
    _STOP.set()
