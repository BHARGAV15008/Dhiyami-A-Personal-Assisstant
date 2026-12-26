"""Concurrent Multi-Agent Orchestrator for Dhiyami.

Provides specialized AI worker agents that can execute multiple tools and tasks
simultaneously using a bounded thread pool:
- ``coder_agent``: code_search, code_read, git_inspect, python_check
- ``aiml_agent``: arxiv_search, hf_model_search, ml_calc
- ``cyber_agent``: net_monitor, security_audit_code, llm_security_scan,
  http_header_audit, tls_cert_inspect, dns_posture_check, log_anomaly_scan,
  firewall_policy_review, password_policy_audit, ai_redteam_checklist,
  risk_cvss_estimator, dep_manifest_audit, threat_model_check,
  security_report_builder, cve_lookup, hash_analyze, jwt_decode, subnet_calc
- ``vault_agent``: vault_save, vault_search
- ``custom_agent``: runs any enabled non-confirmation custom tool

Each mission dispatches multiple tasks concurrently, tracks per-task lifecycle
(queued -> running -> completed | failed), timing, and structured results, and
returns the appropriate 3D hologram topology for live visualization.
"""

from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import os
from pathlib import Path
import re
from typing import Any

from dhiyami.core.paths import get_config_dir
from dhiyami.server.security_aiml_catalog import (
    AGENT_GROUPS,
    AIML_SPECIALIST_AGENTS,
    CYBER_SECURITY_AGENTS,
    EXTRA_PARALLEL_MISSIONS,
)

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_POOL = ThreadPoolExecutor(max_workers=10, thread_name_prefix="Urvashi-agent")
_TASKS: dict[str, dict[str, Any]] = {}
_MISSIONS: list[dict[str, Any]] = []
_EXTENSION_TOOLS: dict[str, Any] = {}
_MAX_TASKS = 120
_MAX_MISSIONS = 30
_ROOT_DIR = Path(__file__).resolve().parents[3]


def register_extension_tool(name: str, fn: Any) -> None:
    """Register an external tool runner (pentest, red-team, DevSecOps) for swarm dispatch."""
    _EXTENSION_TOOLS[name] = fn

BUILTIN_AGENTS: list[dict[str, Any]] = [
    {
        "id": "coder_agent",
        "name": "Principal Coder",
        "role": "Software Engineering & Codebase Analysis",
        "category": "core",
        "group": "Core Engineering & Memory",
        "accent": "#38bdf8",
        "topology": "torus",
        "builtin": True,
        "preferred_model": "claude-sonnet-5-5",
        "system_prompt": (
            "You are the Principal Software Engineer agent in a multi-agent team. "
            "Focus strictly on architecture, code quality, concrete diffs, edge cases, and testing. Be crisp and actionable."
        ),
        "tools": ["code_search", "code_read", "git_inspect", "python_check"],
    },
    {
        "id": "aiml_agent",
        "name": "AI/ML Researcher",
        "role": "Papers, Model Scouting & Compute Math",
        "category": "aiml",
        "group": "Architecture & Multimodal",
        "accent": "#c084fc",
        "topology": "neural",
        "builtin": True,
        "preferred_model": "openai/gpt-oss-120b",
        "system_prompt": (
            "You are the AI/ML Research Scientist agent in a multi-agent team. "
            "Focus on model architectures, evaluation metrics, VRAM/FLOPs trade-offs, training/inference design, and research insights."
        ),
        "tools": ["arxiv_search", "hf_model_search", "ml_calc"],
    },
    {
        "id": "cyber_agent",
        "name": "Cyber Defense Analyst",
        "role": "Defensive Security, Local Network & AI Safety",
        "category": "cyber",
        "group": "Crypto, Tokens, CVE & Triage",
        "accent": "#3dffa8",
        "topology": "shield",
        "builtin": True,
        "preferred_model": "claude-sonnet-5-5",
        "system_prompt": (
            "You are the Senior Defensive Cybersecurity Analyst agent in a multi-agent team. "
            "Focus strictly on authorized defense, OWASP/CWE risks, LLM safety (OWASP LLM Top 10), hardening, and concrete remediations."
        ),
        "tools": [
            "net_monitor",
            "security_audit_code",
            "llm_security_scan",
            "http_header_audit",
            "tls_cert_inspect",
            "dns_posture_check",
            "log_anomaly_scan",
            "firewall_policy_review",
            "password_policy_audit",
            "ai_redteam_checklist",
            "risk_cvss_estimator",
            "dep_manifest_audit",
            "threat_model_check",
            "security_report_builder",
            "cve_lookup",
            "hash_analyze",
            "jwt_decode",
            "subnet_calc",
        ],
    },
    {
        "id": "vault_agent",
        "name": "Knowledge Curator",
        "role": "Research Vault Indexing & Retrieval",
        "category": "core",
        "group": "Core Engineering & Memory",
        "accent": "#fbbf24",
        "topology": "constellation",
        "builtin": True,
        "preferred_model": "claude-haiku-5-5",
        "system_prompt": (
            "You are the Knowledge Curator agent in a multi-agent team. "
            "Synthesize notes, saved papers/CVEs, key takeaways, and structured references to keep the Research Vault organized."
        ),
        "tools": ["vault_search", "vault_save"],
    },
    {
        "id": "custom_agent",
        "name": "Custom Tool Runner",
        "role": "Executes User-Defined Integrations",
        "category": "core",
        "group": "Core Engineering & Memory",
        "accent": "#22d3ee",
        "topology": "globe",
        "builtin": True,
        "preferred_model": "openai/gpt-oss-120b",
        "system_prompt": (
            "You are the Automation & Integrations agent in a multi-agent team. "
            "Focus on API workflows, custom tool execution, and clean operational handoffs."
        ),
        "tools": ["*"],
    },
    {
        "id": "bounty_hunter_agent",
        "name": "Bug Bounty Strategist",
        "role": "ROE-Gated Recon, Attack Surface & CVSS Reports",
        "category": "cyber",
        "group": "Recon & Attack Surface",
        "accent": "#fb7185",
        "topology": "shield",
        "builtin": True,
        "preferred_model": "claude-sonnet-5-5",
        "system_prompt": (
            "You are the Authorized Bug Bounty Strategist agent. Always respect ROE scope gates first. "
            "Focus on attack-surface enumeration, CORS/header/TLS misconfigurations, CWE classification, "
            "CVSS v3.1 scoring, and evidence-backed remediation."
        ),
        "tools": [
            "pentest_surface_audit",
            "nmap_service_audit",
            "bounty_report_generate",
            "http_header_audit",
            "tls_cert_inspect",
            "dns_posture_check",
            "risk_cvss_estimator",
            "owasp_kb_recall",
        ],
    },
    {
        "id": "redteam_agent",
        "name": "AI Red-Team Engineer",
        "role": "OWASP LLM Top 10, Agentic Safety & PII Guard",
        "category": "cyber",
        "group": "SOC, DFIR, AI Red-Team & Compliance",
        "accent": "#f43f5e",
        "topology": "neural",
        "builtin": True,
        "preferred_model": "llama-3.3-70b-versatile",
        "system_prompt": (
            "You are the AI & Agentic Security Red-Team agent. Evaluate prompt-injection resistance, "
            "indirect RAG contamination, PII/secret leakage, and excessive agent agency against OWASP LLM v2.0."
        ),
        "tools": [
            "ai_redteam_suite",
            "pii_redact_guard",
            "llm_security_scan",
            "ai_redteam_checklist",
            "owasp_kb_recall",
        ],
    },
    {
        "id": "secops_scanner_agent",
        "name": "DevSecOps & Supply Chain",
        "role": "Repo Secret Scan, OSV CVEs & Log Triage",
        "category": "cyber",
        "group": "Code, Secrets & Supply Chain",
        "accent": "#f59e0b",
        "topology": "constellation",
        "builtin": True,
        "preferred_model": "claude-sonnet-5-5",
        "system_prompt": (
            "You are the DevSecOps & Supply-Chain Auditor agent. Detect leaked credentials, insecure coding sinks, "
            "vulnerable dependencies, and host exposure prior to deployment."
        ),
        "tools": [
            "workspace_secret_scan",
            "dep_manifest_audit",
            "log_anomaly_scan",
            "net_monitor",
            "git_inspect",
            "threat_model_check",
        ],
    },
    *CYBER_SECURITY_AGENTS,
    *AIML_SPECIALIST_AGENTS,
]

