"""Dynamic custom tool registry and safe executor for Dhiyami.

Users can define, edit, test, enable/disable, and delete custom tools from the
Operations Dashboard without restarting the server. Definitions are persisted
in ``~/.dhiyami/custom_tools.json`` so secrets and personal workflows stay
outside the git repository.

Supported tool types:
- ``http``: Outbound HTTP/JSON API calls. API keys are referenced by environment
  variable name (``auth_env``) rather than stored in JSON. Private/loopback
  targets are blocked unless ``allow_local`` is explicitly enabled.
- ``transform``: Safe AST-interpreted Python expressions via
  ``dhiyami.tools.templates.loader.safe_eval_expr`` (no ``eval`` or ``exec``).
- ``shell``: Template-based local commands. Always requires user confirmation
  by default (``needs_confirm=True``) when invoked from the voice/chat brain.

Follows the standard tool module contract (``TOOLS``, ``NAMES``, ``run``,
``execute``) plus ``get_tools()`` / ``has_tool()`` for hot-reloading.
"""

from __future__ import annotations

import ipaddress
import json
import logging
import os
import re
import shlex
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from dhiyami.core.paths import get_config_dir

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,47}$")
_ALLOWED_TYPES = {"http", "transform", "shell"}
_ALLOWED_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE"}
_ALLOWED_CATEGORIES = {"custom", "coder", "aiml", "cyber", "research", "automation"}
_DEFAULT_TIMEOUT = 15
_MAX_TIMEOUT = 60
_MAX_RESPONSE_CHARS = 12_000


def _store_path() -> Path:
    return get_config_dir() / "custom_tools.json"


def _load_raw() -> list[dict[str, Any]]:
    path = _store_path()
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return [item for item in data if isinstance(item, dict)]
    except (OSError, ValueError) as exc:
        logger.warning("Failed to load custom_tools.json: %s", exc)
    return []


def _save_raw(items: list[dict[str, Any]]) -> None:
    path = _store_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(items, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _normalize_param_type(t: str) -> str:
    t = str(t or "string").lower().strip()
    if t in ("string", "str"):
        return "string"
    if t in ("integer", "int"):
        return "integer"
    if t in ("number", "float"):
        return "number"
    if t in ("boolean", "bool"):
        return "boolean"
    if t in ("array", "list"):
        return "array"
    if t in ("object", "dict"):
        return "object"
    return "string"


def validate_definition(defn: dict[str, Any], *, require_name: bool = True) -> dict[str, Any]:
    """Validate and normalize a custom tool definition."""
    name = str(defn.get("name", "")).strip().lower()
    if require_name and not _NAME_RE.match(name):
        raise ValueError(
            "Tool name must start with a lowercase letter and use only a-z, 0-9, _ (2-48 chars)."
        )

    description = str(defn.get("description", "")).strip()
    if not description:
        raise ValueError("Tool description is required.")

    tool_type = str(defn.get("type", "http")).strip().lower()
    if tool_type not in _ALLOWED_TYPES:
        raise ValueError(f"Unsupported tool type '{tool_type}'. Use one of: {sorted(_ALLOWED_TYPES)}.")

    category = str(defn.get("category", "custom")).strip().lower()
    if category not in _ALLOWED_CATEGORIES:
        category = "custom"

    raw_params = defn.get("parameters") or {}
    params: dict[str, dict[str, Any]] = {}
    if isinstance(raw_params, dict):
        for k, v in raw_params.items():
            key = str(k).strip()
            if not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]{0,39}$", key):
                raise ValueError(f"Invalid parameter name '{key}'.")
            if isinstance(v, dict):
                params[key] = {
                    "type": _normalize_param_type(v.get("type", "string")),
                    "description": str(v.get("description", "")).strip(),
                    "required": bool(v.get("required", False)),
                    **({"default": v["default"]} if "default" in v and v["default"] is not None else {}),
                }
            else:
                params[key] = {"type": _normalize_param_type(str(v)), "description": "", "required": False}
    else:
        raise ValueError("parameters must be an object mapping parameter names to specs.")

    config = defn.get("config") or {}
    if not isinstance(config, dict):
        raise ValueError("config must be an object.")

    norm_config: dict[str, Any] = {}
    if tool_type == "http":
        url = str(config.get("url", "")).strip()
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError("HTTP tool config.url must be a valid http:// or https:// URL.")
        method = str(config.get("method", "GET")).strip().upper()
        if method not in _ALLOWED_METHODS:
            raise ValueError(f"Unsupported HTTP method '{method}'.")
        headers = config.get("headers") or {}
        if not isinstance(headers, dict):
            raise ValueError("HTTP tool config.headers must be an object.")
        norm_config = {
            "url": url,
            "method": method,
            "headers": {str(k): str(v) for k, v in headers.items()},
            "body_template": str(config.get("body_template", "") or ""),
            "auth_env": str(config.get("auth_env", "") or "").strip(),
            "auth_header": str(config.get("auth_header", "Authorization") or "Authorization").strip(),
            "auth_prefix": str(config.get("auth_prefix", "Bearer ") if config.get("auth_prefix") is not None else "Bearer "),
            "timeout": max(1, min(_MAX_TIMEOUT, int(config.get("timeout", _DEFAULT_TIMEOUT)))),
            "allow_local": bool(config.get("allow_local", False)),
        }
    elif tool_type == "transform":
        expr = str(config.get("expression", "")).strip()
        if not expr:
            raise ValueError("Transform tool config.expression is required.")
        norm_config = {"expression": expr}
    elif tool_type == "shell":
        cmd = str(config.get("command", "")).strip()
        if not cmd:
            raise ValueError("Shell tool config.command is required.")
        norm_config = {
            "command": cmd,
            "cwd": str(config.get("cwd", "") or "").strip(),
            "timeout": max(1, min(_MAX_TIMEOUT, int(config.get("timeout", _DEFAULT_TIMEOUT)))),
        }

    needs_confirm = bool(defn.get("needs_confirm", tool_type == "shell"))
    now = time.time()
    return {
        "name": name,
        "display_name": str(defn.get("display_name") or name.replace("_", " ").title()).strip(),
        "description": description,
        "category": category,
        "type": tool_type,
        "enabled": bool(defn.get("enabled", True)),
        "needs_confirm": needs_confirm,
        "parameters": params,
        "config": norm_config,
        "created_at": float(defn.get("created_at") or now),
        "updated_at": now,
    }


