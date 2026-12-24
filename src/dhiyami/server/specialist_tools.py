"""Professional Developer, AI/ML Research, and Cybersecurity (Defensive) tools.

Follows Dhiyami's standard tool module interface (``TOOLS``, ``NAMES``, ``run``)
so every capability works both from the voice/chat brain and interactively from
the Web Operations Dashboard (``/v1/ops/specialist/run``).

Safety posture:
- Pure read-only / local analysis / defensive security auditing by default.
- Never executes arbitrary user code (uses ``ast.parse`` for Python analysis).
- Secret-looking files (.env, *.pem, id_rsa, credentials, etc.) are refused.
- JWT decoding happens 100% locally and never transmits tokens externally.
- External lookups (arXiv, Hugging Face, NVD CVE) are read-only public APIs.
"""

from __future__ import annotations

import ast
import base64
import hashlib
import hmac
import ipaddress
import json
import logging
import os
import re
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

_IGNORE_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    "target",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
}
_SECRET_NAME_RE = re.compile(
    r"(?i)(\.env($|\.)|id_rsa|id_ed25519|\.pem$|\.key$|\.p12$|\.pfx$|"
    r"credentials|secrets?\.json|cloud-keys\.env|\.netrc|\.npmrc)"
)
_MAX_FILE_BYTES = 2_000_000
_TIMEOUT = 15


def _looks_secret(path: Path) -> bool:
    return bool(_SECRET_NAME_RE.search(path.name))


def _fn(
    name: str,
    desc: str,
    props: dict[str, Any] | None = None,
    required: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": desc,
            "parameters": {
                "type": "object",
                "properties": props or {},
                **({"required": required} if required else {}),
            },
        },
    }


_S = {"type": "string"}
_I = {"type": "integer"}
_B = {"type": "boolean"}

TOOLS: list[dict[str, Any]] = [
    _fn(
        "code_search",
        "Search files in a workspace directory for a regex or literal text pattern (skips .git, node_modules, .venv, and secret files).",
        {
            "pattern": _S,
            "path": _S,
            "glob": _S,
            "max_results": _I,
            "case_sensitive": _B,
        },
        ["pattern"],
    ),
    _fn(
        "code_read",
        "Read a slice of a source file with line numbers (bounded length, refuses secret files).",
        {"path": _S, "start_line": _I, "end_line": _I},
        ["path"],
    ),
    _fn(
        "git_inspect",
        "Read-only git inspection (action: status, diff, log, branch) for a repository directory.",
        {"action": _S, "path": _S, "limit": _I},
        ["action"],
    ),
    _fn(
        "python_check",
        "Safely syntax-check and analyze Python code or a file via AST (no execution): reports errors, imports, classes, functions, complexity estimate.",
        {"code": _S, "path": _S},
    ),
    _fn(
        "arxiv_search",
        "Search arXiv for AI/ML, cybersecurity, systems, and computer science papers (titles, authors, dates, abstracts, PDF links).",
        {"query": _S, "max_results": _I, "category": _S},
        ["query"],
    ),
    _fn(
        "hf_model_search",
        "Search Hugging Face Hub for open-source AI/ML models by keyword or task (downloads, likes, pipeline tag, library).",
        {"query": _S, "limit": _I, "sort": _S},
        ["query"],
    ),
    _fn(
        "ml_calc",
        "Estimate LLM/Transformer VRAM, KV-cache memory, optimizer states, and training FLOPs for a given model size and context length.",
        {
            "params_b": {"type": "number", "description": "Model size in billions of parameters (e.g. 7, 8, 70)."},
            "precision": {"type": "string", "description": "fp32, fp16, bf16, int8, or int4."},
            "context_length": _I,
            "batch_size": _I,
            "layers": _I,
            "hidden_size": _I,
            "training": _B,
        },
        ["params_b"],
    ),
    _fn(
        "cve_lookup",
        "Look up vulnerability details from the public NVD CVE v2.0 API by CVE ID (e.g. CVE-2024-3094) or keyword.",
        {"cve_id": _S, "keyword": _S, "limit": _I},
    ),
    _fn(
        "security_audit_code",
        "Run a static defensive security audit on a code snippet or file path. Flags hardcoded secrets, eval/exec, shell=True, SQLi patterns, insecure deserialization, weak crypto, and SSRF risks with CWE hints.",
        {"code": _S, "path": _S, "language": _S},
    ),
    _fn(
        "hash_analyze",
        "Either compute hashes (sha256, sha512, blake2b, sha1, md5) of text, OR identify probable hash algorithms from an existing hash string.",
        {"text": _S, "hash_value": _S, "algorithm": _S, "hmac_key": _S},
    ),
    _fn(
        "jwt_decode",
        "Locally decode and inspect a JWT header/payload for algorithm warnings (e.g. alg=none) and expiry status. Never sends the token anywhere.",
        {"token": _S},
        ["token"],
    ),
    _fn(
        "subnet_calc",
        "Calculate IPv4/IPv6 CIDR network details: network, broadcast, netmask, wildcard, usable host range, total addresses, and scope.",
        {"cidr": _S},
        ["cidr"],
    ),
]