PARALLEL_MISSIONS: list[dict[str, Any]] = [
    *EXTRA_PARALLEL_MISSIONS,
    {
        "id": "bugbounty_triage_mission",
        "name": "Authorized Bug Bounty & Recon Triage",
        "description": "Runs ROE-gated HTTP/TLS surface audit, top-port service check on localhost, OWASP KB recall, and host socket posture in parallel.",
        "tasks": [
            {"agent_id": "bounty_hunter_agent", "tool": "pentest_surface_audit", "label": "ROE Surface Audit", "args": {"target": "http://127.0.0.1:8100/v1/health", "include_ct": False, "include_ports": True}},
            {"agent_id": "bounty_hunter_agent", "tool": "owasp_kb_recall", "label": "OWASP WSTG Recall", "args": {"query": "HTTP security headers CORS authentication session", "top_k": 3}},
            {"agent_id": "secops_scanner_agent", "tool": "net_monitor", "label": "Service Port Audit", "args": {"include_established": False, "limit": 20}},
            {"agent_id": "bounty_hunter_agent", "tool": "bounty_report_generate", "label": "Draft Bounty Report", "args": {"title": "Authorized Recon Assessment"}},
        ],
    },
    {
        "id": "genai_redteam_mission",
        "name": "GenAI & Agentic Red-Team Audit",
        "description": "Audits PII scrubber discipline, OWASP Agentic Security / Prompt Injection KB guides, and LLM safety checklist concurrently.",
        "tasks": [
            {"agent_id": "redteam_agent", "tool": "pii_redact_guard", "label": "PII Scrubber Self-Check", "args": {"text": "Test sk-live-1234567890abcdef1234 and secops@startup.io"}},
            {"agent_id": "redteam_agent", "tool": "owasp_kb_recall", "label": "OWASP Agentic LLM Recall", "args": {"query": "prompt injection excessive agency agent security", "top_k": 3}},
            {"agent_id": "redteam_agent", "tool": "ai_redteam_checklist", "label": "LLM v2.0 Red-Team Matrix", "args": {"app_name": "Dhiyami Startup Stack", "uses_tools": True, "uses_rag": True, "has_memory": True}},
            {"agent_id": "aiml_agent", "tool": "arxiv_search", "label": "Latest AI Safety Papers", "args": {"query": "LLM prompt injection defense agent", "category": "cs.CR", "max_results": 4}},
        ],
    },
    {
        "id": "startup_devsecops_gate",
        "name": "Startup Pre-Release DevSecOps Gate",
        "description": "Scans workspace secrets/sinks, git status, local logs, and STRIDE threat model before shipping.",
        "tasks": [
            {"agent_id": "secops_scanner_agent", "tool": "workspace_secret_scan", "label": "Secret & Sink Scan", "args": {"check_osv": False}},
            {"agent_id": "coder_agent", "tool": "git_inspect", "label": "Git Working Tree", "args": {"action": "status"}},
            {"agent_id": "secops_scanner_agent", "tool": "threat_model_check", "label": "STRIDE Gate Check", "args": {"system_description": "Multi-agent startup API server with RAG, biometric gates, and cloud LLM routers"}},
        ],
    },
    {
        "id": "security_posture_sweep",
        "name": "Full Security & AI Posture Sweep",
        "description": "Runs local socket monitor, STRIDE threat model, OWASP/ATLAS AI red-team plan, and git status simultaneously.",
        "tasks": [
            {"agent_id": "cyber_agent", "tool": "net_monitor", "label": "Local Socket Monitor", "args": {"include_established": True, "limit": 25}},
            {"agent_id": "cyber_agent", "tool": "threat_model_check", "label": "STRIDE Threat Model", "args": {"system_description": "Dhiyami AI assistant with FastAPI, local memory, custom tools, and LLM APIs"}},
            {"agent_id": "cyber_agent", "tool": "ai_redteam_checklist", "label": "OWASP/ATLAS Plan", "args": {"app_name": "Dhiyami", "uses_tools": True, "uses_rag": True, "has_memory": True}},
            {"agent_id": "coder_agent", "tool": "git_inspect", "label": "Repo Status Check", "args": {"action": "status"}},
        ],
    },
    {
        "id": "aiml_research_sprint",
        "name": "AI/ML Research Sprint",
        "description": "Computes 8B BF16 VRAM, fetches recent LLM agent papers on arXiv, and searches trending Hugging Face models in parallel.",
        "tasks": [
            {"agent_id": "aiml_agent", "tool": "ml_calc", "label": "8B BF16 Compute", "args": {"params_b": 8, "precision": "bf16", "context_length": 8192, "batch_size": 1, "training": True}},
            {"agent_id": "aiml_agent", "tool": "arxiv_search", "label": "arXiv LLM Agents", "args": {"query": "multi agent LLM", "category": "cs.AI", "max_results": 4}},
            {"agent_id": "aiml_agent", "tool": "hf_model_search", "label": "HF Model Scout", "args": {"query": "qwen", "sort": "downloads", "limit": 4}},
        ],
    },
    {
        "id": "dev_health_parallel",
        "name": "Dev Workspace Health Check",
        "description": "Runs git log, searches for TODOs/FastAPI routes, and checks local listening ports simultaneously.",
        "tasks": [
            {"agent_id": "coder_agent", "tool": "git_inspect", "label": "Recent Commits", "args": {"action": "log", "limit": 8}},
            {"agent_id": "coder_agent", "tool": "code_search", "label": "API Route Scan", "args": {"pattern": "def create_app", "max_results": 10}},
            {"agent_id": "cyber_agent", "tool": "net_monitor", "label": "Dev Ports Check", "args": {"include_established": False, "limit": 20}},
        ],
    },
]


def _custom_agents_path() -> Path:
    return get_config_dir() / "custom_agents.json"


def _load_custom_agents() -> list[dict[str, Any]]:
    path = _custom_agents_path()
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return [a for a in data if isinstance(a, dict)]
    except (OSError, ValueError):
        pass
    return []


def _save_custom_agents(items: list[dict[str, Any]]) -> None:
    path = _custom_agents_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(items, indent=2, ensure_ascii=False), encoding="utf-8")


def list_agents() -> list[dict[str, Any]]:
    with _LOCK:
        custom = _load_custom_agents()
    return [dict(a) for a in BUILTIN_AGENTS] + [dict(a) for a in custom]


