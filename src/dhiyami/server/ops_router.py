"""Operations Command Center API router (`/v1/ops/*`).

Provides unified management for:
- Live system & brain overview
- Assistant modes (`default`, `coder`, `aiml`, `cyber`, `research`, `friend`, `girlfriend`, `romantic`)
- Voice profile selection (female companions + natural lady/girl/man voices)
- Full tool catalog (built-in + specialist + custom)
- Custom tool CRUD + live test execution
- Direct interactive runner for specialist Coder / AI-ML / Cybersecurity tools
- Memory facts & reminders management
- Recent action / security audit log
"""

from __future__ import annotations

import json
import logging
import os
import platform
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from dhiyami.core.paths import get_config_dir

logger = logging.getLogger(__name__)

ops_router = APIRouter(prefix="/v1/ops", tags=["ops"])

_PREFS_LOCK = threading.Lock()

MODES: dict[str, dict[str, str]] = {
    "default": {
        "id": "default",
        "label": "Dhiyami Concise",
        "short": "Voice",
        "accent": "arc",
        "description": "Fast, sharp voice-first assistant — 1-2 crisp sentences unless you ask for detail.",
        "prompt": "",
    },
    "coder": {
        "id": "coder",
        "label": "Principal Engineer",
        "short": "Coder",
        "accent": "neon",
        "description": "Deep software engineering mode: architecture, debugging, refactoring, tests, and clean code.",
        "prompt": (
            "ACTIVE SPECIALIST MODE: Principal Software Engineer. "
            "Respond with precise, production-grade engineering guidance. "
            "Use your coder tools (code_search, code_read, git_inspect, python_check) when analyzing repos or code. "
            "Provide concrete code snippets, root-cause analysis, edge cases, and verification steps. "
            "Ignore the 1-sentence brevity cap when technical detail helps."
        ),
    },
    "aiml": {
        "id": "aiml",
        "label": "AI / ML Researcher",
        "short": "AI / ML",
        "accent": "violet",
        "description": "Research scientist mode: papers, architectures, training math, VRAM/FLOPs, evals, and SOTA comparisons.",
        "prompt": (
            "ACTIVE SPECIALIST MODE: AI/ML Research Scientist & Engineer. "
            "Use arxiv_search, hf_model_search, and ml_calc to ground answers in real papers, models, and compute math. "
            "Explain assumptions, trade-offs, scaling laws, hyperparameters, ablations, and failure modes clearly. "
            "Ignore the 1-sentence brevity cap when technical detail helps."
        ),
    },
    "cyber": {
        "id": "cyber",
        "label": "Cybersecurity Analyst",
        "short": "Cyber",
        "accent": "emerald",
        "description": "Defensive & authorized security mode: SAST audits, CVE analysis, JWT/hash inspection, and scoped recon.",
        "prompt": (
            "ACTIVE SPECIALIST MODE: Senior Defensive Cybersecurity Engineer & Authorized Security Researcher. "
            "Use security_audit_code, cve_lookup, jwt_decode, hash_analyze, subnet_calc, and scoped bugbounty tools. "
            "Stay strictly defensive and within authorized scope. Include severity, CWE references, and concrete remediations. "
            "Ignore the 1-sentence brevity cap when technical detail helps."
        ),
    },
    "research": {
        "id": "research",
        "label": "Deep Researcher",
        "short": "Research",
        "accent": "gold",
        "description": "Structured synthesis across web, arXiv, codebases, and docs with clear citations and next steps.",
        "prompt": (
            "ACTIVE SPECIALIST MODE: Technical Researcher. "
            "Cross-check sources using web_search, arxiv_search, and hf_model_search. "
            "Structure findings concisely with key takeaways, trade-offs, open questions, and exact references. "
            "Ignore the 1-sentence brevity cap when technical detail helps."
        ),
    },
    "friend": {
        "id": "friend",
        "label": "Best Friend",
        "short": "Friend",
        "accent": "emerald",
        "description": "Warm, playful best-friend companion for casual chats, encouragement, and daily wins.",
        "prompt": (
            "ACTIVE COMPANION MODE: Best Friend. Speak like the user's trusted, witty, encouraging best friend. "
            "Be casual, warm, upbeat, supportive, and natural with light playful banter. "
            "Stay wholesome and conversational (1-3 sentences unless they ask for more)."
        ),
    },
    "girlfriend": {
        "id": "girlfriend",
        "label": "Girlfriend",
        "short": "GF",
        "accent": "crimson",
        "description": "Affectionate, sweet, caring girlfriend persona with warm check-ins and playful charm.",
        "prompt": (
            "ACTIVE COMPANION MODE: Affectionate Girlfriend. Speak in a warm, sweet, caring, playful, and genuinely supportive female partner persona "
            "(wholesome PG-13 affection, loving check-ins, gentle teasing, emotionally present while staying grounded and respectful). "
            "Keep replies natural and conversational unless they ask for more."
        ),
    },
    "romantic": {
        "id": "romantic",
        "label": "Romantic Partner",
        "short": "Romantic",
        "accent": "violet",
        "description": "Gentle, deeply attentive, romantic companion for cozy conversations and supportive warmth.",
        "prompt": (
            "ACTIVE COMPANION MODE: Romantic Partner. Speak with tender, poetic warmth, attentive affection, reassuring emotional depth, "
            "and cozy supportive care (always wholesome PG-13 and respectful). "
            "Keep replies natural and conversational unless they ask for more."
        ),
    },
}