NAMES: set[str] = {t["function"]["name"] for t in TOOLS}

TOOL_METADATA: dict[str, dict[str, str]] = {
    "code_search": {"category": "coder", "risk": "low", "summary": "Workspace regex/text search"},
    "code_read": {"category": "coder", "risk": "low", "summary": "Bounded file viewer"},
    "git_inspect": {"category": "coder", "risk": "low", "summary": "Read-only git status/diff/log"},
    "python_check": {"category": "coder", "risk": "low", "summary": "AST syntax & complexity analyzer"},
    "arxiv_search": {"category": "aiml", "risk": "low", "summary": "Live arXiv research paper search"},
    "hf_model_search": {"category": "aiml", "risk": "low", "summary": "Hugging Face Hub model lookup"},
    "ml_calc": {"category": "aiml", "risk": "low", "summary": "VRAM, KV-cache & FLOPs estimator"},
    "cve_lookup": {"category": "cyber", "risk": "low", "summary": "NVD CVE v2.0 lookup"},
    "security_audit_code": {"category": "cyber", "risk": "low", "summary": "Static SAST / CWE code audit"},
    "hash_analyze": {"category": "cyber", "risk": "low", "summary": "Hash generator & identifier"},
    "jwt_decode": {"category": "cyber", "risk": "low", "summary": "Local JWT inspector"},
    "subnet_calc": {"category": "cyber", "risk": "low", "summary": "IPv4/IPv6 CIDR calculator"},
}


def _http_get(url: str, *, timeout: int = _TIMEOUT, headers: dict[str, str] | None = None) -> bytes:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Dhiyami-Researcher/1.0", **(headers or {})},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(2_000_000)


# -- Coder / Developer tools ----------------------------------------------------


def _resolve_root(raw_path: str | None) -> Path:
    base = Path(raw_path).expanduser() if raw_path else Path.cwd()
    return base.resolve()


def code_search(
    pattern: str,
    path: str | None = None,
    glob: str | None = None,
    max_results: int = 40,
    case_sensitive: bool = False,
) -> dict[str, Any]:
    if not pattern:
        return {"ok": False, "error": "pattern is required."}
    root = _resolve_root(path)
    if not root.exists():
        return {"ok": False, "error": f"Path not found: {root}"}
    flags = 0 if case_sensitive else re.IGNORECASE
    try:
        rx = re.compile(pattern, flags)
    except re.error as exc:
        return {"ok": False, "error": f"Invalid regex: {exc}"}

    max_results = max(1, min(200, int(max_results or 40)))
    hits: list[dict[str, Any]] = []
    scanned = 0

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in sorted(dirnames) if d not in _IGNORE_DIRS]
        for fname in sorted(filenames):
            fpath = Path(dirpath) / fname
            if _looks_secret(fpath):
                continue
            if glob and not fpath.match(glob):
                continue
            try:
                if fpath.stat().st_size > _MAX_FILE_BYTES:
                    continue
                content = fpath.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            scanned += 1
            for lineno, line in enumerate(content.splitlines(), 1):
                if rx.search(line):
                    rel = str(fpath.relative_to(root)) if fpath.is_relative_to(root) else str(fpath)
                    hits.append({"file": rel, "line": lineno, "text": line.strip()[:220]})
                    if len(hits) >= max_results:
                        return {
                            "ok": True,
                            "root": str(root),
                            "scanned_files": scanned,
                            "truncated": True,
                            "matches": hits,
                        }
    return {
        "ok": True,
        "root": str(root),
        "scanned_files": scanned,
        "truncated": False,
        "matches": hits,
    }


