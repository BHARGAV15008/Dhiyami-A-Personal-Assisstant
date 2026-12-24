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
from pathlib import Path
from typing import Any

from dhiyami.core.paths import get_config_dir

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_POOL = ThreadPoolExecutor(max_workers=6, thread_name_prefix="jarvis-agent")
_TASKS: dict[str, dict[str, Any]] = {}
_MISSIONS: list[dict[str, Any]] = []
_EXTENSION_TOOLS: dict[str, Any] = {}
_MAX_TASKS = 80
_MAX_MISSIONS = 30


def register_extension_tool(name: str, fn: Any) -> None:
    """Register an external tool runner (pentest, red-team, DevSecOps) for swarm dispatch."""
    _EXTENSION_TOOLS[name] = fn

BUILTIN_AGENTS: list[dict[str, Any]] = [
    {
        "id": "coder_agent",
        "name": "Principal Coder",
        "role": "Software Engineering & Codebase Analysis",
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
        "accent": "#c084fc",
        "topology": "neural",
        "builtin": True,
        "preferred_model": "llama-3.3-70b-versatile",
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
        "accent": "#22d3ee",
        "topology": "globe",
        "builtin": True,
        "preferred_model": "llama-3.3-70b-versatile",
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
]

PARALLEL_MISSIONS: list[dict[str, Any]] = [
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
    from dhiyami.server import custom_tools, cyber_defense_tools, research_vault, specialist_tools

    if tool in _EXTENSION_TOOLS:
        res = _EXTENSION_TOOLS[tool](args)
        return res if isinstance(res, dict) else {"ok": True, "result": res}
    if tool in specialist_tools.NAMES:
        return specialist_tools.run_structured(tool, args)
    if tool in cyber_defense_tools.NAMES:
        return cyber_defense_tools.run_structured(tool, args)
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


def _auto_tool_for_agent(agent: dict[str, Any], goal: str) -> tuple[str, dict[str, Any]] | None:
    aid = agent.get("id", "")
    if aid == "coder_agent":
        return "git_inspect", {"action": "status"}
    if aid == "cyber_agent":
        return "threat_model_check", {"system_description": goal[:400]}
    if aid == "aiml_agent":
        return "ml_calc", {"params_b": 8, "precision": "bf16", "context_length": 4096, "batch_size": 1}
    if aid == "vault_agent":
        return "vault_search", {"query": goal.split()[0] if goal.split() else "", "limit": 5}
    return None


def _run_ai_agent_worker(task_id: str, mission_id: str, agent: dict[str, Any], goal: str, run_tools: bool) -> None:
    with _LOCK:
        task = _TASKS.get(task_id)
        if not task:
            return
        task["status"] = "running"
        task["started_at"] = time.time()

    t0 = time.time()
    tool_data: dict[str, Any] | None = None
    tool_name = ""
    if run_tools:
        pick = _auto_tool_for_agent(agent, goal)
        if pick is not None:
            tool_name, targs = pick
            try:
                tool_data = _run_tool_by_name(tool_name, targs)
            except Exception as exc:
                tool_data = {"ok": False, "error": str(exc)}

    prompt = f"TEAM GOAL:\n{goal}\n"
    if tool_data is not None:
        snippet = json.dumps(tool_data, ensure_ascii=False, default=str)[:2200]
        prompt += f"\nLIVE TOOL CONTEXT ({tool_name}):\n{snippet}\n"
    prompt += "\nGive your specialized analysis as concise bullet points (max ~180 words)."

    text, model_used, _llm_ms = _default_llm_call(
        str(agent.get("system_prompt") or f"You are {agent.get('name')}."),
        prompt,
        str(agent.get("preferred_model") or "claude-sonnet-5-5"),
    )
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
            task["result"] = {"ok": ok, "response": text, "tool": tool_name or None, "tool_data": tool_data}
            if not ok:
                task["topology"] = "alert"


def _maybe_synthesize(mission_id: str, goal: str, child_ids: list[str]) -> None:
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

    with _LOCK:
        reports = []
        for cid in child_ids:
            t = _TASKS.get(cid) or {}
            resp = ((t.get("result") or {}).get("response") or "")
            reports.append(f"### {t.get('label', t.get('agent_id'))} ({t.get('model_used', '')})\n{resp[:1500]}")

    synth_id = uuid.uuid4().hex[:10]
    now = time.time()
    with _LOCK:
        _TASKS[synth_id] = {
            "id": synth_id,
            "mission_id": mission_id,
            "agent_id": "coordinator",
            "tool": "ai_synthesis",
            "label": "Chief Coordinator · Synthesis",
            "args": {"goal": goal[:120]},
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
        f"GOAL: {goal}\n\nSPECIALIST REPORTS:\n\n" + "\n\n".join(reports)
        + "\n\nProduce a crisp unified executive action plan (Top priorities, risks, and immediate next steps)."
    )
    text, model_used, _ = _default_llm_call(
        "You are the Chief Orchestrator AI synthesizing reports from parallel specialized agents into one clear action plan.",
        combined,
        "claude-sonnet-5-5",
    )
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


def dispatch_ai_swarm(
    goal: str,
    agent_ids: list[str] | None = None,
    *,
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

    with _LOCK:
        for aid in chosen_ids[:6]:
            ag = all_agents[aid]
            tid = uuid.uuid4().hex[:10]
            _TASKS[tid] = {
                "id": tid,
                "mission_id": mission_id,
                "agent_id": aid,
                "tool": "ai_agent",
                "label": f"{ag['name']} · AI",
                "args": {"goal": clean_goal[:140]},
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
            "name": f"AI Swarm: {clean_goal[:48]}",
            "created_at": now,
            "created_iso": datetime.fromtimestamp(now, tz=timezone.utc).isoformat(timespec="seconds"),
            "task_ids": list(child_ids),
        }
        _MISSIONS.insert(0, mission)
        del _MISSIONS[_MAX_MISSIONS:]

    for aid, tid in zip(chosen_ids[:6], child_ids):
        _POOL.submit(_run_ai_agent_worker, tid, mission_id, all_agents[aid], clean_goal, run_tools)

    if include_synthesis and len(child_ids) >= 2:
        _POOL.submit(_maybe_synthesize, mission_id, clean_goal, list(child_ids))

    return {"ok": True, "mission": mission, "task_ids": child_ids}


def dispatch_parallel(tasks: list[dict[str, Any]], *, mission_name: str = "Custom Parallel Batch") -> dict[str, Any]:
    if not tasks:
        raise ValueError("Provide at least one task.")
    batch = tasks[:10]
    mission_id = uuid.uuid4().hex[:8]
    now = time.time()
    created_ids: list[str] = []

    with _LOCK:
        for raw in batch:
            tid = uuid.uuid4().hex[:10]
            aid = str(raw.get("agent_id") or "coder_agent")
            tool = str(raw.get("tool") or "").strip()
            if not tool:
                continue
            _TASKS[tid] = {
                "id": tid,
                "mission_id": mission_id,
                "agent_id": aid,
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


def list_state(limit_tasks: int = 40) -> dict[str, Any]:
    with _LOCK:
        tasks = sorted(_TASKS.values(), key=lambda x: x["created_at"], reverse=True)[:limit_tasks]
        missions = list(_MISSIONS[:15])
    active = sum(1 for t in tasks if t["status"] in ("queued", "running"))
    return {
        "agents": list_agents(),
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