def create_custom_agent(
    *,
    agent_id: str,
    name: str,
    role: str,
    tools: list[str],
    accent: str = "#38bdf8",
    topology: str = "torus",
    preferred_model: str = "claude-sonnet-5-5",
    system_prompt: str = "",
) -> dict[str, Any]:
    aid = str(agent_id or "").strip().lower().replace(" ", "_")
    if not aid or len(aid) < 2:
        raise ValueError("Agent id must be at least 2 characters.")
    if any(a["id"] == aid for a in BUILTIN_AGENTS):
        raise ValueError(f"Agent id '{aid}' conflicts with a built-in agent.")
    agent = {
        "id": aid,
        "name": str(name or aid).strip(),
        "role": str(role or "Specialized custom worker").strip(),
        "accent": str(accent or "#38bdf8"),
        "topology": topology if topology in ("globe", "shield", "neural", "torus", "constellation") else "torus",
        "builtin": False,
        "preferred_model": str(preferred_model or "claude-sonnet-5-5").strip(),
        "system_prompt": str(system_prompt or f"You are {name or aid}, a specialized AI agent: {role or 'custom worker'}.").strip(),
        "tools": [str(t).strip() for t in (tools or []) if str(t).strip()],
    }
    with _LOCK:
        items = [a for a in _load_custom_agents() if a.get("id") != aid]
        items.append(agent)
        _save_custom_agents(items)
    return agent


def delete_custom_agent(agent_id: str) -> bool:
    with _LOCK:
        items = _load_custom_agents()
        kept = [a for a in items if a.get("id") != agent_id]
        if len(kept) == len(items):
            return False
        _save_custom_agents(kept)
    return True


def _topology_for(tool: str, agent_id: str) -> str:
    low = tool.lower()
    if any(k in low for k in ("net_monitor", "dns_posture", "subnet", "firewall")):
        return "globe"
    if any(k in low for k in ("llm_security", "ai_redteam", "ml_calc")):
        return "neural"
    if any(k in low for k in ("arxiv", "hf_model", "vault")):
        return "constellation"
    if any(k in low for k in ("audit", "scan", "header", "tls", "cve", "jwt", "password", "cvss")):
        return "shield"
    if agent_id == "aiml_agent":
        return "neural"
    if agent_id == "cyber_agent":
        return "shield"
    if agent_id == "vault_agent":
        return "constellation"
    return "torus"


def _run_tool_by_name(tool: str, args: dict[str, Any]) -> dict[str, Any]:
    from dhiyami.server import (
        aiml_arsenal_pack,
        custom_tools,
        cyber_arsenal_pack,
        cyber_defense_tools,
        research_vault,
        specialist_tools,
    )

    if tool in _EXTENSION_TOOLS:
        res = _EXTENSION_TOOLS[tool](args)
        return res if isinstance(res, dict) else {"ok": True, "result": res}
    if tool in specialist_tools.NAMES:
        return specialist_tools.run_structured(tool, args)
    if tool in cyber_defense_tools.NAMES:
        return cyber_defense_tools.run_structured(tool, args)
    if tool in cyber_arsenal_pack.NAMES:
        return cyber_arsenal_pack.run_structured(tool, args)
    if tool in aiml_arsenal_pack.NAMES:
        return aiml_arsenal_pack.run_structured(tool, args)
    if tool == "vault_search":
        hits = research_vault.list_items(
            query=str(args.get("query", "")),
            kind=str(args.get("kind", "")),
            tag=str(args.get("tag", "")),
            limit=int(args.get("limit") or 10),
        )
        return {"ok": True, "count": len(hits), "items": hits}
    if tool == "vault_save":
        item = research_vault.save_item(
            title=str(args.get("title", "")),
            kind=str(args.get("kind", "note")),
            content=str(args.get("content", "")),
            url=str(args.get("url", "")),
            tags=args.get("tags"),
        )
        return {"ok": True, "saved": item}
    defn = custom_tools.get_tool(tool)
    if defn is not None:
        if not defn.get("enabled", True):
            return {"ok": False, "error": f"Custom tool '{tool}' is disabled."}
        if defn.get("needs_confirm"):
            return {"ok": False, "error": f"Refused parallel run: custom tool '{tool}' requires user confirmation."}
        return custom_tools.execute_tool(defn, args)
    return {"ok": False, "error": f"Unknown tool '{tool}'."}


def _execute_task(task_id: str) -> None:
    with _LOCK:
        task = _TASKS.get(task_id)
        if not task:
            return
        task["status"] = "running"
        task["started_at"] = time.time()
        tool = task["tool"]
        args = dict(task["args"])

    t0 = time.time()
    try:
        res = _run_tool_by_name(tool, args)
        ok = bool(res.get("ok", True))
    except Exception as exc:
        res = {"ok": False, "error": str(exc)}
        ok = False

    elapsed_ms = int((time.time() - t0) * 1000)
    with _LOCK:
        task = _TASKS.get(task_id)
        if task:
            task["status"] = "completed" if ok else "failed"
            task["ok"] = ok
            task["finished_at"] = time.time()
            task["elapsed_ms"] = elapsed_ms
            task["result"] = res
            if not ok:
                task["topology"] = "alert"


# Optional LLM callback injected by ops_dev_server / FastAPI app.
# Signature: (system_prompt: str, user_prompt: str, preferred_model: str) -> (text, model_used, ms)
_LLM_FN: Any = None


def set_llm_runner(fn: Any) -> None:
    global _LLM_FN
    _LLM_FN = fn


def _default_llm_call(system_prompt: str, user_prompt: str, preferred_model: str) -> tuple[str, str, int]:
    if callable(_LLM_FN):
        return _LLM_FN(system_prompt, user_prompt, preferred_model)
    # Minimal fallback using dhiyami_brain._chat if available
    try:
        from dhiyami.server import dhiyami_brain

        t0 = time.time()
        msg = dhiyami_brain._chat(
            [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
            tools=False,
        )
        return str(msg.get("content") or "").strip(), "dhiyami-brain", int((time.time() - t0) * 1000)
    except Exception as exc:
        return f"LLM unavailable: {exc}", "error", 0


_URL_RE = re.compile(r"https?://[^\s'\"<>]+", re.IGNORECASE)
_DOMAIN_RE = re.compile(r"\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|io|dev|ai|app|gov|edu|in|co|cloud|security)\b", re.IGNORECASE)
_CVE_RE = re.compile(r"\bCVE-\d{4}-\d{4,7}\b", re.IGNORECASE)
_CIDR_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}/\d{1,2}\b")
_PARAMS_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*b\b", re.IGNORECASE)
_PREC_RE = re.compile(r"\b(int4|int8|fp4|fp8|fp16|bf16|fp32)\b", re.IGNORECASE)
_PATH_RE = re.compile(r"(?:^|\s)((?:src|frontend|scripts|Assistant|tests|android)(?:/[A-Za-z0-9_.-]+)*)")


def _default_local_health_url() -> str:
    port = os.environ.get("DHIYAMI_PORT") or "8000"
    return f"http://127.0.0.1:{port}/v1/health"