def code_read(path: str, start_line: int = 1, end_line: int = 200) -> dict[str, Any]:
    target = Path(path).expanduser().resolve()
    if not target.exists() or not target.is_file():
        return {"ok": False, "error": f"File not found: {target}"}
    if _looks_secret(target):
        return {"ok": False, "error": f"Refused to read secret-looking file: {target.name}"}
    try:
        lines = target.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError as exc:
        return {"ok": False, "error": str(exc)}
    start = max(1, int(start_line or 1))
    end = min(len(lines), max(start, min(start + 399, int(end_line or start + 199))))
    numbered = "\n".join(f"{i:4d} | {lines[i - 1]}" for i in range(start, end + 1))
    return {
        "ok": True,
        "path": str(target),
        "total_lines": len(lines),
        "start_line": start,
        "end_line": end,
        "content": numbered,
    }


def git_inspect(action: str, path: str | None = None, limit: int = 10) -> dict[str, Any]:
    act = (action or "status").strip().lower()
    cwd = str(_resolve_root(path))
    limit = max(1, min(50, int(limit or 10)))
    if act == "status":
        argv = ["git", "status", "--short", "--branch"]
    elif act == "diff":
        argv = ["git", "diff", "--stat"]
    elif act == "diff_full":
        argv = ["git", "diff"]
    elif act == "log":
        argv = ["git", "log", f"-n{limit}", "--oneline", "--decorate"]
    elif act == "branch":
        argv = ["git", "branch", "-vv"]
    else:
        return {"ok": False, "error": "Unsupported action. Use status, diff, diff_full, log, or branch."}
    try:
        proc = subprocess.run(argv, cwd=cwd, capture_output=True, text=True, timeout=10)
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    return {
        "ok": proc.returncode == 0,
        "action": act,
        "cwd": cwd,
        "output": (proc.stdout or proc.stderr or "").strip()[:12_000],
    }


def python_check(code: str | None = None, path: str | None = None) -> dict[str, Any]:
    source = code or ""
    label = "<snippet>"
    if path and not source:
        target = Path(path).expanduser().resolve()
        if not target.exists():
            return {"ok": False, "error": f"File not found: {target}"}
        if _looks_secret(target):
            return {"ok": False, "error": "Refused to read secret-looking file."}
        source = target.read_text(encoding="utf-8", errors="replace")
        label = str(target)
    if not source.strip():
        return {"ok": False, "error": "Provide either 'code' or 'path'."}

    try:
        tree = ast.parse(source, filename=label)
    except SyntaxError as exc:
        return {
            "ok": False,
            "valid": False,
            "file": label,
            "error": exc.msg,
            "line": exc.lineno,
            "offset": exc.offset,
            "text": (exc.text or "").rstrip(),
        }

    imports: list[str] = []
    classes: list[dict[str, Any]] = []
    functions: list[dict[str, Any]] = []
    branch_nodes = 0

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imports.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            imports.append(mod)
        elif isinstance(node, (ast.If, ast.For, ast.AsyncFor, ast.While, ast.ExceptHandler, ast.With, ast.IfExp)):
            branch_nodes += 1

    for node in tree.body:
        if isinstance(node, ast.ClassDef):
            methods = [n.name for n in node.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]
            classes.append({"name": node.name, "line": node.lineno, "methods": methods})
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            functions.append(
                {
                    "name": node.name,
                    "line": node.lineno,
                    "async": isinstance(node, ast.AsyncFunctionDef),
                    "args": [a.arg for a in node.args.args],
                }
            )

    return {
        "ok": True,
        "valid": True,
        "file": label,
        "lines": len(source.splitlines()),
        "complexity_estimate": 1 + branch_nodes,
        "imports": sorted(set(i for i in imports if i)),
        "classes": classes,
        "functions": functions,
    }


# -- AI / ML Research tools -----------------------------------------------------


