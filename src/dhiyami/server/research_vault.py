"""Local Research & Engineering Vault for Dhiyami.

Stores AI/ML papers, CVEs, code snippets, GitHub links, and engineering notes
locally in ``~/.dhiyami/research_vault.json`` so they can be saved from
either voice/chat or the Web Operations Dashboard and searched anytime.

Follows the standard tool module interface (``TOOLS``, ``NAMES``, ``run``).
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dhiyami.core.paths import get_config_dir

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_ALLOWED_KINDS = {"paper", "cve", "repo", "snippet", "note", "bookmark"}
_MAX_ITEMS = 1000


def _store_path() -> Path:
    return get_config_dir() / "research_vault.json"


def _load_raw() -> list[dict[str, Any]]:
    path = _store_path()
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return [x for x in data if isinstance(x, dict)]
    except (OSError, ValueError) as exc:
        logger.warning("Failed to load research_vault.json: %s", exc)
    return []


def _save_raw(items: list[dict[str, Any]]) -> None:
    path = _store_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(items[-_MAX_ITEMS:], indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _normalize_tags(raw: Any) -> list[str]:
    if isinstance(raw, str):
        parts = [p.strip().lower() for p in re.split(r"[,;\s]+", raw) if p.strip()]
    elif isinstance(raw, list):
        parts = [str(p).strip().lower() for p in raw if str(p).strip()]
    else:
        parts = []
    seen: list[str] = []
    for p in parts:
        clean = re.sub(r"[^a-z0-9_./-]", "", p)[:28]
        if clean and clean not in seen:
            seen.append(clean)
    return seen[:12]


def save_item(
    *,
    title: str,
    content: str = "",
    kind: str = "note",
    url: str = "",
    tags: list[str] | str | None = None,
    meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    clean_title = str(title or "").strip()
    if not clean_title:
        raise ValueError("Title is required.")
    clean_kind = str(kind or "note").strip().lower()
    if clean_kind not in _ALLOWED_KINDS:
        clean_kind = "note"
    clean_url = str(url or "").strip()
    if clean_url and not re.match(r"^https?://", clean_url, re.I):
        clean_url = ""
    now = time.time()
    item = {
        "id": uuid.uuid4().hex[:10],
        "title": clean_title[:240],
        "kind": clean_kind,
        "content": str(content or "").strip()[:8000],
        "url": clean_url[:500],
        "tags": _normalize_tags(tags),
        "meta": meta if isinstance(meta, dict) else {},
        "created_at": now,
        "created_iso": datetime.fromtimestamp(now, tz=timezone.utc).isoformat(timespec="seconds"),
    }
    with _LOCK:
        items = _load_raw()
        items.append(item)
        _save_raw(items)
    return item


def list_items(
    *,
    query: str = "",
    kind: str = "",
    tag: str = "",
    limit: int = 100,
) -> list[dict[str, Any]]:
    with _LOCK:
        items = list(reversed(_load_raw()))
    q = (query or "").strip().lower()
    k = (kind or "").strip().lower()
    t = (tag or "").strip().lower()
    out: list[dict[str, Any]] = []
    for item in items:
        if k and k != "all" and item.get("kind") != k:
            continue
        if t and t not in (item.get("tags") or []):
            continue
        if q:
            hay = " ".join(
                [
                    str(item.get("title", "")),
                    str(item.get("content", "")),
                    str(item.get("url", "")),
                    " ".join(item.get("tags") or []),
                ]
            ).lower()
            if q not in hay:
                continue
        out.append(item)
        if len(out) >= max(1, min(500, int(limit or 100))):
            break
    return out


def delete_item(item_id: str) -> bool:
    target = (item_id or "").strip()
    with _LOCK:
        items = _load_raw()
        kept = [i for i in items if i.get("id") != target]
        if len(kept) == len(items):
            return False
        _save_raw(kept)
    return True


def stats() -> dict[str, Any]:
    with _LOCK:
        items = _load_raw()
    by_kind: dict[str, int] = {}
    for item in items:
        k = str(item.get("kind", "note"))
        by_kind[k] = by_kind.get(k, 0) + 1
    return {"total": len(items), "by_kind": by_kind}


# -- Tool module contract for dhiyami_brain.py -----------------------------------

TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "vault_save",
            "description": (
                "Save a research paper, CVE, GitHub repository, code snippet, or technical note "
                "into the user's local Research Vault for later reference."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Short title or paper/CVE name."},
                    "kind": {
                        "type": "string",
                        "enum": ["paper", "cve", "repo", "snippet", "note", "bookmark"],
                    },
                    "content": {"type": "string", "description": "Summary, notes, or code snippet."},
                    "url": {"type": "string", "description": "Optional http(s) URL."},
                    "tags": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Tags like aiml, cyber, llm, python.",
                    },
                },
                "required": ["title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "vault_search",
            "description": "Search the user's saved Research & Engineering Vault by keyword, kind, or tag.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string"},
                    "kind": {"type": "string"},
                    "tag": {"type": "string"},
                    "limit": {"type": "integer"},
                },
            },
        },
    },
]

NAMES: set[str] = {t["function"]["name"] for t in TOOLS}


def run(name: str, args: dict[str, Any], said: str = "") -> Any:  # noqa: ARG001
    a = args or {}
    if name == "vault_save":
        try:
            saved = save_item(
                title=str(a.get("title", "")),
                content=str(a.get("content", "")),
                kind=str(a.get("kind", "note")),
                url=str(a.get("url", "")),
                tags=a.get("tags"),
            )
            return json.dumps({"ok": True, "saved": saved}, ensure_ascii=False)
        except ValueError as exc:
            return json.dumps({"ok": False, "error": str(exc)})
    if name == "vault_search":
        hits = list_items(
            query=str(a.get("query", "")),
            kind=str(a.get("kind", "")),
            tag=str(a.get("tag", "")),
            limit=int(a.get("limit") or 10),
        )
        return json.dumps({"ok": True, "count": len(hits), "items": hits}, ensure_ascii=False)
    return json.dumps({"ok": False, "error": f"Unknown vault tool: {name}"})