def _extract_goal_context(goal: str, target: str = "") -> dict[str, Any]:
    raw_target = str(target or "").strip()
    combined = f"{raw_target} {goal}".strip()

    url_match = _URL_RE.search(raw_target) or _URL_RE.search(goal)
    url = url_match.group(0).rstrip(".,);") if url_match else _default_local_health_url()
    is_local_url = any(h in url.lower() for h in ("127.0.0.1", "localhost", "::1"))

    domain = ""
    if url_match:
        try:
            from urllib.parse import urlparse
            domain = urlparse(url).hostname or ""
        except Exception:
            domain = ""
    if not domain:
        dom_match = _DOMAIN_RE.search(combined)
        domain = dom_match.group(0) if dom_match else "localhost"

    path_match = _PATH_RE.search(combined)
    scan_dir = _ROOT_DIR
    if path_match:
        candidate = (_ROOT_DIR / path_match.group(1)).resolve()
        if candidate.exists() and (_ROOT_DIR == candidate or _ROOT_DIR in candidate.parents):
            scan_dir = candidate
    elif (_ROOT_DIR / "src" / "dhiyami" / "server").exists():
        scan_dir = _ROOT_DIR / "src" / "dhiyami" / "server"

    cve_match = _CVE_RE.search(combined)
    cidr_match = _CIDR_RE.search(combined)
    params_match = _PARAMS_RE.search(combined)
    prec_match = _PREC_RE.search(combined)

    stop = {"with", "from", "that", "this", "into", "over", "audit", "check", "analyze", "target", "build", "using", "agent", "swarm", "system", "security", "model"}
    words = [w.strip(".,:;!?()[]{}\"'") for w in combined.split()]
    keywords = [w for w in words if len(w) >= 3 and w.lower() not in stop and not w.startswith("http")]

    return {
        "target": raw_target,
        "url": url,
        "is_local_url": is_local_url,
        "domain": domain,
        "scan_dir": str(scan_dir),
        "cve_id": cve_match.group(0).upper() if cve_match else "",
        "cidr": cidr_match.group(0) if cidr_match else "127.0.0.1/24",
        "params_b": float(params_match.group(1)) if params_match else 8.0,
        "precision": prec_match.group(1).lower() if prec_match else ("int4" if "qlora" in combined.lower() else "bf16"),
        "training": any(k in combined.lower() for k in ("train", "finetun", "fine-tun", "qlora", "lora", "sft", "dpo", "rlhf")),
        "query": " ".join(keywords[:4]) or "AI security agent",
    }


def _read_first_manifest() -> tuple[str, str]:
    for fname, kind in (("pyproject.toml", "pyproject"), ("package.json", "package.json"), ("frontend/package.json", "package.json")):
        p = _ROOT_DIR / fname
        if p.exists():
            try:
                return p.read_text(encoding="utf-8")[:12000], kind
            except OSError:
                pass
    return "fastapi>=0.115.0\npydantic>=2.0\nuvicorn\n", "requirements"


def _build_tool_args(tool_name: str, goal: str, ctx: dict[str, Any], agent: dict[str, Any]) -> dict[str, Any]:
    if tool_name == "git_inspect":
        return {"action": "status", "path": str(_ROOT_DIR), "limit": 10}
    if tool_name == "code_search":
        q_tok = next((w for w in ctx["query"].split() if len(w) >= 4), "create_app")
        return {"pattern": q_tok, "path": ctx["scan_dir"], "max_results": 8}
    if tool_name == "code_read":
        sample = _ROOT_DIR / "src" / "dhiyami" / "server" / "multi_agent.py"
        return {"path": str(sample), "start_line": 1, "end_line": 60}
    if tool_name == "python_check":
        sample = _ROOT_DIR / "src" / "dhiyami" / "server" / "security_aiml_catalog.py"
        return {"path": str(sample)}
    if tool_name == "security_audit_code":
        sample = _ROOT_DIR / "src" / "dhiyami" / "server" / "ops_router.py"
        if not sample.exists():
            sample = Path(__file__).resolve()
        return {"path": str(sample), "language": "python"}
    if tool_name == "workspace_secret_scan":
        return {"path": ctx["scan_dir"], "check_osv": False}
    if tool_name == "pentest_surface_audit":
        return {"target": ctx["url"], "include_ct": False, "include_ports": ctx["is_local_url"]}
    if tool_name == "nmap_service_audit":
        host = ctx["domain"] if not ctx["is_local_url"] else "127.0.0.1"
        return {"target": host, "top_ports": 20}
    if tool_name == "http_header_audit":
        return {"url": ctx["url"], "allow_local": ctx["is_local_url"]}
    if tool_name == "tls_cert_inspect":
        host = ctx["domain"] if ctx["domain"] and ctx["domain"] != "localhost" else "example.com"
        return {"hostname": host, "port": 443}
    if tool_name == "dns_posture_check":
        host = ctx["domain"] if ctx["domain"] and ctx["domain"] != "localhost" else "example.com"
        return {"domain": host}
    if tool_name == "net_monitor":
        return {"include_established": True, "limit": 20}
    if tool_name == "subnet_calc":
        return {"cidr": ctx["cidr"]}
    if tool_name == "dep_manifest_audit":
        manifest, kind = _read_first_manifest()
        return {"manifest": manifest, "kind": kind}
    if tool_name == "cve_lookup":
        if ctx["cve_id"]:
            return {"cve_id": ctx["cve_id"], "limit": 5}
        return {"keyword": ctx["query"], "limit": 4}
    if tool_name == "risk_cvss_estimator":
        return {"av": "N", "ac": "L", "pr": "N", "ui": "N", "s": "U", "c": "H", "i": "L", "a": "L"}
    if tool_name == "hash_analyze":
        return {"text": f"dhiyami-integrity-{agent.get('id', 'check')}", "algorithm": "sha256"}
    if tool_name == "jwt_decode":
        # Safe synthetic structural JWT check (zero credentials)
        return {"token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhdWRpdC1jaGVjayIsInJvbGUiOiJyZWFkb25seSIsImlhdCI6MTcwMDAwMDAwMH0.signature"}
    if tool_name == "password_policy_audit":
        return {"sample": "AuditCheck#2026!", "min_length": 12}
    if tool_name == "firewall_policy_review":
        return {"rules": "default deny incoming\nallow 22/tcp from 10.0.0.0/8\nallow 8000/tcp loopback only"}
    if tool_name == "log_anomaly_scan":
        return {"logs": f"2026-12-25 INFO auth_ok user=local-ops target={ctx['domain']}\n2026-12-25 WARN rate_limit_probe src=127.0.0.1 path=/v1/ops/agents"}
    if tool_name == "threat_model_check":
        return {"system_description": f"{goal[:350]} (target={ctx['url']}, domain={ctx['domain']})", "components": ["API Gateway", "Multi-Agent Swarm", "Memory & RAG", "LLM Provider Router"]}
    if tool_name == "llm_security_scan":
        return {"text": goal[:1200], "context": agent.get("role", "AI Security")}
    if tool_name == "ai_redteam_checklist":
        return {"app_name": "Dhiyami Startup Stack", "uses_tools": True, "uses_rag": True, "has_memory": True}
    if tool_name == "ai_redteam_suite":
        return {"targetUrl": ""}
    if tool_name == "pii_redact_guard":
        return {"text": f"Goal telemetry check: {goal[:400]}"}
    if tool_name == "owasp_kb_recall":
        return {"query": f"{agent.get('name', '')} {ctx['query']}"[:120], "top_k": 3}
    if tool_name == "bounty_report_generate":
        return {"title": f"Authorized Assessment ({ctx['domain']})"}
    if tool_name == "security_report_builder":
        return {
            "title": f"{agent.get('name', 'Security')} Assessment",
            "scope": ctx["url"],
            "findings": [{"title": f"Scope verified for {ctx['domain']}", "severity": "info", "detail": goal[:160]}],
        }
    if tool_name == "ml_calc":
        return {
            "params_b": ctx["params_b"],
            "precision": ctx["precision"],
            "context_length": 8192,
            "batch_size": 2 if ctx["training"] else 1,
            "training": ctx["training"],
        }
    if tool_name == "arxiv_search":
        cat = "cs.CR" if agent.get("category") == "cyber" else "cs.AI"
        return {"query": ctx["query"], "category": cat, "max_results": 3}
    if tool_name == "hf_model_search":
        return {"query": "qwen", "sort": "downloads", "limit": 3}
    if tool_name == "vault_search":
        first_tok = ctx["query"].split()[0] if ctx["query"].split() else ""
        return {"query": first_tok, "limit": 5}
    if tool_name == "vault_save":
        return {"query": "", "limit": 5}  # non-destructive lookup during autonomous passes
    return {
        "text": goal[:1000],
        "path": ctx["scan_dir"],
        "target": ctx["url"],
        "domain": ctx["domain"],
        "params_b": ctx["params_b"],
        "precision": ctx["precision"],
    }