def arxiv_search(query: str, max_results: int = 6, category: str | None = None) -> dict[str, Any]:
    if not query.strip():
        return {"ok": False, "error": "query is required."}
    n = max(1, min(15, int(max_results or 6)))
    terms = f"all:{query.strip()}"
    if category and category.strip():
        terms = f"cat:{category.strip()} AND ({terms})"
    params = urllib.parse.urlencode(
        {
            "search_query": terms,
            "start": 0,
            "max_results": n,
            "sortBy": "submittedDate",
            "sortOrder": "descending",
        }
    )
    url = f"https://export.arxiv.org/api/query?{params}"
    try:
        xml_bytes = _http_get(url)
        root = ET.fromstring(xml_bytes)
    except Exception as exc:
        return {"ok": False, "error": f"arXiv lookup failed: {exc}"}

    ns = {"a": "http://www.w3.org/2005/Atom"}
    papers: list[dict[str, Any]] = []
    for entry in root.findall("a:entry", ns):
        title = " ".join((entry.findtext("a:title", default="", namespaces=ns)).split())
        summary = " ".join((entry.findtext("a:summary", default="", namespaces=ns)).split())
        published = entry.findtext("a:published", default="", namespaces=ns)[:10]
        entry_id = entry.findtext("a:id", default="", namespaces=ns)
        authors = [
            a.findtext("a:name", default="", namespaces=ns)
            for a in entry.findall("a:author", ns)
        ]
        pdf_url = ""
        for link in entry.findall("a:link", ns):
            if link.attrib.get("title") == "pdf":
                pdf_url = link.attrib.get("href", "")
        papers.append(
            {
                "title": title,
                "authors": authors[:5],
                "published": published,
                "url": entry_id,
                "pdf": pdf_url,
                "summary": summary[:420],
            }
        )
    return {"ok": True, "query": query, "count": len(papers), "papers": papers}


def hf_model_search(query: str, limit: int = 8, sort: str = "downloads") -> dict[str, Any]:
    if not query.strip():
        return {"ok": False, "error": "query is required."}
    n = max(1, min(20, int(limit or 8)))
    sort_by = sort if sort in ("downloads", "likes", "lastModified", "trendingScore") else "downloads"
    params = urllib.parse.urlencode({"search": query.strip(), "limit": n, "sort": sort_by, "direction": -1})
    url = f"https://huggingface.co/api/models?{params}"
    try:
        data = json.loads(_http_get(url).decode("utf-8", errors="replace"))
    except Exception as exc:
        return {"ok": False, "error": f"Hugging Face lookup failed: {exc}"}
    models = [
        {
            "id": m.get("id") or m.get("modelId"),
            "pipeline_tag": m.get("pipeline_tag"),
            "downloads": m.get("downloads", 0),
            "likes": m.get("likes", 0),
            "library": m.get("library_name"),
            "url": f"https://huggingface.co/{m.get('id', '')}",
        }
        for m in (data if isinstance(data, list) else [])
    ]
    return {"ok": True, "query": query, "count": len(models), "models": models}


def ml_calc(
    params_b: float,
    precision: str = "bf16",
    context_length: int = 4096,
    batch_size: int = 1,
    layers: int | None = None,
    hidden_size: int | None = None,
    training: bool = False,
) -> dict[str, Any]:
    p = float(params_b)
    if p <= 0:
        return {"ok": False, "error": "params_b must be > 0."}
    prec = (precision or "bf16").lower().strip()
    bytes_map = {"fp32": 4.0, "fp16": 2.0, "bf16": 2.0, "int8": 1.0, "fp8": 1.0, "int4": 0.5}
    if prec not in bytes_map:
        return {"ok": False, "error": f"Unsupported precision '{precision}'. Use fp32/fp16/bf16/int8/fp8/int4."}

    b_per_param = bytes_map[prec]
    ctx = max(1, int(context_length or 4096))
    bs = max(1, int(batch_size or 1))
    # Reasonable transformer heuristics when exact arch isn't provided
    n_layers = int(layers) if layers else max(12, round(12 + (p ** 0.5) * 3.8))
    d_model = int(hidden_size) if hidden_size else max(768, round((p * 1e9 / max(1, n_layers * 12)) ** 0.5 / 128) * 128)

    weights_gb = (p * 1e9 * b_per_param) / (1024 ** 3)
    # KV cache: 2 (K+V) * layers * hidden_size * batch * seq * bytes (fp16/bf16 KV default)
    kv_bytes = 2.0 if prec in ("fp32", "fp16", "bf16") else 2.0
    kv_cache_gb = (2 * n_layers * d_model * bs * ctx * kv_bytes) / (1024 ** 3)
    overhead_gb = max(0.5, weights_gb * 0.12)
    inference_total_gb = weights_gb + kv_cache_gb + overhead_gb

    result: dict[str, Any] = {
        "ok": True,
        "params_b": p,
        "precision": prec,
        "context_length": ctx,
        "batch_size": bs,
        "assumed_layers": n_layers,
        "assumed_hidden_size": d_model,
        "weights_gb": round(weights_gb, 2),
        "kv_cache_gb": round(kv_cache_gb, 2),
        "runtime_overhead_gb": round(overhead_gb, 2),
        "inference_vram_gb": round(inference_total_gb, 2),
        "weight_vram_by_precision_gb": {
            k: round((p * 1e9 * v) / (1024 ** 3), 2) for k, v in bytes_map.items()
        },
        "inference_flops_per_token_gflops": round(2 * p, 2),
    }

    if training:
        # Mixed-precision AdamW baseline: weights (2B) + grads (2B) + fp32 master+m+v (12B) = 16B/param
        adam_state_gb = (p * 1e9 * 16.0) / (1024 ** 3)
        act_gb = (2 * n_layers * d_model * bs * ctx * 2.0 * 4) / (1024 ** 3)
        train_total_gb = adam_state_gb + act_gb
        result["training"] = {
            "adamw_mixed_precision_states_gb": round(adam_state_gb, 2),
            "approx_activations_gb": round(act_gb, 2),
            "estimated_total_vram_gb": round(train_total_gb, 2),
            "flops_per_step_tflops": round((6 * p * 1e9 * bs * ctx) / 1e12, 2),
        }
    return result