def _to_openai_schema(defn: dict[str, Any]) -> dict[str, Any]:
    props: dict[str, Any] = {}
    required: list[str] = []
    for k, spec in (defn.get("parameters") or {}).items():
        props[k] = {
            "type": spec.get("type", "string"),
            **({"description": spec["description"]} if spec.get("description") else {}),
        }
        if spec.get("required"):
            required.append(k)
    return {
        "type": "function",
        "function": {
            "name": defn["name"],
            "description": f"[Custom/{defn.get('category', 'custom')}] {defn['description']}",
            "parameters": {
                "type": "object",
                "properties": props,
                **({"required": required} if required else {}),
            },
        },
    }


# -- Ready-made starter templates -----------------------------------------------

BUILTIN_TEMPLATES: list[dict[str, Any]] = [
    {
        "name": "github_repo_search",
        "display_name": "GitHub Repo Search",
        "description": "Search public GitHub repositories by keyword, language, or topic.",
        "category": "coder",
        "type": "http",
        "enabled": True,
        "needs_confirm": False,
        "parameters": {
            "query": {"type": "string", "description": "Search query (e.g. llm agent language:python)", "required": True},
        },
        "config": {
            "url": "https://api.github.com/search/repositories?q={{query}}&sort=stars&per_page=8",
            "method": "GET",
            "headers": {"Accept": "application/vnd.github+json"},
            "auth_env": "GITHUB_TOKEN",
            "auth_header": "Authorization",
            "auth_prefix": "Bearer ",
            "timeout": 15,
            "allow_local": False,
        },
    },
    {
        "name": "github_issues_lookup",
        "display_name": "GitHub Issues / PRs",
        "description": "List recent issues or pull requests for a GitHub repository (owner/repo).",
        "category": "coder",
        "type": "http",
        "enabled": True,
        "needs_confirm": False,
        "parameters": {
            "owner": {"type": "string", "description": "Repository owner/org", "required": True},
            "repo": {"type": "string", "description": "Repository name", "required": True},
            "state": {"type": "string", "description": "open, closed, or all", "default": "open"},
        },
        "config": {
            "url": "https://api.github.com/repos/{{owner}}/{{repo}}/issues?state={{state}}&per_page=10",
            "method": "GET",
            "headers": {"Accept": "application/vnd.github+json"},
            "auth_env": "GITHUB_TOKEN",
            "auth_header": "Authorization",
            "auth_prefix": "Bearer ",
            "timeout": 15,
            "allow_local": False,
        },
    },
    {
        "name": "osv_package_audit",
        "display_name": "OSV Package Vuln Check",
        "description": "Query OSV.dev for known vulnerabilities in a PyPI, npm, or Go package version.",
        "category": "cyber",
        "type": "http",
        "enabled": True,
        "needs_confirm": False,
        "parameters": {
            "ecosystem": {"type": "string", "description": "PyPI, npm, Go, crates.io, etc.", "required": True},
            "package": {"type": "string", "description": "Package name (e.g. requests)", "required": True},
            "version": {"type": "string", "description": "Package version (e.g. 2.19.0)", "required": True},
        },
        "config": {
            "url": "https://api.osv.dev/v1/query",
            "method": "POST",
            "headers": {"Content-Type": "application/json"},
            "body_template": "{\"version\":\"{{version}}\",\"package\":{\"name\":\"{{package}}\",\"ecosystem\":\"{{ecosystem}}\"}}",
            "timeout": 15,
            "allow_local": False,
        },
    },
    {
        "name": "pypi_package_info",
        "display_name": "PyPI Package Lookup",
        "description": "Fetch latest version, Python compatibility, and metadata for a Python package on PyPI.",
        "category": "coder",
        "type": "http",
        "enabled": True,
        "needs_confirm": False,
        "parameters": {
            "package": {"type": "string", "description": "PyPI package name (e.g. torch)", "required": True},
        },
        "config": {
            "url": "https://pypi.org/pypi/{{package}}/json",
            "method": "GET",
            "headers": {"Accept": "application/json"},
            "timeout": 15,
            "allow_local": False,
        },
    },
    {
        "name": "crossref_paper_search",
        "display_name": "CrossRef Academic Search",
        "description": "Search CrossRef for peer-reviewed papers, DOIs, venues, and citation metadata.",
        "category": "research",
        "type": "http",
        "enabled": True,
        "needs_confirm": False,
        "parameters": {
            "query": {"type": "string", "description": "Paper title or topic keywords", "required": True},
        },
        "config": {
            "url": "https://api.crossref.org/works?query={{query}}&rows=6",
            "method": "GET",
            "headers": {"Accept": "application/json"},
            "timeout": 15,
            "allow_local": False,
        },
    },
    {
        "name": "llm_training_time_est",
        "display_name": "LLM Training Time Estimator",
        "description": "Estimate total GPU-hours to train a transformer (6 * N * D / (gpu_tflops * 1e12 * mfu * 3600)).",
        "category": "aiml",
        "type": "transform",
        "enabled": True,
        "needs_confirm": False,
        "parameters": {
            "params_b": {"type": "number", "description": "Model parameters in billions", "required": True},
            "tokens_b": {"type": "number", "description": "Training tokens in billions", "required": True},
            "gpu_tflops": {"type": "number", "description": "Peak BF16 TFLOPS per GPU (e.g. 989 for H100)", "default": 989},
            "mfu": {"type": "number", "description": "Model FLOPs utilization (0.0-1.0)", "default": 0.45},
            "num_gpus": {"type": "integer", "description": "Number of GPUs", "default": 8},
        },
        "config": {
            "expression": "round((6 * params_b * 1000000000 * tokens_b * 1000000000) / (max(1, gpu_tflops) * 1000000000000 * max(0.05, mfu) * max(1, num_gpus) * 3600), 2)",
        },
    },
    {
        "name": "password_entropy_calc",
        "display_name": "Password Entropy Estimator",
        "description": "Calculate estimated bits of entropy from password length and character alphabet size.",
        "category": "cyber",
        "type": "transform",
        "enabled": True,
        "needs_confirm": False,
        "parameters": {
            "length": {"type": "integer", "description": "Password length", "required": True},
            "charset_size": {"type": "integer", "description": "Alphabet size (26 lower, 62 alnum, 94 ASCII)", "default": 94},
        },
        "config": {
            "expression": "round(length * (0 if charset_size <= 1 else 6.55 if charset_size >= 90 else 5.95 if charset_size >= 62 else 5.17 if charset_size >= 36 else 4.7 if charset_size >= 26 else 3.32), 1)",
        },
    },
]


