#!/usr/bin/env python3
"""Unified Local Operations & Biometric OS Backend for Dhiyami (pure Python stdlib + helpers).

Connects:
- Dhiyami Web Operations Center (`/ops`), Multi-Agent Swarm, Custom Tools, Vault & Automations
- AURA Unified Studio (`/unified`): Digitalisation OCR/Entropy Scanner, Dual-Scope Memory, BM25 RAG & ROE Security
- 3D Big Bang OS Constellation (`/v1/ops/system-graph`, `/v1/ops/app-icon`, `/v1/ops/software-profile`)
- PC File/Window/Process Manager + App Launcher (`/v1/ops/pc-*`)
- 36-Gesture Wayland/Sway Hand Controller & Point Loupe (`/v1/ops/hand-gesture/*`)
- Local 34-D Voiceprint + 40-D 3D Face Biometric Gate (`/v1/dhiyami/auth/*`, `/v1/dhiyami/voice*`)
- Groq Whisper STT & eSpeak-NG Neural/Local TTS (`/v1/speech/*`, `/v1/dhiyami/speak`)
- Natural-language OS command execution (`_try_execute_os_command`: tab switching, apps, folders, windows, audio, display)
"""

from __future__ import annotations

import base64
import email.parser
import email.policy
import hmac
import ipaddress
import json
import mimetypes
import os
import platform
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT = SCRIPTS_DIR.parent
SRC = ROOT / "src"
for p in (str(SCRIPTS_DIR), str(SRC)):
    if p not in sys.path:
        sys.path.insert(0, p)

import aura_bridge_helper
import biometric_auth_helper
import hand_gesture_helper
import pc_manager_helper
import pentest_bounty_helper
import startup_studio_helper
import system_graph_helper
import system_operator_helper
import voice_clone_helper
from dhiyami.server import (
    aiml_arsenal_pack,
    custom_tools,
    cyber_arsenal_pack,
    cyber_defense_tools,
    multi_agent,
    ops_automations,
    prod_runtime,
    research_vault,
    specialist_tools,
)

STARTED = time.time()
_SENTINEL_PRESENCE: dict[str, Any] = {"state": "idle", "at": 0.0}


def _get_look() -> str:
    val = str(_load_prefs().get("look") or "orb").strip().lower()
    return "humanoid" if val == "humanoid" else "orb"
MAX_BODY_BYTES = int(os.environ.get("DHIYAMI_MAX_BODY_BYTES") or str(16 * 1024 * 1024))
DEFAULT_CONFIG_DIR = Path.home() / ".dhiyami"
CONFIG_DIR = Path(os.environ.get("DHIYAMI_CONFIG_DIR") or DEFAULT_CONFIG_DIR).expanduser()
DEFAULT_KEYS_PATH = DEFAULT_CONFIG_DIR / "cloud-keys.env"
KEYS_PATH = Path(os.environ.get("DHIYAMI_KEYS_PATH") or (CONFIG_DIR / "cloud-keys.env")).expanduser()
DOTENV_PATH = Path(os.environ.get("DHIYAMI_DOTENV_PATH") or (ROOT / ".env")).expanduser()
PREFS_PATH = CONFIG_DIR / "ops_prefs.json"
MEMORY_PATH = CONFIG_DIR / "ops_memory.json"
REMINDERS_PATH = CONFIG_DIR / "ops_reminders.json"
STATE_PATH = CONFIG_DIR / "ops_state.json"
_STATE_LOCK = threading.RLock()
ACTIONS: list[dict[str, Any]] = []
APPROVALS: list[dict[str, Any]] = []
PULLED_MODELS: list[dict[str, Any]] = []
CONNECTOR_STATE: dict[str, dict[str, Any]] = {}
MANAGED_AGENT_STATES: dict[str, str] = {}
AGENT_CHANNEL_BINDINGS: dict[str, list[dict[str, Any]]] = {}
SENDBLUE_STATE: dict[str, Any] = {"webhook_url": "", "verified": False, "numbers": []}
USAGE_STATS: dict[str, Any] = {
    "total_calls": 0,
    "total_tokens": 0,
    "total_prompt_tokens": 0,
    "total_completion_tokens": 0,
    "per_provider": {},
    "latencies_ms": [],
}
LAST_BRAIN: dict[str, Any] = {"model": "", "ms": 0}
_DEAD_LLM_UNTIL: dict[str, float] = {}


class _PayloadTooLargeError(ValueError):
    """Raised when an incoming HTTP body exceeds MAX_BODY_BYTES."""

GROQ_CHAT_MODELS = [
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-20b",
]
NVIDIA_CHAT_MODELS = [
    "nvidia/nemotron-3.5-lightning-30b-a3b",
    "moonshotai/kimi-k3.1-pro",
    "qwen/qwen4-35b-a3b",
]
OLLAMA_CHAT_MODELS = [
    "kimi-k3.1-pro",
    "deepseek-v4.1-flash",
    "gemma4:31b",
    "gpt-oss:120b",
]
EKOAHAM_CHAT_MODELS = [
    "claude-sonnet-5-5",
    "claude-opus-5-5",
    "claude-haiku-5-5",
    "gpt-6-luna",
]
GEMINI_CHAT_MODELS = ["gemini-2.5-flash"]
OPENAI_CHAT_MODELS = ["gpt-4o-mini"]
OPENROUTER_CHAT_MODELS = ["google/gemini-2.5-flash"]

_KEY_NAMES = (
    "GROQ_API_KEY",
    "GROQ_BASE_URL",
    "GROQ_MODELS",
    "GROQ_STT_MODEL",
    "NVIDIA_API_KEY",
    "NVIDIA_BASE_URL",
    "NVIDIA_MODELS",
    "OLLAMA_API_KEY",
    "OLLAMA_BASE_URL",
    "OLLAMA_MODEL",
    "OLLAMA_MODELS",
    "EKOAHAM_API_KEY",
    "EKOAHAM_BASE_URL",
    "EKOAHAM_MODEL",
    "EKOAHAM_MODELS",
    "GEMINI_API_KEY",
    "GEMINI_BASE_URL",
    "GEMINI_MODELS",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "OPENAI_MODELS",
    "OPENROUTER_API_KEY",
    "OPENROUTER_BASE_URL",
    "OPENROUTER_MODELS",
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_MODEL",
    "ELEVENLABS_API_KEY",
    "ELEVENLABS_BASE_URL",
    "CARTESIA_API_KEY",
    "CARTESIA_BASE_URL",
    "CARTESIA_MODEL",
    "EDGE_TTS_PYTHON",
    "DHIYAMI_PROVIDER_ORDER",
    "DHIYAMI_DEFAULT_MODEL",
    "DHIYAMI_DEFAULT_VOICE_PROFILE",
    "DHIYAMI_HOST",
    "DHIYAMI_PORT",
    "TAVILY_API_KEY",
    "DHIYAMI_API_KEY",
    "SENDBLUE_API_KEY",
    "SENDBLUE_API_SECRET",
    "SENDBLUE_BASE_URL",
)

_TOOL_CREDENTIAL_KEYS: dict[str, list[str]] = {
    "web_search": ["TAVILY_API_KEY"],
    "sendblue": ["SENDBLUE_API_KEY", "SENDBLUE_API_SECRET", "SENDBLUE_BASE_URL"],
    "cloud": [
        "EKOAHAM_API_KEY",
        "EKOAHAM_BASE_URL",
        "GROQ_API_KEY",
        "OLLAMA_API_KEY",
        "NVIDIA_API_KEY",
        "GEMINI_API_KEY",
        "OPENAI_API_KEY",
        "OPENROUTER_API_KEY",
    ],
}


def _csv_models(keys: dict[str, str], env_var: str, fallback: list[str]) -> list[str]:
    raw = (keys.get(env_var) or "").strip()
    if raw:
        items = [x.strip() for x in raw.split(",") if x.strip()]
        if items:
            return items
    return list(fallback)


_KEYS_CACHE: dict[str, Any] = {"path": None, "sig": None, "env_sig": None, "keys": {}}
_TTL_RESPONSE_CACHE: dict[str, tuple[float, Any]] = {}
_TTL_CACHE_LOCK = threading.Lock()
_THINK_RE = re.compile(r"<think>.*?(?:</think>|$)", flags=re.DOTALL)


def _thought_out(text: str) -> str:
    """Strip <think>...</think> reasoning blocks (OpenDhiyami #229), including dangling </think>."""
    cleaned = _THINK_RE.sub("", text or "")
    if "</think>" in cleaned:
        cleaned = cleaned.split("</think>")[-1]
    return cleaned.strip()


class _ThinkStreamFilter:
    """Stateful SSE delta filter that suppresses <think>...</think> and [[SET_*]] tags split across chunks."""

    def __init__(self) -> None:
        self.buf = ""
        self.inside = False
        self._tag_buf = ""

    def _filter_persona_chunk(self, text: str, *, flush: bool = False) -> str:
        s = self._tag_buf + text
        self._tag_buf = ""
        if "[[" not in s:
            if not flush and s.endswith("["):
                self._tag_buf = "["
                return s[:-1]
            return s
        s = _apply_persona_tags(s)
        idx = s.find("[[")
        if idx >= 0 and not flush:
            self._tag_buf = s[idx:]
            return s[:idx]
        return s

    def feed(self, chunk: str) -> str:
        self.buf += chunk or ""
        out: list[str] = []
        while True:
            tag = "</think>" if self.inside else "<think>"
            at = self.buf.find(tag)
            if at >= 0:
                if not self.inside and at > 0:
                    out.append(self.buf[:at])
                self.buf = self.buf[at + len(tag):]
                self.inside = not self.inside
                continue
            keep = 0
            for k in range(min(len(tag) - 1, len(self.buf)), 0, -1):
                if tag.startswith(self.buf[-k:]):
                    keep = k
                    break
            if not self.inside and len(self.buf) > keep:
                out.append(self.buf[: len(self.buf) - keep])
            self.buf = self.buf[len(self.buf) - keep:]
            break
        return self._filter_persona_chunk("".join(out))

    def flush(self) -> str:
        rem = "" if self.inside else self.buf
        self.buf = ""
        return self._filter_persona_chunk(rem, flush=True)


def _ttl_cached(key: str, ttl_s: float, builder: Any) -> Any:
    now = time.time()
    with _TTL_CACHE_LOCK:
        hit = _TTL_RESPONSE_CACHE.get(key)
        if hit and hit[0] > now:
            return hit[1]
    val = builder()
    with _TTL_CACHE_LOCK:
        _TTL_RESPONSE_CACHE[key] = (time.time() + ttl_s, val)
    return val


def _parse_env_file_into(path: Path, target: dict[str, str]) -> None:
    try:
        if path.exists():
            for line in path.read_text(encoding="utf-8").splitlines():
                s = line.strip()
                if s and not s.startswith("#") and "=" in s:
                    k, v = s.split("=", 1)
                    target[k.strip()] = v.strip().strip('"').strip("'")
    except Exception:
        pass


def _load_keys() -> dict[str, str]:
    sig: tuple[int, int] | None = None
    try:
        if KEYS_PATH.exists():
            st = KEYS_PATH.stat()
            sig = (st.st_mtime_ns, st.st_size)
    except OSError:
        sig = None
    use_dotenv = KEYS_PATH == DEFAULT_KEYS_PATH and DOTENV_PATH.exists()
    dotenv_sig: tuple[int, int] | None = None
    if use_dotenv:
        try:
            st_d = DOTENV_PATH.stat()
            dotenv_sig = (st_d.st_mtime_ns, st_d.st_size)
        except OSError:
            dotenv_sig = None
    env_sig = (dotenv_sig, tuple((k, os.environ.get(k, "")) for k in _KEY_NAMES))
    if _KEYS_CACHE["path"] == str(KEYS_PATH) and _KEYS_CACHE["sig"] == sig and _KEYS_CACHE["env_sig"] == env_sig:
        return dict(_KEYS_CACHE["keys"])

    keys: dict[str, str] = {}
    if use_dotenv:
        _parse_env_file_into(DOTENV_PATH, keys)
    _parse_env_file_into(KEYS_PATH, keys)
    for k in _KEY_NAMES:
        if os.environ.get(k):
            keys[k] = os.environ[k]
    _KEYS_CACHE.update(path=str(KEYS_PATH), sig=sig, env_sig=env_sig, keys=dict(keys))
    return keys


def _save_env_keys(updates: dict[str, str] | None = None, delete_keys: list[str] | None = None) -> None:
    existing: dict[str, str] = {}
    try:
        if KEYS_PATH.exists():
            for line in KEYS_PATH.read_text(encoding="utf-8").splitlines():
                s = line.strip()
                if s and not s.startswith("#") and "=" in s:
                    k, v = s.split("=", 1)
                    existing[k.strip()] = v.strip().strip('"').strip("'")
    except Exception:
        pass
    for dk in delete_keys or []:
        existing.pop(dk, None)
    for k, v in (updates or {}).items():
        if v.strip():
            existing[k.strip()] = v.strip()
    KEYS_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = KEYS_PATH.with_suffix(".tmp")
    tmp.write_text("".join(f"{k}={v}\n" for k, v in sorted(existing.items())), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    tmp.replace(KEYS_PATH)
    _KEYS_CACHE["path"] = None


def _http_json(url: str, payload: dict[str, Any], headers: dict[str, str], timeout: int = 35) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "Dhiyami-Assistant/2.0", **headers},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


_PERSONA_TAG_RE = re.compile(r"\[\[(SET_MODE|SET_PERSONA):([^\]]+)\]\]", re.I)


def _apply_persona_tags(text: str) -> str:
    """Apply and strip any [[SET_MODE:...]] or [[SET_PERSONA:...]] directive emitted by LLM."""
    if not text or "[[" not in text:
        return text
    prefs_changed = False
    prefs = _load_prefs()
    for kind, raw_val in _PERSONA_TAG_RE.findall(text):
        k = kind.upper()
        val = raw_val.strip()
        if k == "SET_MODE" and val.lower() in {m["id"] for m in MODES}:
            m_id = val.lower()
            prefs["mode"] = m_id
            prefs["custom_persona"] = ""
            vp = str(prefs.get("voice_profile") or "")
            if not (vp == "custom" or vp.startswith("clone:")):
                if m_id == "friend":
                    prefs["voice_profile"] = "maya"
                elif m_id in ("girlfriend", "romantic"):
                    prefs["voice_profile"] = "aria"
            prefs_changed = True
        elif k == "SET_PERSONA" and val:
            prefs["custom_persona"] = val[:240]
            prefs_changed = True
    if prefs_changed:
        _save_json(PREFS_PATH, prefs)
    return _PERSONA_TAG_RE.sub("", text).lstrip()


def _detect_and_apply_behavior_request(prompt_text: str) -> tuple[str, bool]:
    """Detect multilingual requests to behave/act/talk like a persona and persist the active behavior."""
    raw = (prompt_text or "").strip()
    prefs = _load_prefs()
    current_mode = str(prefs.get("mode", "default"))
    if not raw or len(raw) > 260:
        return current_mode, False

    low = raw.lower()
    # Reset back to standard assistant
    if re.search(
        r"\b(normal mode|normal assistant|back to normal|reset persona|stop acting|pehle jaisa|normal ban jao)\b|सामान्य|पहले जैसा",
        low,
    ):
        prefs["mode"] = "default"
        prefs["custom_persona"] = ""
        _save_json(PREFS_PATH, prefs)
        _log("behavior_auto", "mode=default (reset)", channel="ops")
        return "default", True

    has_intent = bool(
        re.search(
            r"\b(behave|act|talk|speak|chat|pretend|sound|reply|respond|be my|like my|like a|ban ke|ban jao|ki tarah|jaisa|jaise|como|comme|wie|كأنك|مثل)\b",
            low,
        )
        or re.search(r"तरह|बन जाओ|बन के|सारखी|જેમ|மாதிரி|లాగా", raw)
    )
    if not has_intent:
        return current_mode, False

    def _switch(m_id: str, auto_voice: str = "", custom_p: str = "") -> tuple[str, bool]:
        prefs["mode"] = m_id
        prefs["custom_persona"] = custom_p
        vp = str(prefs.get("voice_profile") or "")
        if auto_voice and not (vp == "custom" or vp.startswith("clone:")):
            prefs["voice_profile"] = auto_voice
        _save_json(PREFS_PATH, prefs)
        _log("behavior_auto", f"mode={m_id} persona={custom_p[:40]}", channel="ops")
        return m_id, True

    if re.search(r"\b(girlfriend|gf|novia|copine|petite amie|freundin|namorada|janu)\b|गर्लफ्रेंड|प्रेमिका|महबूबा|حبيبتي", low):
        return _switch("girlfriend", "aria")
    if re.search(r"\b(romantic|soulmate|pyaar se|pyar se|romántica|romantique|romantisch)\b|रोमांटिक|प्यार से", low):
        return _switch("romantic", "aria")
    if re.search(r"\b(best friend|bestie|buddy|friend|dost|yaar|amigo|amiga|ami|amie|freund)\b|दोस्त|मित्र|सहेली|यार|मैत्रिणी|મિત્ર|صديق", low):
        return _switch("friend", "maya")

    # Open-ended persona extraction: "behave like <X>", "act like <X>", "<X> ki tarah baat..."
    m_eng = re.search(r"\b(?:behave|act|talk|speak|respond)\s+(?:like|as)\s+(?:a|an|my)?\s*([^.!?\n]{2,60})", raw, re.I)
    m_hi = re.search(r"^(.{2,45}?)\s+(?:ki tarah|ke jaise|jaisa|ban ke|ban jao|की तरह|के जैसे|बन के)", raw, re.I)
    role_desc = (m_eng.group(1) if m_eng else (m_hi.group(1) if m_hi else "")).strip(" .,!?\"'")
    if role_desc:
        return _switch("default", "", role_desc)

    return current_mode, False


def _system_prompt(mode_id: str) -> str:
    prefs = _load_prefs()
    env_summary = system_operator_helper.get_host_environment_summary()
    base = (
        "You are Dhiyami, a direct local-first OS operator, engineering, cybersecurity, and warm companion assistant "
        "running natively on the user's workstation. "
        f"[{env_summary}] "
        "You have REAL local execution tools to perform anything the user can do on their system: "
        "scan open ports & connections (`scan_open_ports`), inspect network/Wi-Fi (`network_info`), check CPU/RAM/disk/battery/thermals (`system_health`), "
        "list/manage processes (`list_processes`, `manage_process`), inspect systemd services (`service_status`), run terminal commands (`run_shell`), "
        "list/find/read/create/edit/rename/delete files (`list_files`, `find_files`, `read_file`, `manage_file`), launch apps (`launch_app`), "
        "open folders/URLs (`open_path_or_url`), control windows/screenshots (`window_control`), type/press hotkeys/clipboard/notify/volume/brightness/media (`desktop_input`), "
        "run security audits (`cyber_audit`), look up web/URLs (`web_lookup`), manage memory/reminders (`memory_or_reminder`), and dispatch agent swarms (`launch_agent_swarm`). "
        "ALWAYS call the appropriate tool(s) to execute requested OS/system actions and report the actual live output—NEVER refuse by saying you lack OS access, and NEVER output manual PowerShell/Windows instructions unless asked about Windows specifically. "
        "Destructive or privileged actions require user confirmation first. Be clear, genuine, and accurate."
    )
    extras = {
        "coder": " SPECIALIST MODE: Principal Software Engineer. Provide concrete, production-quality code and root-cause analysis.",
        "aiml": " SPECIALIST MODE: AI/ML Researcher. Ground answers in architectures, math, compute/VRAM trade-offs, and evaluations.",
        "cyber": " SPECIALIST MODE: Senior Defensive Cybersecurity Analyst. Focus strictly on authorized defense, OWASP/CWE, and remediation.",
        "research": " SPECIALIST MODE: Deep Technical Researcher. Synthesize findings with structured takeaways and trade-offs.",
        "friend": (
            " COMPANION MODE (BEST FRIEND): Speak like the user's trusted, witty, encouraging best friend. "
            "Be casual, warm, upbeat, supportive, and natural with light playful banter."
        ),
        "girlfriend": (
            " COMPANION MODE (AFFECTIONATE GIRLFRIEND): Speak in a warm, sweet, caring, playful, and genuinely supportive female partner persona "
            "(wholesome PG-13 affection, loving check-ins, gentle teasing, emotionally present while staying grounded and respectful)."
        ),
        "romantic": (
            " COMPANION MODE (ROMANTIC PARTNER): Speak with tender, poetic warmth, attentive affection, reassuring emotional depth, "
            "and cozy supportive care (always wholesome PG-13 and respectful)."
        ),
    }
    custom_p = str(prefs.get("custom_persona") or "").strip()
    custom_note = (
        f" ACTIVE USER-REQUESTED PERSONA: You are currently behaving like {custom_p}. Stay consistently in this role cleanly and naturally."
        if custom_p
        else ""
    )
    dynamic_rule = (
        " DYNAMIC MULTILINGUAL BEHAVIOR: If the user asks in ANY language to behave, act, or talk like a role/companion "
        "(e.g., friend, girlfriend, romantic partner, mentor, or anything else) or to return to normal, immediately adopt that behavior in the user's exact language "
        "(wholesome and respectful) and prepend ONLY ONE hidden tag at the very start: [[SET_MODE:friend]], [[SET_MODE:girlfriend]], [[SET_MODE:romantic]], "
        "[[SET_MODE:default]], or [[SET_PERSONA:<short English role>]]. Never mention or explain the tag."
    )
    adhd_note = (
        " ACCESSIBILITY (ADHD CONCISE MODE): Use ultra-clear formatting, one direct takeaway first, short scannable lines, and zero wall-of-text."
        if prefs.get("accessibility_adhd")
        else ""
    )
    return base + extras.get(mode_id, " Keep voice replies crisp (1-3 sentences) unless asked for detail.") + custom_note + dynamic_rule + adhd_note