# -- Cybersecurity (Defensive / Authorized) tools -------------------------------


def cve_lookup(cve_id: str | None = None, keyword: str | None = None, limit: int = 5) -> dict[str, Any]:
    if not (cve_id or keyword):
        return {"ok": False, "error": "Provide cve_id (e.g. CVE-2024-3094) or keyword."}
    params: dict[str, Any] = {}
    if cve_id:
        cid = cve_id.strip().upper()
        if not re.match(r"^CVE-\d{4}-\d{4,}$", cid):
            return {"ok": False, "error": f"Invalid CVE ID format: '{cve_id}'."}
        params["cveId"] = cid
    else:
        params["keywordSearch"] = str(keyword).strip()
        params["resultsPerPage"] = max(1, min(15, int(limit or 5)))

    url = f"https://services.nvd.nist.gov/rest/json/cves/2.0?{urllib.parse.urlencode(params)}"
    try:
        data = json.loads(_http_get(url, timeout=20).decode("utf-8", errors="replace"))
    except Exception as exc:
        return {"ok": False, "error": f"NVD lookup failed: {exc}"}

    items: list[dict[str, Any]] = []
    for entry in data.get("vulnerabilities", []):
        cve = entry.get("cve", {})
        descs = cve.get("descriptions", [])
        desc = next((d.get("value", "") for d in descs if d.get("lang") == "en"), "")
        metrics = cve.get("metrics", {})
        cvss_score = None
        severity = "UNKNOWN"
        for key in ("cvssMetricV31", "cvssMetricV30", "cvssMetricV40", "cvssMetricV2"):
            m_list = metrics.get(key)
            if m_list:
                cvss_data = m_list[0].get("cvssData", {})
                cvss_score = cvss_data.get("baseScore")
                severity = cvss_data.get("baseSeverity") or m_list[0].get("baseSeverity") or "UNKNOWN"
                break
        cwes = []
        for w in cve.get("weaknesses", []):
            for wd in w.get("description", []):
                val = wd.get("value", "")
                if val and val != "NVD-CWE-noinfo":
                    cwes.append(val)
        items.append(
            {
                "id": cve.get("id"),
                "published": (cve.get("published") or "")[:10],
                "cvss": cvss_score,
                "severity": severity,
                "cwes": sorted(set(cwes)),
                "description": desc[:480],
                "references": [r.get("url") for r in cve.get("references", [])[:3] if r.get("url")],
            }
        )
    return {"ok": True, "count": len(items), "cves": items}