def _auto_tool_for_agent(agent: dict[str, Any], goal: str, target: str = "") -> tuple[str, dict[str, Any]] | None:
    tools = [str(t) for t in (agent.get("tools") or []) if t and t != "*" and t != "vault_save"]
    if not tools:
        return None
    ctx = _extract_goal_context(goal, target)
    # Prefer deterministic local/fast tools first when available, keeping remote lookups secondary
    preferred = [t for t in tools if t not in ("arxiv_search", "hf_model_search", "cve_lookup", "tls_cert_inspect", "dns_posture_check")]
    chosen = preferred[0] if preferred else tools[0]
    return chosen, _build_tool_args(chosen, goal, ctx, agent)


def _run_agent_tools(agent: dict[str, Any], goal: str, target: str = "") -> list[dict[str, Any]]:
    """Run up to 3 real specialized tools declared by this agent, returning structured records."""
    tools = [str(t) for t in (agent.get("tools") or []) if t and t != "*" and t != "vault_save"]
    if not tools:
        if "*" in (agent.get("tools") or []):
            tools = ["net_monitor"]
        else:
            return []
    ctx = _extract_goal_context(goal, target)
    # Prioritize distinct pack tools + fast deterministic tools, keeping external network calls within budget
    from dhiyami.server import aiml_arsenal_pack, cyber_arsenal_pack

    pack_tools = [t for t in tools if (t in cyber_arsenal_pack.NAMES or t in aiml_arsenal_pack.NAMES)]
    fast_base = [t for t in tools if t not in pack_tools and t not in ("arxiv_search", "hf_model_search", "cve_lookup", "tls_cert_inspect", "dns_posture_check")]
    selected = (pack_tools[:2] + fast_base[:2] + tools)[:3]
    # Deduplicate while preserving order
    seen_s: set[str] = set()
    selected = [t for t in selected if not (t in seen_s or seen_s.add(t))]

    runs: list[dict[str, Any]] = []
    for tname in selected:
        targs = _build_tool_args(tname, goal, ctx, agent)
        run_name = "vault_search" if tname == "vault_save" else tname
        t0 = time.time()
        try:
            res = _run_tool_by_name(run_name, targs)
        except Exception as exc:
            res = {"ok": False, "error": str(exc)}
        runs.append({
            "tool": tname,
            "args": targs,
            "ok": bool(res.get("ok", True)) if isinstance(res, dict) else True,
            "elapsed_ms": int((time.time() - t0) * 1000),
            "result": res,
        })
    return runs


def _classify_tool_findings(tool_runs: list[dict[str, Any]]) -> tuple[int, str, list[str]]:
    """Extract normalized finding count, max severity, and key facts from real tool outputs."""
    highlights: list[str] = []
    count = 0
    sev_rank = {"info": 0, "low": 1, "medium": 2, "high": 3, "critical": 4}
    max_sev = "info"

    def _bump(s: str) -> None:
        nonlocal max_sev
        sl = s.lower()
        if sl in sev_rank and sev_rank[sl] > sev_rank[max_sev]:
            max_sev = sl

    for run in tool_runs:
        tname = run.get("tool", "tool")
        res = run.get("result") or {}
        if not isinstance(res, dict):
            continue
        if not run.get("ok", True):
            highlights.append(f"`{tname}`: {res.get('error', 'reported issue')}")
            continue

        findings = res.get("findings")
        if isinstance(findings, list):
            count += len(findings)
            for f in findings[:3]:
                if isinstance(f, dict):
                    sev = str(f.get("severity") or "medium").lower()
                    _bump(sev)
                    highlights.append(f"`{tname}` [{sev.upper()}]: {f.get('title') or f.get('message') or f.get('check') or json.dumps(f)[:90]}")
                else:
                    highlights.append(f"`{tname}`: {str(f)[:90]}")
            continue

        if "exposed" in res and isinstance(res["exposed"], list):
            exp = res["exposed"]
            count += len(exp)
            if exp:
                _bump("medium")
            highlights.append(f"`{tname}`: {len(res.get('listening', []))} listening sockets ({len(exp)} wildcard-exposed)")
        elif "missing_headers" in res:
            miss = res.get("missing_headers") or []
            count += len(miss)
            if len(miss) >= 3:
                _bump("medium")
            highlights.append(f"`{tname}`: HTTP grade `{res.get('grade', '?')}`, missing {len(miss)} security header(s)")
        elif "vram_total_gb" in res or "total_gb" in res:
            gb = res.get("vram_total_gb") or res.get("total_gb")
            highlights.append(f"`{tname}`: Estimated VRAM `{gb} GB` ({res.get('precision', '')})")
        elif "checks" in res and isinstance(res["checks"], list):
            count += len(res["checks"])
            highlights.append(f"`{tname}`: Generated {len(res['checks'])} structured audit check(s)")
        elif "stride" in res and isinstance(res["stride"], list):
            count += len(res["stride"])
            highlights.append(f"`{tname}`: Mapped {len(res['stride'])} STRIDE threat vector(s)")
        elif "papers" in res and isinstance(res["papers"], list):
            highlights.append(f"`{tname}`: Retrieved {len(res['papers'])} arXiv paper(s)")
        elif "models" in res and isinstance(res["models"], list):
            highlights.append(f"`{tname}`: Scouted {len(res['models'])} HuggingFace model(s)")
        elif "items" in res and isinstance(res["items"], list):
            highlights.append(f"`{tname}`: Recalled {len(res['items'])} knowledge item(s)")
        elif "matches" in res and isinstance(res["matches"], list):
            highlights.append(f"`{tname}`: Found {len(res['matches'])} code search match(es)")
        elif "cvss_score" in res:
            sev = str(res.get("severity") or "medium").lower()
            _bump(sev)
            count += 1
            highlights.append(f"`{tname}`: CVSS v3.1 `{res.get('cvss_score')}` ({sev.upper()})")
        else:
            highlights.append(f"`{tname}`: Completed in {run.get('elapsed_ms', 0)} ms")

    return count, max_sev, highlights


def _format_deterministic_response(agent: dict[str, Any], goal: str, tool_runs: list[dict[str, Any]], highlights: list[str]) -> str:
    lines = [
        f"**{agent.get('name')}** (`{agent.get('group') or agent.get('category', 'core')}`)",
        f"- **Mission**: {goal[:160]}",
    ]
    if highlights:
        lines.append("- **Live Tool Telemetry**:")
        for h in highlights[:5]:
            lines.append(f"  - {h}")
    else:
        lines.append("- **Execution**: Executed local domain evaluation cleanly.")
    if tool_runs:
        tools_ok = sum(1 for r in tool_runs if r.get("ok"))
        lines.append(f"- **Verification**: `{tools_ok}/{len(tool_runs)}` real tool checks completed.")
    return "\n".join(lines)