def list_templates() -> list[dict[str, Any]]:
    return [dict(t) for t in BUILTIN_TEMPLATES]


def install_template(name: str) -> dict[str, Any]:
    target = (name or "").strip().lower()
    tmpl = next((t for t in BUILTIN_TEMPLATES if t["name"] == target), None)
    if tmpl is None:
        raise KeyError(f"Unknown custom tool template '{name}'.")
    return save_tool(tmpl)


# -- Public CRUD API -------------------------------------------------------------


def list_tools(*, include_disabled: bool = True) -> list[dict[str, Any]]:
    with _LOCK:
        items = _load_raw()
    if not include_disabled:
        items = [i for i in items if i.get("enabled", True)]
    return sorted(items, key=lambda x: x.get("name", ""))


def get_tool(name: str) -> dict[str, Any] | None:
    target = name.strip().lower()
    with _LOCK:
        for item in _load_raw():
            if item.get("name") == target:
                return item
    return None


def save_tool(defn: dict[str, Any], *, name_override: str | None = None) -> dict[str, Any]:
    payload = dict(defn)
    if name_override:
        payload["name"] = name_override
    with _LOCK:
        items = _load_raw()
        existing = next((i for i in items if i.get("name") == str(payload.get("name", "")).strip().lower()), None)
        if existing and "created_at" not in payload:
            payload["created_at"] = existing.get("created_at")
        normalized = validate_definition(payload)
        items = [i for i in items if i.get("name") != normalized["name"]]
        items.append(normalized)
        _save_raw(items)
    return normalized