_AUDIT_RULES: list[dict[str, Any]] = [
    {
        "id": "SEC-001",
        "severity": "critical",
        "cwe": "CWE-798",
        "title": "Potential hardcoded secret or API key",
        "pattern": re.compile(
            r"(?i)(api[_-]?key|secret|password|passwd|access[_-]?token|private[_-]?key)\s*[:=]\s*['\"][A-Za-z0-9/+_\-]{12,}['\"]"
        ),
        "remediation": "Move secrets into environment variables or a secret manager; rotate exposed credentials.",
    },
    {
        "id": "SEC-002",
        "severity": "high",
        "cwe": "CWE-94",
        "title": "Dynamic code execution (eval / exec)",
        "pattern": re.compile(r"\b(eval|exec)\s*\("),
        "remediation": "Avoid eval/exec on untrusted input; use ast.literal_eval or an explicit AST allowlist.",
    },
    {
        "id": "SEC-003",
        "severity": "high",
        "cwe": "CWE-78",
        "title": "Command execution with shell=True or os.system",
        "pattern": re.compile(r"(subprocess\.[a-zA-Z_]+\([^)]*shell\s*=\s*True|\bos\.system\s*\()"),
        "remediation": "Pass an argument list with shell=False and validate all external inputs.",
    },
    {
        "id": "SEC-004",
        "severity": "high",
        "cwe": "CWE-502",
        "title": "Insecure deserialization (pickle / unsafe yaml.load)",
        "pattern": re.compile(r"(\bpickle\.loads?\s*\(|\byaml\.load\s*\((?![^)]*SafeLoader))"),
        "remediation": "Use JSON or yaml.safe_load instead of pickle or raw yaml.load on untrusted data.",
    },
    {
        "id": "SEC-005",
        "severity": "high",
        "cwe": "CWE-89",
        "title": "Possible SQL injection via string interpolation",
        "pattern": re.compile(r"(?i)(execute|query)\s*\(\s*(f['\"]|['\"][^'\"]*\s*(\+|%|\.format))"),
        "remediation": "Use parameterized queries / prepared statements instead of string concatenation.",
    },
    {
        "id": "SEC-006",
        "severity": "medium",
        "cwe": "CWE-327",
        "title": "Weak cryptographic hash (MD5 / SHA-1)",
        "pattern": re.compile(r"(?i)(hashlib\.(md5|sha1)\s*\(|\bcreateHash\(\s*['\"](md5|sha1)['\"])"),
        "remediation": "Use SHA-256, SHA-512, or BLAKE2b for integrity; Argon2id/scrypt/bcrypt for passwords.",
    },
    {
        "id": "SEC-007",
        "severity": "medium",
        "cwe": "CWE-295",
        "title": "TLS certificate verification disabled",
        "pattern": re.compile(r"(verify\s*=\s*False|rejectUnauthorized\s*:\s*false)"),
        "remediation": "Keep TLS certificate verification enabled; configure custom CA bundles if needed.",
    },
    {
        "id": "SEC-008",
        "severity": "high",
        "cwe": "CWE-79",
        "title": "Potential DOM XSS sink (innerHTML / dangerouslySetInnerHTML)",
        "pattern": re.compile(r"(dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write\s*\()"),
        "remediation": "Prefer safe text rendering or sanitize HTML strictly with DOMPurify.",
    },
    {
        "id": "SEC-009",
        "severity": "medium",
        "cwe": "CWE-918",
        "title": "Unbounded HTTP request (missing timeout)",
        "pattern": re.compile(r"\brequests\.(get|post|put|delete|patch)\s*\([^)\n]*(?<!timeout=)\)"),
        "remediation": "Always specify an explicit timeout and validate outbound URLs against SSRF.",
    },
]


def security_audit_code(
    code: str | None = None,
    path: str | None = None,
    language: str | None = None,  # noqa: ARG001
) -> dict[str, Any]:
    source = code or ""
    label = "<snippet>"
    if path and not source:
        target = Path(path).expanduser().resolve()
        if not target.exists():
            return {"ok": False, "error": f"File not found: {target}"}
        if _looks_secret(target):
            return {"ok": False, "error": "Refused to read secret-looking file."}
        source = target.read_text(encoding="utf-8", errors="replace")
        label = str(target)
    if not source.strip():
        return {"ok": False, "error": "Provide either 'code' or 'path'."}

    findings: list[dict[str, Any]] = []
    for lineno, line in enumerate(source.splitlines(), 1):
        stripped = line.strip()
        if not stripped or stripped.startswith(("#", "//")):
            continue
        for rule in _AUDIT_RULES:
            if rule["pattern"].search(line):
                if rule["id"] == "SEC-009" and "timeout" in line:
                    continue
                findings.append(
                    {
                        "rule_id": rule["id"],
                        "severity": rule["severity"],
                        "cwe": rule["cwe"],
                        "title": rule["title"],
                        "line": lineno,
                        "snippet": stripped[:180],
                        "remediation": rule["remediation"],
                    }
                )

    counts = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for f in findings:
        counts[f["severity"]] = counts.get(f["severity"], 0) + 1
    score = max(0, 100 - counts["critical"] * 28 - counts["high"] * 18 - counts["medium"] * 8 - counts["low"] * 3)
    return {
        "ok": True,
        "target": label,
        "lines_scanned": len(source.splitlines()),
        "security_score": score,
        "counts": counts,
        "findings": findings,
    }