def _run_ai_agent_worker(
    task_id: str,
    mission_id: str,
    agent: dict[str, Any],
    goal: str,
    run_tools: bool,
    target: str = "",
) -> None:
    with _LOCK:
        task = _TASKS.get(task_id)
        if not task:
            return
        task["status"] = "running"
        task["started_at"] = time.time()

    t0 = time.time()
    tool_runs: list[dict[str, Any]] = []
    tool_data: dict[str, Any] | None = None
    tool_name = ""

    if run_tools:
        tool_runs = _run_agent_tools(agent, goal, target)
        if tool_runs:
            tool_name = ", ".join(r["tool"] for r in tool_runs)
            tool_data = tool_runs[0].get("result")

    findings_count, max_sev, highlights = _classify_tool_findings(tool_runs)

    prompt = f"TEAM GOAL:\n{goal}\n"
    if target:
        prompt += f"AUTHORIZED TARGET / SCOPE: {target}\n"
    if tool_runs:
        compact = [
            {"tool": r["tool"], "ok": r["ok"], "elapsed_ms": r["elapsed_ms"], "result": r["result"]}
            for r in tool_runs
        ]
        snippet = json.dumps(compact, ensure_ascii=False, default=str)[:2800]
        prompt += f"\nLIVE TOOL TELEMETRY ({tool_name}):\n{snippet}\n"
    prompt += "\nAnalyze the real tool outputs above for your specialization. Give crisp, evidence-backed findings & action items (max ~180 words)."

    text, model_used, _llm_ms = _default_llm_call(
        str(agent.get("system_prompt") or f"You are {agent.get('name')}."),
        prompt,
        str(agent.get("preferred_model") or "claude-sonnet-5-5"),
    )

    tools_succeeded = any(r.get("ok") for r in tool_runs)
    if model_used == "error" and (tools_succeeded or not run_tools):
        # Graceful deterministic tool synthesis when LLM provider is unavailable/offline
        text = _format_deterministic_response(agent, goal, tool_runs, highlights)
        model_used = "deterministic-tool-engine"

    ok = model_used != "error"
    elapsed_ms = int((time.time() - t0) * 1000)
    with _LOCK:
        task = _TASKS.get(task_id)
        if task:
            task["status"] = "completed" if ok else "failed"
            task["ok"] = ok
            task["finished_at"] = time.time()
            task["elapsed_ms"] = elapsed_ms
            task["model_used"] = model_used
            task["findings_count"] = findings_count
            task["severity"] = max_sev
            task["highlights"] = highlights
            task["result"] = {
                "ok": ok,
                "response": text,
                "tool": tool_name or None,
                "tool_data": tool_data,
                "tool_runs": tool_runs,
                "findings_count": findings_count,
                "severity": max_sev,
            }
            if not ok:
                task["topology"] = "alert"


def _reports_dir() -> Path:
    return get_config_dir() / "ops_reports"


def _save_mission_report_to_disk(report: dict[str, Any]) -> None:
    try:
        rdir = _reports_dir()
        rdir.mkdir(parents=True, exist_ok=True)
        mid = str(report.get("mission_id") or "latest")
        safe_mid = re.sub(r"[^A-Za-z0-9_.-]+", "_", mid)
        (rdir / f"{safe_mid}.json").write_text(json.dumps(report, indent=2, ensure_ascii=False, default=str), encoding="utf-8")
        (rdir / f"{safe_mid}.md").write_text(str(report.get("markdown") or ""), encoding="utf-8")
    except OSError as exc:
        logger.debug("Could not persist mission report: %s", exc)


def build_mission_report(mission_id: str | None = None) -> dict[str, Any]:
    """Build a grouped executive & technical report across Cyber, AI/ML, and Core agent groups."""
    with _LOCK:
        mission = None
        if mission_id and mission_id != "latest":
            mission = next((m for m in _MISSIONS if m["id"] == mission_id), None)
        elif _MISSIONS:
            mission = _MISSIONS[0]

        if mission is None:
            # Try loading from disk if not in live memory
            if mission_id and mission_id != "latest":
                safe_mid = re.sub(r"[^A-Za-z0-9_.-]+", "_", mission_id)
                jpath = _reports_dir() / f"{safe_mid}.json"
                if jpath.exists():
                    return json.loads(jpath.read_text(encoding="utf-8"))
            raise KeyError(f"Mission '{mission_id or 'latest'}' not found.")

        task_list = [dict(_TASKS[tid]) for tid in mission.get("task_ids", []) if tid in _TASKS]

    agent_map = {a["id"]: a for a in list_agents()}
    cat_labels = {"cyber": "Cybersecurity & Ethical Hacking", "aiml": "AI / ML Engineering & Research", "core": "Core Engineering & Synthesis"}
    sev_counts = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
    grouped: dict[str, dict[str, list[dict[str, Any]]]] = {}
    coordinator_summary = ""
    total_findings = 0
    total_tools = 0
    completed_count = 0
    failed_count = 0
    running_count = 0

    for t in task_list:
        status = t.get("status", "queued")
        if status == "completed":
            completed_count += 1
        elif status == "failed":
            failed_count += 1
        else:
            running_count += 1

        if t.get("agent_id") == "coordinator":
            res = t.get("result") or {}
            coordinator_summary = str(res.get("response") or "")
            continue

        ag = agent_map.get(t.get("agent_id", ""), {})
        cat = str(t.get("category") or ag.get("category") or "core")
        sub = str(t.get("group") or ag.get("group") or "General")
        res = t.get("result") or {}
        tool_runs = res.get("tool_runs") if isinstance(res.get("tool_runs"), list) else []
        if not tool_runs and t.get("tool") and t.get("tool") != "ai_agent":
            # Preset task style
            tr = [{"tool": t["tool"], "ok": bool(t.get("ok", True)), "elapsed_ms": t.get("elapsed_ms") or 0, "result": res}]
            f_cnt, sev, hi = _classify_tool_findings(tr)
            total_tools += 1
        else:
            f_cnt = int(t.get("findings_count") or res.get("findings_count") or 0)
            sev = str(t.get("severity") or res.get("severity") or "info").lower()
            hi = list(t.get("highlights") or [])
            total_tools += len(tool_runs)

        total_findings += f_cnt
        sev_counts[sev if sev in sev_counts else "info"] += 1

        entry = {
            "task_id": t.get("id"),
            "agent_id": t.get("agent_id"),
            "agent_name": ag.get("name") or t.get("label"),
            "role": ag.get("role") or "",
            "category": cat,
            "group": sub,
            "status": status,
            "ok": t.get("ok"),
            "elapsed_ms": t.get("elapsed_ms"),
            "model_used": t.get("model_used") or "",
            "tool": res.get("tool") or t.get("tool"),
            "findings_count": f_cnt,
            "severity": sev,
            "highlights": hi,
            "response": str(res.get("response") or "") if isinstance(res, dict) else "",
        }
        grouped.setdefault(cat, {}).setdefault(sub, []).append(entry)

    # Render clean hierarchical Markdown report
    md_lines = [
        f"# Dhiyami Multi-Agent Grouped Report — {mission.get('name', 'Mission')}",
        "",
        f"- **Mission ID**: `{mission.get('id')}`",
        f"- **Generated**: `{datetime.now(timezone.utc).isoformat(timespec='seconds')}`",
        f"- **Target / Scope**: `{mission.get('target') or 'Local Workspace & Loopback Services'}`",
        f"- **Agents Run**: `{len([t for t in task_list if t.get('agent_id') != 'coordinator'])}` (`{completed_count}` completed, `{running_count}` active, `{failed_count}` failed)",
        f"- **Real Tools Executed**: `{total_tools}` | **Findings & Checks Logged**: `{total_findings}`",
        f"- **Severity Breakdown**: Critical `{sev_counts['critical']}` · High `{sev_counts['high']}` · Medium `{sev_counts['medium']}` · Low `{sev_counts['low']}` · Info `{sev_counts['info']}`",
        "",
    ]
    if coordinator_summary:
        md_lines.extend(["## Executive Synthesis", "", coordinator_summary, ""])

    groups_payload: list[dict[str, Any]] = []
    for cat in ("cyber", "aiml", "core"):
        submap = grouped.get(cat)
        if not submap:
            continue
        md_lines.extend([f"## {cat_labels.get(cat, cat.upper())}", ""])
        for sub_name, entries in submap.items():
            sub_tools = sum(1 for e in entries if e.get("tool"))
            sub_findings = sum(int(e.get("findings_count") or 0) for e in entries)
            groups_payload.append({
                "category": cat,
                "category_label": cat_labels.get(cat, cat),
                "group": sub_name,
                "agent_count": len(entries),
                "tool_runs": sub_tools,
                "findings_count": sub_findings,
                "agents": entries,
            })
            md_lines.extend([f"### Group: {sub_name} ({len(entries)} agent{'s' if len(entries) != 1 else ''})", ""])
            for e in entries:
                badge = f"[{e['severity'].upper()}]"
                dur = f"{e['elapsed_ms']}ms" if e.get("elapsed_ms") is not None else e["status"]
                md_lines.append(f"#### {e['agent_name']} (`{e['agent_id']}`) {badge} — `{e['status']}` ({dur})")
                if e.get("role"):
                    md_lines.append(f"- **Specialization**: {e['role']}")
                if e.get("tool"):
                    md_lines.append(f"- **Tools Run**: `{e['tool']}`")
                if e.get("highlights"):
                    for h in e["highlights"]:
                        md_lines.append(f"  - {h}")
                if e.get("response"):
                    md_lines.append("")
                    md_lines.append(e["response"])
                md_lines.append("")

    report = {
        "ok": True,
        "mission_id": mission.get("id"),
        "mission_name": mission.get("name"),
        "created_iso": mission.get("created_iso"),
        "target": mission.get("target") or "",
        "summary": {
            "total_tasks": len(task_list),
            "completed": completed_count,
            "running": running_count,
            "failed": failed_count,
            "tools_executed": total_tools,
            "total_findings": total_findings,
            "severity_breakdown": sev_counts,
            "groups_count": len(groups_payload),
        },
        "coordinator_summary": coordinator_summary,
        "groups": groups_payload,
        "markdown": "\n".join(md_lines).strip() + "\n",
    }
    if running_count == 0 and task_list:
        _save_mission_report_to_disk(report)
    return report