def delete_tool(name: str) -> bool:
    target = name.strip().lower()
    with _LOCK:
        items = _load_raw()
        new_items = [i for i in items if i.get("name") != target]
        if len(new_items) == len(items):
            return False
        _save_raw(new_items)
    return True


# -- Safe execution helpers ------------------------------------------------------


def _render_template(template: str, args: dict[str, Any], *, url_encode: bool = False) -> str:
    def repl(match: re.Match[str]) -> str:
        key = match.group(1).strip()
        val = args.get(key, "")
        text = json.dumps(val) if isinstance(val, (dict, list)) else str(val)
        return urllib.parse.quote(text, safe="") if url_encode else text

    return re.sub(r"\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}", repl, template)


def _check_ssrf(url: str, *, allow_local: bool) -> None:
    if allow_local:
        return
    parsed = urllib.parse.urlparse(url)
    host = parsed.hostname or ""
    if not host:
        raise ValueError("Missing URL hostname.")
    if host.lower() in ("localhost", "ip6-localhost"):
        raise ValueError(f"Blocked loopback host '{host}' (enable allow_local to permit).")
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror:
        # Let the HTTP request itself report DNS failure cleanly.
        return
    for info in infos:
        ip_str = info[4][0]
        try:
            ip = ipaddress.ip_address(ip_str)
        except ValueError:
            continue
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
            raise ValueError(
                f"Blocked non-public address {ip_str} for '{host}' (enable allow_local to permit)."
            )