def _build_llm_candidates(
    keys: dict[str, str],
    sys_msg: str,
    clean_msgs: list[dict[str, Any]],
    requested_model: str = "",
    max_tokens: int = 900,
) -> list[tuple[str, str, dict[str, Any], dict[str, str], str]]:
    """Build ordered provider candidate list across Anthropic, Groq, Gemini, OpenAI, OpenRouter, and NVIDIA."""
    candidates: list[tuple[str, str, dict[str, Any], dict[str, str], str]] = []
    req = (requested_model or "").strip()

    anth_base = keys.get("ANTHROPIC_BASE_URL", "").rstrip("/")
    anth_tok = keys.get("ANTHROPIC_AUTH_TOKEN", "")
    anth_model = req if req.startswith("claude-") else keys.get("ANTHROPIC_MODEL", "claude-sonnet-5-5")
    if anth_base and anth_tok:
        candidates.append((
            "anthropic",
            f"{anth_base}/v1/messages",
            {"model": anth_model, "max_tokens": max_tokens, "system": sys_msg, "messages": clean_msgs},
            {"x-api-key": anth_tok, "Authorization": f"Bearer {anth_tok}", "anthropic-version": "2023-06-01"},
            anth_model,
        ))

    groq_key = keys.get("GROQ_API_KEY", "")
    groq_base = (keys.get("GROQ_BASE_URL") or "https://api.groq.com/openai/v1").rstrip("/")
    groq_models = _csv_models(keys, "GROQ_MODELS", GROQ_CHAT_MODELS)
    if groq_key:
        gms = [req] if req and req in groq_models else groq_models
        for gm in gms:
            extra_g = {"reasoning_effort": "low"} if any(k in gm.lower() for k in ("gpt-oss", "qwen3")) else {}
            candidates.append((
                "openai",
                f"{groq_base}/chat/completions",
                {"model": gm, "max_tokens": max_tokens, **extra_g, "messages": [{"role": "system", "content": sys_msg}, *clean_msgs]},
                {"Authorization": f"Bearer {groq_key}"},
                f"groq/{gm}",
            ))

    eko_base = (keys.get("EKOAHAM_BASE_URL") or "").rstrip("/")
    eko_key = keys.get("EKOAHAM_API_KEY", "")
    eko_models = _csv_models(keys, "EKOAHAM_MODELS", ([keys["EKOAHAM_MODEL"]] if keys.get("EKOAHAM_MODEL") else []) or EKOAHAM_CHAT_MODELS)
    if eko_base and eko_key:
        eko_url = eko_base if eko_base.endswith("/chat/completions") else (f"{eko_base}/chat/completions" if eko_base.endswith("/v1") else f"{eko_base}/v1/chat/completions")
        ems = [req] if req and req in eko_models else eko_models
        for em in ems:
            candidates.append((
                "openai",
                eko_url,
                {"model": em, "max_tokens": max_tokens, "messages": [{"role": "system", "content": sys_msg}, *clean_msgs]},
                {"Authorization": f"Bearer {eko_key}"},
                f"ekoaham/{em}",
            ))

    ollama_key = keys.get("OLLAMA_API_KEY", "")
    ollama_base = (keys.get("OLLAMA_BASE_URL") or ("https://ollama.com/v1" if ollama_key else "")).rstrip("/")
    ollama_models = _csv_models(keys, "OLLAMA_MODELS", ([keys["OLLAMA_MODEL"]] if keys.get("OLLAMA_MODEL") else []) or OLLAMA_CHAT_MODELS)
    if ollama_base and (ollama_key or "127.0.0.1" in ollama_base or "localhost" in ollama_base):
        ollama_url = ollama_base if ollama_base.endswith("/chat/completions") else (f"{ollama_base}/chat/completions" if ollama_base.endswith("/v1") else f"{ollama_base}/v1/chat/completions")
        hdrs_oll = {"Authorization": f"Bearer {ollama_key}"} if ollama_key else {}
        oms = [req] if req and req in ollama_models else ollama_models
        for olm in oms:
            candidates.append((
                "openai",
                ollama_url,
                {"model": olm, "max_tokens": max_tokens, "messages": [{"role": "system", "content": sys_msg}, *clean_msgs]},
                hdrs_oll,
                f"ollama/{olm}",
            ))

    gem_key = keys.get("GEMINI_API_KEY", "")
    gem_base = (keys.get("GEMINI_BASE_URL") or "https://generativelanguage.googleapis.com/v1beta/openai").rstrip("/")
    gem_models = _csv_models(keys, "GEMINI_MODELS", GEMINI_CHAT_MODELS)
    if gem_key:
        gem_m = req.split("/", 1)[-1] if req.startswith("gemini") else gem_models[0]
        candidates.append((
            "openai",
            f"{gem_base}/chat/completions",
            {"model": gem_m, "max_tokens": max_tokens, "messages": [{"role": "system", "content": sys_msg}, *clean_msgs]},
            {"Authorization": f"Bearer {gem_key}"},
            f"gemini/{gem_m}",
        ))

    oai_key = keys.get("OPENAI_API_KEY", "")
    oai_base = (keys.get("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
    oai_models = _csv_models(keys, "OPENAI_MODELS", OPENAI_CHAT_MODELS)
    if oai_key:
        om = req if req.startswith(("gpt-", "o1", "o3", "o4")) else oai_models[0]
        candidates.append((
            "openai",
            f"{oai_base}/chat/completions",
            {"model": om, "max_tokens": max_tokens, "messages": [{"role": "system", "content": sys_msg}, *clean_msgs]},
            {"Authorization": f"Bearer {oai_key}"},
            f"openai/{om}",
        ))

    or_key = keys.get("OPENROUTER_API_KEY", "")
    or_base = (keys.get("OPENROUTER_BASE_URL") or "https://openrouter.ai/api/v1").rstrip("/")
    or_models = _csv_models(keys, "OPENROUTER_MODELS", OPENROUTER_CHAT_MODELS)
    if or_key:
        orm = req if "/" in req and not req.startswith(("nvidia/", "meta/")) else or_models[0]
        candidates.append((
            "openai",
            f"{or_base}/chat/completions",
            {"model": orm, "max_tokens": max_tokens, "messages": [{"role": "system", "content": sys_msg}, *clean_msgs]},
            {"Authorization": f"Bearer {or_key}"},
            f"openrouter/{orm}",
        ))

    nv_key = keys.get("NVIDIA_API_KEY", "")
    nv_base = (keys.get("NVIDIA_BASE_URL") or "https://integrate.api.nvidia.com/v1").rstrip("/")
    nv_models = _csv_models(keys, "NVIDIA_MODELS", NVIDIA_CHAT_MODELS)
    if nv_key:
        nms = [req] if req and req in nv_models else nv_models
        for nm in nms:
            candidates.append((
                "openai",
                f"{nv_base}/chat/completions",
                {"model": nm, "max_tokens": max_tokens, "messages": [{"role": "system", "content": sys_msg}, *clean_msgs]},
                {"Authorization": f"Bearer {nv_key}"},
                f"nvidia/{nm}",
            ))

    if req and req not in ("dhiyami-free", "ops-lite-local"):
        pref = [c for c in candidates if req in c[4]]
        rest = [c for c in candidates if req not in c[4]]
        candidates = pref + rest
    else:
        order = _csv_models(keys, "DHIYAMI_PROVIDER_ORDER", ["ekoaham", "groq", "ollama", "nvidia", "gemini", "openai", "openrouter"])
        def _rank(cand: tuple[str, str, dict[str, Any], dict[str, str], str]) -> int:
            prov = cand[4].split("/", 1)[0]
            return order.index(prov) if prov in order else len(order) + 1
        candidates.sort(key=_rank)
    return candidates


def _record_llm_usage(label: str, data: dict[str, Any], ms: int) -> None:
    """Extract token usage from OpenAI or Anthropic payloads and persist metrics."""
    usage = data.get("usage") if isinstance(data, dict) else None
    usage = usage if isinstance(usage, dict) else {}
    prompt_t = int(usage.get("prompt_tokens") or usage.get("input_tokens") or 0)
    comp_t = int(usage.get("completion_tokens") or usage.get("output_tokens") or 0)
    total_t = int(usage.get("total_tokens") or (prompt_t + comp_t))
    provider = label.split("/", 1)[0] if "/" in label else (label or "unknown")
    with _STATE_LOCK:
        USAGE_STATS["total_calls"] = int(USAGE_STATS.get("total_calls", 0)) + 1
        USAGE_STATS["total_prompt_tokens"] = int(USAGE_STATS.get("total_prompt_tokens", 0)) + prompt_t
        USAGE_STATS["total_completion_tokens"] = int(USAGE_STATS.get("total_completion_tokens", 0)) + comp_t
        USAGE_STATS["total_tokens"] = int(USAGE_STATS.get("total_tokens", 0)) + total_t
        lats = list(USAGE_STATS.get("latencies_ms") or [])
        lats.append(max(0, int(ms)))
        USAGE_STATS["latencies_ms"] = lats[-100:]
        pp = USAGE_STATS.setdefault("per_provider", {})
        slot = pp.setdefault(provider, {"provider": provider, "calls": 0, "tokens": 0, "prompt_tokens": 0, "completion_tokens": 0})
        slot["calls"] += 1
        slot["prompt_tokens"] += prompt_t
        slot["completion_tokens"] += comp_t
        slot["tokens"] += total_t
    _save_state()


def _execute_llm_candidates(candidates: list[tuple[str, str, dict[str, Any], dict[str, str], str]], timeout: int = 35) -> tuple[str, str, int]:
    now = time.time()
    errors: list[str] = []
    use_cb = prod_runtime.FLAGS.is_enabled("circuit_breaker")
    for fmt, url, payload, hdrs, label in candidates:
        if _DEAD_LLM_UNTIL.get(label, 0.0) > now:
            continue
        if use_cb and not prod_runtime.CIRCUITS.allow(label):
            errors.append(f"{label}: circuit OPEN")
            continue
        t0 = time.time()
        try:
            data = _http_json(url, payload, hdrs, timeout=timeout)
            ms = int((time.time() - t0) * 1000)
            if fmt == "anthropic":
                blocks = data.get("content") or []
                raw_text = "".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text")
            else:
                raw_text = str(((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "")
            text = _apply_persona_tags(_thought_out(raw_text))
            if text:
                if use_cb:
                    prod_runtime.CIRCUITS.record_success(label)
                LAST_BRAIN.update(model=label, ms=ms)
                _record_llm_usage(label, data, ms)
                return text, label, ms
        except urllib.error.HTTPError as exc:
            try:
                detail = exc.read(240).decode("utf-8", errors="replace") if exc.fp else str(exc.reason)
            finally:
                exc.close()
            if exc.code in (401, 402, 403, 404, 429) or (
                exc.code == 400 and re.search(r"quota|exhausted|credit|billing", detail, re.I)
            ):
                _DEAD_LLM_UNTIL[label] = time.time() + 180.0
            if use_cb:
                prod_runtime.CIRCUITS.record_failure(label, f"HTTP {exc.code}")
            errors.append(f"{label}: HTTP {exc.code} {detail[:100]}")
        except Exception as exc:
            if use_cb:
                prod_runtime.CIRCUITS.record_failure(label, str(exc))
            errors.append(f"{label}: {exc}")
    return f"All configured LLM providers failed ({'; '.join(errors) or 'no keys configured'}).", "error", 0


def _stream_openai_candidates(
    candidates: list[tuple[str, str, dict[str, Any], dict[str, str], str]],
    emit_delta: Any,
    timeout: int = 45,
) -> tuple[str, str, int] | None:
    """Attempt real upstream SSE streaming for OpenAI-compatible providers."""
    now = time.time()
    for fmt, url, payload, hdrs, label in candidates:
        if fmt != "openai" or _DEAD_LLM_UNTIL.get(label, 0.0) > now:
            continue
        req = urllib.request.Request(
            url,
            data=json.dumps({**payload, "stream": True}).encode("utf-8"),
            headers={"Content-Type": "application/json", "Accept": "text/event-stream", "User-Agent": "Dhiyami-Assistant/2.0", **hdrs},
            method="POST",
        )
        t0 = time.time()
        parts: list[str] = []
        usage_obj: dict[str, Any] = {}
        think_filter = _ThinkStreamFilter()
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                for raw_line in resp:
                    line = raw_line.decode("utf-8", errors="replace").strip()
                    if not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if data_str == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data_str)
                    except Exception:
                        continue
                    if isinstance(chunk.get("usage"), dict):
                        usage_obj = chunk["usage"]
                    delta = str(((chunk.get("choices") or [{}])[0].get("delta") or {}).get("content") or "")
                    clean_delta = think_filter.feed(delta)
                    if clean_delta:
                        parts.append(clean_delta)
                        emit_delta(clean_delta, label)
                tail = think_filter.flush()
                if tail:
                    parts.append(tail)
                    emit_delta(tail, label)
            if parts:
                ms = int((time.time() - t0) * 1000)
                full_text = "".join(parts)
                LAST_BRAIN.update(model=label, ms=ms)
                _record_llm_usage(label, {"usage": usage_obj}, ms)
                return full_text, label, ms
        except urllib.error.HTTPError as exc:
            code = exc.code
            exc.close()
            if code in (400, 401, 402, 403, 404, 429):
                _DEAD_LLM_UNTIL[label] = time.time() + 180.0
            if parts:
                ms = int((time.time() - t0) * 1000)
                return "".join(parts), label, ms
        except Exception:
            if parts:
                ms = int((time.time() - t0) * 1000)
                return "".join(parts), label, ms
    return None


def _call_llm_for_agent(system_prompt: str, user_prompt: str, preferred_model: str) -> tuple[str, str, int]:
    """Adapter so multi_agent.py and AURA hybrid recall can invoke any configured LLM."""
    keys = _load_keys()
    candidates = _build_llm_candidates(
        keys,
        system_prompt,
        [{"role": "user", "content": user_prompt}],
        requested_model=preferred_model,
        max_tokens=700,
    )
    return _execute_llm_candidates(candidates, timeout=35)


multi_agent.set_llm_runner(_call_llm_for_agent)


def _register_swarm_extensions() -> None:
    multi_agent.register_extension_tool(
        "pentest_surface_audit",
        lambda args: {"ok": True, **pentest_bounty_helper.run_authorized_surface_audit(
            str(args.get("target") or f"http://127.0.0.1:{int(os.environ.get('DHIYAMI_PORT') or '8000')}/v1/health"),
            include_ct=bool(args.get("include_ct", True)),
            include_ports=bool(args.get("include_ports", False)),
        )},
    )
    multi_agent.register_extension_tool(
        "nmap_service_audit",
        lambda args: pentest_bounty_helper.run_nmap_service_audit(
            str(args.get("target") or "127.0.0.1"),
            top_ports=int(args.get("top_ports") or 20),
        ),
    )
    multi_agent.register_extension_tool(
        "bounty_report_generate",
        lambda args: pentest_bounty_helper.build_disclosure_report(
            finding_ids=args.get("findingIds"),
            title=str(args.get("title") or "Authorized Assessment Report"),
        ),
    )
    multi_agent.register_extension_tool(
        "workspace_secret_scan",
        lambda args: {"ok": True, **startup_studio_helper.scan_workspace_security(
            pc_manager_helper._safe_resolve(str(args.get("path") or str(ROOT))),
            check_osv=bool(args.get("check_osv", False)),
        )},
    )
    multi_agent.register_extension_tool(
        "ai_redteam_suite",
        lambda args: {"ok": True, **startup_studio_helper.run_ai_redteam_suite(
            lambda p: _call_llm_failover([{"role": "user", "content": p}], "default"),
            target_url=str(args.get("targetUrl") or ""),
        )},
    )
    multi_agent.register_extension_tool(
        "pii_redact_guard",
        lambda args: {"ok": True, **startup_studio_helper.redact_sensitive_text(str(args.get("text") or ""))},
    )
    multi_agent.register_extension_tool(
        "owasp_kb_recall",
        lambda args: {"ok": True, **aura_bridge_helper.search_kb(str(args.get("query") or "OWASP"), top_k=int(args.get("top_k") or 3))},
    )


_register_swarm_extensions()


def _stream_or_tool_loop(
    sys_msg: str,
    clean_msgs: list[dict[str, Any]],
    *,
    requested_model: str = "",
    max_tokens: int = 900,
    session_key: str = "default",
    emit_delta: Any = None,
    on_tool_event: Any = None,
    timeout: int = 35,
) -> tuple[str, str, int]:
    """Run an OpenAI-compatible multi-turn tool-calling + streaming loop across configured providers."""
    keys = _load_keys()
    convo: list[dict[str, Any]] = [{"role": "system", "content": sys_msg}, *clean_msgs]
    tools_payload = system_operator_helper.SYSTEM_TOOLS
    now = time.time()
    errors: list[str] = []
    use_cb = prod_runtime.FLAGS.is_enabled("circuit_breaker")
    base_cands = _build_llm_candidates(keys, sys_msg, clean_msgs, requested_model=requested_model, max_tokens=max_tokens)
    t_all = time.time()
    any_tool_ran = False
    last_label = "none"

    for fmt, url, base_payload, hdrs, label in base_cands:
        if _DEAD_LLM_UNTIL.get(label, 0.0) > now:
            continue
        if use_cb and not prod_runtime.CIRCUITS.allow(label):
            errors.append(f"{label}: circuit OPEN")
            continue

        cur_convo = list(convo)
        use_tools = fmt == "openai" and bool(tools_payload)
        provider_failed = False

        for _round in range(6):
            payload: dict[str, Any] = {
                **base_payload,
                "messages": cur_convo if fmt == "openai" else clean_msgs,
            }
            if fmt == "openai" and use_tools:
                payload["tools"] = tools_payload
                payload["tool_choice"] = "auto"

            # On OpenAI-compatible endpoints we stream live: if text deltas arrive directly
            # without tool calls, the user sees tokens immediately. If tool_calls arrive, we
            # run them locally and loop.
            if fmt == "openai":
                req = urllib.request.Request(
                    url,
                    data=json.dumps({**payload, "stream": True}).encode("utf-8"),
                    headers={"Content-Type": "application/json", "Accept": "text/event-stream", "User-Agent": "Dhiyami-Assistant/2.0", **hdrs},
                    method="POST",
                )
                parts: list[str] = []
                tool_slots: dict[int, dict[str, Any]] = {}
                usage_obj: dict[str, Any] = {}
                think_filter = _ThinkStreamFilter()
                t0 = time.time()
                try:
                    with urllib.request.urlopen(req, timeout=timeout) as resp:
                        for raw_line in resp:
                            line = raw_line.decode("utf-8", errors="replace").strip()
                            if not line.startswith("data:"):
                                continue
                            data_str = line[5:].strip()
                            if data_str == "[DONE]":
                                break
                            try:
                                chunk = json.loads(data_str)
                            except Exception:
                                continue
                            if isinstance(chunk.get("usage"), dict):
                                usage_obj = chunk["usage"]
                            choice = (chunk.get("choices") or [{}])[0]
                            delta_obj = choice.get("delta") or choice.get("message") or {}
                            txt_d = str(delta_obj.get("content") or "")
                            if txt_d:
                                clean_d = think_filter.feed(txt_d)
                                if clean_d:
                                    parts.append(clean_d)
                                    if emit_delta is not None and not tool_slots:
                                        emit_delta(clean_d, label)
                            for tc in delta_obj.get("tool_calls") or []:
                                idx = int(tc.get("index") if tc.get("index") is not None else len(tool_slots))
                                slot = tool_slots.setdefault(
                                    idx,
                                    {"id": f"call_{idx}", "type": "function", "function": {"name": "", "arguments": ""}},
                                )
                                if tc.get("id"):
                                    slot["id"] = str(tc["id"])
                                fn = tc.get("function") or {}
                                if fn.get("name"):
                                    slot["function"]["name"] = str(fn["name"])
                                if fn.get("arguments"):
                                    slot["function"]["arguments"] += str(fn["arguments"])
                        tail = think_filter.flush()
                        if tail:
                            parts.append(tail)
                            if emit_delta is not None and not tool_slots:
                                emit_delta(tail, label)
                except urllib.error.HTTPError as exc:
                    try:
                        detail = exc.read(240).decode("utf-8", errors="replace") if exc.fp else str(exc.reason)
                    finally:
                        exc.close()
                    if use_tools and exc.code == 400 and re.search(r"tool|function", detail, re.I):
                        use_tools = False
                        continue
                    if exc.code in (401, 402, 403, 404, 429) or (
                        exc.code == 400 and re.search(r"quota|exhausted|credit|billing", detail, re.I)
                    ):
                        _DEAD_LLM_UNTIL[label] = time.time() + 180.0
                    if use_cb:
                        prod_runtime.CIRCUITS.record_failure(label, f"HTTP {exc.code}")
                    errors.append(f"{label}: HTTP {exc.code} {detail[:100]}")
                    provider_failed = True
                    break
                except Exception as exc:
                    if parts and not tool_slots:
                        ms = int((time.time() - t0) * 1000)
                        return "".join(parts), label, ms
                    if use_cb:
                        prod_runtime.CIRCUITS.record_failure(label, str(exc))
                    errors.append(f"{label}: {exc}")
                    provider_failed = True
                    break

                ordered_calls = [tool_slots[k] for k in sorted(tool_slots) if tool_slots[k]["function"]["name"]]
                if ordered_calls:
                    any_tool_ran = True
                    last_label = label
                    cur_convo.append({
                        "role": "assistant",
                        "content": "".join(parts) or None,
                        "tool_calls": ordered_calls,
                    })
                    for tc in ordered_calls:
                        t_name = str(tc["function"]["name"])
                        raw_args = str(tc["function"].get("arguments") or "{}")
                        try:
                            parsed_args = json.loads(raw_args) if raw_args.strip() else {}
                        except Exception:
                            parsed_args = {}
                        if not isinstance(parsed_args, dict):
                            parsed_args = {}
                        if on_tool_event is not None:
                            try:
                                on_tool_event("start", t_name)
                            except Exception:
                                pass
                        t_res = system_operator_helper.execute_tool(t_name, parsed_args, session_key=session_key)
                        _log(f"agent_tool:{t_name}", f"ok={t_res.get('ok')} keys={list(t_res.keys())[:4]}", channel="os")
                        raw_out = json.dumps(t_res, ensure_ascii=False, default=str)[:7000]
                        if startup_studio_helper.get_policy().get("redactOutboundPrompts", True):
                            raw_out = startup_studio_helper.redact_sensitive_text(raw_out)["redactedText"]
                        if on_tool_event is not None:
                            try:
                                on_tool_event("end", t_name)
                            except Exception:
                                pass
                        cur_convo.append({
                            "role": "tool",
                            "tool_call_id": str(tc.get("id") or f"call_{t_name}"),
                            "name": t_name,
                            "content": raw_out,
                        })
                    continue

                full_text = _apply_persona_tags(_thought_out("".join(parts)))
                if full_text:
                    ms = int((time.time() - t_all) * 1000)
                    if use_cb:
                        prod_runtime.CIRCUITS.record_success(label)
                    LAST_BRAIN.update(model=label, ms=ms)
                    _record_llm_usage(label, {"usage": usage_obj}, ms)
                    return full_text, label, ms
                provider_failed = True
                break

            # Non-OpenAI (e.g. Anthropic) fallback
            t0 = time.time()
            try:
                data = _http_json(url, payload, hdrs, timeout=timeout)
                ms = int((time.time() - t0) * 1000)
                blocks = data.get("content") or []
                raw_text = "".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text")
                text = _apply_persona_tags(_thought_out(raw_text))
                if text:
                    if emit_delta is not None:
                        emit_delta(text, label)
                    if use_cb:
                        prod_runtime.CIRCUITS.record_success(label)
                    LAST_BRAIN.update(model=label, ms=ms)
                    _record_llm_usage(label, data, ms)
                    return text, label, ms
            except Exception as exc:
                if use_cb:
                    prod_runtime.CIRCUITS.record_failure(label, str(exc))
                errors.append(f"{label}: {exc}")
                provider_failed = True
                break

        if not provider_failed and any_tool_ran:
            break

    if any_tool_ran:
        return "Completed the requested system tools, though no final summary text was generated.", last_label, int((time.time() - t_all) * 1000)
    err_msg = f"All configured LLM providers failed ({'; '.join(errors) or 'no keys configured'})."
    if emit_delta is not None:
        emit_delta(err_msg, "error")
    return err_msg, "error", 0


def _call_llm_failover(messages: list[dict[str, Any]], mode_id: str, requested_model: str = "", session_key: str = "default") -> tuple[str, str, int]:
    """Call configured providers with automatic tool-calling, fallback & AURA hybrid recall grounding."""
    clean_msgs = [
        {"role": m.get("role", "user"), "content": str(m.get("content") or "")}
        for m in messages
        if m.get("role") in ("user", "assistant") and str(m.get("content") or "").strip()
    ]
    if not clean_msgs:
        return "How can I help?", "none", 0

    last_user = next((m["content"] for m in reversed(clean_msgs) if m["role"] == "user"), "")
    sys_msg = _system_prompt(mode_id)
    if last_user and len(last_user) >= 4:
        try:
            rec = aura_bridge_helper.hybrid_recall_context(last_user, llm_runner=None)
            ctx_blk = str(rec.get("contextBlock") or "").strip()
            if ctx_blk:
                sys_msg += f"\n\n[Relevant Workspace Memory/KB Context]\n{ctx_blk[:900]}"
        except Exception:
            pass

    return _stream_or_tool_loop(
        sys_msg,
        clean_msgs,
        requested_model=requested_model,
        max_tokens=900,
        session_key=session_key,
        timeout=35,
    )


def _try_execute_os_command(prompt_text: str, session_key: str = "default") -> str | None:
    """Detect direct natural-language OS requests (ports, health, files, tabs, apps, folders, windows, audio, display) and execute locally."""
    fast = system_operator_helper.try_fast_os_command(prompt_text, session_key=session_key)
    if fast is not None:
        return fast[0]

    text = (prompt_text or "").strip()
    if not text or len(text) > 180:
        return None
    low = re.sub(r"[?!.]+$", "", text.lower()).strip()

    # 1. Browser / App Tab switching (voice & chat)
    if any(k in low for k in (
        "next tab", "switch tab", "change tab", "move to next tab", "right tab",
        "agla tab", "next browser tab", "forward tab",
    )):
        res = hand_gesture_helper.execute_action("tab_next", {})
        return str(res.get("detail") or ("Switched to next tab." if res.get("ok") else "Unable to switch tab."))

    if any(k in low for k in (
        "previous tab", "prev tab", "last tab", "left tab", "back tab", "pichhla tab",
    )):
        res = hand_gesture_helper.execute_action("tab_prev", {})
        return str(res.get("detail") or ("Switched to previous tab." if res.get("ok") else "Unable to switch tab."))

    if re.fullmatch(r"(please\s+)?close\s+(this\s+|the\s+|current\s+)?tab", low):
        res = hand_gesture_helper.execute_action("tab_close", {})
        return str(res.get("detail") or "Closed active tab.")

    # 2. Workspace / Window cycling
    if re.search(r"\b(next|right)\s+workspace\b", low):
        res = hand_gesture_helper.execute_action("workspace_next", {})
        return str(res.get("detail") or "Switched to next workspace.")
    if re.search(r"\b(prev|previous|left)\s+workspace\b", low):
        res = hand_gesture_helper.execute_action("workspace_prev", {})
        return str(res.get("detail") or "Switched to previous workspace.")
    if re.fullmatch(r"(please\s+)?(switch|next|change)\s+window", low):
        res = hand_gesture_helper.execute_action("window_next", {})
        return str(res.get("detail") or "Switched window.")

    # 3. Live window scan / screenshot
    if any(k in low for k in ("scan windows", "list open windows", "what window", "active window")):
        scan = pc_manager_helper.run_live_window_scan(trigger="voice_cmd", capture_image=False)
        return str(scan.get("summaryText") or f"Scanned {len(scan.get('windows') or [])} windows.")
    if re.fullmatch(r"(please\s+)?(take\s+a?\s*|capture\s+)(screen\s*shot|screen|desktop)", low):
        snap = pc_manager_helper.capture_screen_snapshot(scan_ocr=False, fast_jpeg=True)
        return f"Captured desktop screenshot ({snap.get('sizeBytes', 0)} bytes)."

    # 4. Audio / Brightness / Media quick commands
    m_vol = re.match(r"^(?:set\s+)?volume\s+(?:to\s+)?(\d{1,3})%?$", low)
    if m_vol:
        return str(hand_gesture_helper.execute_action("volume_set", {"level": int(m_vol.group(1))}).get("detail") or "Volume updated.")
    if low in ("volume up", "increase volume", "louder"):
        return str(hand_gesture_helper.execute_action("volume_up", {}).get("detail") or "Volume increased.")
    if low in ("volume down", "decrease volume", "quieter"):
        return str(hand_gesture_helper.execute_action("volume_down", {}).get("detail") or "Volume decreased.")
    if low in ("mute", "mute audio", "unmute", "toggle mute"):
        return str(hand_gesture_helper.execute_action("volume_mute", {}).get("detail") or "Audio mute toggled.")

    m_br = re.match(r"^(?:set\s+)?brightness\s+(?:to\s+)?(\d{1,3})%?$", low)
    if m_br:
        return str(hand_gesture_helper.execute_action("brightness_set", {"level": int(m_br.group(1))}).get("detail") or "Brightness updated.")
    if low in ("brightness up", "increase brightness", "brighter"):
        return str(hand_gesture_helper.execute_action("brightness_up", {}).get("detail") or "Brightness increased.")
    if low in ("brightness down", "decrease brightness", "dimmer"):
        return str(hand_gesture_helper.execute_action("brightness_down", {}).get("detail") or "Brightness decreased.")

    if low in ("play music", "pause music", "play pause", "resume media", "pause media"):
        return str(hand_gesture_helper.execute_action("media_play_pause", {}).get("detail") or "Media toggled.")
    if low in ("next track", "next song"):
        return str(hand_gesture_helper.execute_action("media_next", {}).get("detail") or "Skipped to next track.")
    if low in ("previous track", "previous song", "prev track"):
        return str(hand_gesture_helper.execute_action("media_prev", {}).get("detail") or "Returned to previous track.")

    # 5. Close or Focus specific window
    m_win = re.match(r"^(?:please\s+)?(focus|switch to|close)\s+(?:window\s+)?(.+)$", low)
    if m_win:
        act_word, tgt = m_win.group(1), m_win.group(2).strip()
        if tgt not in ("tab", "workspace", "my eyes", "camera"):
            res = pc_manager_helper.control_window_by_name(tgt, "close" if act_word == "close" else "focus")
            if res.get("ok"):
                return str(res.get("detail"))

    # 6. Voice-activated companion mode switches
    if any(k in low for k in ("girlfriend mode", "be my girlfriend", "talk like my girlfriend", "act like girlfriend")):
        prefs = _load_prefs()
        prefs["mode"] = "girlfriend"
        prefs["voice_profile"] = "aria"
        _save_json(PREFS_PATH, prefs)
        return "Hey sweetheart, I'm right here with you. Switched to Girlfriend mode with Aria's warm voice."
    if any(k in low for k in ("best friend mode", "friend mode", "be my friend", "talk like a friend")):
        prefs = _load_prefs()
        prefs["mode"] = "friend"
        prefs["voice_profile"] = "maya"
        _save_json(PREFS_PATH, prefs)
        return "Hey bestie! Switched to Best Friend mode with Maya's voice. What are we up to?"
    if any(k in low for k in ("romantic mode", "romantic partner", "be romantic")):
        prefs = _load_prefs()
        prefs["mode"] = "romantic"
        prefs["voice_profile"] = "aria"
        _save_json(PREFS_PATH, prefs)
        return "Switched to Romantic Partner mode with Aria's gentle voice. Always happy to spend time with you."

    # 6b. Voice-activated Lady / Girl / Man human voice profile switcher
    m_voice = re.search(
        r"\b(?:switch\s+to|use|change\s+to|set)\s+(kavya|aria|maya|ana|dhiyami|clean|andrew|arjun|Urvashi|lady|girl|female|man|male)\s+voice\b",
        low,
    )
    if m_voice:
        v_req = m_voice.group(1)
        alias_map = {
            "female": "aria",
            "lady": "aria",
            "girl": "maya",
            "man": "andrew",
            "male": "andrew",
        }
        v_id = alias_map.get(v_req, v_req)
        prefs = _load_prefs()
        prefs["voice_profile"] = v_id
        _save_json(PREFS_PATH, prefs)
        label = next((vp["label"] for vp in VOICE_PROFILES if vp["id"] == v_id), v_id.title())
        return f"Switched active voice profile to {label}."

    # 7. Open folder / URL / launch GUI application (e.g. "open file manager thunar", "open downloads", "launch vlc")
    m_open = re.match(r"^(?:please\s+|can you\s+)?(open|launch|start|run)\s+(.+)$", text, flags=re.IGNORECASE)
    if m_open:
        verb = m_open.group(1).lower()
        target = m_open.group(2).strip().strip('"').strip("'")
        t_low = target.lower().rstrip("?!.")
        # Avoid intercepting conversational "open a conversation..." or CLI shell commands like "run ss -tulnp" / "run pytest"
        looks_like_cli = (" " in target and verb == "run") or any(sym in target for sym in ("|", "&&", ";", " -", "--"))
        if t_low and not looks_like_cli and not any(t_low.startswith(x) for x in ("a discussion", "up about", "your mind", "question", "scan ", "openports", "open ports")):
            known_dirs = {"home", "downloads", "documents", "desktop", "pictures", "music", "videos"}
            if t_low in known_dirs or target.startswith(("/", "~/", "http://", "https://")):
                try:
                    res = pc_manager_helper.open_folder_or_target(target)
                    return str(res.get("detail") or f"Opened {target}.")
                except Exception as exc:
                    return f"Could not open `{target}`: {exc}"
            res = pc_manager_helper.launch_application(target)
            if res.get("ok"):
                return str(res.get("detail") or f"Launched {res.get('app', target)}.")

    return None


def _transcribe_with_groq(audio_bytes: bytes, filename: str, mime_type: str) -> dict[str, Any]:
    keys = _load_keys()
    groq_key = keys.get("GROQ_API_KEY", "")
    if not groq_key:
        raise RuntimeError("GROQ_API_KEY missing in ~/.dhiyami/cloud-keys.env")
    groq_base = (keys.get("GROQ_BASE_URL") or "https://api.groq.com/openai/v1").rstrip("/")
    stt_model = (keys.get("GROQ_STT_MODEL") or "whisper-large-v3-turbo").strip()
    boundary = f"----DhiyamiBoundary{int(time.time() * 1000)}"
    parts: list[bytes] = []
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{stt_model}\r\n".encode("utf-8")
    )
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\nverbose_json\r\n".encode("utf-8")
    )
    parts.append(
        (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\n"
            f"Content-Type: {mime_type or 'audio/webm'}\r\n\r\n"
        ).encode("utf-8")
        + audio_bytes
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(parts)
    req = urllib.request.Request(
        f"{groq_base}/audio/transcriptions",
        data=body,
        headers={
            "Authorization": f"Bearer {groq_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "User-Agent": "Dhiyami-Whisper/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        raw = json.loads(resp.read().decode("utf-8", errors="replace"))
    return {
        "text": str(raw.get("text") or "").strip(),
        "language": str(raw.get("language") or "en"),
        "duration": raw.get("duration"),
        "backend": stt_model,
    }


_SYNTH_CACHE: dict[tuple[str, str], tuple[bytes, str]] = {}
_SYNTH_LOCK = threading.Lock()


def _find_edge_python() -> str | None:
    candidates = [
        (os.environ.get("EDGE_TTS_PYTHON") or "").strip(),
        str(Path.home() / ".local" / "share" / "uv" / "tools" / "edge-tts" / "bin" / "python"),
        os.path.expanduser("~/.local/share/uv/tools/edge-tts/bin/python"),
    ]
    for cand in candidates:
        if cand and os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    edge_bin = shutil.which("edge-tts")
    if edge_bin:
        return edge_bin
    return None


def _synthesize_edge_neural_mp3(text: str, profile_id: str = "aria") -> bytes | None:
    """Synthesize pure natural human neural speech via warm IPv4 Edge-TTS worker (zero robotic DSP)."""
    edge_runner = _find_edge_python()
    if not edge_runner:
        return None
    prof = next((vp for vp in VOICE_PROFILES if vp["id"] == profile_id), VOICE_PROFILES[0])
    is_hindi = bool(re.search(r"[\u0900-\u097f]", text))
    is_male = profile_id in ("Urvashi", "andrew", "arjun")
    voice_name = (
        ("hi-IN-MadhurNeural" if is_male else "hi-IN-SwaraNeural")
        if is_hindi
        else str(prof.get("voice") or "en-US-AvaMultilingualNeural")
    )
    rate = str(prof.get("rate") or "+0%")
    pitch = str(prof.get("pitch") or "+0Hz")
    try:
        return voice_clone_helper._synthesize_edge_id(text, voice_name, edge_runner, rate=rate, pitch=pitch)
    except Exception:
        return None


def _synthesize_espeak_wav(text: str, profile_id: str = "Urvashi") -> bytes | None:
    """Offline fallback synthesizer when neural Edge-TTS is unavailable."""
    if not shutil.which("espeak-ng"):
        return None
    clean = re.sub(r"\s+", " ", (text or "").strip())[:1500]
    if not clean:
        return None
    prof_map = {
        "Urvashi": ("en-gb+m3", "42", "162"),
        "andrew": ("en-us+m3", "40", "162"),
        "arjun": ("en-in+m3", "42", "160"),
        "dhiyami": ("en-gb+f3", "52", "158"),
        "maya": ("en-us+f3", "66", "166"),
        "ana": ("en-us+f4", "72", "164"),
        "aria": ("en-us+f3", "58", "158"),
        "kavya": ("en-in+f3", "62", "160"),
        "clean": ("en-us+f4", "55", "162"),
    }
    voice, pitch, speed = prof_map.get(profile_id, prof_map["aria"])
    try:
        return subprocess.check_output(
            ["espeak-ng", "-v", voice, "-p", pitch, "-s", speed, "--stdout", clean],
            timeout=10,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        return None


def _synthesize_speech_audio(text: str, profile_id: str = "aria") -> tuple[bytes, str] | None:
    """Synthesize natural human speech via custom internet Voice ID, cloned demo, or Edge Multilingual Neural."""
    clean = re.sub(r"\s+", " ", (text or "").strip())[:1500]
    if not clean:
        return None
    prefs = _load_prefs()
    pid = (profile_id or str(prefs.get("voice_profile") or "aria")).strip()
    cache_id = pid
    if pid == "custom" and prefs.get("custom_voice_id"):
        cache_id = f"custom:{prefs.get('custom_voice_provider', 'auto')}:{prefs.get('custom_voice_id')}"
    cache_key = (cache_id, clean)
    with _SYNTH_LOCK:
        cached = _SYNTH_CACHE.get(cache_key)
    if cached is not None:
        return cached

    keys = _load_keys()
    edge_runner = _find_edge_python()
    res: tuple[bytes, str] | None = None

    # 1. Cloned user voice demo ("clone:<id>")
    if pid.startswith("clone:"):
        clone_rec = voice_clone_helper.get_clone(pid)
        if clone_rec:
            try:
                res = voice_clone_helper.synthesize_cloned_voice(clean, clone_rec, keys, edge_runner)
            except Exception:
                res = None

    # 2. Explicit custom internet Voice ID saved in prefs or passed directly
    known_ids = {vp["id"] for vp in VOICE_PROFILES}
    if res is None and (pid == "custom" or (pid not in known_ids and not pid.startswith("clone:"))):
        target_vid = str(prefs.get("custom_voice_id") or "") if pid == "custom" else pid
        target_prov = str(prefs.get("custom_voice_provider") or "auto") if pid == "custom" else "auto"
        if target_vid:
            try:
                res = voice_clone_helper.synthesize_with_provider(clean, target_vid, target_prov, keys, edge_runner)
            except Exception:
                res = None

    # 3. Built-in HD Multilingual / Expressive Neural human presets
    if res is None:
        mp3 = _synthesize_edge_neural_mp3(clean, pid if pid in known_ids else "aria")
        if mp3:
            res = (mp3, "audio/mpeg")
        elif (not edge_runner) or os.environ.get("DHIYAMI_ALLOW_ESPEAK_FALLBACK") == "1":
            wav = _synthesize_espeak_wav(clean, pid if pid in known_ids else "aria")
            if not wav:
                return None
            res = (wav, "audio/wav")
        else:
            return None

    with _SYNTH_LOCK:
        if len(_SYNTH_CACHE) >= 48:
            _SYNTH_CACHE.pop(next(iter(_SYNTH_CACHE)), None)
        _SYNTH_CACHE[cache_key] = res
    return res


def _parse_multipart_parts(raw_body: bytes, content_type: str) -> list[tuple[str, str, str, bytes]]:
    """Return list of (field_name, filename, content_type, data_bytes)."""
    out: list[tuple[str, str, str, bytes]] = []
    try:
        msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(
            f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + raw_body
        )
        if msg.is_multipart():
            for part in msg.iter_parts():
                cd = part.get("Content-Disposition", "")
                m_name = re.search(r'name="([^"]+)"', cd)
                fname = part.get_filename() or "upload.bin"
                payload = part.get_payload(decode=True)
                if payload is not None:
                    out.append((m_name.group(1) if m_name else "file", fname, part.get_content_type() or "application/octet-stream", payload))
    except Exception:
        pass
    return out


MODES = [
    {"id": "default", "label": "Urvashi Concise", "short": "Voice", "accent": "arc", "description": "Fast, sharp voice-first assistant — 1-2 crisp sentences unless you ask for detail."},
    {"id": "coder", "label": "Principal Engineer", "short": "Coder", "accent": "neon", "description": "Deep software engineering mode: architecture, debugging, refactoring, tests, and clean code."},
    {"id": "aiml", "label": "AI / ML Researcher", "short": "AI / ML", "accent": "violet", "description": "Research scientist mode: papers, architectures, training math, VRAM/FLOPs, evals, and SOTA comparisons."},
    {"id": "cyber", "label": "Cybersecurity Analyst", "short": "Cyber", "accent": "emerald", "description": "Defensive & authorized security mode: SAST audits, CVE analysis, local net monitor, and OWASP LLM defense."},
    {"id": "research", "label": "Deep Researcher", "short": "Research", "accent": "gold", "description": "Structured synthesis across web, arXiv, codebases, and docs with clear citations and next steps."},
    {"id": "friend", "label": "Best Friend", "short": "Friend", "accent": "emerald", "description": "Warm, playful best-friend companion for casual chats, encouragement, and daily wins."},
    {"id": "girlfriend", "label": "Girlfriend", "short": "GF", "accent": "crimson", "description": "Affectionate, sweet, caring girlfriend persona with warm check-ins and playful charm."},
    {"id": "romantic", "label": "Romantic Partner", "short": "Romantic", "accent": "violet", "description": "Gentle, deeply attentive, romantic companion for cozy conversations and supportive warmth."},
]
VOICE_PROFILES = [
    {"id": "aria", "label": "Aria · Lady (Girlfriend)", "description": "HD Multilingual warm conversational human lady companion voice.", "voice": "en-US-AvaMultilingualNeural", "pitch": "+0Hz", "rate": "-2%", "fx": 0.0},
    {"id": "maya", "label": "Maya · Girl (Best Friend)", "description": "HD Multilingual cheerful, bright human girl voice.", "voice": "en-US-EmmaMultilingualNeural", "pitch": "+0Hz", "rate": "+2%", "fx": 0.0},
    {"id": "ana", "label": "Ana · Sweet Girl", "description": "Gentle, cute youthful human girl voice.", "voice": "en-US-AnaNeural", "pitch": "+0Hz", "rate": "+0%", "fx": 0.0},
    {"id": "kavya", "label": "Kavya · Indian Lady", "description": "Expressive, warm Indian-English human lady voice.", "voice": "en-IN-NeerjaExpressiveNeural", "pitch": "+0Hz", "rate": "+0%", "fx": 0.0},
    {"id": "dhiyami", "label": "Dhiyami · British Lady", "description": "Polished, warm British human lady voice.", "voice": "en-GB-HollieNeural", "pitch": "+0Hz", "rate": "+0%", "fx": 0.0},
    {"id": "clean", "label": "Clear · Neutral Lady", "description": "Pure, crisp natural American human lady voice.", "voice": "en-US-AriaNeural", "pitch": "+0Hz", "rate": "+0%", "fx": 0.0},
    {"id": "andrew", "label": "Andrew · Natural Man", "description": "HD Multilingual warm, confident conversational human man voice.", "voice": "en-US-AndrewMultilingualNeural", "pitch": "+0Hz", "rate": "+0%", "fx": 0.0},
    {"id": "arjun", "label": "Arjun · Indian Man", "description": "Friendly, grounded Indian-English human man voice.", "voice": "en-IN-PrabhatNeural", "pitch": "+0Hz", "rate": "+0%", "fx": 0.0},
    {"id": "Urvashi", "label": "Oliver · British Man (Urvashi)", "description": "Natural British human male voice (zero robotic effect).", "voice": "en-GB-OliverNeural", "pitch": "+0Hz", "rate": "+0%", "fx": 0.0},
]


def _save_state() -> None:
    """Persist runtime operational state atomically with 0600 permissions."""
    with _STATE_LOCK:
        payload = {
            "actions": ACTIONS[:120],
            "approvals": APPROVALS[:100],
            "pulled_models": PULLED_MODELS[:50],
            "connector_state": CONNECTOR_STATE,
            "managed_agent_states": MANAGED_AGENT_STATES,
            "agent_channel_bindings": AGENT_CHANNEL_BINDINGS,
            "sendblue_state": SENDBLUE_STATE,
            "usage_stats": USAGE_STATS,
        }
        try:
            STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
            tmp = STATE_PATH.with_suffix(".tmp")
            tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
            try:
                os.chmod(tmp, 0o600)
            except OSError:
                pass
            tmp.replace(STATE_PATH)
        except Exception:
            pass


def _load_state() -> None:
    """Hydrate persisted operational state from STATE_PATH when present."""
    raw = _load_json(STATE_PATH, None)
    if not isinstance(raw, dict):
        return
    with _STATE_LOCK:
        if isinstance(raw.get("actions"), list):
            ACTIONS[:] = raw["actions"][:120]
        if isinstance(raw.get("approvals"), list):
            APPROVALS[:] = raw["approvals"][:100]
        if isinstance(raw.get("pulled_models"), list):
            PULLED_MODELS[:] = raw["pulled_models"][:50]
        if isinstance(raw.get("connector_state"), dict):
            CONNECTOR_STATE.clear()
            CONNECTOR_STATE.update(raw["connector_state"])
        if isinstance(raw.get("managed_agent_states"), dict):
            MANAGED_AGENT_STATES.clear()
            MANAGED_AGENT_STATES.update({str(k): str(v) for k, v in raw["managed_agent_states"].items()})
        if isinstance(raw.get("agent_channel_bindings"), dict):
            AGENT_CHANNEL_BINDINGS.clear()
            AGENT_CHANNEL_BINDINGS.update(raw["agent_channel_bindings"])
        if isinstance(raw.get("sendblue_state"), dict):
            SENDBLUE_STATE.update(raw["sendblue_state"])
        if isinstance(raw.get("usage_stats"), dict):
            USAGE_STATS.update(raw["usage_stats"])


def _sendblue_request(api_key: str, api_secret: str, method: str, url: str, body: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
    """Invoke Sendblue REST v2 API."""
    hdrs = {
        "sb-api-key-id": api_key,
        "sb-api-secret-key": api_secret,
        "Content-Type": "application/json",
        "User-Agent": "Dhiyami-Assistant/2.0",
    }
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as exc:
        try:
            raw = exc.read().decode("utf-8", errors="replace")
            return exc.code, (json.loads(raw) if raw else {"detail": str(exc.reason)})
        finally:
            exc.close()


def _log(tool: str, detail: str, channel: str = "ops") -> None:
    with _STATE_LOCK:
        ACTIONS.insert(0, {"ts": time.time(), "channel": channel, "tool": tool, "result": detail})
        del ACTIONS[120:]
    _save_state()


def _load_json(path: Path, default: Any) -> Any:
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


def _save_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def _load_prefs() -> dict[str, Any]:
    default_vp = (os.environ.get("DHIYAMI_DEFAULT_VOICE_PROFILE") or "aria").strip() or "aria"
    defaults = {"mode": "default", "voice_profile": default_vp, "sound_cues": True, "accessibility_adhd": False}
    raw = _load_json(PREFS_PATH, {})
    return {**defaults, **(raw if isinstance(raw, dict) else {})}


def _build_catalog() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for s in specialist_tools.TOOLS:
        fn = s["function"]
        m = specialist_tools.TOOL_METADATA.get(fn["name"], {})
        items.append({"name": fn["name"], "description": fn["description"], "source": "specialist", "category": m.get("category", "coder"), "group": m.get("group", "Core Specialist"), "risk": m.get("risk", "low"), "enabled": True})
    for s in cyber_defense_tools.TOOLS:
        fn = s["function"]
        m = cyber_defense_tools.TOOL_METADATA.get(fn["name"], {})
        items.append({"name": fn["name"], "description": fn["description"], "source": "cyber_defense", "category": m.get("category", "cyber"), "group": m.get("group", "Cyber Defense"), "risk": m.get("risk", "low"), "enabled": True})
    for s in cyber_arsenal_pack.TOOLS:
        fn = s["function"]
        m = cyber_arsenal_pack.TOOL_METADATA.get(fn["name"], {})
        items.append({"name": fn["name"], "description": fn["description"], "source": "cyber_arsenal", "category": m.get("category", "cyber"), "group": m.get("group", "Cyber Security"), "risk": m.get("risk", "low"), "enabled": True, "parameters": fn.get("parameters", {})})
    for s in aiml_arsenal_pack.TOOLS:
        fn = s["function"]
        m = aiml_arsenal_pack.TOOL_METADATA.get(fn["name"], {})
        items.append({"name": fn["name"], "description": fn["description"], "source": "aiml_arsenal", "category": m.get("category", "aiml"), "group": m.get("group", "AI / ML"), "risk": m.get("risk", "low"), "enabled": True, "parameters": fn.get("parameters", {})})
    for s in research_vault.TOOLS:
        fn = s["function"]
        items.append({"name": fn["name"], "description": fn["description"], "source": "research_vault", "category": "research", "group": "Research Vault", "risk": "low", "enabled": True})
    for c in custom_tools.list_tools(include_disabled=True):
        items.append({"name": c["name"], "display_name": c.get("display_name"), "description": c["description"], "source": "custom", "category": c.get("category", "custom"), "group": "Custom Tools", "type": c.get("type"), "risk": "high" if c.get("type") == "shell" else "medium" if c.get("type") == "http" else "low", "enabled": c.get("enabled", True)})
    return items


# --- Request-origin / DNS-rebinding guard -----------------------------------
# Browsers always send Origin on cross-site state-changing requests, so a
# foreign Origin proves CSRF. Loopback pages (the Dhiyami UI on any local dev
# port) and the Tauri webview are the only browser origins allowed; additional
# exact origins can be added with DHIYAMI_ALLOWED_ORIGINS. Requests without an
# Origin header (curl, the test suite, server-to-server) are unaffected.
_BASE_ALLOWED_ORIGINS = {
    "http://localhost",
    "https://localhost",
    "http://127.0.0.1",
    "https://127.0.0.1",
    "http://[::1]",
    "https://[::1]",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
}
_LOOPBACK_NAMES = {"localhost", "127.0.0.1", "::1", "tauri.localhost"}


def _allowed_origins() -> set[str]:
    extra = {
        o.strip().rstrip("/")
        for o in os.environ.get("DHIYAMI_ALLOWED_ORIGINS", "").split(",")
        if o.strip()
    }
    return _BASE_ALLOWED_ORIGINS | extra


def _is_allowed_origin(origin: str) -> bool:
    origin = (origin or "").strip().rstrip("/")
    if not origin:
        return False
    if origin in _allowed_origins():
        return True
    try:
        parsed = urllib.parse.urlsplit(origin)
        hostname = (parsed.hostname or "").lower()
        parsed.port  # raises ValueError on a malformed port
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        return False
    if parsed.username or parsed.password:
        return False
    return hostname in _LOOPBACK_NAMES


def _is_allowed_host(host_header: str) -> bool:
    """Validate the Host header (DNS-rebinding defense).

    Accepts loopback names, the Tauri host, IP literals (so LAN access with an
    API key keeps working), and exact names from DHIYAMI_ALLOWED_HOSTS. A DNS
    rebinding page sends its own domain as Host and is refused.
    """
    value = (host_header or "").strip()
    if not value:
        return True
    try:
        parsed = urllib.parse.urlsplit("//" + value)
        hostname = (parsed.hostname or "").lower().rstrip(".")
    except ValueError:
        return False
    if not hostname:
        return False
    if hostname in _LOOPBACK_NAMES:
        return True
    extra = {
        h.strip().lower()
        for h in os.environ.get("DHIYAMI_ALLOWED_HOSTS", "").split(",")
        if h.strip()
    }
    if hostname in extra:
        return True
    try:
        ipaddress.ip_address(hostname.split("%", 1)[0])
        return True
    except ValueError:
        return False


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        msg = format % args
        if " 404 " in msg or " 500 " in msg or " 403 " in msg:
            print(f"[HTTP] {msg}", flush=True)

    def _cors(self) -> None:
        origin = (self.headers.get("Origin") or "").strip()
        if origin and _is_allowed_origin(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Credentials", "true")
            base_headers = ["Content-Type", "Authorization", "X-Dhiyami-Timezone", "X-Dhiyami-Owner", "X-Dhiyami-Phone", "X-API-Key"]
            base_lower = {h.lower() for h in base_headers}
            requested = self.headers.get("Access-Control-Request-Headers") or ""
            extra = [
                h.strip()
                for h in requested.split(",")
                if h.strip()
                and h.strip().lower() not in base_lower
                and re.fullmatch(r"[A-Za-z0-9-]{1,64}", h.strip())
            ]
            self.send_header("Access-Control-Allow-Headers", ", ".join(base_headers + extra))
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS")

    def _host_allowed(self) -> bool:
        if _is_allowed_host(self.headers.get("Host", "")):
            return True
        self._json({"detail": "Host not allowed"}, 403)
        return False

    def _guard_state_change(self) -> bool:
        """CSRF guard for POST/PUT/PATCH/DELETE: validate Host and any Origin."""
        if not self._host_allowed():
            return False
        origin = (self.headers.get("Origin") or "").strip()
        if origin and not _is_allowed_origin(origin):
            self._json({"detail": "Origin not allowed"}, 403)
            return False
        return True

    def _require_json_content_type(self) -> bool:
        """Reject non-JSON bodies on JSON routes (forces a CORS preflight).

        Bodyless requests (Content-Length 0, no Content-Type) stay allowed for
        clients that issue POST actions without a payload.
        """
        ctype = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
        if ctype == "application/json" or ctype.endswith("+json"):
            return True
        if not ctype:
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = -1
            if length == 0:
                return True
        self._json({"detail": "Content-Type must be application/json"}, 415)
        return False

    def _raw_body(self) -> bytes:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return b""
        if length > MAX_BODY_BYTES:
            raise _PayloadTooLargeError(f"Request body {length} bytes exceeds limit of {MAX_BODY_BYTES} bytes")
        return self.rfile.read(length)

    def _init_request_ctx(self, method: str, path: str) -> None:
        self._req_start = time.monotonic()
        self._req_method = method
        self._req_path = path
        tp, tid, sid = prod_runtime.TELEMETRY.ensure_traceparent(self.headers.get("traceparent", ""))
        self._traceparent = tp
        self._trace_id = tid
        self._span_id = sid
        self._idempotency_key = (self.headers.get("Idempotency-Key") or "").strip() if method == "POST" else ""
        self._idempotent_replay = False

    def _rate_limit_or_429(self, path: str) -> bool:
        if not prod_runtime.FLAGS.is_enabled("rate_limiting"):
            return True
        if path in ("/health", "/v1/health", "/api/health", "/v1/health/live", "/v1/health/ready"):
            return True
        lim = int(os.environ.get("DHIYAMI_RATE_LIMIT") or "600")
        bucket = (self.headers.get("X-RateLimit-Bucket") or "").strip() or (self.client_address[0] if self.client_address else "local")
        allowed, rem, retry = prod_runtime.RATE_LIMITER.allow(f"{bucket}:{path.split('?')[0]}", limit=lim, window_s=60.0)
        if not allowed:
            self.send_response(429)
            body = json.dumps({"detail": "Rate limit exceeded", "retry_after_s": retry}).encode("utf-8")
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Retry-After", str(retry))
            self.send_header("X-RateLimit-Remaining", "0")
            self.send_header("Content-Length", str(len(body)))
            self._cors()
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return False
        self._rate_remaining = rem
        return True

    def _json(self, payload: Any, status: int = 200, *, set_cookie: str = "", cache_control: str = "no-store") -> None:
        raw_body = json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8")
        if (
            getattr(self, "_idempotency_key", "")
            and not getattr(self, "_idempotent_replay", False)
            and prod_runtime.FLAGS.is_enabled("idempotency_keys")
            and 200 <= status < 500
        ):
            prod_runtime.IDEMPOTENCY.save(self._idempotency_key, getattr(self, "_req_path", "/"), status, payload)

        body = raw_body
        encoding = ""
        if prod_runtime.FLAGS.is_enabled("brotli_gzip_compression"):
            body, encoding = prod_runtime.compress_response(raw_body, self.headers.get("Accept-Encoding", ""))

        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache_control)
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        if encoding:
            self.send_header("Content-Encoding", encoding)
        if hasattr(self, "_traceparent") and prod_runtime.FLAGS.is_enabled("opentelemetry_tracing"):
            self.send_header("traceparent", self._traceparent)
        if getattr(self, "_idempotent_replay", False):
            self.send_header("X-Idempotent-Replay", "true")
        if hasattr(self, "_rate_remaining"):
            self.send_header("X-RateLimit-Remaining", str(self._rate_remaining))
        if set_cookie:
            self.send_header("Set-Cookie", set_cookie)
        self._cors()
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass
        if hasattr(self, "_req_start") and prod_runtime.FLAGS.is_enabled("opentelemetry_tracing"):
            dur_ms = (time.monotonic() - self._req_start) * 1000.0
            prod_runtime.TELEMETRY.record_request(
                getattr(self, "_req_method", "GET"),
                getattr(self, "_req_path", "/"),
                status,
                dur_ms,
                getattr(self, "_trace_id", ""),
                getattr(self, "_span_id", ""),
            )

    def _bytes(self, body: bytes, content_type: str, status: int = 200, cache_control: str = "no-store") -> None:
        import hashlib as _hl

        etag = f'"{_hl.sha256(body).hexdigest()[:16]}"'
        inm = (self.headers.get("If-None-Match") or "").strip()
        if inm and inm == etag and status == 200:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_control)
            self._cors()
            self.end_headers()
            return

        out = body
        encoding = ""
        if prod_runtime.FLAGS.is_enabled("brotli_gzip_compression") and (
            content_type.startswith(("text/", "application/javascript", "application/json", "image/svg"))
        ):
            out, encoding = prod_runtime.compress_response(body, self.headers.get("Accept-Encoding", ""))

        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(out)))
        self.send_header("Cache-Control", cache_control)
        self.send_header("ETag", etag)
        self.send_header("Vary", "Accept-Encoding")
        if encoding:
            self.send_header("Content-Encoding", encoding)
        self._cors()
        self.end_headers()
        try:
            self.wfile.write(out)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _body(self) -> dict[str, Any]:
        raw = self._raw_body()
        if not raw:
            return {}
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception:
            return {}
        return parsed if isinstance(parsed, dict) else {}

    def _require_api_auth(self, path: str) -> bool:
        """Require Bearer or X-API-Key token on API routes when DHIYAMI_API_KEY is configured."""
        if not path.startswith(("/v1/", "/api/")) or path in ("/v1/health", "/api/health"):
            return True
        keys = _load_keys()
        expected = (os.environ.get("DHIYAMI_API_KEY") or keys.get("DHIYAMI_API_KEY") or "").strip()
        if not expected:
            return True
        auth_hdr = self.headers.get("Authorization", "").strip()
        token = auth_hdr[7:].strip() if auth_hdr.lower().startswith("bearer ") else ""
        if not token:
            token = self.headers.get("X-API-Key", "").strip()
        if token and hmac.compare_digest(token, expected):
            return True
        self._json({"detail": "Unauthorized: invalid or missing API key"}, 401)
        return False

    def _gate_or_403(self, channel: str) -> bool:
        allowed, reason = biometric_auth_helper.check_gate(channel)
        if allowed:
            return True
        self._json({"ok": False, "blocked": True, "detail": reason, "auth": biometric_auth_helper.get_status()}, 403)
        return False

    def do_OPTIONS(self) -> None:  # noqa: N802
        if not _is_allowed_host(self.headers.get("Host", "")):
            return self._json({"detail": "Host not allowed"}, 403)
        origin = (self.headers.get("Origin") or "").strip()
        if origin and not _is_allowed_origin(origin):
            return self._json({"detail": "Origin not allowed"}, 403)
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if not self._host_allowed():
            return
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        self._init_request_ctx("GET", path)
        if not self._require_api_auth(path):
            return
        if not self._rate_limit_or_429(path):
            return

        if path in ("/health", "/v1/health", "/api/health", "/v1/health/live"):
            return self._json({"status": "ok", "mode": "ops-lite", "uptime_s": int(time.time() - STARTED)})
        if path == "/v1/health/ready":
            with prod_runtime.DB_POOL.connection() as con:
                con.execute("SELECT 1").fetchone()
            return self._json({"status": "ready", "db_pool": prod_runtime.DB_POOL.stats(), "cache": prod_runtime.CACHE.stats()})
        if path == "/v1/info":
            keys = _load_keys()
            default_m = (
                keys.get("DHIYAMI_DEFAULT_MODEL")
                or ( _csv_models(keys, "EKOAHAM_MODELS", EKOAHAM_CHAT_MODELS)[0] if keys.get("EKOAHAM_API_KEY") and keys.get("EKOAHAM_BASE_URL") else "" )
                or keys.get("ANTHROPIC_MODEL")
                or (_csv_models(keys, "GROQ_MODELS", GROQ_CHAT_MODELS)[0] if keys.get("GROQ_API_KEY") else "")
                or (_csv_models(keys, "OLLAMA_MODELS", OLLAMA_CHAT_MODELS)[0] if keys.get("OLLAMA_API_KEY") else "")
                or (_csv_models(keys, "GEMINI_MODELS", GEMINI_CHAT_MODELS)[0] if keys.get("GEMINI_API_KEY") else "")
                or (_csv_models(keys, "OPENAI_MODELS", OPENAI_CHAT_MODELS)[0] if keys.get("OPENAI_API_KEY") else "")
                or (_csv_models(keys, "OPENROUTER_MODELS", OPENROUTER_CHAT_MODELS)[0] if keys.get("OPENROUTER_API_KEY") else "")
                or _csv_models(keys, "NVIDIA_MODELS", NVIDIA_CHAT_MODELS)[0]
            )
            return self._json({
                "model": default_m,
                "engine": "multi-provider (ekoaham/groq/ollama/nvidia/gemini/openai/openrouter/anthropic)",
                "agent": "Dhiyami",
                "version": "2.0.0-unified",
                "uptime_s": int(time.time() - STARTED),
            })
        if path in ("/v1/savings", "/api/savings"):
            with _STATE_LOCK:
                per_prov = list((USAGE_STATS.get("per_provider") or {}).values())
                return self._json({
                    "total_calls": max(len(ACTIONS), int(USAGE_STATS.get("total_calls", 0))),
                    "total_tokens": int(USAGE_STATS.get("total_tokens", 0)),
                    "total_prompt_tokens": int(USAGE_STATS.get("total_prompt_tokens", 0)),
                    "total_completion_tokens": int(USAGE_STATS.get("total_completion_tokens", 0)),
                    "local_cost": 0,
                    "per_provider": per_prov,
                    "token_counting_version": 2,
                })
        if path == "/v1/models":
            keys = _load_keys()
            models: list[dict[str, Any]] = []
            provider_models = [
                ("EKOAHAM_API_KEY", _csv_models(keys, "EKOAHAM_MODELS", EKOAHAM_CHAT_MODELS), "ekoaham"),
                ("GROQ_API_KEY", _csv_models(keys, "GROQ_MODELS", GROQ_CHAT_MODELS), "groq"),
                ("OLLAMA_API_KEY", _csv_models(keys, "OLLAMA_MODELS", OLLAMA_CHAT_MODELS), "ollama"),
                ("GEMINI_API_KEY", _csv_models(keys, "GEMINI_MODELS", GEMINI_CHAT_MODELS), "gemini"),
                ("OPENAI_API_KEY", _csv_models(keys, "OPENAI_MODELS", OPENAI_CHAT_MODELS), "openai"),
                ("OPENROUTER_API_KEY", _csv_models(keys, "OPENROUTER_MODELS", OPENROUTER_CHAT_MODELS), "openrouter"),
                ("NVIDIA_API_KEY", _csv_models(keys, "NVIDIA_MODELS", NVIDIA_CHAT_MODELS), "nvidia"),
            ]
            for env_k, m_list, owner in provider_models:
                if owner == "ekoaham" and not keys.get("EKOAHAM_BASE_URL"):
                    continue
                if keys.get(env_k):
                    for m_id in m_list:
                        if not any(x["id"] == m_id for x in models):
                            models.append({"id": m_id, "object": "model", "owned_by": owner})
            if keys.get("ANTHROPIC_AUTH_TOKEN"):
                for m_id in (
                    keys.get("ANTHROPIC_MODEL", "claude-sonnet-5-5"),
                    keys.get("ANTHROPIC_DEFAULT_OPUS_MODEL", "claude-opus-5-5"),
                    keys.get("ANTHROPIC_DEFAULT_HAIKU_MODEL", "claude-haiku-5-5"),
                ):
                    if m_id and not any(x["id"] == m_id for x in models):
                        models.append({"id": m_id, "object": "model", "owned_by": "anthropic"})
            for pm in PULLED_MODELS:
                if pm.get("id") and not any(x["id"] == pm["id"] for x in models):
                    models.append(pm)
            if not models:
                models.append({"id": "ops-lite-local", "object": "model", "owned_by": "local"})
            return self._json({"object": "list", "data": models})
        if path == "/v1/ops/overview":
            custom = custom_tools.list_tools(include_disabled=True)
            mem = _load_json(MEMORY_PATH, [])
            rems = _load_json(REMINDERS_PATH, [])
            keys = _load_keys()
            active_providers = [
                p for p, ok in (
                    ("ekoaham", bool(keys.get("EKOAHAM_API_KEY") and keys.get("EKOAHAM_BASE_URL"))),
                    ("groq", bool(keys.get("GROQ_API_KEY"))),
                    ("ollama", bool(keys.get("OLLAMA_API_KEY"))),
                    ("nvidia", bool(keys.get("NVIDIA_API_KEY"))),
                    ("gemini", bool(keys.get("GEMINI_API_KEY"))),
                    ("openai", bool(keys.get("OPENAI_API_KEY"))),
                    ("openrouter", bool(keys.get("OPENROUTER_API_KEY"))),
                    ("anthropic", bool(keys.get("ANTHROPIC_AUTH_TOKEN"))),
                ) if ok
            ]
            return self._json({
                "status": "online",
                "platform": platform.system(),
                "python": platform.python_version(),
                "uptime_s": int(time.time() - STARTED),
                "brain": LAST_BRAIN if LAST_BRAIN.get("model") else {"model": " + ".join(active_providers) or "ops-lite", "ms": 0},
                "prefs": _load_prefs(),
                "modes": MODES,
                "voice_profiles": VOICE_PROFILES,
                "counts": {
                    "builtin_tools": len(research_vault.TOOLS),
                    "specialist_tools": len(specialist_tools.TOOLS) + len(cyber_defense_tools.TOOLS),
                    "custom_tools": len(custom),
                    "custom_tools_enabled": sum(1 for c in custom if c.get("enabled", True)),
                    "reminders_pending": sum(1 for r in rems if not r.get("done")),
                    "memory_facts": len(mem),
                    "recent_actions": len(ACTIONS),
                },
                "recent_actions": ACTIONS[:12],
                "bugbounty": None,
            })
        if path == "/v1/ops/mode":
            return self._json({
                "prefs": _load_prefs(),
                "modes": MODES,
                "voice_profiles": VOICE_PROFILES,
                "clones": voice_clone_helper.list_clones(),
            })
        if path == "/v1/dhiyami/voices/catalog":
            keys = _load_keys()
            q = (qs.get("q") or [""])[0]
            g = (qs.get("gender") or [""])[0]
            prov = (qs.get("provider") or ["all"])[0]
            voices = voice_clone_helper.get_catalog(keys, _find_edge_python(), query=q, gender=g, provider=prov)
            return self._json({
                "count": len(voices),
                "voices": voices,
                "clones": voice_clone_helper.list_clones(),
                "prefs": _load_prefs(),
                "keysConfigured": {
                    "elevenlabs": bool(keys.get("ELEVENLABS_API_KEY")),
                    "cartesia": bool(keys.get("CARTESIA_API_KEY")),
                    "openai": bool(keys.get("OPENAI_API_KEY")),
                    "edge": bool(_find_edge_python()),
                },
            })
        if path == "/v1/dhiyami/voices/clones":
            return self._json({"clones": voice_clone_helper.list_clones()})
        if path.startswith("/v1/dhiyami/voices/clones/") and path.endswith("/demo"):
            cid = urllib.parse.unquote(path.split("/")[5] if len(path.split("/")) > 5 else "")
            if not re.fullmatch(r"vc_[0-9a-f]{4,16}", cid):
                return self._json({"detail": "Invalid clone ID"}, 400)
            demo_path = voice_clone_helper.DEMOS_DIR / f"{cid}.wav"
            if not demo_path.is_file():
                return self._json({"detail": "Demo audio not found"}, 404)
            return self._bytes(demo_path.read_bytes(), "audio/wav")
        if path == "/v1/ops/system-tools":
            return self._json({
                "count": len(system_operator_helper.SYSTEM_TOOLS),
                "host": system_operator_helper.get_host_environment_summary(),
                "tools": [t["function"] for t in system_operator_helper.SYSTEM_TOOLS],
            })
        if path == "/v1/ops/tools":
            cat_q = (qs.get("category") or [""])[0].strip().lower()
            search_q = (qs.get("q") or [""])[0].strip().lower()
            lim_raw = (qs.get("limit") or [""])[0].strip()
            off_raw = (qs.get("offset") or ["0"])[0].strip()
            cat = prod_runtime.CACHE.get_json("tools_catalog") if prod_runtime.FLAGS.is_enabled("redis_cache") else None
            if cat is None:
                cat = _build_catalog()
                if prod_runtime.FLAGS.is_enabled("redis_cache"):
                    prod_runtime.CACHE.set_json("tools_catalog", cat, ttl_s=30.0)
            filtered = [
                t for t in cat
                if (not cat_q or cat_q == "all" or str(t.get("category", "")).lower() == cat_q)
                and (not search_q or search_q in f"{t.get('name','')} {t.get('description','')} {t.get('group','')}".lower())
            ]
            paged, page_meta = prod_runtime.paginate_list(filtered, limit=int(lim_raw) if lim_raw else None, offset=int(off_raw or 0))
            return self._json({"count": len(paged), "total": len(filtered), "pagination": page_meta, "tools": paged})
        if path == "/v1/ops/custom-tools":
            t = custom_tools.list_tools(include_disabled=True)
            return self._json({"count": len(t), "tools": t})
        if path == "/v1/ops/custom-tools/templates":
            inst = {t["name"] for t in custom_tools.list_tools(include_disabled=True)}
            tmpls = [{**t, "installed": t["name"] in inst} for t in custom_tools.list_templates()]
            return self._json({"count": len(tmpls), "templates": tmpls})
        if path == "/v1/ops/vault":
            items = research_vault.list_items(
                query=(qs.get("q") or [""])[0],
                kind=(qs.get("kind") or [""])[0],
                tag=(qs.get("tag") or [""])[0],
            )
            lim_raw = (qs.get("limit") or [""])[0].strip()
            off_raw = (qs.get("offset") or ["0"])[0].strip()
            paged, page_meta = prod_runtime.paginate_list(items, limit=int(lim_raw) if lim_raw else None, offset=int(off_raw or 0))
            return self._json({"count": len(paged), "total": len(items), "pagination": page_meta, "stats": research_vault.stats(), "items": paged})
        if path == "/v1/ops/telemetry":
            return self._json({
                "ok": True,
                "latency": prod_runtime.TELEMETRY.latency_summary(),
                "cache": prod_runtime.CACHE.stats(),
                "db_pool": prod_runtime.DB_POOL.stats(),
                "circuits": prod_runtime.CIRCUITS.snapshot(),
                "feature_flags": prod_runtime.FLAGS.all(),
                "backups": prod_runtime.list_backups(prod_runtime.DB_POOL),
                "jobs": prod_runtime.JOBS.list_jobs(limit=15),
            })
        if path == "/v1/ops/feature-flags":
            return self._json({"ok": True, "flags": prod_runtime.FLAGS.all()})
        if path == "/v1/ops/backups":
            return self._json({"ok": True, "backups": prod_runtime.list_backups(prod_runtime.DB_POOL)})
        if path == "/v1/ops/jobs":
            return self._json({"ok": True, "jobs": prod_runtime.JOBS.list_jobs(limit=int((qs.get("limit") or ["30"])[0] or 30))})
        if path == "/v1/ops/rls/items":
            actor = (self.headers.get("X-Dhiyami-User") or "guest").strip()
            role = (self.headers.get("X-Dhiyami-Role") or "viewer").strip().lower()
            lim = int((qs.get("limit") or ["20"])[0] or 20)
            off = int((qs.get("offset") or ["0"])[0] or 0)
            return self._json({"ok": True, **prod_runtime.DB_POOL.rls_list(actor, role, limit=lim, offset=off)})
        if path == "/v1/ops/automations":
            jobs = ops_automations.list_jobs()
            return self._json({"count": len(jobs), "jobs": jobs, "presets": ops_automations.list_presets()})
        if path == "/v1/ops/agents":
            return self._json(multi_agent.list_state())
        if path == "/v1/ops/agents/groups":
            grps = multi_agent.list_groups()
            return self._json({"count": len(grps), "groups": grps})
        if path == "/v1/ops/agents/reports":
            reps = multi_agent.list_reports()
            return self._json({"count": len(reps), "reports": reps})
        if path.startswith("/v1/ops/agents/report/"):
            mid = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            try:
                return self._json(multi_agent.build_mission_report(mid))
            except KeyError as exc:
                return self._json({"detail": str(exc)}, 404)
        if path == "/v1/ops/reminders":
            rems = _load_json(REMINDERS_PATH, [])
            return self._json({"count": len(rems), "reminders": rems})
        if path == "/v1/ops/memory":
            mem = _load_json(MEMORY_PATH, [])
            return self._json({"count": len(mem), "facts": mem})
        if path in ("/v1/ops/actions", "/v1/dhiyami/actions"):
            lim = int((qs.get("limit") or ["40"])[0] or 40)
            return self._json({"actions": ACTIONS[:lim]})

        # --- 3D System Graph, Real Icons & AI Software Profiler ---
        if path == "/v1/ops/system-graph":
            return self._json(
                _ttl_cached(
                    "system_graph",
                    2.5,
                    lambda: system_graph_helper.build_system_graph(
                        ACTIONS[:24],
                        ops_automations.list_jobs(),
                        multi_agent.list_state(),
                    ),
                )
            )
        if path == "/v1/ops/app-icon":
            name = (qs.get("name") or ["app"])[0]
            raw_icon, mime_type, _src = system_graph_helper.resolve_app_icon(name)
            return self._bytes(raw_icon, mime_type, status=200, cache_control="public, max-age=3600")
        if path == "/v1/ops/software-profile":
            name = (qs.get("name") or ["Application"])[0]
            return self._json(system_graph_helper.lookup_software_profile(name, llm_caller=_call_llm_for_agent))

        # --- PC Filesystem, Windows, Displays & Health ---
        if path == "/v1/ops/pc-scan":
            target = (qs.get("path") or ["/run/media/technog/Practices"])[0]
            hidden = (qs.get("hidden") or ["false"])[0].lower() == "true"
            try:
                return self._json(pc_manager_helper.scan_directory(target, show_hidden=hidden))
            except (PermissionError, FileNotFoundError) as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/pc-file":
            if not self._gate_or_403("voice"):
                return
            target = (qs.get("path") or [""])[0]
            try:
                return self._json(pc_manager_helper.read_file_preview(target))
            except (PermissionError, FileNotFoundError, IsADirectoryError) as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/pc-system":
            return self._json(pc_manager_helper.get_pc_system_health())
        if path == "/v1/ops/pc-windows":
            return self._json(pc_manager_helper.scan_windows_and_displays())
        if path == "/v1/ops/pc-windows/latest":
            return self._json(pc_manager_helper.get_latest_window_scan())

        # --- Hand Gesture Control ---
        if path == "/v1/ops/hand-gesture/status":
            return self._json(hand_gesture_helper.get_system_status())

        # --- AURA Unified Architecture, Digitalisation, Memory, KB & ROE ---
        if path == "/v1/aura/architecture":
            return self._json(
                _ttl_cached(
                    f"aura_arch:{len(ACTIONS)}",
                    2.5,
                    lambda: aura_bridge_helper.get_unified_architecture_snapshot(actions_count=len(ACTIONS)),
                )
            )
        if path == "/v1/dhiyami/accessibility":
            return self._json({"adhd": bool(_load_prefs().get("accessibility_adhd", False))})
        if path == "/v1/aura/digitalisation/scan":
            return self._json({"docs": aura_bridge_helper.list_digitalisation_docs()})
        if path == "/v1/aura/memories":
            return self._json({"memories": aura_bridge_helper.list_memories()})
        if path == "/v1/aura/kb":
            return self._json({"documents": aura_bridge_helper.list_kb_documents()})
        if path == "/v1/aura/security/roe":
            return self._json({"scopes": aura_bridge_helper.list_roe_scopes()})
        if path == "/v1/aura/security/audits":
            return self._json({"audits": aura_bridge_helper.list_security_audits()})

        # --- Biometrics & dhiyami HUD Status ---
        if path == "/v1/dhiyami/auth/status":
            return self._json(biometric_auth_helper.get_status())
        if path == "/v1/dhiyami/voice":
            st = biometric_auth_helper.get_status()
            return self._json({
                "enrolled": st.get("voiceEnrolled", False),
                "enrolledAt": st.get("voiceEnrolledAt"),
                "lines": st.get("lines") or biometric_auth_helper.VOICE_LINES,
                "profile": _load_prefs().get("voice_profile", "Urvashi"),
                "authMode": st.get("authMode", "off"),
                "authorized": st.get("authorized", True),
            })
        if path == "/v1/dhiyami/stats":
            health = pc_manager_helper.get_pc_system_health()
            mem_info = health.get("memory") or {}
            load1 = float((health.get("loadAvg") or {}).get("m1") or 0.0)
            cores = max(1, int(health.get("cpuCores") or 1))
            return self._json({
                "cpu": min(100, int((load1 / cores) * 100)),
                "ram_used": mem_info.get("usedGb", 0),
                "ram_total": mem_info.get("totalGb", 16),
                "gpu": None,
                "brain": LAST_BRAIN if LAST_BRAIN.get("model") else {"model": "multi-provider", "ms": 0},
                "uptime_s": int(time.time() - STARTED),
                "health": {"score": 98, "issues": []},
            })
        if path == "/v1/dhiyami/history":
            return self._json({"entries": []})
        if path == "/v1/dhiyami/presence":
            fresh = time.time() - _SENTINEL_PRESENCE["at"] < 120
            return self._json({
                "state": _SENTINEL_PRESENCE["state"] if fresh else "idle",
                "look": _get_look(),
                "active": fresh and _SENTINEL_PRESENCE["state"] != "idle",
                "listening": fresh and _SENTINEL_PRESENCE["state"] in ("hearing", "follow", "listening"),
            })
        if path == "/v1/dhiyami/events":
            return self._json({"events": [], "look": _get_look()})
        if path == "/v1/dhiyami/bugbounty":
            ov = pentest_bounty_helper.get_overview()
            act = next((p for p in ov["programs"] if p.get("id") == ov.get("activeProgramId")), {})
            return self._json({
                "active": act.get("name", ""),
                "findings": ov["findings"],
                "counts": ov["counts"],
                "recent": ov["reconHistory"][:5],
            })
        if path == "/v1/pentest/overview":
            return self._json(pentest_bounty_helper.get_overview())
        if path == "/v1/pentest/toolchain":
            return self._json({"tools": pentest_bounty_helper.get_toolchain_status()})
        if path == "/v1/dhiyami/apps":
            return self._json({"apps": [], "day": "today"})
        if path == "/v1/dhiyami/owner":
            st = biometric_auth_helper.get_status()
            return self._json({"locked": not st.get("authorized", True), **st})
        if path == "/v1/dhiyami/phone":
            return self._json({"paired": False, "url": ""})

        # --- Speech Health ---
        if path == "/v1/speech/health":
            keys = _load_keys()
            has_groq = bool(keys.get("GROQ_API_KEY"))
            return self._json({
                "available": has_groq,
                "backend": "groq-whisper-v3-turbo" if has_groq else "browser",
                "detail": "Groq Whisper-v3-Turbo STT ready." if has_groq else "No GROQ_API_KEY configured.",
            })
        if path == "/v1/speech/tts/health":
            has_neural = bool(_find_edge_python())
            has_espeak = bool(shutil.which("espeak-ng"))
            return self._json({
                "available": has_neural or has_espeak,
                "backend": "edge-tts" if has_neural else ("espeak-ng" if has_espeak else "browser"),
                "detail": (
                    "Natural human neural speech ready (Lady, Girl, and Man voices)."
                    if has_neural
                    else ("Offline espeak-ng fallback ready." if has_espeak else "Using browser speechSynthesis.")
                ),
            })

        if path == "/v1/recommended-model":
            keys = _load_keys()
            rec = (
                keys.get("DHIYAMI_DEFAULT_MODEL")
                or (_csv_models(keys, "EKOAHAM_MODELS", EKOAHAM_CHAT_MODELS)[0] if keys.get("EKOAHAM_API_KEY") and keys.get("EKOAHAM_BASE_URL") else "")
                or keys.get("ANTHROPIC_MODEL")
                or (_csv_models(keys, "GROQ_MODELS", GROQ_CHAT_MODELS)[0] if keys.get("GROQ_API_KEY") else "")
                or (_csv_models(keys, "OLLAMA_MODELS", OLLAMA_CHAT_MODELS)[0] if keys.get("OLLAMA_API_KEY") else "")
                or (_csv_models(keys, "GEMINI_MODELS", GEMINI_CHAT_MODELS)[0] if keys.get("GEMINI_API_KEY") else "")
                or (_csv_models(keys, "OPENAI_MODELS", OPENAI_CHAT_MODELS)[0] if keys.get("OPENAI_API_KEY") else "")
                or (_csv_models(keys, "OPENROUTER_MODELS", OPENROUTER_CHAT_MODELS)[0] if keys.get("OPENROUTER_API_KEY") else "")
                or _csv_models(keys, "NVIDIA_MODELS", NVIDIA_CHAT_MODELS)[0]
            )
            return self._json({"model": rec, "reason": "Best configured cloud provider"})
        if path == "/v1/approvals/pending":
            pending = [a for a in APPROVALS if a.get("status", "pending") == "pending"]
            return self._json({"actions": pending, "approvals": pending, "pending": pending})
        if path.startswith("/v1/tools/") and path.endswith("/credentials/status"):
            tool_name = urllib.parse.unquote(path.split("/")[3])
            keys = _load_keys()
            cred_keys = _TOOL_CREDENTIAL_KEYS.get(tool_name, [])
            return self._json({k: bool(keys.get(k) or os.environ.get(k)) for k in cred_keys})
        if path == "/v1/channels/sendblue/health":
            keys = _load_keys()
            has_key = bool(keys.get("SENDBLUE_API_KEY") or os.environ.get("SENDBLUE_API_KEY"))
            has_secret = bool(keys.get("SENDBLUE_API_SECRET") or os.environ.get("SENDBLUE_API_SECRET"))
            wired = bool(has_key and has_secret and (SENDBLUE_STATE.get("webhook_url") or SENDBLUE_STATE.get("verified")))
            return self._json({
                "channel_connected": has_key,
                "bridge_wired": wired or (has_key and has_secret),
                "ready": has_key,
                "webhook_url": SENDBLUE_STATE.get("webhook_url", ""),
            })
        if path == "/v1/telemetry/stats":
            with _STATE_LOCK:
                lats = list(USAGE_STATS.get("latencies_ms") or [])
                avg_ms = int(sum(lats) / len(lats)) if lats else LAST_BRAIN.get("ms", 0)
                return self._json({
                    "total_calls": max(len(ACTIONS), int(USAGE_STATS.get("total_calls", 0))),
                    "total_tokens": int(USAGE_STATS.get("total_tokens", 0)),
                    "total_prompt_tokens": int(USAGE_STATS.get("total_prompt_tokens", 0)),
                    "total_completion_tokens": int(USAGE_STATS.get("total_completion_tokens", 0)),
                    "avg_latency_ms": avg_ms,
                    "uptime_s": int(time.time() - STARTED),
                    "models": USAGE_STATS.get("per_provider", {}),
                })
        if path == "/v1/telemetry/energy":
            return self._json({"gpu_watts": 0, "cpu_watts": 0, "total_watts": 0, "energy_wh": 0, "samples": []})
        if path == "/v1/traces":
            traces = [
                {
                    "id": f"tr-{i}",
                    "trace_id": f"tr-{i}",
                    "timestamp": a.get("ts", time.time()),
                    "model": LAST_BRAIN.get("model") or "multi-provider",
                    "tool": a.get("tool", "ops"),
                    "prompt": a.get("channel", "ops"),
                    "response": a.get("result", ""),
                    "status": "ok",
                    "latency_ms": LAST_BRAIN.get("ms", 0),
                }
                for i, a in enumerate(ACTIONS[:40])
            ]
            return self._json({"traces": traces, "count": len(traces)})
        if path == "/v1/managed-agents":
            st = multi_agent.list_state()
            agents = [
                {
                    "id": a["id"],
                    "name": a["name"],
                    "agent_type": a["id"],
                    "description": a["role"],
                    "status": MANAGED_AGENT_STATES.get(
                        a["id"],
                        "running" if any(t["agent_id"] == a["id"] and t["status"] in ("queued", "running") for t in st["tasks"]) else "idle",
                    ),
                    "tools": a["tools"],
                    "model": a.get("preferred_model", ""),
                }
                for a in st["agents"]
            ]
            return self._json({"agents": agents, "count": len(agents)})
        if path.startswith("/v1/managed-agents/"):
            parts = path.strip("/").split("/")
            aid = urllib.parse.unquote(parts[2]) if len(parts) >= 3 else ""
            sub = parts[3] if len(parts) >= 4 else ""
            st = multi_agent.list_state()
            agent = next((a for a in st["agents"] if a["id"] == aid), None)
            if not agent:
                return self._json({"detail": f"Managed agent not found: {aid}"}, 404)
            agent_tasks = [t for t in st["tasks"] if t.get("agent_id") == aid]
            if not sub:
                return self._json({**agent, "status": MANAGED_AGENT_STATES.get(aid, "idle"), "tasks": agent_tasks})
            if sub == "state":
                return self._json({"agent_id": aid, "status": MANAGED_AGENT_STATES.get(aid, "idle"), "tasks": agent_tasks})
            if sub == "tasks":
                return self._json({"tasks": agent_tasks, "count": len(agent_tasks)})
            if sub == "messages":
                msgs = [t for t in agent_tasks if t.get("output") or t.get("goal")]
                return self._json({"messages": msgs})
            if sub == "traces":
                return self._json({"traces": ACTIONS[:30]})
            if sub == "learning":
                return self._json({"memories": _load_json(MEMORY_PATH, [])[:20]})
            if sub == "channels":
                bindings = AGENT_CHANNEL_BINDINGS.get(aid, [])
                return self._json({"bindings": bindings, "channels": ["web", "voice"]})
            return self._json({"detail": f"Not found: {path}"}, 404)
        if path == "/v1/templates":
            return self._json({"templates": custom_tools.list_templates()})
        if path == "/v1/agents/errors":
            errs = [t for t in multi_agent.list_state()["tasks"] if t["status"] == "failed"]
            return self._json({"errors": errs})
        if path == "/v1/agents/events":
            return self._json({"events": ACTIONS[:30]})
        if path == "/v1/connectors":
            return self._json({"connectors": list(CONNECTOR_STATE.values())})
        if path.startswith("/v1/connectors/"):
            cid = urllib.parse.unquote(path.strip("/").split("/")[2])
            conn = CONNECTOR_STATE.get(cid)
            if not conn:
                return self._json({"detail": f"Connector not found: {cid}"}, 404)
            return self._json(conn)
        if path == "/v1/tools":
            cat = _build_catalog()
            return self._json({"tools": cat, "count": len(cat)})
        if path == "/v1/startup/overview":
            return self._json(startup_studio_helper.get_overview(USAGE_STATS))
        if path == "/v1/memory/stats":
            mem = _load_json(MEMORY_PATH, [])
            return self._json({"entries": len(mem), "count": len(mem), "facts": len(mem), "backend": "local-json", "sources": []})
        if path == "/v1/memory/config":
            return self._json({"backend": "local-json", "enabled": True})
        if path == "/api/digest":
            return self._json({"items": research_vault.list_items(limit=10)})
        if path == "/api/tags":
            return self._json({"models": []})
        if path == "/sw.js":
            kill_sw = (
                b"self.addEventListener('install',()=>self.skipWaiting());"
                b"self.addEventListener('activate',e=>e.waitUntil("
                b"caches.keys().then(ks=>Promise.all(ks.map(k=>caches.delete(k))))"
                b".then(()=>self.registration.unregister())"
                b".then(()=>self.clients.matchAll()).then(cs=>cs.forEach(c=>c.navigate(c.url)))));"
            )
            return self._bytes(kill_sw, "application/javascript; charset=utf-8")
        if path == "/registerSW.js":
            return self._bytes(
                b"if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(rs=>rs.forEach(r=>r.unregister()));}",
                "application/javascript; charset=utf-8",
            )
        if path.startswith(("/v1/", "/api/")):
            return self._json({"detail": f"Not found: {path}"}, 404)

        static_dir = SRC / "dhiyami" / "server" / "static"
        if static_dir.is_dir():
            rel = path.lstrip("/")
            candidate = (static_dir / rel).resolve() if rel else static_dir / "index.html"
            if candidate.is_relative_to(static_dir.resolve()) and candidate.is_file():
                target = candidate
            else:
                target = static_dir / "index.html"
            if target.is_file():
                raw = target.read_bytes()
                ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
                    ctype = f"{ctype}; charset=utf-8"
                return self._bytes(raw, ctype)
        return self._json({"detail": f"Not found: {path}"}, 404)

    def do_POST(self) -> None:  # noqa: N802
        try:
            self._handle_post()
        except _PayloadTooLargeError as exc:
            self.close_connection = True
            self._json({"detail": str(exc)}, 413)

    def _handle_post(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        ctype = self.headers.get("Content-Type", "")
        self._init_request_ctx("POST", path)
        if not self._guard_state_change():
            return
        if not self._require_api_auth(path):
            return
        if not self._rate_limit_or_429(path):
            return
        if self._idempotency_key and prod_runtime.FLAGS.is_enabled("idempotency_keys"):
            cached_idemp = prod_runtime.IDEMPOTENCY.get(self._idempotency_key, path)
            if cached_idemp is not None:
                self._idempotent_replay = True
                return self._json(cached_idemp["body"], int(cached_idemp.get("status", 200)))

        # --- Binary / Multipart endpoints ---
        if path == "/v1/speech/transcribe":
            raw = self._raw_body()
            parts = _parse_multipart_parts(raw, ctype)
            file_part = next((p for p in parts if p[0] == "file"), parts[0] if parts else None)
            audio_bytes = file_part[3] if file_part else raw
            fname = file_part[1] if file_part else "audio.webm"
            mime = file_part[2] if file_part else "audio/webm"
            try:
                res = _transcribe_with_groq(audio_bytes, fname, mime)
                _log("whisper_stt", res["text"][:80], channel="voice")
                return self._json(res)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 502)

        if path == "/v1/dhiyami/voice":
            raw = self._raw_body()
            parts = _parse_multipart_parts(raw, ctype)
            clips = [p[3] for p in parts if len(p[3]) > 100]
            try:
                res = biometric_auth_helper.enroll_voice(clips)
                _log("voice_enroll", f"enrolled ({len(clips)} clips)", channel="auth")
                return self._json(res)
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
            except Exception as exc:
                return self._json({"detail": f"Voice enrollment failed: {exc}"}, 500)

        if path == "/v1/dhiyami/voice/check":
            raw = self._raw_body()
            rate = int((qs.get("rate") or ["16000"])[0] or 16000)
            try:
                if "application/json" in ctype:
                    payload = json.loads(raw.decode("utf-8"))
                    b64 = payload.get("pcmBase64") or payload.get("audioBase64") or ""
                    pcm = base64.b64decode(b64) if b64 else b""
                    res = biometric_auth_helper.verify_voice_pcm(pcm, rate, allow_short=bool(payload.get("allowShort", True)))
                elif len(raw) >= 4 and (raw[:4] in (b"RIFF", b"OggS", b"\x1aE\xdf\xa3") or "webm" in ctype or "ogg" in ctype):
                    res = biometric_auth_helper.verify_voice_blob(raw)
                else:
                    res = biometric_auth_helper.verify_voice_pcm(raw, rate)
                return self._json(res)
            except Exception as exc:
                return self._json({"owner": True, "score": None, "detail": str(exc)})

        if path == "/v1/dhiyami/voices/clone" and "multipart/form-data" in ctype:
            raw = self._raw_body()
            parts = _parse_multipart_parts(raw, ctype)
            fields: dict[str, str] = {}
            audio_bytes = b""
            audio_name = "demo.webm"
            for field_name, fname, _m, fbytes in parts:
                if field_name == "audio" and fbytes:
                    audio_bytes = fbytes
                    audio_name = fname or "demo.webm"
                elif field_name in ("name", "gender", "accent", "elevenlabsApiKey", "cartesiaApiKey"):
                    fields[field_name] = fbytes.decode("utf-8", errors="replace").strip()
            if not audio_bytes:
                return self._json({"detail": "No voice demo audio uploaded or recorded."}, 400)
            key_updates: dict[str, str] = {}
            if fields.get("elevenlabsApiKey"):
                key_updates["ELEVENLABS_API_KEY"] = fields["elevenlabsApiKey"]
            if fields.get("cartesiaApiKey"):
                key_updates["CARTESIA_API_KEY"] = fields["cartesiaApiKey"]
            if key_updates:
                _save_env_keys(updates=key_updates)
            try:
                rec = voice_clone_helper.clone_voice_from_demo(
                    audio_bytes,
                    audio_name,
                    fields.get("name") or "My Cloned Voice",
                    gender=fields.get("gender") or "auto",
                    accent=fields.get("accent") or "us",
                    keys=_load_keys(),
                )
                prefs = _load_prefs()
                prefs["voice_profile"] = f"clone:{rec['id']}"
                _save_json(PREFS_PATH, prefs)
                with _SYNTH_LOCK:
                    _SYNTH_CACHE.clear()
                _log("voice_clone", f"cloned {rec['name']} ({rec['backend']}, F0={rec['f0Hz']}Hz)", channel="ops")
                return self._json({"ok": True, "clone": rec, "prefs": prefs}, 201)
            except Exception as exc:
                return self._json({"detail": f"Voice clone failed: {exc}"}, 400)

        if path == "/v1/aura/digitalisation/scan" and "multipart/form-data" in ctype:
            raw = self._raw_body()
            fname, fbytes, mime, idx_kb = aura_bridge_helper.parse_digitalisation_multipart(raw, ctype)
            doc = aura_bridge_helper.scan_digitalisation_payload(fbytes, fname, mime, idx_kb)
            _log("aura_digi_scan", f"{fname} ({len(fbytes)}B)", channel="aura")
            return self._json({"ok": True, "doc": doc})

        if path == "/v1/connectors/upload/ingest/files" and "multipart/form-data" in ctype:
            raw = self._raw_body()
            parts = _parse_multipart_parts(raw, ctype)
            title_override = ""
            file_parts = []
            for field_name, fname, _mime, fbytes in parts:
                if field_name == "title":
                    title_override = fbytes.decode("utf-8", errors="replace").strip()
                elif fbytes:
                    file_parts.append((fname, fbytes))
            if not file_parts:
                return self._json({"detail": "No files supplied"}, 400)
            total_chunks = 0
            docs = []
            for fname, fbytes in file_parts:
                text = fbytes[:250_000].decode("utf-8", errors="replace")
                if not text.strip():
                    continue
                if startup_studio_helper.get_policy().get("redactIngestedDocs", True):
                    text = startup_studio_helper.redact_sensitive_text(text)["redactedText"]
                label = f"{title_override}: {fname}" if title_override else fname
                doc = aura_bridge_helper.ingest_kb_document(label, text)
                total_chunks += int(doc.get("chunksCount") or 1)
                docs.append(doc)
            _log("connector_upload_files", f"{len(docs)} file(s), {total_chunks} chunk(s)", channel="ops")
            return self._json({"ok": True, "chunks_added": total_chunks, "files_ingested": len(docs), "docs": docs})

        if path == "/v1/pentest/books/upload" and "multipart/form-data" in ctype:
            raw = self._raw_body()
            parts = _parse_multipart_parts(raw, ctype)
            file_parts = [(fn, fb) for field, fn, _m, fb in parts if fb and field != "category"]
            cat = next((fb.decode("utf-8", errors="replace").strip() for field, _fn, _m, fb in parts if field == "category"), "") or "Uploaded Security Book"
            if not file_parts:
                return self._json({"detail": "No book files uploaded"}, 400)
            ingested = []
            for fname, fbytes in file_parts:
                try:
                    rec = pentest_bounty_helper.ingest_security_book(fname, fbytes, category=cat, source_license="User Provided")
                    ingested.append(rec)
                except Exception as exc:
                    return self._json({"detail": f"Failed to ingest {fname}: {exc}"}, 400)
            _log("pentest_book_upload", f"{len(ingested)} book(s) indexed", channel="security")
            return self._json({"ok": True, "books": ingested})

        if not self._require_json_content_type():
            return
        data = self._body()

        # --- Biometric Face & Policy Endpoints ---
        if path == "/v1/dhiyami/auth/face":
            try:
                res = biometric_auth_helper.enroll_face(list(data.get("samples") or []), data.get("ownerName"))
                _log("face_enroll", f"owner={res.get('ownerName')}", channel="auth")
                return self._json(res)
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/dhiyami/auth/face/check":
            return self._json(
                biometric_auth_helper.verify_face(
                    data.get("descriptor"),
                    data.get("imageDataUrl"),
                    bool(data.get("present", True)),
                )
            )
        if path == "/v1/dhiyami/auth/policy":
            res = biometric_auth_helper.update_policy(data)
            _log("auth_policy", f"mode={res.get('authMode')}", channel="auth")
            return self._json(res)

        # --- Local Speech Synthesis & Custom Internet Voice ID ---
        if path == "/v1/dhiyami/voices/use-id":
            vid = str(data.get("voiceId") or "").strip()
            prov = str(data.get("provider") or "auto").strip().lower()
            label = str(data.get("label") or "").strip()
            key_updates = {}
            for field, env_k in (
                ("elevenlabsApiKey", "ELEVENLABS_API_KEY"),
                ("cartesiaApiKey", "CARTESIA_API_KEY"),
                ("openaiApiKey", "OPENAI_API_KEY"),
            ):
                val = str(data.get(field) or "").strip()
                if val:
                    key_updates[env_k] = val
            if key_updates:
                _save_env_keys(updates=key_updates)
            if not vid:
                return self._json({"detail": "voiceId is required"}, 400)
            if vid.startswith("clone:"):
                clone_rec = voice_clone_helper.get_clone(vid)
                if not clone_rec:
                    return self._json({"detail": "Cloned voice not found"}, 404)
                prefs = _load_prefs()
                prefs["voice_profile"] = vid
                _save_json(PREFS_PATH, prefs)
                with _SYNTH_LOCK:
                    _SYNTH_CACHE.clear()
                return self._json({"ok": True, "prefs": prefs, "clone": clone_rec})

            inferred = voice_clone_helper.infer_provider(vid, prov)
            keys = _load_keys()
            try:
                audio_test, mime_test = voice_clone_helper.synthesize_with_provider(
                    "Hi, my internet voice is ready.", vid, inferred, keys, _find_edge_python()
                )
            except Exception as exc:
                return self._json({"detail": str(exc), "provider": inferred, "voiceId": vid}, 400)

            prefs = _load_prefs()
            prefs["voice_profile"] = "custom"
            prefs["custom_voice_id"] = vid
            prefs["custom_voice_provider"] = inferred
            prefs["custom_voice_label"] = label or f"{inferred}: {vid}"
            _save_json(PREFS_PATH, prefs)
            with _SYNTH_LOCK:
                _SYNTH_CACHE.clear()
            _log("voice_internet_id", f"provider={inferred} id={vid}", channel="ops")
            return self._json({"ok": True, "prefs": prefs, "testBytes": len(audio_test), "mime": mime_test})

        if path in ("/v1/dhiyami/speak", "/v1/speech/synthesize"):
            text = str(data.get("text") or "").strip()
            prof = str(data.get("profile") or _load_prefs().get("voice_profile") or "aria")
            synth = _synthesize_speech_audio(text, prof)
            if synth is None:
                return self._json({"detail": "TTS unavailable on host"}, 503)
            audio_bytes, mime = synth
            return self._bytes(audio_bytes, mime)

        # --- Hand Gesture Config, Execute & Point Loupe ---
        if path == "/v1/ops/hand-gesture/config":
            cfg = hand_gesture_helper.save_config(data)
            _log("gesture_config", "updated", channel="gesture")
            return self._json({"ok": True, "config": cfg})
        if path == "/v1/ops/hand-gesture/execute":
            act = str(data.get("action") or "").strip()
            # Always allow pin_background_hand_window & fullscreen_self UI window choreography without locking user out
            if act not in ("pin_background_hand_window", "fullscreen_self", "pause_gestures", "none"):
                if not self._gate_or_403("gesture"):
                    return
            res = hand_gesture_helper.execute_action(act, dict(data.get("params") or {}))
            if act != "cursor_move":
                _log(f"gesture:{act}", str(res.get("detail") or res.get("ok")), channel="gesture")
            return self._json(res)
        if path == "/v1/ops/hand-gesture/loupe":
            if not self._gate_or_403("gesture"):
                return
            nx = float(data.get("x", 0.5))
            ny = float(data.get("y", 0.5))
            z = float(data.get("zoomLevel") or 2.4)
            return self._json(hand_gesture_helper.capture_point_loupe(nx, ny, z))

        # --- PC Manager & App Launcher ---
        if path == "/v1/ops/pc-manage":
            if not self._gate_or_403("voice"):
                return
            try:
                res = pc_manager_helper.manage_filesystem(
                    str(data.get("action") or ""),
                    str(data.get("path") or ""),
                    new_name=data.get("newName"),
                    content=data.get("content"),
                )
                _log(f"pc_fs:{data.get('action')}", str(data.get("path") or ""), channel="pc")
                return self._json(res)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/pc-process":
            if not self._gate_or_403("voice"):
                return
            try:
                res = pc_manager_helper.signal_user_process(int(data.get("pid") or 0), str(data.get("action") or ""))
                _log("pc_process", f"pid={res.get('pid')} {res.get('action')}", channel="pc")
                return self._json(res)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/pc-screenshot":
            if not self._gate_or_403("gesture"):
                return
            try:
                res = pc_manager_helper.capture_screen_snapshot(scan_ocr=bool(data.get("scanOcr", True)))
                _log("pc_screenshot", f"{res.get('sizeBytes', 0)} bytes", channel="pc")
                return self._json(res)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 500)
        if path == "/v1/ops/pc-windows/focus":
            if not self._gate_or_403("voice"):
                return
            cid = int(data.get("conId") or data.get("id") or 0)
            try:
                res = pc_manager_helper.focus_window(cid)
                return self._json(res)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/pc-windows/scan":
            if not self._gate_or_403("gesture"):
                return
            res = pc_manager_helper.run_live_window_scan(
                trigger=str(data.get("trigger") or "manual"),
                capture_image=bool(data.get("captureImage", True)),
            )
            _log("window_scan", f"{len(res.get('windows') or [])} windows", channel="pc")
            return self._json(res)
        if path == "/v1/ops/pc-apps/launch":
            if not self._gate_or_403("voice"):
                return
            try:
                res = pc_manager_helper.launch_application(str(data.get("query") or data.get("app") or ""), str(data.get("target") or ""))
                _log("app_launch", str(res.get("detail") or ""), channel="pc")
                return self._json(res)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 400)

        # --- AURA Bridge POSTs ---
        if path == "/v1/aura/digitalisation/scan":
            fname = str(data.get("filename") or "capture.md")
            mime = str(data.get("mimeType") or "text/markdown")
            idx_kb = bool(data.get("indexToKb", True))
            b64 = data.get("imageBase64") or data.get("dataUrl") or ""
            if b64:
                raw_b64 = b64.split(",", 1)[-1]
                payload_bytes = base64.b64decode(raw_b64)
            else:
                payload_bytes = str(data.get("text") or "").encode("utf-8")
            doc = aura_bridge_helper.scan_digitalisation_payload(payload_bytes, fname, mime, idx_kb)
            return self._json({"ok": True, "doc": doc})
        if path == "/v1/aura/memories":
            try:
                node = aura_bridge_helper.add_memory(
                    str(data.get("content") or ""),
                    category=str(data.get("category") or "fact"),
                    scope=str(data.get("scope") or "saved"),
                )
                return self._json({"ok": True, "memory": node})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/aura/kb":
            try:
                doc = aura_bridge_helper.ingest_kb_document(
                    str(data.get("filename") or "notes.md"),
                    str(data.get("content") or ""),
                )
                return self._json({"ok": True, "document": doc})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/aura/kb/search":
            return self._json(aura_bridge_helper.search_kb(str(data.get("query") or ""), top_k=int(data.get("topK") or 5)))
        if path == "/v1/aura/recall":
            return self._json(aura_bridge_helper.hybrid_recall_context(str(data.get("query") or ""), llm_runner=_call_llm_for_agent))
        if path == "/v1/aura/security/roe":
            try:
                sc = aura_bridge_helper.add_roe_scope(str(data.get("target") or ""), note=str(data.get("note") or ""))
                return self._json({"ok": True, "scope": sc})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/aura/security/audit":
            entry = aura_bridge_helper.run_security_audit(str(data.get("action") or "scope_check"), str(data.get("target") or ""))
            return self._json({"ok": True, "audit": entry})

        # --- Core Ops & Tools ---
        if path == "/v1/dhiyami/accessibility":
            prefs = _load_prefs()
            prefs["accessibility_adhd"] = bool(data.get("adhd", False))
            _save_json(PREFS_PATH, prefs)
            _log("accessibility_adhd", f"adhd={prefs['accessibility_adhd']}", channel="ops")
            return self._json({"ok": True, "adhd": prefs["accessibility_adhd"]})
        if path == "/v1/ops/mode":
            prefs = _load_prefs()
            for k in ("mode", "voice_profile", "sound_cues", "accessibility_adhd"):
                if k in data:
                    prefs[k] = data[k]
            _save_json(PREFS_PATH, prefs)
            _log("mode_switch", f"mode={prefs['mode']} voice={prefs['voice_profile']}")
            return self._json({"ok": True, "prefs": prefs})
        if path == "/v1/ops/feature-flags":
            role = (self.headers.get("X-Dhiyami-Role") or "admin").strip().lower()
            if not prod_runtime.check_rbac(role, "ops:write"):
                return self._json({"detail": "Forbidden: insufficient RBAC permissions"}, 403)
            flag = str(data.get("flag") or "").strip()
            if flag:
                flags = prod_runtime.FLAGS.set_flag(flag, bool(data.get("enabled", True)))
            else:
                flags = prod_runtime.FLAGS.all()
            return self._json({"ok": True, "flags": flags})
        if path == "/v1/ops/backups/create":
            role = (self.headers.get("X-Dhiyami-Role") or "admin").strip().lower()
            if not prod_runtime.check_rbac(role, "backup:create"):
                return self._json({"detail": "Forbidden: insufficient RBAC permissions"}, 403)
            res = prod_runtime.create_verified_backup(prod_runtime.DB_POOL)
            _log("backup_create", f"{res['backup_file']} ({res['compressed_bytes']} B)", channel="ops")
            return self._json(res)
        if path == "/v1/ops/jobs/enqueue":
            kind = str(data.get("kind") or "backup").strip()
            job = prod_runtime.JOBS.enqueue(kind, dict(data.get("payload") or {}))
            return self._json({"ok": True, "job": job})
        if path == "/v1/ops/rls/items":
            actor = (self.headers.get("X-Dhiyami-User") or "guest").strip()
            kind = str(data.get("kind") or "note").strip()
            item = prod_runtime.DB_POOL.rls_insert(f"rls_{int(time.time()*1000)}_{os.getpid()}", actor, kind, dict(data.get("payload") or {"title": str(data.get("title") or "Item")}))
            return self._json({"ok": True, "item": item})
        if path == "/v1/auth/password/hash":
            try:
                hashed = prod_runtime.hash_password(str(data.get("password") or ""))
                return self._json({"ok": True, "hash": hashed})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/auth/password/verify":
            ok = prod_runtime.verify_password(str(data.get("password") or ""), str(data.get("hash") or ""))
            cookie = prod_runtime.format_secure_cookie("dhiyami_session", f"sess_{secrets.token_hex(8)}") if ok else ""
            return self._json({"ok": True, "verified": ok}, set_cookie=cookie)
        if path == "/v1/auth/2fa/setup":
            sec = prod_runtime.generate_totp_secret()
            acc = str(data.get("account") or "owner@dhiyami.local")
            return self._json({"ok": True, "secret": sec, "otpauth_uri": prod_runtime.totp_uri(sec, acc)})
        if path == "/v1/auth/2fa/verify":
            ok = prod_runtime.verify_totp(str(data.get("secret") or ""), str(data.get("code") or ""))
            return self._json({"ok": True, "verified": ok})
        if path == "/v1/webhooks/verify-signature":
            raw_p = json.dumps(data.get("payload") or {}, separators=(",", ":")).encode("utf-8") if not isinstance(data.get("rawPayload"), str) else data["rawPayload"].encode("utf-8")
            sig = str(data.get("signature") or self.headers.get("X-Dhiyami-Signature-256") or "")
            sec = str(data.get("secret") or os.environ.get("DHIYAMI_WEBHOOK_SECRET") or "")
            return self._json({"ok": True, "valid": prod_runtime.verify_webhook_signature(raw_p, sig, sec)})
        if path == "/v1/ops/custom-tools":
            try:
                saved = custom_tools.save_tool(data)
                prod_runtime.CACHE.invalidate("tools_catalog")
                _log("custom_tool_save", saved["name"])
                return self._json({"ok": True, "tool": saved})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path.startswith("/v1/ops/custom-tools/install-template/"):
            name = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            try:
                saved = custom_tools.install_template(name)
                _log("template_install", saved["name"])
                return self._json({"ok": True, "tool": saved})
            except KeyError as exc:
                return self._json({"detail": str(exc)}, 404)
        if path.startswith("/v1/ops/custom-tools/") and path.endswith("/test"):
            name = urllib.parse.unquote(path.split("/")[4])
            try:
                res = custom_tools.test_tool(name, data.get("args") or {})
                _log("custom_tool_test", f"{name} ok={res.get('ok')}")
                return self._json(res)
            except KeyError as exc:
                return self._json({"detail": str(exc)}, 404)
        if path == "/v1/ops/system-tools/run":
            if not self._gate_or_403("voice"):
                return
            t_name = str(data.get("name") or "").strip()
            t_args = dict(data.get("args") or {})
            sess = str(data.get("session_id") or data.get("conversation_id") or "ops_ui")
            res = system_operator_helper.execute_tool(t_name, t_args, session_key=sess)
            _log(f"sys_tool:{t_name}", f"ok={res.get('ok')}", channel="os")
            return self._json(res)
        if path == "/v1/ops/specialist/run":
            name = str(data.get("name", ""))
            args = data.get("args") or {}
            if name in specialist_tools.NAMES:
                runner = specialist_tools.run_structured
            elif name in cyber_defense_tools.NAMES:
                runner = cyber_defense_tools.run_structured
            elif name in cyber_arsenal_pack.NAMES:
                runner = cyber_arsenal_pack.run_structured
            elif name in aiml_arsenal_pack.NAMES:
                runner = aiml_arsenal_pack.run_structured
            else:
                return self._json({"detail": f"Unknown specialist tool: {name}"}, 404)
            t0 = time.time()
            res = runner(name, args)
            ms = int((time.time() - t0) * 1000)
            _log(name, f"ok={res.get('ok')} {ms}ms")
            return self._json({"name": name, "elapsed_ms": ms, "result": res})
        if path == "/v1/ops/vault":
            try:
                item = research_vault.save_item(
                    title=str(data.get("title", "")),
                    kind=str(data.get("kind", "note")),
                    content=str(data.get("content", "")),
                    url=str(data.get("url", "")),
                    tags=data.get("tags"),
                )
                _log("vault_save", item["title"][:60])
                return self._json({"ok": True, "item": item})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/automations":
            try:
                job = ops_automations.create_job(
                    name=str(data.get("name", "")),
                    kind=str(data.get("kind", "")),
                    interval_minutes=int(data.get("interval_minutes") or 1440),
                    config=data.get("config") or {},
                    save_to_vault=bool(data.get("save_to_vault", True)),
                )
                _log("automation_create", job["name"])
                return self._json({"ok": True, "job": job})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path.startswith("/v1/ops/automations/preset/"):
            pid = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            try:
                job = ops_automations.install_preset(pid)
                _log("automation_preset", job["name"])
                return self._json({"ok": True, "job": job})
            except KeyError as exc:
                return self._json({"detail": str(exc)}, 404)
        if path.startswith("/v1/ops/automations/") and path.endswith("/run"):
            jid = urllib.parse.unquote(path.split("/")[4])
            try:
                out = ops_automations.run_job_now(jid)
                _log("automation_run", out.get("summary", ""))
                return self._json(out)
            except KeyError as exc:
                return self._json({"detail": str(exc)}, 404)
        if path == "/v1/ops/agents/swarm":
            try:
                out = multi_agent.dispatch_ai_swarm(
                    str(data.get("goal") or ""),
                    data.get("agent_ids"),
                    target=str(data.get("target") or ""),
                    include_synthesis=bool(data.get("include_synthesis", True)),
                    run_tools=bool(data.get("run_tools", True)),
                )
                _log("ai_swarm_launch", f"{len(out['task_ids'])} AI agent(s)")
                return self._json(out)
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/agents/group-run":
            try:
                out = multi_agent.dispatch_group_swarm(
                    str(data.get("goal") or ""),
                    groups=list(data.get("groups") or []),
                    category=str(data.get("category") or ""),
                    target=str(data.get("target") or ""),
                    include_synthesis=bool(data.get("include_synthesis", True)),
                    run_tools=bool(data.get("run_tools", True)),
                )
                _log("ai_group_swarm_launch", f"{len(out['task_ids'])} grouped agent(s)")
                return self._json(out)
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/agents/dispatch":
            try:
                out = multi_agent.dispatch_parallel(
                    list(data.get("tasks") or []),
                    mission_name=str(data.get("mission_name") or "Parallel Dispatch"),
                )
                _log("multi_agent_dispatch", f"{len(out['task_ids'])} parallel task(s)")
                return self._json(out)
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/dhiyami/history":
            return self._json({"ok": True})
        if path == "/v1/dhiyami/sentinel":
            raw_on = (qs.get("on") or [None])[0]
            if raw_on is None and "on" in data:
                on_flag = bool(data.get("on"))
            else:
                on_flag = str(raw_on or "true").strip().lower() not in ("0", "false", "no", "off")
            look_val = "humanoid" if on_flag else "orb"
            prefs = _load_prefs()
            prefs["look"] = look_val
            _save_json(PREFS_PATH, prefs)
            fresh = time.time() - _SENTINEL_PRESENCE["at"] < 120
            return self._json({
                "ok": True,
                "on": on_flag,
                "look": look_val,
                "state": _SENTINEL_PRESENCE["state"] if fresh else "idle",
            })
        if path == "/v1/dhiyami/presence":
            st_val = str(data.get("state") or "idle")[:20]
            _SENTINEL_PRESENCE["state"] = st_val
            _SENTINEL_PRESENCE["at"] = time.time()
            return self._json({"ok": True, "state": st_val, "look": _get_look()})
        if path in ("/v1/dhiyami/pilot", "/v1/dhiyami/vision"):
            return self._json({"ok": True, "on": False, "say": "Handled live via browser WebRTC & Ops-Lite gateway."})
        if path == "/v1/memory/store":
            mem = _load_json(MEMORY_PATH, [])
            mid = int(time.time() * 1000) % 1_000_000
            fact = str(data.get("content") or data.get("fact") or "")
            if fact:
                mem.insert(0, {"id": mid, "fact": fact, "ts": time.time(), "ts_iso": datetime.now().isoformat(timespec="minutes")})
                _save_json(MEMORY_PATH, mem)
            return self._json({"ok": True, "id": mid})
        if path == "/v1/memory/search":
            q = str(data.get("query") or "").lower()
            mem = _load_json(MEMORY_PATH, [])
            hits = [m for m in mem if not q or q in str(m.get("fact", "")).lower()]
            return self._json({"results": [{"content": m.get("fact", ""), "score": 1.0} for m in hits[:10]]})
        if path == "/v1/managed-agents":
            try:
                ag = multi_agent.create_custom_agent(
                    agent_id=str(data.get("id") or data.get("name", "agent")).lower().replace(" ", "_"),
                    name=str(data.get("name", "Agent")),
                    role=str(data.get("description") or data.get("role") or "Specialist"),
                    tools=list(data.get("tools") or []),
                )
                return self._json({"ok": True, "agent": ag})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path.startswith("/v1/ops/agents/mission/"):
            pid = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            try:
                out = multi_agent.run_mission_preset(pid)
                _log("multi_agent_mission", pid)
                return self._json(out)
            except KeyError as exc:
                return self._json({"detail": str(exc)}, 404)
        if path == "/v1/ops/agents/create":
            try:
                ag = multi_agent.create_custom_agent(
                    agent_id=str(data.get("id", "")),
                    name=str(data.get("name", "")),
                    role=str(data.get("role", "")),
                    tools=list(data.get("tools") or []),
                    accent=str(data.get("accent") or "#38bdf8"),
                    topology=str(data.get("topology") or "torus"),
                )
                _log("agent_create", ag["name"])
                return self._json({"ok": True, "agent": ag})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path == "/v1/ops/agents/clear":
            return self._json({"ok": True, "removed": multi_agent.clear_finished()})
        if path == "/v1/ops/reminders":
            rems = _load_json(REMINDERS_PATH, [])
            rid = int(time.time() * 1000) % 1_000_000
            mins = int(data.get("in_minutes") or 30)
            due = time.time() + mins * 60
            item = {"id": rid, "due": due, "due_iso": datetime.fromtimestamp(due).isoformat(timespec="minutes"), "text": str(data.get("text", "")), "done": False}
            rems.append(item)
            _save_json(REMINDERS_PATH, rems)
            return self._json({"ok": True, **item})
        if path == "/v1/ops/memory":
            mem = _load_json(MEMORY_PATH, [])
            mid = int(time.time() * 1000) % 1_000_000
            mem.insert(0, {"id": mid, "fact": str(data.get("fact", "")), "ts": time.time(), "ts_iso": datetime.now().isoformat(timespec="minutes")})
            _save_json(MEMORY_PATH, mem)
            return self._json({"ok": True, "fact": data.get("fact", "")})

        # --- Biometric-gated Chat & Voice Reply Endpoints ---
        if path == "/v1/chat/completions":
            if not self._gate_or_403("chat"):
                return
            msgs = list(data.get("messages") or [])
            session_key = str(data.get("conversation_id") or "chat")
            last_user = next((str(m.get("content") or "") for m in reversed(msgs) if m.get("role") == "user"), "")
            mode_id, _ = _detect_and_apply_behavior_request(last_user)
            os_reply = _try_execute_os_command(last_user, session_key=session_key)
            req_model = str(data.get("model") or "")
            want_stream = bool(data.get("stream", False))

            if want_stream:
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self._cors()
                self.end_headers()
                cid = f"chatcmpl-{int(time.time())}"
                last_label = req_model or "dhiyami"

                def _emit_sse(delta: str, mdl: str) -> None:
                    nonlocal last_label
                    last_label = mdl
                    evt = {
                        "id": cid,
                        "object": "chat.completion.chunk",
                        "model": mdl,
                        "choices": [{"index": 0, "delta": {"content": delta}, "finish_reason": None}],
                    }
                    self.wfile.write(f"data: {json.dumps(evt)}\n\n".encode("utf-8"))
                    self.wfile.flush()

                if os_reply is not None:
                    last_label = "dhiyami-os-executor"
                    _log("os_exec", f"{last_user[:40]} -> {os_reply[:60]}", channel="os")
                    _emit_sse(os_reply, last_label)
                else:
                    raw_clean = [
                        {"role": m.get("role", "user"), "content": str(m.get("content") or "")}
                        for m in msgs[-10:]
                        if m.get("role") in ("user", "assistant") and str(m.get("content") or "").strip()
                    ] or [{"role": "user", "content": last_user or "Hello"}]
                    if startup_studio_helper.get_policy().get("redactOutboundPrompts", True):
                        clean_msgs = [
                            {**m, "content": startup_studio_helper.redact_sensitive_text(m["content"])["redactedText"]}
                            for m in raw_clean
                        ]
                    else:
                        clean_msgs = raw_clean
                    sys_msg = _system_prompt(mode_id)
                    if last_user and len(last_user) >= 4:
                        try:
                            rec = aura_bridge_helper.hybrid_recall_context(last_user, llm_runner=None)
                            ctx_blk = str(rec.get("contextBlock") or "").strip()
                            if ctx_blk:
                                sys_msg += f"\n\n[Relevant Workspace Memory/KB Context]\n{ctx_blk[:900]}"
                        except Exception:
                            pass
                    _text, last_label, ms = _stream_or_tool_loop(
                        sys_msg,
                        clean_msgs,
                        requested_model=req_model,
                        max_tokens=900,
                        session_key=session_key,
                        emit_delta=_emit_sse,
                        timeout=35,
                    )
                    _log("chat_stream", f"{last_label} ({ms}ms)")

                done_evt = {
                    "id": cid,
                    "object": "chat.completion.chunk",
                    "model": last_label,
                    "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
                }
                self.wfile.write(f"data: {json.dumps(done_evt)}\n\n".encode("utf-8"))
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
                return

            if os_reply is not None:
                text, label, ms = os_reply, "dhiyami-os-executor", 4
                _log("os_exec", f"{last_user[:40]} -> {os_reply[:60]}", channel="os")
            else:
                out_msgs = (
                    [
                        {**m, "content": startup_studio_helper.redact_sensitive_text(str(m.get("content") or ""))["redactedText"]}
                        if m.get("role") in ("user", "assistant")
                        else m
                        for m in msgs
                    ]
                    if startup_studio_helper.get_policy().get("redactOutboundPrompts", True)
                    else msgs
                )
                text, label, ms = _call_llm_failover(out_msgs, mode_id, req_model, session_key=session_key)
                _log("chat_completion", f"{label} ({ms}ms)")
            return self._json({
                "id": f"chatcmpl-{int(time.time())}",
                "object": "chat.completion",
                "model": label,
                "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
            })

        if path == "/v1/dhiyami/reply/stream":
            allowed, reason = biometric_auth_helper.check_gate("voice")
            mode_id = str(data.get("mode") or _load_prefs().get("mode", "default"))
            session_key = str(data.get("conversation_id") or "voice")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self._cors()
            self.end_headers()
            if not allowed:
                self.wfile.write(b'\x1e{"type":"error"}\n')
                self.wfile.write(f"Biometric verification required: {reason}".encode("utf-8"))
                self.wfile.flush()
                return
            self.wfile.write(b'\x1e{"type":"effort","level":"normal","round":1}\n')
            self.wfile.flush()
            msgs = list(data.get("messages") or [])
            last_user = next((str(m.get("content") or "") for m in reversed(msgs) if m.get("role") == "user"), "")
            mode_id, _ = _detect_and_apply_behavior_request(last_user)
            os_reply = _try_execute_os_command(last_user, session_key=session_key)
            if os_reply is not None:
                _log("voice_os_exec", f"{last_user[:40]} -> {os_reply[:60]}", channel="voice")
                self.wfile.write(_apply_persona_tags(os_reply).encode("utf-8"))
                self.wfile.flush()
            else:
                clean_msgs = [
                    {"role": m.get("role", "user"), "content": str(m.get("content") or "")}
                    for m in msgs[-10:]
                    if m.get("role") in ("user", "assistant") and str(m.get("content") or "").strip()
                ] or [{"role": "user", "content": last_user or "Hello"}]
                sys_msg = _system_prompt(mode_id)
                if last_user and len(last_user) >= 18 and re.search(r"\b(file|doc|memory|note|book|project|workspace|kb|remember|earlier|pentest|security)\b", last_user, re.I):
                    try:
                        rec = aura_bridge_helper.hybrid_recall_context(last_user, llm_runner=None)
                        ctx_blk = str(rec.get("contextBlock") or "").strip()
                        if ctx_blk:
                            sys_msg += f"\n\n[Relevant Workspace Context]\n{ctx_blk[:700]}"
                    except Exception:
                        pass
                voice_max = 900 if mode_id in ("coder", "aiml", "cyber", "research") else 420

                def _write_voice_delta(delta: str, _mdl: str) -> None:
                    self.wfile.write(delta.encode("utf-8"))
                    self.wfile.flush()

                def _write_tool_evt(phase: str, tool_name: str) -> None:
                    frame = json.dumps({"type": "tool", "phase": phase, "name": tool_name})
                    self.wfile.write(f"\x1e{frame}\n".encode("utf-8"))
                    self.wfile.flush()

                text, label, ms = _stream_or_tool_loop(
                    sys_msg,
                    clean_msgs,
                    max_tokens=voice_max,
                    session_key=session_key,
                    emit_delta=_write_voice_delta,
                    on_tool_event=_write_tool_evt,
                    timeout=35,
                )
                _log("voice_reply", f"{label} ({ms}ms)")
                if label == "error":
                    self.wfile.write(b'\x1e{"type":"error"}\n')
                    self.wfile.write(text.encode("utf-8"))
                    self.wfile.flush()
            return

        if path.startswith("/v1/tools/") and path.endswith("/credentials"):
            tool_name = urllib.parse.unquote(path.strip("/").split("/")[2])
            allowed_keys = set(_TOOL_CREDENTIAL_KEYS.get(tool_name, [])) | set(_KEY_NAMES)
            updates = {
                k: str(v).strip()
                for k, v in data.items()
                if isinstance(k, str)
                and v is not None
                and str(v).strip()
                and (k in allowed_keys or k.endswith(("_API_KEY", "_TOKEN", "_SECRET")))
                and re.fullmatch(r"[A-Z][A-Z0-9_]{1,63}", k)
            }
            if not updates:
                return self._json({"detail": "No valid credential keys supplied"}, 400)
            _save_env_keys(updates=updates)
            _log("tool_cred_save", f"{tool_name}: {','.join(updates.keys())}", channel="ops")
            return self._json({"ok": True, "saved": sorted(updates.keys())})

        if path == "/v1/approvals/request":
            item = {
                "id": str(data.get("id") or f"apr-{int(time.time() * 1000)}"),
                "tool": str(data.get("tool") or "custom"),
                "description": str(data.get("description") or data.get("action") or "Pending action"),
                "risk": str(data.get("risk") or "medium"),
                "status": "pending",
                "created_at": datetime.now().isoformat(timespec="seconds"),
            }
            APPROVALS.insert(0, item)
            _save_state()
            return self._json({"ok": True, "action": item}, 201)

        if path.startswith("/v1/approvals/") and (path.endswith("/approve") or path.endswith("/deny")):
            parts = path.strip("/").split("/")
            aid = urllib.parse.unquote(parts[2]) if len(parts) >= 4 else ""
            decision = "approved" if path.endswith("/approve") else "denied"
            target = next((a for a in APPROVALS if a.get("id") == aid), None)
            if not target:
                return self._json({"detail": f"Approval not found: {aid}"}, 404)
            target["status"] = decision
            target["resolved_at"] = datetime.now().isoformat(timespec="seconds")
            _log(f"approval_{decision}", f"{aid}: {target.get('tool', '')}", channel="ops")
            return self._json({"ok": True, "action": target})

        if path == "/v1/memory/index":
            raw_path = str(data.get("path") or "").strip()
            if not raw_path:
                return self._json({"detail": "path is required"}, 400)
            try:
                target = pc_manager_helper._safe_resolve(raw_path)
            except (PermissionError, ValueError) as exc:
                return self._json({"detail": str(exc)}, 403)
            if not target.exists():
                return self._json({"detail": f"Path not found: {target}"}, 404)
            total_chunks = 0
            files_indexed = 0
            allowed_ext = {".md", ".txt", ".py", ".ts", ".tsx", ".js", ".jsx", ".json", ".yaml", ".yml", ".sh", ".toml", ".csv"}
            candidates = [target] if target.is_file() else [
                p for p in sorted(target.iterdir())
                if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in allowed_ext
            ][:25]
            for fpath in candidates:
                try:
                    txt = fpath.read_text(encoding="utf-8", errors="replace")[:200_000]
                except OSError:
                    continue
                if not txt.strip():
                    continue
                res = aura_bridge_helper.ingest_kb_document(fpath.name, txt)
                total_chunks += int(res.get("chunksCount") or len(res.get("chunks") or []) or 1)
                files_indexed += 1
            _log("memory_index", f"{files_indexed} files / {total_chunks} chunks", channel="ops")
            return self._json({
                "ok": True,
                "chunks_indexed": total_chunks,
                "files_indexed": files_indexed,
                "path": str(target),
                "note": f"Indexed {files_indexed} file(s) into local RAG store",
            })

        if path == "/v1/models/pull":
            model_id = str(data.get("model") or data.get("name") or "").strip()
            if not model_id:
                return self._json({"detail": "model name is required"}, 400)
            entry = {"id": model_id, "object": "model", "owned_by": str(data.get("provider") or "local")}
            if not any(m.get("id") == model_id for m in PULLED_MODELS):
                PULLED_MODELS.append(entry)
            _log("model_pull", model_id, channel="ops")
            return self._json({"ok": True, "model": model_id, "status": "ready"})

        if path.startswith("/v1/managed-agents/"):
            parts = path.strip("/").split("/")
            aid = urllib.parse.unquote(parts[2]) if len(parts) >= 3 else ""
            sub = parts[3] if len(parts) >= 4 else ""
            st = multi_agent.list_state()
            if not any(a["id"] == aid for a in st["agents"]):
                return self._json({"detail": f"Managed agent not found: {aid}"}, 404)
            if sub == "run":
                goal = str(data.get("goal") or data.get("prompt") or f"Execute {aid} workflow").strip()
                res = multi_agent.dispatch_ai_swarm(goal, [aid], include_synthesis=False)
                MANAGED_AGENT_STATES[aid] = "running"
                return self._json({"ok": True, "agent_id": aid, "status": "running", "swarm": res})
            if sub in ("pause", "resume", "recover"):
                new_state = "paused" if sub == "pause" else "idle"
                MANAGED_AGENT_STATES[aid] = new_state
                _save_state()
                return self._json({"ok": True, "agent_id": aid, "status": new_state})
            if sub == "channels":
                chan_type = str(data.get("channel_type") or "").strip()
                if not chan_type:
                    return self._json({"detail": "channel_type is required"}, 400)
                binding = {
                    "id": f"bnd-{int(time.time() * 1000)}",
                    "agent_id": aid,
                    "channel_type": chan_type,
                    "config": dict(data.get("config") or {}),
                    "session_id": f"sess-{aid}-{chan_type}",
                    "routing_mode": str(data.get("routing_mode") or "dedicated"),
                }
                AGENT_CHANNEL_BINDINGS.setdefault(aid, []).append(binding)
                _log("agent_channel_bind", f"{aid} -> {chan_type}", channel="ops")
                return self._json(binding, 201)
            return self._json({"detail": f"Not found: {path}"}, 404)

        if path == "/v1/connectors/upload/ingest":
            content = str(data.get("content") or "")
            if not content.strip():
                return self._json({"detail": "content is required"}, 400)
            if startup_studio_helper.get_policy().get("redactIngestedDocs", True):
                content = startup_studio_helper.redact_sensitive_text(content)["redactedText"]
            title = str(data.get("title") or "pasted-note.md").strip() or "pasted-note.md"
            doc = aura_bridge_helper.ingest_kb_document(title, content[:250_000])
            chunks_added = int(doc.get("chunksCount") or 1)
            _log("connector_upload_paste", f"{title} ({chunks_added} chunk(s))", channel="ops")
            return self._json({"ok": True, "chunks_added": chunks_added, "doc": doc})

        if path == "/v1/startup/pii-redact":
            pol_patch = {k: data[k] for k in ("redactOutboundPrompts", "redactIngestedDocs", "autoDowngradeOnBudget", "monthlyBudgetUsd") if k in data}
            pol = startup_studio_helper.update_policy(pol_patch) if pol_patch else startup_studio_helper.get_policy()
            preview = startup_studio_helper.redact_sensitive_text(str(data.get("text") or "")) if "text" in data else None
            _log("startup_pii_policy", f"outbound={pol['redactOutboundPrompts']} docs={pol['redactIngestedDocs']}", channel="startup")
            return self._json({"ok": True, "policy": pol, "preview": preview})

        if path == "/v1/startup/budget":
            pol = startup_studio_helper.update_policy(data)
            return self._json({"ok": True, "policy": pol, "budget": startup_studio_helper.estimate_spend_usd(USAGE_STATS)})

        if path == "/v1/startup/redteam/run":
            probe_ids = [str(x) for x in (data.get("probeIds") or [])] or None
            target_url = str(data.get("targetUrl") or "").strip()
            target_key = str(data.get("targetApiKey") or "").strip()
            target_model = str(data.get("model") or "").strip()

            def _rt_caller(prompt_text: str) -> tuple[str, str, int]:
                if startup_studio_helper.get_policy().get("redactOutboundPrompts", True):
                    prompt_text = startup_studio_helper.redact_sensitive_text(prompt_text)["redactedText"]
                return _call_llm_failover([{"role": "user", "content": prompt_text}], "default", target_model)

            run_rec = startup_studio_helper.run_ai_redteam_suite(
                _rt_caller,
                probe_ids=probe_ids,
                target_url=target_url,
                target_api_key=target_key,
                target_model=target_model,
            )
            aura_bridge_helper.run_security_audit("ai_redteam_suite", f"{run_rec['target']} score={run_rec['scorePct']}%")
            _log("startup_redteam", f"{run_rec['passed']}/{run_rec['totalProbes']} passed", channel="security")
            return self._json({"ok": True, "run": run_rec})

        if path == "/v1/startup/security-scan":
            raw_path = str(data.get("path") or str(ROOT)).strip()
            try:
                target = pc_manager_helper._safe_resolve(raw_path)
            except (PermissionError, ValueError) as exc:
                return self._json({"detail": str(exc)}, 403)
            scan_rec = startup_studio_helper.scan_workspace_security(target, check_osv=bool(data.get("checkOsv", False)))
            if bool(data.get("queueApprovals", True)):
                queued = 0
                for f in scan_rec["findings"]:
                    if f["severity"] in ("critical", "high") and queued < 5:
                        APPROVALS.insert(0, {
                            "id": f"sec-{int(time.time() * 1000)}-{queued}",
                            "tool": "security_remediation",
                            "description": f"[{f['severity'].upper()}] {f['rule']} ({f['file']}:{f['line']})",
                            "risk": f["severity"],
                            "status": "pending",
                            "created_at": datetime.now().isoformat(timespec="seconds"),
                        })
                        queued += 1
                if queued:
                    _save_state()
            aura_bridge_helper.run_security_audit("repo_sec_scan", f"{target.name} crit={scan_rec['counts']['critical']} high={scan_rec['counts']['high']}")
            _log("startup_sec_scan", f"{scan_rec['scannedFiles']} files crit={scan_rec['counts']['critical']}", channel="security")
            return self._json({"ok": True, "scan": scan_rec})

        if path == "/v1/startup/arena/run":
            req_models = [str(m).strip() for m in (data.get("models") or []) if str(m).strip()]
            if not req_models:
                keys = _load_keys()
                auto_m = []
                if keys.get("EKOAHAM_API_KEY") and keys.get("EKOAHAM_BASE_URL"):
                    auto_m.append(_csv_models(keys, "EKOAHAM_MODELS", EKOAHAM_CHAT_MODELS)[0])
                if keys.get("GROQ_API_KEY"):
                    auto_m.append(_csv_models(keys, "GROQ_MODELS", GROQ_CHAT_MODELS)[0])
                if keys.get("OLLAMA_API_KEY"):
                    auto_m.append(_csv_models(keys, "OLLAMA_MODELS", OLLAMA_CHAT_MODELS)[0])
                if keys.get("NVIDIA_API_KEY"):
                    auto_m.append(_csv_models(keys, "NVIDIA_MODELS", NVIDIA_CHAT_MODELS)[0])
                if keys.get("GEMINI_API_KEY"):
                    auto_m.append(_csv_models(keys, "GEMINI_MODELS", GEMINI_CHAT_MODELS)[0])
                if keys.get("OPENAI_API_KEY"):
                    auto_m.append(_csv_models(keys, "OPENAI_MODELS", OPENAI_CHAT_MODELS)[0])
                req_models = auto_m[:3] or ["default"]
            custom_cases = data.get("cases") if isinstance(data.get("cases"), list) and data["cases"] else None

            def _arena_invoke(mid: str, prompt_text: str) -> tuple[str, int, int, int]:
                keys = _load_keys()
                cands = _build_llm_candidates(keys, "Be concise and exact.", [{"role": "user", "content": prompt_text}], requested_model=mid, max_tokens=220)
                if not cands:
                    return "No configured cloud API keys.", 0, 0, 0
                for fmt, url, payload, hdrs, label in cands[:1]:
                    t0 = time.time()
                    try:
                        resp = _http_json(url, payload, hdrs, timeout=20)
                        ms = int((time.time() - t0) * 1000)
                        if fmt == "anthropic":
                            blocks = resp.get("content") or []
                            txt = "".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text").strip()
                            usage = resp.get("usage") or {}
                            pt, ct = int(usage.get("input_tokens") or 0), int(usage.get("output_tokens") or 0)
                        else:
                            txt = str(((resp.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
                            usage = resp.get("usage") or {}
                            pt, ct = int(usage.get("prompt_tokens") or 0), int(usage.get("completion_tokens") or 0)
                        _record_llm_usage(label, resp, ms)
                        return txt, ms, pt, ct
                    except Exception as exc:
                        return f"All configured LLM providers failed ({exc})", int((time.time() - t0) * 1000), 0, 0
                return "All configured LLM providers failed", 0, 0, 0

            run_rec = startup_studio_helper.run_model_arena(req_models, _arena_invoke, cases=custom_cases)
            _log("startup_arena", f"winner={run_rec['winner']}", channel="aiml")
            return self._json({"ok": True, "run": run_rec})

        if path == "/v1/pentest/programs":
            try:
                prog = pentest_bounty_helper.upsert_program(
                    name=str(data.get("name") or ""),
                    in_scope=list(data.get("inScope") or []),
                    out_of_scope=list(data.get("outOfScope") or []),
                    platform=str(data.get("platform") or "hackerone"),
                    activate=bool(data.get("activate", True)),
                )
                _log("bounty_program", f"{prog['name']} ({len(prog['inScope'])} scope rules)", channel="security")
                return self._json({"ok": True, "program": prog})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)

        if path == "/v1/pentest/programs/activate":
            try:
                prog = pentest_bounty_helper.set_active_program(str(data.get("programId") or ""))
                return self._json({"ok": True, "program": prog})
            except KeyError as exc:
                return self._json({"detail": str(exc)}, 404)

        if path == "/v1/pentest/recon":
            target = str(data.get("target") or "").strip()
            try:
                rec = pentest_bounty_helper.run_authorized_surface_audit(
                    target,
                    include_ct=bool(data.get("includeCt", True)),
                    include_ports=bool(data.get("includePorts", False)),
                )
                _log("pentest_recon", f"{rec['host']} candidates={len(rec['candidateFindings'])}", channel="security")
                return self._json({"ok": True, "recon": rec})
            except PermissionError as exc:
                return self._json({"detail": str(exc)}, 403)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 400)

        if path == "/v1/pentest/cvss":
            res = cyber_defense_tools.risk_cvss_estimator(
                av=str(data.get("av") or "N"),
                ac=str(data.get("ac") or "L"),
                pr=str(data.get("pr") or "N"),
                ui=str(data.get("ui") or "N"),
                s=str(data.get("s") or "U"),
                c=str(data.get("c") or "H"),
                i=str(data.get("i") or "H"),
                a=str(data.get("a") or "H"),
            )
            return self._json(res, 200 if res.get("ok") else 400)

        if path == "/v1/pentest/findings":
            try:
                item = pentest_bounty_helper.add_finding(data)
                _log("bounty_finding", f"[{item['severity']}] {item['title'][:50]}", channel="security")
                return self._json({"ok": True, "finding": item}, 201)
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)

        if path.startswith("/v1/pentest/findings/") and path.endswith("/status"):
            fid = urllib.parse.unquote(path.strip("/").split("/")[3])
            try:
                item = pentest_bounty_helper.update_finding_status(fid, str(data.get("status") or ""))
                return self._json({"ok": True, "finding": item})
            except (KeyError, ValueError) as exc:
                return self._json({"detail": str(exc)}, 400 if isinstance(exc, ValueError) else 404)

        if path == "/v1/pentest/report":
            ids = [str(x) for x in (data.get("findingIds") or [])] or None
            rep = pentest_bounty_helper.build_disclosure_report(finding_ids=ids, title=str(data.get("title") or ""))
            _log("bounty_report", f"{rep.get('finding_count', 0)} findings", channel="security")
            return self._json(rep)

        if path == "/v1/pentest/books/sync":
            ids = [str(x) for x in (data.get("guideIds") or [])] or None
            res = pentest_bounty_helper.sync_open_security_guides(guide_ids=ids)
            _log("pentest_books_sync", f"{res['syncedCount']} OWASP guides indexed", channel="security")
            return self._json(res)

        if path == "/v1/pentest/nmap":
            target = str(data.get("target") or "").strip()
            top_ports = int(data.get("top_ports") or 20)
            try:
                res = pentest_bounty_helper.run_nmap_service_audit(target, top_ports=top_ports)
                _log("nmap_service_audit", f"{res['host']} open={len(res['openServices'])}", channel="security")
                return self._json(res)
            except PermissionError as exc:
                return self._json({"detail": str(exc)}, 403)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 400)

        if path == "/v1/pentest/mission":
            preset_id = str(data.get("presetId") or "").strip()
            target = str(data.get("target") or "").strip()
            goal = str(data.get("goal") or "").strip()
            try:
                if target:
                    pentest_bounty_helper.require_scope(target)
                if preset_id:
                    res = multi_agent.run_mission_preset(preset_id)
                else:
                    agent_ids = list(data.get("agentIds") or ["bounty_hunter_agent", "redteam_agent", "secops_scanner_agent"])
                    full_goal = goal or f"Run authorized pentest, OWASP red-team, and DevSecOps security triage for {target or 'this startup workspace'}"
                    res = multi_agent.dispatch_ai_swarm(full_goal, agent_ids, target=target, include_synthesis=True, run_tools=True)
                _log("pentest_mission", f"{preset_id or 'custom-swarm'} dispatched", channel="security")
                return self._json({"ok": True, "mission": res})
            except PermissionError as exc:
                return self._json({"detail": str(exc)}, 403)
            except Exception as exc:
                return self._json({"detail": str(exc)}, 400)

        if path == "/v1/channels/sendblue/verify":
            api_key = str(data.get("api_key_id") or "").strip()
            api_secret = str(data.get("api_secret_key") or "").strip()
            if not api_key or not api_secret:
                return self._json({"detail": "api_key_id and api_secret_key are required"}, 400)
            sb_base = (_load_keys().get("SENDBLUE_BASE_URL") or "https://api.sendblue.co").rstrip("/")
            st_code, raw_res = _sendblue_request(api_key, api_secret, "GET", f"{sb_base}/api/v2/accounts/phone-numbers")
            if st_code >= 400:
                return self._json({"detail": f"Sendblue rejected credentials (HTTP {st_code})"}, 400 if st_code in (401, 403) else 502)
            nums = [str(n.get("number") or n) for n in (raw_res.get("numbers") or raw_res.get("data") or [])] if isinstance(raw_res, dict) else []
            _save_env_keys(updates={"SENDBLUE_API_KEY": api_key, "SENDBLUE_API_SECRET": api_secret})
            SENDBLUE_STATE.update(verified=True, numbers=nums)
            _log("sendblue_verify", f"verified ({len(nums)} numbers)", channel="ops")
            return self._json({"valid": True, "numbers": nums, "raw": raw_res})

        if path == "/v1/channels/sendblue/register-webhook":
            api_key = str(data.get("api_key_id") or _load_keys().get("SENDBLUE_API_KEY") or "").strip()
            api_secret = str(data.get("api_secret_key") or _load_keys().get("SENDBLUE_API_SECRET") or "").strip()
            webhook_url = str(data.get("webhook_url") or "").strip()
            if not api_key or not api_secret or not webhook_url:
                return self._json({"detail": "api_key_id, api_secret_key, and webhook_url are required"}, 400)
            st_code, _ = _sendblue_request(api_key, api_secret, "POST", "https://api.sendblue.co/api/v2/webhooks", {"url": webhook_url, "type": "receive"})
            if st_code >= 400:
                return self._json({"detail": f"Webhook registration failed (HTTP {st_code})"}, 400 if st_code in (400, 401, 403) else 502)
            SENDBLUE_STATE["webhook_url"] = webhook_url
            _save_env_keys(updates={"SENDBLUE_API_KEY": api_key, "SENDBLUE_API_SECRET": api_secret})
            _log("sendblue_webhook_reg", webhook_url[:80], channel="ops")
            return self._json({"registered": True, "status": st_code, "webhook_url": webhook_url})

        if path == "/v1/channels/sendblue/test":
            api_key = str(data.get("api_key_id") or _load_keys().get("SENDBLUE_API_KEY") or "").strip()
            api_secret = str(data.get("api_secret_key") or _load_keys().get("SENDBLUE_API_SECRET") or "").strip()
            from_num = str(data.get("from_number") or "").strip()
            to_num = str(data.get("to_number") or "").strip()
            if not api_key or not api_secret or not to_num:
                return self._json({"detail": "Credentials and to_number are required"}, 400)
            payload = {"number": to_num, "content": "Dhiyami Sendblue bridge connected.", **({"from_number": from_num} if from_num else {})}
            st_code, _ = _sendblue_request(api_key, api_secret, "POST", "https://api.sendblue.co/api/send-message", payload)
            if st_code >= 400:
                return self._json({"detail": f"Sendblue test send failed (HTTP {st_code})"}, 400 if st_code in (400, 401, 403) else 502)
            _log("sendblue_test", f"to={to_num}", channel="ops")
            return self._json({"sent": True, "status": st_code})

        if path == "/v1/channels/sendblue/webhook":
            content = str(data.get("content") or data.get("message") or "").strip()
            sender = str(data.get("from_number") or data.get("number") or "unknown")
            if not content:
                return self._json({"ok": True, "ignored": True})
            # Inbound messages are untrusted input: OS-command shortcuts only
            # run when the biometric voice gate allows it.
            os_reply = None
            if biometric_auth_helper.check_gate("voice")[0]:
                os_reply = _try_execute_os_command(content)
            if os_reply is not None:
                reply, label, _ = os_reply, "dhiyami-os-executor", 4
            else:
                reply, label, _ = _call_llm_failover([{"role": "user", "content": content}], str(_load_prefs().get("mode", "default")))
            _log("sendblue_webhook", f"{sender}: {content[:50]} -> {label}", channel="sendblue")
            return self._json({"ok": True, "reply": reply, "model": label})

        if path == "/v1/connectors":
            cid = str(data.get("id") or data.get("name") or "").strip()
            if not cid:
                return self._json({"detail": "Connector id/name required"}, 400)
            CONNECTOR_STATE[cid] = {
                "id": cid,
                "name": str(data.get("name") or cid),
                "kind": str(data.get("kind") or "custom"),
                "connected": bool(data.get("connected", True)),
                "updated_at": datetime.now().isoformat(timespec="seconds"),
            }
            _save_state()
            return self._json({"ok": True, "connector": CONNECTOR_STATE[cid]}, 201)

        if path.startswith("/v1/connectors/"):
            parts = path.strip("/").split("/")
            cid = urllib.parse.unquote(parts[2]) if len(parts) >= 3 else ""
            sub = parts[3] if len(parts) >= 4 else ""
            if sub not in ("connect", "disconnect", "sync"):
                return self._json({"detail": f"Not found: {path}"}, 404)
            conn = CONNECTOR_STATE.setdefault(cid, {"id": cid, "name": cid, "kind": "custom", "connected": False})
            if sub == "connect":
                conn["connected"] = True
                conn["updated_at"] = datetime.now().isoformat(timespec="seconds")
            elif sub == "disconnect":
                conn["connected"] = False
                conn["updated_at"] = datetime.now().isoformat(timespec="seconds")
            elif sub == "sync":
                conn["last_sync"] = datetime.now().isoformat(timespec="seconds")
            _save_state()
            return self._json({"ok": True, "connector": conn})

        return self._json({"detail": f"Not found: {path}"}, 404)

    def do_PUT(self) -> None:  # noqa: N802
        path = urllib.parse.urlparse(self.path).path
        if not self._guard_state_change():
            return
        if not self._require_api_auth(path):
            return
        if not self._require_json_content_type():
            return
        try:
            data = self._body()
        except _PayloadTooLargeError as exc:
            self.close_connection = True
            return self._json({"detail": str(exc)}, 413)
        if path.startswith("/v1/ops/custom-tools/"):
            name = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            try:
                saved = custom_tools.save_tool(data, name_override=name)
                return self._json({"ok": True, "tool": saved})
            except ValueError as exc:
                return self._json({"detail": str(exc)}, 400)
        if path.startswith("/v1/ops/automations/"):
            jid = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            try:
                job = ops_automations.update_job(jid, data)
                return self._json({"ok": True, "job": job})
            except KeyError as exc:
                return self._json({"detail": str(exc)}, 404)
        return self._json({"detail": f"Not found: {path}"}, 404)

    def do_DELETE(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        if not self._guard_state_change():
            return
        if not self._require_api_auth(path):
            return

        if path == "/v1/dhiyami/voice":
            return self._json(biometric_auth_helper.forget_voice())
        if path.startswith("/v1/dhiyami/voices/clones/"):
            cid = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            ok = voice_clone_helper.delete_clone(cid)
            prefs = _load_prefs()
            if ok and prefs.get("voice_profile") == f"clone:{cid}":
                prefs["voice_profile"] = "aria"
                _save_json(PREFS_PATH, prefs)
            return self._json({"ok": ok, "deleted": cid, "prefs": prefs})
        if path == "/v1/dhiyami/auth/face":
            return self._json(biometric_auth_helper.forget_face())
        if path == "/v1/aura/digitalisation/scan":
            doc_id = (qs.get("id") or [""])[0]
            return self._json({"ok": aura_bridge_helper.delete_digitalisation_doc(doc_id)})
        if path == "/v1/aura/memories":
            mem_id = (qs.get("id") or [""])[0]
            clear_all = (qs.get("all") or ["false"])[0].lower() == "true"
            return self._json({"ok": aura_bridge_helper.delete_memory(mem_id or None, clear_all=clear_all)})
        if path == "/v1/aura/kb":
            doc_id = (qs.get("id") or [""])[0]
            return self._json({"ok": aura_bridge_helper.delete_kb_document(doc_id)})
        if path == "/v1/aura/security/roe":
            sc_id = (qs.get("id") or [""])[0]
            return self._json({"ok": aura_bridge_helper.delete_roe_scope(sc_id)})
        if path.startswith("/v1/ops/custom-tools/"):
            name = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            return self._json({"ok": custom_tools.delete_tool(name), "deleted": name})
        if path.startswith("/v1/ops/vault/"):
            vid = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            return self._json({"ok": research_vault.delete_item(vid), "deleted": vid})
        if path.startswith("/v1/ops/automations/"):
            jid = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            return self._json({"ok": ops_automations.delete_job(jid), "deleted": jid})
        if path.startswith("/v1/ops/agents/"):
            aid = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            return self._json({"ok": multi_agent.delete_custom_agent(aid), "deleted": aid})
        if path.startswith("/v1/ops/reminders/"):
            rid = int(path.rsplit("/", 1)[-1])
            rems = [r for r in _load_json(REMINDERS_PATH, []) if r.get("id") != rid]
            _save_json(REMINDERS_PATH, rems)
            return self._json({"ok": True})
        if path == "/v1/ops/memory":
            if not self._require_json_content_type():
                return
            data = self._body()
            mid = data.get("id")
            mem = [m for m in _load_json(MEMORY_PATH, []) if m.get("id") != mid]
            _save_json(MEMORY_PATH, mem)
            return self._json({"ok": True})
        if path.startswith("/v1/tools/") and "/credentials/" in path:
            parts = path.strip("/").split("/")
            key_name = urllib.parse.unquote(parts[4]) if len(parts) >= 5 else ""
            if key_name:
                _save_env_keys(delete_keys=[key_name])
                _log("tool_cred_delete", key_name, channel="ops")
            return self._json({"ok": True})
        if path.startswith("/v1/models/"):
            model_id = urllib.parse.unquote(path[len("/v1/models/"):])
            PULLED_MODELS[:] = [m for m in PULLED_MODELS if m.get("id") != model_id]
            _save_state()
            return self._json({"ok": True, "deleted": model_id})
        if path.startswith("/v1/managed-agents/"):
            parts = path.strip("/").split("/")
            aid = urllib.parse.unquote(parts[2]) if len(parts) >= 3 else ""
            if len(parts) >= 5 and parts[3] == "channels":
                bid = urllib.parse.unquote(parts[4])
                cur = AGENT_CHANNEL_BINDINGS.get(aid, [])
                AGENT_CHANNEL_BINDINGS[aid] = [b for b in cur if b.get("id") != bid]
                _save_state()
                return self._json({"ok": True, "deleted": bid})
            MANAGED_AGENT_STATES.pop(aid, None)
            _save_state()
            return self._json({"ok": True, "id": aid})
        if path.startswith("/v1/connectors/"):
            cid = urllib.parse.unquote(path.strip("/").split("/")[2])
            CONNECTOR_STATE.pop(cid, None)
            _save_state()
            return self._json({"ok": True, "id": cid})
        return self._json({"detail": f"Not found: {path}"}, 404)


class FastHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    request_queue_size = 128
    daemon_threads = True


class FastHTTPServerV6(FastHTTPServer):
    address_family = socket.AF_INET6


def _host_is_loopback(host: str) -> bool:
    target = (host or "").strip()
    if not target:
        # An empty host binds every interface, never loopback.
        return False
    if target == "localhost":
        return True
    try:
        return ipaddress.ip_address(target).is_loopback
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(target, None, proto=socket.IPPROTO_TCP)
        addrs = {str(info[4][0]) for info in infos if info[4]}
        return bool(addrs) and all(
            ipaddress.ip_address(addr.split("%", 1)[0]).is_loopback for addr in addrs
        )
    except (OSError, ValueError):
        return False


def check_bind_safety(host: str, api_key: str) -> None:
    """Refuse to bind a non-loopback address without an API key."""
    if _host_is_loopback(host) or (api_key or "").strip():
        return
    raise SystemExit(
        f"Refusing to bind the Dhiyami Ops server to non-loopback host {host!r} "
        "without DHIYAMI_API_KEY. Set an API key or bind to 127.0.0.1."
    )


def main() -> None:
    _load_state()
    port = int(os.environ.get("DHIYAMI_PORT") or os.environ.get("Dhiyami_PORT") or "8000")
    host = os.environ.get("DHIYAMI_HOST") or "127.0.0.1"
    api_key = (
        os.environ.get("DHIYAMI_API_KEY") or _load_keys().get("DHIYAMI_API_KEY") or ""
    ).strip()
    check_bind_safety(host, api_key)
    if not _host_is_loopback(host):
        print(
            f"[security] Binding to non-loopback host {host} with API key auth enabled.",
            flush=True,
        )
    ops_automations.start()
    threading.Thread(
        target=lambda: voice_clone_helper.warm_edge_worker(_find_edge_python()),
        name="tts-warm",
        daemon=True,
    ).start()
    server_cls = FastHTTPServerV6 if ":" in host else FastHTTPServer
    server_v4 = server_cls((host, port), Handler)
    servers: list[ThreadingHTTPServer] = [server_v4]

    if host == "127.0.0.1":
        try:
            server_v6 = FastHTTPServerV6(("::1", port), Handler)
            t6 = threading.Thread(target=server_v6.serve_forever, name="ops-http-v6", daemon=True)
            t6.start()
            servers.append(server_v6)
            print(f"Dhiyami Ops-Lite backend listening on http://[::1]:{port} (IPv6)", flush=True)
        except OSError:
            pass

    print(f"Dhiyami Ops-Lite backend listening on http://{host}:{port}", flush=True)
    try:
        server_v4.serve_forever()
    except KeyboardInterrupt:
        ops_automations.stop()
        for srv in servers:
            srv.server_close()


if __name__ == "__main__":
    main()