def list_reports(limit: int = 20) -> list[dict[str, Any]]:
    seen: dict[str, dict[str, Any]] = {}
    with _LOCK:
        missions_copy = list(_MISSIONS[:limit])
    for m in missions_copy:
        mid = str(m.get("id") or "")
        try:
            rep = build_mission_report(mid)
            seen[mid] = {
                "mission_id": mid,
                "mission_name": rep["mission_name"],
                "created_iso": rep["created_iso"],
                "target": rep["target"],
                "summary": rep["summary"],
            }
        except KeyError:
            pass
    rdir = _reports_dir()
    if rdir.exists():
        for jf in sorted(rdir.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)[:limit]:
            try:
                data = json.loads(jf.read_text(encoding="utf-8"))
                mid = str(data.get("mission_id") or jf.stem)
                if mid not in seen:
                    seen[mid] = {
                        "mission_id": mid,
                        "mission_name": data.get("mission_name", mid),
                        "created_iso": data.get("created_iso", ""),
                        "target": data.get("target", ""),
                        "summary": data.get("summary", {}),
                    }
            except (OSError, ValueError):
                pass
    return list(seen.values())[:limit]


def _maybe_synthesize(mission_id: str, goal: str, child_ids: list[str], target: str = "") -> None:
    # Wait up to 90s for all parallel specialist agents to finish
    deadline = time.time() + 90
    while time.time() < deadline:
        with _LOCK:
            done = all(
                (_TASKS.get(cid) or {}).get("status") in ("completed", "failed")
                for cid in child_ids
            )
        if done:
            break
        time.sleep(0.25)

    agent_map = {a["id"]: a for a in list_agents()}
    with _LOCK:
        reports = []
        for cid in child_ids:
            t = _TASKS.get(cid) or {}
            ag = agent_map.get(t.get("agent_id", ""), {})
            grp = t.get("group") or ag.get("group") or ag.get("category") or "general"
            resp = ((t.get("result") or {}).get("response") or "")
            reports.append(f"### [{grp}] {t.get('label', t.get('agent_id'))} ({t.get('model_used', '')})\n{resp[:1500]}")

    synth_id = uuid.uuid4().hex[:10]
    now = time.time()
    with _LOCK:
        _TASKS[synth_id] = {
            "id": synth_id,
            "mission_id": mission_id,
            "agent_id": "coordinator",
            "category": "core",
            "group": "Core Engineering & Synthesis",
            "tool": "ai_synthesis",
            "label": "Chief Coordinator · Grouped Synthesis",
            "args": {"goal": goal[:120], "target": target},
            "topology": "constellation",
            "status": "running",
            "ok": None,
            "created_at": now,
            "started_at": now,
            "finished_at": None,
            "elapsed_ms": None,
            "result": None,
        }
        for m in _MISSIONS:
            if m["id"] == mission_id:
                m["task_ids"].append(synth_id)
                break

    t0 = time.time()
    combined = (
        f"GOAL: {goal}\nTARGET: {target or 'Local Workspace'}\n\nGROUPED SPECIALIST REPORTS:\n\n"
        + "\n\n".join(reports)
        + "\n\nProduce a crisp unified executive report grouped by Cyber Security & AI/ML priorities, verified tool findings, and immediate remediation/action items."
    )
    text, model_used, _ = _default_llm_call(
        "You are the Chief Orchestrator AI synthesizing grouped Cyber & AI/ML specialist reports into one verified executive report.",
        combined,
        "claude-sonnet-5-5",
    )
    if model_used == "error":
        text = f"### Unified Grouped Synthesis\nCompleted `{len(child_ids)}` specialized agents across `{goal[:100]}`.\nSee per-group findings and downloadable Markdown report."
        model_used = "deterministic-synthesizer"
    ok = model_used != "error"
    with _LOCK:
        task = _TASKS.get(synth_id)
        if task:
            task["status"] = "completed" if ok else "failed"
            task["ok"] = ok
            task["finished_at"] = time.time()
            task["elapsed_ms"] = int((time.time() - t0) * 1000)
            task["model_used"] = model_used
            task["result"] = {"ok": ok, "response": text}
            if not ok:
                task["topology"] = "alert"
    try:
        build_mission_report(mission_id)
    except Exception:
        pass