def _run_http(defn: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    cfg = defn["config"]
    url = _render_template(cfg["url"], args, url_encode=True)
    _check_ssrf(url, allow_local=bool(cfg.get("allow_local", False)))

    headers: dict[str, str] = {"User-Agent": "Dhiyami-AI/1.0"}
    for k, v in (cfg.get("headers") or {}).items():
        headers[k] = _render_template(str(v), args)

    auth_env = cfg.get("auth_env", "")
    if auth_env:
        token = os.environ.get(auth_env, "")
        if not token:
            try:
                from dhiyami.server.cloud_router import _load_keys

                token = _load_keys().get(auth_env, "")
            except Exception:
                token = ""
        if token:
            headers[cfg.get("auth_header") or "Authorization"] = f"{cfg.get('auth_prefix', 'Bearer ')}{token}"

    method = cfg.get("method", "GET").upper()
    data: bytes | None = None
    body_tmpl = cfg.get("body_template", "")
    if method in ("POST", "PUT", "PATCH"):
        if body_tmpl:
            rendered = _render_template(body_tmpl, args)
            data = rendered.encode("utf-8")
            headers.setdefault("Content-Type", "application/json")
        elif args:
            data = json.dumps(args).encode("utf-8")
            headers.setdefault("Content-Type", "application/json")

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    timeout = int(cfg.get("timeout", _DEFAULT_TIMEOUT))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(_MAX_RESPONSE_CHARS * 2).decode("utf-8", errors="replace")
            status = resp.status
    except urllib.error.HTTPError as exc:
        try:
            body = exc.read(_MAX_RESPONSE_CHARS).decode("utf-8", errors="replace") if exc.fp else ""
            return {"ok": False, "status": exc.code, "error": str(exc.reason), "body": body[:_MAX_RESPONSE_CHARS]}
        finally:
            exc.close()
    except Exception as exc:
        return {"ok": False, "error": str(exc)}

    truncated = raw[:_MAX_RESPONSE_CHARS]
    parsed_body: Any = truncated
    try:
        parsed_body = json.loads(raw)
    except ValueError:
        pass
    return {"ok": 200 <= status < 400, "status": status, "url": url, "data": parsed_body}


def _run_transform(defn: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    expr = defn["config"]["expression"]
    try:
        from dhiyami.tools.templates.loader import safe_eval_expr

        result = safe_eval_expr(expr, dict(args))
    except ImportError:
        import ast
        import operator

        # Minimal fallback if loader cannot be imported in standalone checks
        safe_funcs = {
            "str": str, "int": int, "float": float, "bool": bool, "len": len,
            "abs": abs, "min": min, "max": max, "round": round, "sorted": sorted,
            "list": list, "dict": dict, "tuple": tuple, "set": set,
        }
        bin_ops = {
            ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
            ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv,
            ast.Mod: operator.mod, ast.Pow: operator.pow,
        }

        def _ev(node: ast.AST) -> Any:
            if isinstance(node, ast.Expression):
                return _ev(node.body)
            if isinstance(node, ast.Constant):
                return node.value
            if isinstance(node, ast.Name) and node.id in args:
                return args[node.id]
            if isinstance(node, ast.BinOp) and type(node.op) in bin_ops:
                return bin_ops[type(node.op)](_ev(node.left), _ev(node.right))
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in safe_funcs:
                return safe_funcs[node.func.id](*[_ev(a) for a in node.args])
            raise ValueError(f"Unsupported expression element: {type(node).__name__}")

        result = _ev(ast.parse(expr, mode="eval"))
    return {"ok": True, "result": result}


def _run_shell(defn: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    cfg = defn["config"]
    cmd_str = _render_template(cfg["command"], {k: shlex.quote(str(v)) for k, v in args.items()})
    argv = shlex.split(cmd_str)
    if not argv:
        return {"ok": False, "error": "Empty command."}
    cwd = cfg.get("cwd") or None
    timeout = int(cfg.get("timeout", _DEFAULT_TIMEOUT))
    try:
        proc = subprocess.run(
            argv,
            shell=False,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        return {
            "ok": proc.returncode == 0,
            "returncode": proc.returncode,
            "stdout": (proc.stdout or "")[:_MAX_RESPONSE_CHARS],
            "stderr": (proc.stderr or "")[:_MAX_RESPONSE_CHARS],
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _fill_defaults(defn: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    filled = dict(args or {})
    for k, spec in (defn.get("parameters") or {}).items():
        if k not in filled and "default" in spec:
            filled[k] = spec["default"]
    return filled


def execute_tool(defn: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    """Run a custom tool definition directly (used by Ops API test runner & confirm)."""
    filled = _fill_defaults(defn, args)
    t0 = time.time()
    t = defn.get("type", "http")
    try:
        if t == "http":
            res = _run_http(defn, filled)
        elif t == "transform":
            res = _run_transform(defn, filled)
        elif t == "shell":
            res = _run_shell(defn, filled)
        else:
            res = {"ok": False, "error": f"Unknown tool type: {t}"}
    except Exception as exc:
        res = {"ok": False, "error": str(exc)}
    res["elapsed_ms"] = int((time.time() - t0) * 1000)
    return res


def test_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
    defn = get_tool(name)
    if defn is None:
        raise KeyError(f"Custom tool '{name}' not found.")
    return execute_tool(defn, args)


# -- Module contract for dhiyami_brain.py ----------------------------------------


def get_tools() -> list[dict[str, Any]]:
    return [_to_openai_schema(item) for item in list_tools(include_disabled=False)]


def get_names() -> set[str]:
    return {item["name"] for item in list_tools(include_disabled=False)}


def has_tool(name: str) -> bool:
    return name in get_names()


# Static snapshots kept for backwards compatibility with any caller reading .TOOLS / .NAMES
TOOLS: list[dict[str, Any]] = []
NAMES: set[str] = set()


def run(name: str, args: dict[str, Any], said: str = "") -> Any:  # noqa: ARG001
    defn = get_tool(name)
    if defn is None or not defn.get("enabled", True):
        return f"Custom tool '{name}' is not available or disabled."
    if defn.get("needs_confirm"):
        preview = json.dumps(args or {}, ensure_ascii=False)[:180]
        return {
            "confirm": f"Run custom tool {defn.get('display_name', name)} with {preview}?",
            "action": "custom_run",
            "args": {"name": name, "args": args or {}},
        }
    out = execute_tool(defn, args or {})
    if defn.get("type") == "http":
        return {"untrusted": f"custom HTTP tool '{name}'", "data": out}
    return json.dumps(out, ensure_ascii=False, default=str)


def execute(action: str, args: dict[str, Any]) -> str:
    if action != "custom_run":
        return "Unknown custom tool action."
    name = str(args.get("name", ""))
    defn = get_tool(name)
    if defn is None:
        return f"Custom tool '{name}' no longer exists."
    out = execute_tool(defn, args.get("args") or {})
    return json.dumps(out, ensure_ascii=False, default=str)