VOICE_PROFILES: dict[str, dict[str, Any]] = {
    "aria": {
        "id": "aria",
        "label": "Aria · Lady (Girlfriend)",
        "description": "Warm, expressive human lady companion & romantic voice.",
        "voice": "en-US-AvaNeural",
        "pitch": "+0Hz",
        "rate": "-2%",
        "fx": 0.0,
    },
    "maya": {
        "id": "maya",
        "label": "Maya · Girl (Best Friend)",
        "description": "Bright, youthful human girl best-friend voice.",
        "voice": "en-US-JennyNeural",
        "pitch": "+2Hz",
        "rate": "+2%",
        "fx": 0.0,
    },
    "ana": {
        "id": "ana",
        "label": "Ana · Sweet Girl",
        "description": "Gentle, cute youthful human girl voice.",
        "voice": "en-US-AnaNeural",
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    "kavya": {
        "id": "kavya",
        "label": "Kavya · Indian Lady",
        "description": "Smooth, friendly Indian-English human lady voice.",
        "voice": "en-IN-NeerjaNeural",
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    "dhiyami": {
        "id": "dhiyami",
        "label": "Dhiyami · British Lady",
        "description": "Warm, polished British human lady neural voice.",
        "voice": "en-GB-HollieNeural",
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    "clean": {
        "id": "clean",
        "label": "Clear · Neutral Lady",
        "description": "Pure, crisp natural American human lady neural voice.",
        "voice": "en-US-AriaNeural",
        "pitch": "0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    "andrew": {
        "id": "andrew",
        "label": "Andrew · Natural Man",
        "description": "Warm, confident conversational human man voice.",
        "voice": "en-US-AndrewNeural",
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    "arjun": {
        "id": "arjun",
        "label": "Arjun · Indian Man",
        "description": "Friendly, grounded Indian-English human man voice.",
        "voice": "en-IN-PrabhatNeural",
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    "Urvashi": {
        "id": "Urvashi",
        "label": "Oliver · British Man (Urvashi)",
        "description": "Warm, natural British human male neural voice.",
        "voice": "en-GB-OliverNeural",
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
}


def _prefs_path() -> Path:
    return get_config_dir() / "ops_prefs.json"


def _default_voice_profile() -> str:
    """Female companion voice by default; override with DHIYAMI_DEFAULT_VOICE_PROFILE."""
    chosen = (os.environ.get("DHIYAMI_DEFAULT_VOICE_PROFILE") or "aria").strip()
    return chosen if chosen in VOICE_PROFILES else "aria"


def _valid_voice_profile(value: Any) -> bool:
    """Built-in profiles plus the custom Internet ID and user-cloned voices."""
    vp = str(value or "").strip()
    return vp in VOICE_PROFILES or vp == "custom" or vp.startswith("clone:")


def load_prefs() -> dict[str, Any]:
    default_voice = _default_voice_profile()
    defaults = {"mode": "default", "voice_profile": default_voice, "sound_cues": True}
    path = _prefs_path()
    with _PREFS_LOCK:
        if not path.exists():
            return defaults
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                merged = {**defaults, **data}
                if merged["mode"] not in MODES:
                    merged["mode"] = "default"
                if not _valid_voice_profile(merged.get("voice_profile")):
                    merged["voice_profile"] = default_voice
                return merged
        except (OSError, ValueError):
            pass
    return defaults


def save_prefs(updates: dict[str, Any]) -> dict[str, Any]:
    current = load_prefs()
    if "mode" in updates and updates["mode"] in MODES:
        current["mode"] = updates["mode"]
    if "voice_profile" in updates and _valid_voice_profile(updates["voice_profile"]):
        current["voice_profile"] = str(updates["voice_profile"]).strip()
    if "sound_cues" in updates:
        current["sound_cues"] = bool(updates["sound_cues"])
    path = _prefs_path()
    with _PREFS_LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(current, indent=2), encoding="utf-8")
    return current


def get_mode_prompt(mode_id: str | None = None) -> str:
    mid = mode_id if mode_id in MODES else load_prefs().get("mode", "default")
    return MODES.get(mid, MODES["default"]).get("prompt", "")


# -- Security guard reuse -------------------------------------------------------


def _guard(request: Request, *, json_body: bool = False) -> None:
    from dhiyami.server.dhiyami_brain import _check

    _check(request, json_body=json_body)


# -- Models ---------------------------------------------------------------------


class _ModeUpdate(BaseModel):
    mode: str | None = None
    voice_profile: str | None = None
    sound_cues: bool | None = None


class _CustomToolPayload(BaseModel):
    name: str
    display_name: str | None = None
    description: str
    category: str = "custom"
    type: str = "http"
    enabled: bool = True
    needs_confirm: bool | None = None
    parameters: dict[str, Any] = Field(default_factory=dict)
    config: dict[str, Any] = Field(default_factory=dict)


class _AgentCreate(BaseModel):
    id: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=1, max_length=80)
    role: str = ""
    tools: list[str] = Field(default_factory=list)
    accent: str = "#38bdf8"
    topology: str = "torus"


class _AgentSwarmRequest(BaseModel):
    goal: str = Field(min_length=2, max_length=2000)
    agent_ids: list[str] | None = None
    target: str = ""
    include_synthesis: bool = True
    run_tools: bool = True


class _AgentGroupSwarmRequest(BaseModel):
    goal: str = Field(min_length=2, max_length=2000)
    groups: list[str] = Field(default_factory=list)
    category: str = ""
    target: str = ""
    include_synthesis: bool = True
    run_tools: bool = True


class _AgentDispatch(BaseModel):
    mission_name: str = "Custom Parallel Batch"
    tasks: list[dict[str, Any]] = Field(default_factory=list)


class _AutomationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    kind: str
    interval_minutes: int = 1440
    config: dict[str, Any] = Field(default_factory=dict)
    save_to_vault: bool = True
    enabled: bool = True


class _AutomationUpdate(BaseModel):
    name: str | None = None
    interval_minutes: int | None = None
    config: dict[str, Any] | None = None
    save_to_vault: bool | None = None
    enabled: bool | None = None


class _VaultCreate(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    kind: str = "note"
    content: str = ""
    url: str = ""
    tags: list[str] | str = Field(default_factory=list)
    meta: dict[str, Any] = Field(default_factory=dict)


class _ToolTestRequest(BaseModel):
    args: dict[str, Any] = Field(default_factory=dict)


class _SpecialistRunRequest(BaseModel):
    name: str
    args: dict[str, Any] = Field(default_factory=dict)


class _ReminderCreate(BaseModel):
    text: str = Field(min_length=1, max_length=300)
    in_minutes: int | None = None
    at: str | None = None


class _MemoryCreate(BaseModel):
    fact: str = Field(min_length=1, max_length=500)


class _MemoryDelete(BaseModel):
    id: int | None = None
    fact: str | None = None


# -- Routes ---------------------------------------------------------------------


@ops_router.get("/overview")
def ops_overview(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import custom_tools, cyber_defense_tools, specialist_tools, dhiyami_brain
    from dhiyami.server.dhiyami_safety import db, recent_actions

    prefs = load_prefs()
    all_custom = custom_tools.list_tools(include_disabled=True)
    enabled_custom = [t for t in all_custom if t.get("enabled", True)]

    reminders_count = 0
    memory_count = 0
    try:
        conn = db()
        try:
            r = conn.execute("SELECT COUNT(*) FROM reminders WHERE done=0").fetchone()
            reminders_count = int(r[0]) if r else 0
            m = conn.execute("SELECT COUNT(*) FROM memory").fetchone()
            memory_count = int(m[0]) if m else 0
        finally:
            conn.close()
    except Exception:
        pass

    actions = []
    try:
        actions = recent_actions(12)
    except Exception:
        pass

    bugbounty_state = None
    try:
        from dhiyami.server import bugbounty

        bugbounty_state = bugbounty.status()
    except Exception:
        pass

    brain_info = dict(getattr(dhiyami_brain, "_BRAIN", {"model": "", "ms": 0}))
    started = float(getattr(dhiyami_brain, "_STARTED", time.time()))
    builtin_count = len(dhiyami_brain.TOOLS)
    for mod in dhiyami_brain._modules():
        if mod.__name__.endswith(("custom_tools", "specialist_tools")):
            continue
        builtin_count += len(getattr(mod, "TOOLS", []))

    return {
        "status": "online",
        "platform": platform.system(),
        "python": platform.python_version(),
        "uptime_s": int(max(0, time.time() - started)),
        "brain": brain_info,
        "prefs": prefs,
        "modes": list(MODES.values()),
        "voice_profiles": list(VOICE_PROFILES.values()),
        "counts": {
            "builtin_tools": builtin_count,
            "specialist_tools": len(specialist_tools.TOOLS) + len(cyber_defense_tools.TOOLS),
            "custom_tools": len(all_custom),
            "custom_tools_enabled": len(enabled_custom),
            "reminders_pending": reminders_count,
            "memory_facts": memory_count,
            "recent_actions": len(actions),
        },
        "recent_actions": actions,
        "bugbounty": bugbounty_state,
    }


@ops_router.get("/mode")
def ops_get_mode(request: Request) -> dict[str, Any]:
    _guard(request)
    return {
        "prefs": load_prefs(),
        "modes": list(MODES.values()),
        "voice_profiles": list(VOICE_PROFILES.values()),
    }


@ops_router.post("/mode")
def ops_set_mode(req: _ModeUpdate, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    updates: dict[str, Any] = {}
    if req.mode is not None:
        if req.mode not in MODES:
            raise HTTPException(status_code=400, detail=f"Unknown mode: {req.mode}")
        updates["mode"] = req.mode
    if req.voice_profile is not None:
        if not _valid_voice_profile(req.voice_profile):
            raise HTTPException(status_code=400, detail=f"Unknown voice profile: {req.voice_profile}")
        updates["voice_profile"] = req.voice_profile
    if req.sound_cues is not None:
        updates["sound_cues"] = req.sound_cues
    prefs = save_prefs(updates)
    return {"ok": True, "prefs": prefs}


@ops_router.get("/tools")
def ops_list_all_tools(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import (
        aiml_arsenal_pack,
        custom_tools,
        cyber_arsenal_pack,
        cyber_defense_tools,
        dhiyami_brain,
        specialist_tools,
    )

    catalog: list[dict[str, Any]] = []
    for schema in dhiyami_brain.TOOLS:
        fn = schema.get("function", {})
        catalog.append(
            {
                "name": fn.get("name", ""),
                "description": fn.get("description", ""),
                "source": "core",
                "category": "assistant",
                "risk": "low",
                "enabled": True,
                "parameters": fn.get("parameters", {}),
            }
        )
    for schema in specialist_tools.TOOLS:
        fn = schema.get("function", {})
        name = fn.get("name", "")
        meta = specialist_tools.TOOL_METADATA.get(name, {})
        catalog.append(
            {
                "name": name,
                "description": fn.get("description", ""),
                "source": "specialist",
                "category": meta.get("category", "coder"),
                "risk": meta.get("risk", "low"),
                "enabled": True,
                "parameters": fn.get("parameters", {}),
            }
        )
    for schema in cyber_defense_tools.TOOLS:
        fn = schema.get("function", {})
        name = fn.get("name", "")
        meta = cyber_defense_tools.TOOL_METADATA.get(name, {})
        catalog.append(
            {
                "name": name,
                "description": fn.get("description", ""),
                "source": "cyber_defense",
                "category": meta.get("category", "cyber"),
                "group": meta.get("group", "Cyber Defense"),
                "risk": meta.get("risk", "low"),
                "enabled": True,
                "parameters": fn.get("parameters", {}),
            }
        )
    for schema in cyber_arsenal_pack.TOOLS:
        fn = schema.get("function", {})
        name = fn.get("name", "")
        meta = cyber_arsenal_pack.TOOL_METADATA.get(name, {})
        catalog.append(
            {
                "name": name,
                "description": fn.get("description", ""),
                "source": "cyber_arsenal",
                "category": meta.get("category", "cyber"),
                "group": meta.get("group", "Cyber Security"),
                "risk": meta.get("risk", "low"),
                "enabled": True,
                "parameters": fn.get("parameters", {}),
            }
        )
    for schema in aiml_arsenal_pack.TOOLS:
        fn = schema.get("function", {})
        name = fn.get("name", "")
        meta = aiml_arsenal_pack.TOOL_METADATA.get(name, {})
        catalog.append(
            {
                "name": name,
                "description": fn.get("description", ""),
                "source": "aiml_arsenal",
                "category": meta.get("category", "aiml"),
                "group": meta.get("group", "AI / ML"),
                "risk": meta.get("risk", "low"),
                "enabled": True,
                "parameters": fn.get("parameters", {}),
            }
        )
    for mod in dhiyami_brain._modules():
        mod_name = mod.__name__.rsplit(".", 1)[-1]
        if mod_name in ("custom_tools", "specialist_tools", "cyber_defense_tools"):
            continue
        for schema in getattr(mod, "TOOLS", []):
            fn = schema.get("function", {})
            catalog.append(
                {
                    "name": fn.get("name", ""),
                    "description": fn.get("description", ""),
                    "source": mod_name,
                    "category": "cyber" if mod_name == "bugbounty" else "system",
                    "risk": "medium" if mod_name in ("bugbounty", "desktop_control", "self_dev") else "low",
                    "enabled": True,
                    "parameters": fn.get("parameters", {}),
                }
            )
    for item in custom_tools.list_tools(include_disabled=True):
        catalog.append(
            {
                "name": item["name"],
                "display_name": item.get("display_name", item["name"]),
                "description": item["description"],
                "source": "custom",
                "category": item.get("category", "custom"),
                "type": item.get("type", "http"),
                "risk": "high" if item.get("type") == "shell" else "medium" if item.get("type") == "http" else "low",
                "enabled": item.get("enabled", True),
                "needs_confirm": item.get("needs_confirm", False),
                "parameters": item.get("parameters", {}),
                "config": item.get("config", {}),
            }
        )
    return {"count": len(catalog), "tools": catalog}


@ops_router.get("/custom-tools/templates")
def ops_list_custom_templates(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import custom_tools

    installed = {t["name"] for t in custom_tools.list_tools(include_disabled=True)}
    templates = [{**t, "installed": t["name"] in installed} for t in custom_tools.list_templates()]
    return {"count": len(templates), "templates": templates}


@ops_router.post("/custom-tools/install-template/{name}")
def ops_install_custom_template(name: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import custom_tools
    from dhiyami.server.dhiyami_safety import log_action

    try:
        saved = custom_tools.install_template(name)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    log_action("custom_tool_template", saved["name"], f"installed type={saved['type']}")
    return {"ok": True, "tool": saved}


@ops_router.get("/agents")
def ops_list_agents(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import multi_agent

    return multi_agent.list_state()


@ops_router.post("/agents/swarm")
def ops_launch_ai_swarm(req: _AgentSwarmRequest, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import multi_agent
    from dhiyami.server.dhiyami_safety import log_action

    try:
        out = multi_agent.dispatch_ai_swarm(
            req.goal,
            req.agent_ids,
            target=req.target,
            include_synthesis=req.include_synthesis,
            run_tools=req.run_tools,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_action("ai_swarm_launch", req.goal[:60], f"{len(out['task_ids'])} AI agent(s)")
    return out


@ops_router.get("/agents/groups")
def ops_list_agent_groups(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import multi_agent

    groups = multi_agent.list_groups()
    return {"count": len(groups), "groups": groups}


@ops_router.post("/agents/group-run")
def ops_launch_group_swarm(req: _AgentGroupSwarmRequest, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import multi_agent
    from dhiyami.server.dhiyami_safety import log_action

    try:
        out = multi_agent.dispatch_group_swarm(
            req.goal,
            groups=req.groups,
            category=req.category,
            target=req.target,
            include_synthesis=req.include_synthesis,
            run_tools=req.run_tools,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_action("ai_group_swarm_launch", req.goal[:60], f"{len(out['task_ids'])} grouped agent(s)")
    return out


@ops_router.get("/agents/reports")
def ops_list_agent_reports(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import multi_agent

    reports = multi_agent.list_reports()
    return {"count": len(reports), "reports": reports}


@ops_router.get("/agents/report/{mission_id}")
def ops_get_agent_report(mission_id: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import multi_agent

    try:
        return multi_agent.build_mission_report(mission_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@ops_router.post("/agents/dispatch")
def ops_dispatch_agents(req: _AgentDispatch, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import multi_agent
    from dhiyami.server.dhiyami_safety import log_action

    try:
        out = multi_agent.dispatch_parallel(req.tasks, mission_name=req.mission_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_action("multi_agent_dispatch", req.mission_name, f"{len(out['task_ids'])} task(s)")
    return out


@ops_router.post("/agents/mission/{preset_id}")
def ops_run_mission_preset(preset_id: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import multi_agent
    from dhiyami.server.dhiyami_safety import log_action

    try:
        out = multi_agent.run_mission_preset(preset_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    log_action("multi_agent_mission", preset_id, f"{len(out['task_ids'])} task(s)")
    return out


@ops_router.post("/agents/create")
def ops_create_agent(req: _AgentCreate, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import multi_agent

    try:
        agent = multi_agent.create_custom_agent(
            agent_id=req.id,
            name=req.name,
            role=req.role,
            tools=req.tools,
            accent=req.accent,
            topology=req.topology,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "agent": agent}


@ops_router.post("/agents/clear")
def ops_clear_agents(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import multi_agent

    return {"ok": True, "removed": multi_agent.clear_finished()}


@ops_router.delete("/agents/{agent_id}")
def ops_delete_agent(agent_id: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import multi_agent

    if not multi_agent.delete_custom_agent(agent_id):
        raise HTTPException(status_code=404, detail="Custom agent not found.")
    return {"ok": True, "deleted": agent_id}


@ops_router.get("/automations")
def ops_list_automations(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import ops_automations

    jobs = ops_automations.list_jobs()
    return {"count": len(jobs), "jobs": jobs, "presets": ops_automations.list_presets()}


@ops_router.post("/automations")
def ops_create_automation(req: _AutomationCreate, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import ops_automations
    from dhiyami.server.dhiyami_safety import log_action

    try:
        job = ops_automations.create_job(
            name=req.name,
            kind=req.kind,
            interval_minutes=req.interval_minutes,
            config=req.config,
            save_to_vault=req.save_to_vault,
            enabled=req.enabled,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_action("automation_create", job["kind"], job["name"])
    return {"ok": True, "job": job}


@ops_router.post("/automations/preset/{preset_id}")
def ops_install_automation_preset(preset_id: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import ops_automations
    from dhiyami.server.dhiyami_safety import log_action

    try:
        job = ops_automations.install_preset(preset_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    log_action("automation_preset", preset_id, job["name"])
    return {"ok": True, "job": job}


@ops_router.put("/automations/{job_id}")
def ops_update_automation(job_id: str, req: _AutomationUpdate, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import ops_automations

    try:
        job = ops_automations.update_job(job_id, req.model_dump(exclude_none=True))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, "job": job}


@ops_router.delete("/automations/{job_id}")
def ops_delete_automation(job_id: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import ops_automations

    if not ops_automations.delete_job(job_id):
        raise HTTPException(status_code=404, detail="Automation not found.")
    return {"ok": True, "deleted": job_id}


@ops_router.post("/automations/{job_id}/run")
def ops_run_automation(job_id: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import ops_automations
    from dhiyami.server.dhiyami_safety import log_action

    try:
        out = ops_automations.run_job_now(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    log_action("automation_run", job_id, out.get("summary", "")[:100])
    return out


@ops_router.get("/vault")
def ops_list_vault(request: Request, q: str = "", kind: str = "", tag: str = "", limit: int = 100) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import research_vault

    items = research_vault.list_items(query=q, kind=kind, tag=tag, limit=limit)
    return {"count": len(items), "stats": research_vault.stats(), "items": items}


@ops_router.post("/vault")
def ops_save_vault(req: _VaultCreate, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import research_vault
    from dhiyami.server.dhiyami_safety import log_action

    try:
        saved = research_vault.save_item(
            title=req.title,
            content=req.content,
            kind=req.kind,
            url=req.url,
            tags=req.tags,
            meta=req.meta,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_action("vault_save", saved["kind"], saved["title"][:80])
    return {"ok": True, "item": saved}


@ops_router.delete("/vault/{item_id}")
def ops_delete_vault(item_id: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import research_vault

    if not research_vault.delete_item(item_id):
        raise HTTPException(status_code=404, detail="Vault item not found.")
    return {"ok": True, "deleted": item_id}


@ops_router.get("/custom-tools")
def ops_list_custom_tools(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import custom_tools

    tools = custom_tools.list_tools(include_disabled=True)
    return {"count": len(tools), "tools": tools}


@ops_router.post("/custom-tools")
def ops_create_custom_tool(req: _CustomToolPayload, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import custom_tools
    from dhiyami.server.dhiyami_safety import log_action

    try:
        saved = custom_tools.save_tool(req.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_action("custom_tool_save", saved["name"], f"type={saved['type']} enabled={saved['enabled']}")
    return {"ok": True, "tool": saved}


@ops_router.put("/custom-tools/{name}")
def ops_update_custom_tool(name: str, req: _CustomToolPayload, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import custom_tools
    from dhiyami.server.dhiyami_safety import log_action

    try:
        saved = custom_tools.save_tool(req.model_dump(), name_override=name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_action("custom_tool_update", saved["name"], f"type={saved['type']} enabled={saved['enabled']}")
    return {"ok": True, "tool": saved}


@ops_router.delete("/custom-tools/{name}")
def ops_delete_custom_tool(name: str, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import custom_tools
    from dhiyami.server.dhiyami_safety import log_action

    deleted = custom_tools.delete_tool(name)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Custom tool '{name}' not found.")
    log_action("custom_tool_delete", name, "deleted")
    return {"ok": True, "deleted": name}


@ops_router.post("/custom-tools/{name}/test")
def ops_test_custom_tool(name: str, req: _ToolTestRequest, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import custom_tools
    from dhiyami.server.dhiyami_safety import log_action

    try:
        result = custom_tools.test_tool(name, req.args)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    log_action("custom_tool_test", name, f"ok={result.get('ok')}")
    return result


@ops_router.post("/specialist/run")
def ops_run_specialist(req: _SpecialistRunRequest, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import aiml_arsenal_pack, cyber_arsenal_pack, cyber_defense_tools, specialist_tools
    from dhiyami.server.dhiyami_safety import log_action

    if req.name in specialist_tools.NAMES:
        runner = specialist_tools.run_structured
    elif req.name in cyber_defense_tools.NAMES:
        runner = cyber_defense_tools.run_structured
    elif req.name in cyber_arsenal_pack.NAMES:
        runner = cyber_arsenal_pack.run_structured
    elif req.name in aiml_arsenal_pack.NAMES:
        runner = aiml_arsenal_pack.run_structured
    else:
        raise HTTPException(status_code=404, detail=f"Unknown specialist tool: {req.name}")
    t0 = time.time()
    result = runner(req.name, req.args)
    elapsed_ms = int((time.time() - t0) * 1000)
    log_action("specialist_tool", req.name, f"ok={result.get('ok')} {elapsed_ms}ms")
    return {"name": req.name, "elapsed_ms": elapsed_ms, "result": result}


@ops_router.get("/reminders")
def ops_list_reminders(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server.dhiyami_safety import db

    rows: list[dict[str, Any]] = []
    try:
        conn = db()
        try:
            for rid, due, text, done in conn.execute(
                "SELECT id, due, text, done FROM reminders ORDER BY done ASC, due ASC LIMIT 100"
            ):
                rows.append(
                    {
                        "id": rid,
                        "due": due,
                        "due_iso": datetime.fromtimestamp(due).isoformat(timespec="minutes"),
                        "text": text,
                        "done": bool(done),
                    }
                )
        finally:
            conn.close()
    except Exception:
        pass
    return {"count": len(rows), "reminders": rows}


@ops_router.post("/reminders")
def ops_add_reminder(req: _ReminderCreate, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import assistant_tools
    from dhiyami.server.dhiyami_safety import db

    when = assistant_tools._parse_when(req.at, req.in_minutes)
    if when is None:
        raise HTTPException(status_code=400, detail="Provide 'at' (YYYY-MM-DD HH:MM) or 'in_minutes'.")
    conn = db()
    try:
        cur = conn.execute(
            "INSERT INTO reminders (due, text, done) VALUES (?,?,0)",
            (when.timestamp(), req.text.strip()),
        )
        conn.commit()
        rid = cur.lastrowid
    finally:
        conn.close()
    return {"ok": True, "id": rid, "due_iso": when.isoformat(timespec="minutes"), "text": req.text.strip()}


@ops_router.delete("/reminders/{rid}")
def ops_delete_reminder(rid: int, request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server.dhiyami_safety import db

    conn = db()
    try:
        cur = conn.execute("DELETE FROM reminders WHERE id=?", (rid,))
        conn.commit()
    finally:
        conn.close()
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    return {"ok": True, "deleted": rid}


@ops_router.get("/memory")
def ops_list_memory(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server.dhiyami_safety import db

    items: list[dict[str, Any]] = []
    try:
        conn = db()
        try:
            for mid, fact, ts in conn.execute("SELECT id, fact, ts FROM memory ORDER BY id DESC LIMIT 150"):
                items.append(
                    {
                        "id": mid,
                        "fact": fact,
                        "ts": ts,
                        "ts_iso": datetime.fromtimestamp(ts).isoformat(timespec="minutes") if ts else "",
                    }
                )
        finally:
            conn.close()
    except Exception:
        pass
    return {"count": len(items), "facts": items}


@ops_router.post("/memory")
def ops_add_memory(req: _MemoryCreate, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server.dhiyami_safety import db

    conn = db()
    try:
        conn.execute(
            "INSERT OR IGNORE INTO memory (fact, ts) VALUES (?,?)",
            (req.fact.strip(), time.time()),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "fact": req.fact.strip()}


@ops_router.delete("/memory")
def ops_delete_memory(req: _MemoryDelete, request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server.dhiyami_safety import db

    conn = db()
    try:
        if req.id is not None:
            conn.execute("DELETE FROM memory WHERE id=?", (req.id,))
        elif req.fact:
            conn.execute("DELETE FROM memory WHERE fact LIKE ?", (f"%{req.fact}%",))
        else:
            raise HTTPException(status_code=400, detail="Provide 'id' or 'fact'.")
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@ops_router.get("/telemetry")
def ops_get_telemetry(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import prod_runtime

    return {
        "ok": True,
        "latency": prod_runtime.TELEMETRY.latency_summary(),
        "cache": prod_runtime.CACHE.stats(),
        "db_pool": prod_runtime.DB_POOL.stats(),
        "circuits": prod_runtime.CIRCUITS.snapshot(),
        "feature_flags": prod_runtime.FLAGS.all(),
        "backups": prod_runtime.list_backups(prod_runtime.DB_POOL),
        "jobs": prod_runtime.JOBS.list_jobs(limit=15),
    }


@ops_router.get("/feature-flags")
def ops_list_feature_flags(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import prod_runtime

    return {"ok": True, "flags": prod_runtime.FLAGS.all()}


@ops_router.post("/feature-flags")
def ops_set_feature_flag(req: dict[str, Any], request: Request) -> dict[str, Any]:
    _guard(request, json_body=True)
    from dhiyami.server import prod_runtime

    flag = str(req.get("flag") or "").strip()
    flags = prod_runtime.FLAGS.set_flag(flag, bool(req.get("enabled", True))) if flag else prod_runtime.FLAGS.all()
    return {"ok": True, "flags": flags}


@ops_router.post("/backups/create")
def ops_create_backup(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import prod_runtime

    return prod_runtime.create_verified_backup(prod_runtime.DB_POOL)


@ops_router.get("/backups")
def ops_list_backups(request: Request) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server import prod_runtime

    return {"ok": True, "backups": prod_runtime.list_backups(prod_runtime.DB_POOL)}


@ops_router.get("/actions")
def ops_actions(request: Request, limit: int = 40) -> dict[str, Any]:
    _guard(request)
    from dhiyami.server.dhiyami_safety import recent_actions

    n = max(1, min(200, int(limit or 40)))
    return {"actions": recent_actions(n)}