def dispatch_ai_swarm(
    goal: str,
    agent_ids: list[str] | None = None,
    *,
    target: str = "",
    include_synthesis: bool = True,
    run_tools: bool = True,
) -> dict[str, Any]:
    clean_goal = str(goal or "").strip()
    if not clean_goal:
        raise ValueError("Provide a goal for the AI agent team.")
    all_agents = {a["id"]: a for a in list_agents()}
    chosen_ids = [aid for aid in (agent_ids or ["coder_agent", "aiml_agent", "cyber_agent"]) if aid in all_agents]
    if not chosen_ids:
        raise ValueError("Select at least one valid agent.")

    mission_id = uuid.uuid4().hex[:8]
    now = time.time()
    child_ids: list[str] = []
    batch_ids = chosen_ids[:20]

    with _LOCK:
        for aid in batch_ids:
            ag = all_agents[aid]
            tid = uuid.uuid4().hex[:10]
            _TASKS[tid] = {
                "id": tid,
                "mission_id": mission_id,
                "agent_id": aid,
                "category": ag.get("category", "core"),
                "group": ag.get("group", "General"),
                "tool": "ai_agent",
                "label": f"{ag['name']} · Real Agent",
                "args": {"goal": clean_goal[:140], "target": target},
                "topology": ag.get("topology", "torus"),
                "status": "queued",
                "ok": None,
                "created_at": now,
                "started_at": None,
                "finished_at": None,
                "elapsed_ms": None,
                "result": None,
            }
            child_ids.append(tid)

        mission = {
            "id": mission_id,
            "name": f"Swarm ({len(batch_ids)}): {clean_goal[:44]}",
            "target": target,
            "groups": sorted({str(all_agents[aid].get("group") or "General") for aid in batch_ids}),
            "created_at": now,
            "created_iso": datetime.fromtimestamp(now, tz=timezone.utc).isoformat(timespec="seconds"),
            "task_ids": list(child_ids),
        }
        _MISSIONS.insert(0, mission)
        del _MISSIONS[_MAX_MISSIONS:]

    for aid, tid in zip(batch_ids, child_ids):
        _POOL.submit(_run_ai_agent_worker, tid, mission_id, all_agents[aid], clean_goal, run_tools, target)

    if include_synthesis and len(child_ids) >= 2:
        _POOL.submit(_maybe_synthesize, mission_id, clean_goal, list(child_ids), target)

    return {"ok": True, "mission": mission, "task_ids": child_ids}


def list_groups() -> list[dict[str, Any]]:
    agents = list_agents()
    out: list[dict[str, Any]] = []
    seen_labels: set[str] = set()
    for grp in AGENT_GROUPS:
        lbl = grp["label"]
        seen_labels.add(lbl)
        members = [a["id"] for a in agents if (a.get("group") or "General") == lbl]
        out.append({**grp, "count": len(members), "agent_ids": members})
    extra = sorted({str(a.get("group") or "General") for a in agents if (a.get("group") or "General") not in seen_labels})
    for lbl in extra:
        members = [a["id"] for a in agents if (a.get("group") or "General") == lbl]
        cat = agents[[a["id"] for a in agents].index(members[0])].get("category", "core") if members else "core"
        out.append({"id": lbl.lower().replace(" ", "_"), "label": lbl, "category": cat, "accent": "#38bdf8", "description": "", "count": len(members), "agent_ids": members})
    return out


def dispatch_group_swarm(
    goal: str,
    *,
    groups: list[str] | None = None,
    category: str | None = None,
    target: str = "",
    include_synthesis: bool = True,
    run_tools: bool = True,
) -> dict[str, Any]:
    agents = list_agents()
    want_groups = {g.strip().lower() for g in (groups or []) if g.strip()}
    want_cat = (category or "").strip().lower()
    selected = []
    for a in agents:
        cat_ok = (not want_cat) or (want_cat == "all") or str(a.get("category") or "core").lower() == want_cat
        grp_lbl = str(a.get("group") or "General").lower()
        grp_ok = (not want_groups) or (grp_lbl in want_groups)
        if cat_ok and grp_ok:
            selected.append(a["id"])
    if not selected:
        raise ValueError("No agents matched the requested group/category filter.")
    return dispatch_ai_swarm(
        goal,
        selected[:20],
        target=target,
        include_synthesis=include_synthesis,
        run_tools=run_tools,
    )


def dispatch_parallel(tasks: list[dict[str, Any]], *, mission_name: str = "Custom Parallel Batch") -> dict[str, Any]:
    if not tasks:
        raise ValueError("Provide at least one task.")
    batch = tasks[:16]
    mission_id = uuid.uuid4().hex[:8]
    now = time.time()
    created_ids: list[str] = []
    agent_map = {a["id"]: a for a in list_agents()}

    with _LOCK:
        for raw in batch:
            tid = uuid.uuid4().hex[:10]
            aid = str(raw.get("agent_id") or "coder_agent")
            ag = agent_map.get(aid, {})
            tool = str(raw.get("tool") or "").strip()
            if not tool:
                continue
            _TASKS[tid] = {
                "id": tid,
                "mission_id": mission_id,
                "agent_id": aid,
                "category": ag.get("category", "core"),
                "group": ag.get("group", "General"),
                "tool": tool,
                "label": str(raw.get("label") or tool.replace("_", " ").title()),
                "args": raw.get("args") if isinstance(raw.get("args"), dict) else {},
                "topology": _topology_for(tool, aid),
                "status": "queued",
                "ok": None,
                "created_at": now,
                "started_at": None,
                "finished_at": None,
                "elapsed_ms": None,
                "result": None,
            }
            created_ids.append(tid)

        # Trim oldest completed tasks to keep memory bounded
        if len(_TASKS) > _MAX_TASKS:
            oldest = sorted(_TASKS.values(), key=lambda x: x["created_at"])[: len(_TASKS) - _MAX_TASKS]
            for old in oldest:
                if old["status"] in ("completed", "failed"):
                    _TASKS.pop(old["id"], None)

        mission = {
            "id": mission_id,
            "name": mission_name,
            "created_at": now,
            "created_iso": datetime.fromtimestamp(now, tz=timezone.utc).isoformat(timespec="seconds"),
            "task_ids": created_ids,
        }
        _MISSIONS.insert(0, mission)
        del _MISSIONS[_MAX_MISSIONS:]

    for tid in created_ids:
        _POOL.submit(_execute_task, tid)

    return {"ok": True, "mission": mission, "task_ids": created_ids}


def run_mission_preset(preset_id: str) -> dict[str, Any]:
    preset = next((m for m in PARALLEL_MISSIONS if m["id"] == preset_id), None)
    if preset is None:
        raise KeyError(f"Unknown mission preset '{preset_id}'.")
    return dispatch_parallel(list(preset["tasks"]), mission_name=preset["name"])


def list_state(limit_tasks: int = 60) -> dict[str, Any]:
    from dhiyami.server import aiml_arsenal_pack, cyber_arsenal_pack, cyber_defense_tools, specialist_tools

    with _LOCK:
        tasks = sorted(_TASKS.values(), key=lambda x: x["created_at"], reverse=True)[:limit_tasks]
        missions = list(_MISSIONS[:15])
    active = sum(1 for t in tasks if t["status"] in ("queued", "running"))
    cyber_tools_count = len(cyber_arsenal_pack.NAMES) + len(cyber_defense_tools.NAMES) + 5 + len(_EXTENSION_TOOLS)
    aiml_tools_count = len(aiml_arsenal_pack.NAMES) + 3
    return {
        "agents": list_agents(),
        "groups": list_groups(),
        "tools_summary": {
            "cyber_tools": cyber_tools_count,
            "aiml_tools": aiml_tools_count,
            "total_specialized": len(cyber_arsenal_pack.NAMES | aiml_arsenal_pack.NAMES | cyber_defense_tools.NAMES | specialist_tools.NAMES) + len(_EXTENSION_TOOLS),
        },
        "presets": list(PARALLEL_MISSIONS),
        "active_count": active,
        "tasks": [dict(t) for t in tasks],
        "missions": missions,
    }


def clear_finished() -> int:
    removed = 0
    with _LOCK:
        for tid in [k for k, v in _TASKS.items() if v["status"] in ("completed", "failed")]:
            _TASKS.pop(tid, None)
            removed += 1
    return removed