def _identify_hash(hv: str) -> list[str]:
    h = hv.strip()
    if h.startswith(("$2a$", "$2b$", "$2y$")):
        return ["bcrypt"]
    if h.startswith("$argon2"):
        return ["Argon2"]
    if h.startswith("$6$"):
        return ["SHA-512 crypt"]
    if h.startswith("$5$"):
        return ["SHA-256 crypt"]
    if re.fullmatch(r"[0-9a-fA-F]+", h):
        lengths = {
            32: ["MD5", "NTLM", "MD4"],
            40: ["SHA-1", "RIPEMD-160"],
            56: ["SHA-224", "SHA3-224"],
            64: ["SHA-256", "SHA3-256", "BLAKE2s"],
            96: ["SHA-384", "SHA3-384"],
            128: ["SHA-512", "SHA3-512", "BLAKE2b"],
        }
        return lengths.get(len(h), [f"Unknown hex digest ({len(h)} chars / {len(h) * 4} bits)"])
    return ["Unrecognized hash format"]


def hash_analyze(
    text: str | None = None,
    hash_value: str | None = None,
    algorithm: str = "sha256",
    hmac_key: str | None = None,
) -> dict[str, Any]:
    if hash_value and not text:
        hv = hash_value.strip()
        return {
            "ok": True,
            "mode": "identify",
            "length": len(hv),
            "candidates": _identify_hash(hv),
        }
    if text is None:
        return {"ok": False, "error": "Provide 'text' to hash or 'hash_value' to identify."}
    alg = (algorithm or "sha256").lower().strip()
    allowed = {"sha256", "sha512", "blake2b", "blake2s", "sha3_256", "sha1", "md5"}
    if alg not in allowed:
        return {"ok": False, "error": f"Unsupported algorithm. Choose from: {sorted(allowed)}."}
    raw = text.encode("utf-8")
    if hmac_key:
        digest = hmac.new(hmac_key.encode("utf-8"), raw, alg).hexdigest()
        return {"ok": True, "mode": "hmac", "algorithm": alg, "digest": digest}
    all_digests = {
        "sha256": hashlib.sha256(raw).hexdigest(),
        "sha512": hashlib.sha512(raw).hexdigest(),
        "blake2b": hashlib.blake2b(raw).hexdigest(),
        "sha1": hashlib.sha1(raw).hexdigest(),  # noqa: S324
        "md5": hashlib.md5(raw).hexdigest(),  # noqa: S324
    }
    selected = hashlib.new(alg, raw).hexdigest()
    return {"ok": True, "mode": "digest", "algorithm": alg, "digest": selected, "all": all_digests}


def _b64url_decode(segment: str) -> bytes:
    pad = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + pad)


def jwt_decode(token: str) -> dict[str, Any]:
    raw = (token or "").strip()
    if raw.lower().startswith("bearer "):
        raw = raw[7:].strip()
    parts = raw.split(".")
    if len(parts) != 3:
        return {"ok": False, "error": "JWT must have exactly 3 dot-separated segments."}
    try:
        header = json.loads(_b64url_decode(parts[0]).decode("utf-8"))
        payload = json.loads(_b64url_decode(parts[1]).decode("utf-8"))
    except Exception as exc:
        return {"ok": False, "error": f"Could not decode JWT: {exc}"}

    warnings: list[str] = []
    alg = str(header.get("alg", ""))
    if alg.lower() == "none" or not alg:
        warnings.append("CRITICAL: alg='none' or missing — unsigned token vulnerability (CWE-347).")
    elif alg.upper().startswith("HS"):
        warnings.append("Symmetric HMAC algorithm (HS*): ensure strong secret key & prevent algorithm confusion.")

    now = int(datetime.now(timezone.utc).timestamp())
    exp = payload.get("exp")
    expired = None
    exp_iso = None
    if isinstance(exp, (int, float)):
        expired = exp < now
        exp_iso = datetime.fromtimestamp(exp, tz=timezone.utc).isoformat()
        if expired:
            warnings.append("Token is EXPIRED.")
    elif exp is None:
        warnings.append("No 'exp' claim present — token does not expire.")

    return {
        "ok": True,
        "header": header,
        "payload": payload,
        "signature_present": bool(parts[2]),
        "expired": expired,
        "exp_utc": exp_iso,
        "warnings": warnings,
        "note": "Decoded locally without signature verification.",
    }


def subnet_calc(cidr: str) -> dict[str, Any]:
    try:
        net = ipaddress.ip_network((cidr or "").strip(), strict=False)
    except ValueError as exc:
        return {"ok": False, "error": f"Invalid CIDR: {exc}"}
    if isinstance(net, ipaddress.IPv4Network):
        first_usable = str(net.network_address + 1) if net.num_addresses > 2 else str(net.network_address)
        last_usable = str(net.broadcast_address - 1) if net.num_addresses > 2 else str(net.broadcast_address)
        usable = max(0, net.num_addresses - 2) if net.prefixlen <= 30 else net.num_addresses
        return {
            "ok": True,
            "version": 4,
            "cidr": str(net),
            "network": str(net.network_address),
            "broadcast": str(net.broadcast_address),
            "netmask": str(net.netmask),
            "wildcard": str(net.hostmask),
            "first_usable": first_usable,
            "last_usable": last_usable,
            "total_addresses": net.num_addresses,
            "usable_hosts": usable,
            "is_private": net.is_private,
            "is_global": net.is_global,
            "is_loopback": net.is_loopback,
        }
    return {
        "ok": True,
        "version": 6,
        "cidr": str(net),
        "network": str(net.network_address),
        "prefixlen": net.prefixlen,
        "total_addresses": str(net.num_addresses),
        "is_private": net.is_private,
        "is_global": net.is_global,
        "is_loopback": net.is_loopback,
    }


# -- Dispatcher -----------------------------------------------------------------


def run_structured(name: str, args: dict[str, Any]) -> dict[str, Any]:
    a = args or {}
    if name == "code_search":
        return code_search(
            str(a.get("pattern", "")),
            a.get("path"),
            a.get("glob"),
            int(a.get("max_results") or 40),
            bool(a.get("case_sensitive", False)),
        )
    if name == "code_read":
        return code_read(str(a.get("path", "")), int(a.get("start_line") or 1), int(a.get("end_line") or 200))
    if name == "git_inspect":
        return git_inspect(str(a.get("action", "status")), a.get("path"), int(a.get("limit") or 10))
    if name == "python_check":
        return python_check(a.get("code"), a.get("path"))
    if name == "arxiv_search":
        return arxiv_search(str(a.get("query", "")), int(a.get("max_results") or 6), a.get("category"))
    if name == "hf_model_search":
        return hf_model_search(str(a.get("query", "")), int(a.get("limit") or 8), str(a.get("sort") or "downloads"))
    if name == "ml_calc":
        return ml_calc(
            float(a.get("params_b") or 0),
            str(a.get("precision") or "bf16"),
            int(a.get("context_length") or 4096),
            int(a.get("batch_size") or 1),
            a.get("layers"),
            a.get("hidden_size"),
            bool(a.get("training", False)),
        )
    if name == "cve_lookup":
        return cve_lookup(a.get("cve_id"), a.get("keyword"), int(a.get("limit") or 5))
    if name == "security_audit_code":
        return security_audit_code(a.get("code"), a.get("path"), a.get("language"))
    if name == "hash_analyze":
        return hash_analyze(a.get("text"), a.get("hash_value"), str(a.get("algorithm") or "sha256"), a.get("hmac_key"))
    if name == "jwt_decode":
        return jwt_decode(str(a.get("token", "")))
    if name == "subnet_calc":
        return subnet_calc(str(a.get("cidr", "")))
    return {"ok": False, "error": f"Unknown specialist tool: {name}"}


def run(name: str, args: dict[str, Any], said: str = "") -> Any:  # noqa: ARG001
    res = run_structured(name, args)
    if name in ("arxiv_search", "hf_model_search", "cve_lookup"):
        return {"untrusted": f"{name} public API", "data": res}
    if name in ("code_read", "code_search"):
        return {"untrusted": f"local file content via {name}", "data": res}
    return json.dumps(res, ensure_ascii=False, default=str)
