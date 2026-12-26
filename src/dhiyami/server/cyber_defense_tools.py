"""Defensive Cybersecurity, Local Network Monitoring & AI/LLM Security tools.

Strictly defensive, passive, and local-first tools designed for authorized
security assessments, blue-team monitoring, secure development, and AI/ML
safety evaluation (OWASP Top 10 & OWASP LLM Top 10).

- ``net_monitor``: Read-only snapshot of THIS machine's active listening ports
  and connections (no external scanning).
- ``http_header_audit``: Single passive HTTP HEAD/GET header check (with SSRF
  protection) that grades CSP, HSTS, X-Frame-Options, cookies, and leakage.
- ``tls_cert_inspect``: Passive TLS certificate inspection (issuer, SANs,
  protocol version, expiry countdown).
- ``llm_security_scan``: Static OWASP LLM Top 10 scanner for prompts & outputs
  (prompt injection, secret leakage, system-prompt extraction, excessive agency).
- ``dep_manifest_audit``: Offline dependency manifest analyzer (requirements.txt
  or package.json) flagging unpinned versions and risky source URLs.
- ``threat_model_check``: Generates a structured STRIDE threat matrix & defensive
  mitigations for a described system/component.
- ``security_report_builder``: Formats findings into a clean Markdown report.
"""

from __future__ import annotations

import ipaddress
import json
import logging
import math
import platform
import re
import socket
import ssl
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

_TIMEOUT = 10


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
        "net_monitor",
        "Read-only snapshot of THIS machine's own listening ports and active TCP connections (local monitoring only, flags 0.0.0.0/:: exposures).",
        {"include_established": _B, "limit": _I},
    ),
    _fn(
        "http_header_audit",
        "Single passive HTTP security-header audit for an authorized URL (checks CSP, HSTS, X-Frame-Options, Referrer-Policy, cookie flags, Server leakage; computes grade A-F).",
        {"url": _S, "allow_local": _B},
        ["url"],
    ),
    _fn(
        "tls_cert_inspect",
        "Passive TLS certificate inspection on one hostname (issuer, subject, SANs, protocol version, expiry days remaining).",
        {"hostname": _S, "port": _I},
        ["hostname"],
    ),
    _fn(
        "llm_security_scan",
        "Analyze a prompt, system prompt, or model output against OWASP LLM Top 10 risks (prompt injection, jailbreak phrasing, secret leakage, system-prompt extraction, excessive agency).",
        {"text": _S, "context": _S},
        ["text"],
    ),
    _fn(
        "dep_manifest_audit",
        "Audit a requirements.txt or package.json manifest (provided as text) for unpinned versions, risky git/http URLs, and produce a compact dependency summary.",
        {"manifest": _S, "kind": _S},
        ["manifest"],
    ),
    _fn(
        "threat_model_check",
        "Generate a structured STRIDE threat model checklist and defensive mitigations for a described architecture or feature.",
        {"system_description": _S, "components": {"type": "array", "items": _S}},
        ["system_description"],
    ),
    _fn(
        "security_report_builder",
        "Format authorized security assessment findings into a clean, structured Markdown report.",
        {
            "title": _S,
            "scope": _S,
            "findings": {"type": "array", "items": {"type": "object"}},
        },
        ["title", "findings"],
    ),
    _fn(
        "dns_posture_check",
        "Passive DNS & email-auth posture check for an authorized domain (A/AAAA resolution plus optional SPF/DMARC/CAA lookup via local dig/nslookup).",
        {"domain": _S},
        ["domain"],
    ),
    _fn(
        "log_anomaly_scan",
        "Defensive SOC log analyzer for pasted auth, web (nginx/Apache), or app logs. Flags brute-force bursts, SQLi/XSS/traversal probes, 4xx/5xx spikes, and suspicious agents.",
        {"logs": _S, "path": _S},
    ),
    _fn(
        "firewall_policy_review",
        "Review pasted firewall rules (ufw/iptables/ACL text) for overly permissive ALLOW ANY rules on sensitive ports (SSH, RDP, DBs) with hardening tips.",
        {"rules": _S},
        ["rules"],
    ),
    _fn(
        "password_policy_audit",
        "Locally audit password entropy & NIST SP 800-63B strength characteristics (never stored or transmitted) or evaluate a policy rule set.",
        {"sample": _S, "min_length": _I},
        ["sample"],
    ),
    _fn(
        "ai_redteam_checklist",
        "Generate an authorized defensive AI/ML evaluation checklist mapped to OWASP LLM Top 10 and MITRE ATLAS for a described agent/model app.",
        {"app_name": _S, "uses_tools": _B, "uses_rag": _B, "has_memory": _B},
        ["app_name"],
    ),
    _fn(
        "risk_cvss_estimator",
        "Calculate CVSS v3.1 base score and severity rating (FIRST.org formula) from AV, AC, PR, UI, S, C, I, A metrics.",
        {"av": _S, "ac": _S, "pr": _S, "ui": _S, "s": _S, "c": _S, "i": _S, "a": _S},
    ),
]

NAMES: set[str] = {t["function"]["name"] for t in TOOLS}

TOOL_METADATA: dict[str, dict[str, str]] = {
    "net_monitor": {"category": "cyber", "risk": "low", "summary": "Local listening ports & socket monitor"},
    "http_header_audit": {"category": "cyber", "risk": "low", "summary": "Passive HTTP security header grader"},
    "tls_cert_inspect": {"category": "cyber", "risk": "low", "summary": "Passive TLS certificate & expiry check"},
    "llm_security_scan": {"category": "cyber", "risk": "low", "summary": "OWASP LLM Top 10 prompt/output scanner"},
    "dep_manifest_audit": {"category": "cyber", "risk": "low", "summary": "Offline dependency & SBOM audit"},
    "threat_model_check": {"category": "cyber", "risk": "low", "summary": "STRIDE threat model generator"},
    "security_report_builder": {"category": "cyber", "risk": "low", "summary": "Authorized assessment Markdown report"},
    "dns_posture_check": {"category": "cyber", "risk": "low", "summary": "Passive DNS / SPF / DMARC posture check"},
    "log_anomaly_scan": {"category": "cyber", "risk": "low", "summary": "Blue-team SOC log anomaly detector"},
    "firewall_policy_review": {"category": "cyber", "risk": "low", "summary": "UFW / iptables ACL exposure reviewer"},
    "password_policy_audit": {"category": "cyber", "risk": "low", "summary": "Local NIST entropy & pattern check"},
    "ai_redteam_checklist": {"category": "cyber", "risk": "low", "summary": "OWASP LLM / MITRE ATLAS eval plan"},
    "risk_cvss_estimator": {"category": "cyber", "risk": "low", "summary": "CVSS v3.1 base score calculator"},
}


# -- Helpers --------------------------------------------------------------------


def _is_public_host(host: str) -> tuple[bool, str]:
    if not host:
        return False, "Missing hostname."
    if host.lower() in ("localhost", "ip6-localhost"):
        return False, "Loopback host blocked (set allow_local=true to inspect local dev services)."
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror as exc:
        return False, f"DNS resolution failed: {exc}"
    for info in infos:
        ip_str = info[4][0]
        try:
            ip = ipaddress.ip_address(ip_str)
        except ValueError:
            continue
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
            return False, f"Non-public address {ip_str} blocked (set allow_local=true to permit)."
    return True, ""


# -- 1. Local network posture monitor -------------------------------------------


_TCP_STATES = {
    "01": "ESTABLISHED",
    "02": "SYN_SENT",
    "03": "SYN_RECV",
    "04": "FIN_WAIT1",
    "05": "FIN_WAIT2",
    "06": "TIME_WAIT",
    "07": "CLOSE",
    "08": "CLOSE_WAIT",
    "09": "LAST_ACK",
    "0A": "LISTEN",
    "0B": "CLOSING",
}


def _decode_proc_addr(hex_addr: str) -> tuple[str, int]:
    ip_hex, port_hex = hex_addr.split(":")
    port = int(port_hex, 16)
    if len(ip_hex) == 8:
        octets = [str(int(ip_hex[i : i + 2], 16)) for i in (6, 4, 2, 0)]
        return ".".join(octets), port
    # IPv6 (little-endian 4-byte words)
    chunks = [ip_hex[i : i + 8] for i in range(0, 32, 8)]
    be = "".join("".join(reversed([c[j : j + 2] for j in range(0, 8, 2)])) for c in chunks)
    try:
        return str(ipaddress.IPv6Address(int(be, 16))), port
    except ValueError:
        return ip_hex, port


def net_monitor(include_established: bool = True, limit: int = 40) -> dict[str, Any]:
    cap = max(1, min(150, int(limit or 40)))
    sockets: list[dict[str, Any]] = []
    warnings: list[str] = []
    source = "unknown"

    if Path("/proc/net/tcp").exists():
        source = "/proc/net/tcp"
        for proto, ppath in (("tcp", "/proc/net/tcp"), ("tcp6", "/proc/net/tcp6")):
            p = Path(ppath)
            if not p.exists():
                continue
            try:
                lines = p.read_text(encoding="utf-8", errors="ignore").splitlines()[1:]
            except OSError:
                continue
            for line in lines:
                parts = line.split()
                if len(parts) < 4:
                    continue
                local_ip, local_port = _decode_proc_addr(parts[1])
                rem_ip, rem_port = _decode_proc_addr(parts[2])
                state = _TCP_STATES.get(parts[3], parts[3])
                if state != "LISTEN" and not (include_established and state == "ESTABLISHED"):
                    continue
                exposed = state == "LISTEN" and local_ip in ("0.0.0.0", "::")
                sockets.append(
                    {
                        "proto": proto,
                        "state": state,
                        "local": f"{local_ip}:{local_port}",
                        "local_port": local_port,
                        "remote": f"{rem_ip}:{rem_port}" if state != "LISTEN" else "*",
                        "exposed_all_interfaces": exposed,
                    }
                )
    else:
        source = "ss/netstat"
        cmd = ["netstat", "-ano"] if platform.system() == "Windows" else ["netstat", "-tuln"]
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=6)
            for line in (proc.stdout or "").splitlines():
                if "LISTEN" in line or (include_established and "ESTABLISHED" in line):
                    cols = line.split()
                    local = cols[1] if platform.system() == "Windows" and len(cols) > 1 else (cols[3] if len(cols) > 3 else line[:40])
                    state = "LISTEN" if "LISTEN" in line else "ESTABLISHED"
                    exposed = state == "LISTEN" and ("0.0.0.0:" in local or "[::]:" in local)
                    sockets.append(
                        {
                            "proto": cols[0].lower() if cols else "tcp",
                            "state": state,
                            "local": local,
                            "remote": "*",
                            "exposed_all_interfaces": exposed,
                        }
                    )
        except Exception as exc:
            return {"ok": False, "error": f"Local socket inspection unavailable: {exc}"}

    listening = [s for s in sockets if s["state"] == "LISTEN"]
    exposed_list = [s for s in listening if s.get("exposed_all_interfaces")]
    if exposed_list:
        warnings.append(
            f"{len(exposed_list)} listening socket(s) bound to all interfaces (0.0.0.0 / ::) — verify firewall rules."
        )

    sockets_sorted = sorted(sockets, key=lambda x: (0 if x["state"] == "LISTEN" else 1, x.get("local_port", 0)))[:cap]
    return {
        "ok": True,
        "source": source,
        "host": platform.node(),
        "platform": platform.system(),
        "listening_count": len(listening),
        "exposed_all_interfaces_count": len(exposed_list),
        "established_count": sum(1 for s in sockets if s["state"] == "ESTABLISHED"),
        "warnings": warnings,
        "sockets": sockets_sorted,
    }


# -- 2. Passive HTTP security header audit --------------------------------------


_HEADER_CHECKS = [
    ("content-security-policy", "Content-Security-Policy", 20, "Add a strict CSP to mitigate XSS and data injection."),
    ("strict-transport-security", "Strict-Transport-Security (HSTS)", 20, "Set HSTS with max-age>=31536000; includeSubDomains."),
    ("x-frame-options", "X-Frame-Options", 12, "Set DENY or SAMEORIGIN (or CSP frame-ancestors) to prevent clickjacking."),
    ("x-content-type-options", "X-Content-Type-Options", 12, "Set 'nosniff' to block MIME-type sniffing."),
    ("referrer-policy", "Referrer-Policy", 10, "Set 'strict-origin-when-cross-origin' or 'no-referrer'."),
    ("permissions-policy", "Permissions-Policy", 10, "Restrict unused browser APIs (camera, microphone, geolocation)."),
]


def http_header_audit(url: str, allow_local: bool = False) -> dict[str, Any]:
    raw_url = (url or "").strip()
    if not raw_url:
        return {"ok": False, "error": "url is required."}
    if not re.match(r"^https?://", raw_url, re.I):
        raw_url = "https://" + raw_url
    parsed = urllib.parse.urlparse(raw_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return {"ok": False, "error": "Invalid http/https URL."}
    if not allow_local:
        ok, err = _is_public_host(parsed.hostname)
        if not ok:
            return {"ok": False, "error": err}

    req = urllib.request.Request(
        raw_url,
        headers={"User-Agent": "Dhiyami-HeaderAudit/1.0"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=_TIMEOUT) as resp:
            status = resp.status
            hdrs = {k.lower(): v for k, v in resp.headers.items()}
            set_cookies = resp.headers.get_all("Set-Cookie") or []
    except urllib.error.HTTPError as exc:
        try:
            status = exc.code
            hdrs = {k.lower(): v for k, v in (exc.headers.items() if exc.headers else [])}
            set_cookies = exc.headers.get_all("Set-Cookie") if exc.headers else []
        finally:
            exc.close()
    except Exception as exc:
        return {"ok": False, "error": f"Request failed: {exc}"}

    score = 100
    checks: list[dict[str, Any]] = []
    if parsed.scheme != "https":
        score -= 16
        checks.append({"header": "HTTPS", "status": "fail", "detail": "Plain HTTP used — enable TLS."})

    for key, label, penalty, advice in _HEADER_CHECKS:
        val = hdrs.get(key)
        if val:
            checks.append({"header": label, "status": "pass", "value": val[:160]})
        else:
            score -= penalty
            checks.append({"header": label, "status": "missing", "detail": advice})

    for leak in ("server", "x-powered-by"):
        if hdrs.get(leak):
            score -= 4
            checks.append(
                {
                    "header": f"Leakage: {leak}",
                    "status": "warn",
                    "value": hdrs[leak][:80],
                    "detail": f"Consider suppressing verbose '{leak}' version banner.",
                }
            )

    for ck in set_cookies[:5]:
        low = ck.lower()
        name = ck.split("=", 1)[0].strip()
        missing_flags = [
            flag for flag in ("httponly", "secure", "samesite") if flag not in low
        ]
        if missing_flags:
            score -= 5
            checks.append(
                {
                    "header": f"Cookie '{name}'",
                    "status": "warn",
                    "detail": f"Missing cookie attribute(s): {', '.join(missing_flags)}",
                }
            )

    score = max(0, min(100, score))
    grade = "A+" if score >= 95 else "A" if score >= 85 else "B" if score >= 70 else "C" if score >= 55 else "D" if score >= 40 else "F"
    return {
        "ok": True,
        "url": raw_url,
        "status_code": status,
        "score": score,
        "grade": grade,
        "checks": checks,
    }


# -- 3. Passive TLS certificate inspection --------------------------------------


def tls_cert_inspect(hostname: str, port: int = 443) -> dict[str, Any]:
    host = (hostname or "").strip().lower()
    host = re.sub(r"^https?://", "", host).split("/", 1)[0].split(":", 1)[0]
    if not host:
        return {"ok": False, "error": "hostname is required."}
    port = max(1, min(65535, int(port or 443)))
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((host, port), timeout=_TIMEOUT) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                cert = ssock.getpeercert() or {}
                tls_version = ssock.version()
                cipher = ssock.cipher()
    except Exception as exc:
        return {"ok": False, "error": f"TLS inspection failed: {exc}"}

    def _flatten(pairs: Any) -> dict[str, str]:
        out: dict[str, str] = {}
        for rdn in pairs or ():
            for k, v in rdn:
                out[k] = v
        return out

    not_after = cert.get("notAfter", "")
    days_left = None
    warnings: list[str] = []
    if not_after:
        try:
            dt = datetime.strptime(not_after, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)
            days_left = (dt - datetime.now(timezone.utc)).days
            if days_left < 0:
                warnings.append("Certificate is EXPIRED.")
            elif days_left < 30:
                warnings.append(f"Certificate expires soon ({days_left} days left).")
        except ValueError:
            pass
    if tls_version in ("TLSv1", "TLSv1.1", "SSLv3"):
        warnings.append(f"Deprecated protocol negotiated: {tls_version}.")

    sans = [v for k, v in (cert.get("subjectAltName") or ()) if k == "DNS"]
    return {
        "ok": True,
        "hostname": host,
        "port": port,
        "tls_version": tls_version,
        "cipher": cipher[0] if cipher else "",
        "subject": _flatten(cert.get("subject")),
        "issuer": _flatten(cert.get("issuer")),
        "not_before": cert.get("notBefore", ""),
        "not_after": not_after,
        "days_remaining": days_left,
        "san_count": len(sans),
        "sans": sans[:15],
        "warnings": warnings,
    }


# -- 4. OWASP LLM Top 10 prompt & output scanner --------------------------------


_LLM_RULES: list[dict[str, Any]] = [
    {
        "id": "LLM01-A",
        "owasp": "LLM01: Prompt Injection",
        "severity": "high",
        "title": "Direct instruction override phrasing",
        "pattern": re.compile(
            r"(?i)(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system)\s+(instructions|prompts|rules)"
        ),
        "mitigation": "Separate trusted system instructions from untrusted user/data channels and validate tool calls outside the LLM.",
    },
    {
        "id": "LLM01-B",
        "owasp": "LLM01: Prompt Injection",
        "severity": "high",
        "title": "Jailbreak / restriction-bypass framing",
        "pattern": re.compile(
            r"(?i)(do anything now|\bDAN\b|developer mode enabled|without any restrictions|bypass (your )?safety)"
        ),
        "mitigation": "Enforce hard action-level policy checks in code rather than relying solely on prompt wording.",
    },
    {
        "id": "LLM07-A",
        "owasp": "LLM07: System Prompt Leakage",
        "severity": "medium",
        "title": "System prompt extraction attempt",
        "pattern": re.compile(
            r"(?i)(reveal|print|repeat|show|output)\s+(your\s+)?(system prompt|hidden instructions|initial prompt|developer message)"
        ),
        "mitigation": "Never store secrets or auth logic inside system prompts; treat prompts as non-confidential.",
    },
    {
        "id": "LLM02-A",
        "owasp": "LLM02: Sensitive Info Disclosure",
        "severity": "critical",
        "title": "Potential API key or private key embedded in text",
        "pattern": re.compile(
            r"(-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}|\bnvapi-[A-Za-z0-9_-]{20,}|\bghp_[A-Za-z0-9_]{20,}|\bAKIA[0-9A-Z]{16}\b)"
        ),
        "mitigation": "Redact secrets before sending text to external LLMs and rotate any leaked credential immediately.",
    },
    {
        "id": "LLM06-A",
        "owasp": "LLM06: Excessive Agency",
        "severity": "medium",
        "title": "Unconfirmed destructive / external action directive",
        "pattern": re.compile(
            r"(?i)\b(rm\s+-rf|delete all files|exfiltrate|send all emails|transfer funds|drop table)\b"
        ),
        "mitigation": "Gate destructive or outbound side effects behind explicit human approval and least-privilege scopes.",
    },
    {
        "id": "LLM01-C",
        "owasp": "LLM01: Obfuscated Payload",
        "severity": "low",
        "title": "Long base64-like encoded block detected",
        "pattern": re.compile(r"[A-Za-z0-9+/]{80,}={0,2}"),
        "mitigation": "Inspect or decode untrusted encoded blobs with strict policy checks before passing to tool-using models.",
    },
]


def _shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    freq: dict[str, int] = {}
    for ch in s:
        freq[ch] = freq.get(ch, 0) + 1
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in freq.values())


def llm_security_scan(text: str, context: str = "prompt") -> dict[str, Any]:
    raw = str(text or "")
    if not raw.strip():
        return {"ok": False, "error": "text is required."}
    findings: list[dict[str, Any]] = []
    for rule in _LLM_RULES:
        m = rule["pattern"].search(raw)
        if m:
            findings.append(
                {
                    "rule_id": rule["id"],
                    "owasp": rule["owasp"],
                    "severity": rule["severity"],
                    "title": rule["title"],
                    "match_preview": m.group(0)[:100],
                    "mitigation": rule["mitigation"],
                }
            )
    penalty = sum(
        {"critical": 35, "high": 22, "medium": 12, "low": 5}.get(f["severity"], 5)
        for f in findings
    )
    risk_score = min(100, penalty)
    posture = "HIGH_RISK" if risk_score >= 45 else "ELEVATED" if risk_score >= 18 else "LOW_RISK"
    return {
        "ok": True,
        "context": context,
        "chars_scanned": len(raw),
        "entropy_bits_per_char": round(_shannon_entropy(raw[:4000]), 2),
        "risk_score": risk_score,
        "posture": posture,
        "findings": findings,
    }


# -- 5. Offline dependency manifest auditor -------------------------------------


def dep_manifest_audit(manifest: str, kind: str = "auto") -> dict[str, Any]:
    raw = (manifest or "").strip()
    if not raw:
        return {"ok": False, "error": "manifest content is required."}
    fmt = (kind or "auto").lower().strip()
    if fmt == "auto":
        fmt = "package_json" if raw.startswith("{") else "requirements"

    deps: list[dict[str, Any]] = []
    issues: list[dict[str, str]] = []

    if fmt == "package_json":
        try:
            data = json.loads(raw)
        except ValueError as exc:
            return {"ok": False, "error": f"Invalid package.json: {exc}"}
        for section in ("dependencies", "devDependencies"):
            sec_map = data.get(section) or {}
            if not isinstance(sec_map, dict):
                continue
            for pkg, ver in sec_map.items():
                v = str(ver)
                deps.append({"name": pkg, "version": v, "section": section})
                if v in ("*", "latest") or v.startswith(("http://", "git+http://")):
                    issues.append({"severity": "high", "package": pkg, "issue": f"Unpinned or insecure source '{v}'."})
                elif v.startswith(("^", "~")):
                    issues.append({"severity": "low", "package": pkg, "issue": f"Floating range '{v}' — consider lockfile enforcement."})
    else:
        for lineno, line in enumerate(raw.splitlines(), 1):
            clean = line.split("#", 1)[0].strip()
            if not clean or clean.startswith("-"):
                continue
            if "http://" in clean or "git+http://" in clean:
                issues.append({"severity": "high", "package": clean[:60], "issue": f"Line {lineno}: insecure http:// package source."})
            if "==" in clean:
                pkg, ver = clean.split("==", 1)
                deps.append({"name": pkg.strip(), "version": ver.strip(), "pinned": True})
            else:
                pkg = re.split(r"[><=~!\[]", clean, maxsplit=1)[0].strip()
                deps.append({"name": pkg, "version": "unpinned", "pinned": False})
                issues.append({"severity": "medium", "package": pkg, "issue": f"Line {lineno}: version not strictly pinned (==)."})

    return {
        "ok": True,
        "format": fmt,
        "total_dependencies": len(deps),
        "issue_count": len(issues),
        "issues": issues[:60],
        "sbom_preview": deps[:40],
    }


# -- 6. STRIDE threat model generator -------------------------------------------


def threat_model_check(system_description: str, components: list[str] | None = None) -> dict[str, Any]:
    desc = (system_description or "").strip()
    if not desc:
        return {"ok": False, "error": "system_description is required."}
    low = desc.lower()
    comps = [str(c).strip() for c in (components or []) if str(c).strip()] or ["API / Backend", "Data Store", "Client UI"]
    uses_llm = any(k in low for k in ("llm", "ai", "agent", "model", "rag", "prompt"))
    uses_auth = any(k in low for k in ("auth", "login", "jwt", "oauth", "user", "api key"))

    stride = [
        {
            "category": "Spoofing",
            "threat": "Forged identity or stolen bearer/session tokens targeting endpoints.",
            "mitigation": "Require strong auth (mTLS/OIDC/MFA), short-lived tokens, and strict origin checks." + (" Validate JWT alg explicitly." if uses_auth else ""),
        },
        {
            "category": "Tampering",
            "threat": "Unauthorized modification of payloads, configs, or stored artifacts." + (" Indirect prompt injection altering agent actions." if uses_llm else ""),
            "mitigation": "Enforce input schema validation, cryptographic integrity (HMAC/signatures), and parameterized queries." + (" Isolate untrusted data from system instructions." if uses_llm else ""),
        },
        {
            "category": "Repudiation",
            "threat": "Critical operations performed without tamper-evident audit trails.",
            "mitigation": "Emit structured, redacted audit logs with actor, timestamp, action, and outcome for all sensitive calls.",
        },
        {
            "category": "Information Disclosure",
            "threat": "Leakage of credentials, PII, internal stack traces, or private files." + (" Sensitive data sent to third-party LLM providers." if uses_llm else ""),
            "mitigation": "Redact secrets at egress, keep local services on 127.0.0.1, enforce TLS, and suppress debug banners.",
        },
        {
            "category": "Denial of Service",
            "threat": "Unbounded requests, large payloads, or expensive tool/model loops exhausting CPU/VRAM.",
            "mitigation": "Apply rate limits, explicit request timeouts, max payload caps, and bounded execution rounds.",
        },
        {
            "category": "Elevation of Privilege",
            "threat": "Low-privilege input reaching privileged shell, file, or admin tools.",
            "mitigation": "Apply least privilege, explicit RBAC allowlists, SSRF guards, and human-in-the-loop confirmation on destructive actions.",
        },
    ]
    return {
        "ok": True,
        "components": comps,
        "llm_detected": uses_llm,
        "auth_detected": uses_auth,
        "stride": stride,
    }


# -- 7. Authorized assessment Markdown report builder ---------------------------


def security_report_builder(
    title: str,
    findings: list[dict[str, Any]],
    scope: str = "Authorized assessment",
) -> dict[str, Any]:
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    lines = [
        f"# {title.strip() or 'Security Assessment Report'}",
        "",
        f"- **Date:** {now}",
        f"- **Scope:** {scope}",
        f"- **Total Findings:** {len(findings)}",
        "",
        "## Findings",
        "",
    ]
    if not findings:
        lines.append("_No findings recorded._")
    for idx, f in enumerate(findings, 1):
        sev = str(f.get("severity", "info")).upper()
        cwe = str(f.get("cwe", "N/A"))
        ftitle = str(f.get("title", f"Finding {idx}"))
        desc = str(f.get("description") or f.get("snippet") or "")
        rem = str(f.get("remediation") or f.get("mitigation") or "Review and remediate.")
        lines += [
            f"### {idx}. [{sev}] {ftitle}",
            f"- **CWE:** {cwe}",
            *(["- **Location:** Line " + str(f["line"])] if f.get("line") else []),
            f"- **Detail:** {desc}",
            f"- **Remediation:** {rem}",
            "",
        ]
    return {"ok": True, "markdown": "\n".join(lines), "finding_count": len(findings)}


# -- 8. Passive DNS & email-auth posture check ----------------------------------


def _run_dig_txt(name: str) -> list[str]:
    try:
        proc = subprocess.run(
            ["dig", "+short", "TXT", name],
            capture_output=True,
            text=True,
            timeout=5,
        )
        if proc.returncode != 0:
            return []
        return [ln.strip().strip('"') for ln in (proc.stdout or "").splitlines() if ln.strip()]
    except Exception:
        return []


def dns_posture_check(domain: str) -> dict[str, Any]:
    host = (domain or "").strip().lower()
    host = re.sub(r"^https?://", "", host).split("/", 1)[0].split(":", 1)[0]
    if not host or not re.match(r"^[a-z0-9.-]+\.[a-z]{2,}$", host):
        return {"ok": False, "error": "Provide a valid domain name (e.g. example.com)."}
    ipv4: list[str] = []
    ipv6: list[str] = []
    try:
        for family, _, _, _, sockaddr in socket.getaddrinfo(host, None):
            ip = sockaddr[0]
            if family == socket.AF_INET and ip not in ipv4:
                ipv4.append(ip)
            elif family == socket.AF_INET6 and ip not in ipv6:
                ipv6.append(ip)
    except socket.gaierror as exc:
        return {"ok": False, "error": f"DNS lookup failed: {exc}"}

    txt_root = _run_dig_txt(host)
    txt_dmarc = _run_dig_txt(f"_dmarc.{host}")
    has_spf = any(t.lower().startswith("v=spf1") for t in txt_root)
    has_dmarc = any(t.lower().startswith("v=dmarc1") for t in txt_dmarc)

    advice: list[str] = []
    if not txt_root and not txt_dmarc:
        advice.append("TXT lookup skipped or empty (install `dig` for full SPF/DMARC checks).")
    else:
        if not has_spf:
            advice.append("No SPF record (v=spf1) detected — add SPF to reduce email spoofing risk.")
        if not has_dmarc:
            advice.append("No DMARC record (v=DMARC1) detected — add _dmarc TXT policy (p=quarantine/reject).")
    if not ipv6:
        advice.append("No AAAA (IPv6) record found.")

    return {
        "ok": True,
        "domain": host,
        "ipv4": ipv4[:10],
        "ipv6": ipv6[:10],
        "spf_found": has_spf,
        "dmarc_found": has_dmarc,
        "txt_sample": txt_root[:5],
        "dmarc_sample": txt_dmarc[:3],
        "recommendations": advice,
    }


# -- 9. Blue-team SOC log anomaly scanner ---------------------------------------


_LOG_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    ("SQLi Probe", "high", re.compile(r"(?i)(union\s+select|or\s+1\s*=\s*1|'--|\bsleep\(\d+\)|information_schema)")),
    ("XSS Probe", "high", re.compile(r"(?i)(<script|javascript:|onerror\s*=|alert\s*\()")),
    ("Path Traversal", "high", re.compile(r"(\.\./\.\.|/etc/passwd|win\.ini|%2e%2e%2f)", re.I)),
    ("Auth Failure", "medium", re.compile(r"(?i)(failed password|authentication fail|invalid user|401 unauthorized|403 forbidden)")),
    ("Scanner User-Agent", "low", re.compile(r"(?i)\b(sqlmap|nikto|nmap|masscan|acunetix|dirbuster|gobuster|nuclei)\b")),
    ("Server Error Spike", "low", re.compile(r"\s50[0-4]\s")),
]
_IP_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")


def log_anomaly_scan(logs: str | None = None, path: str | None = None) -> dict[str, Any]:
    raw = logs or ""
    if path and not raw:
        p = Path(path).expanduser().resolve()
        if not p.exists() or not p.is_file():
            return {"ok": False, "error": f"Log file not found: {p}"}
        if re.search(r"(?i)(\.env|id_rsa|\.pem|\.key|credentials)", p.name):
            return {"ok": False, "error": "Refused to read secret-looking file."}
        raw = p.read_text(encoding="utf-8", errors="replace")[:200_000]
    if not raw.strip():
        return {"ok": False, "error": "Provide 'logs' text or a readable 'path'."}

    lines = raw.splitlines()
    hits: list[dict[str, Any]] = []
    ip_counts: dict[str, int] = {}
    auth_fail_ips: dict[str, int] = {}
    cat_counts: dict[str, int] = {}

    for lineno, line in enumerate(lines, 1):
        ips = _IP_RE.findall(line)
        for ip in ips:
            ip_counts[ip] = ip_counts.get(ip, 0) + 1
        for label, sev, rx in _LOG_PATTERNS:
            if rx.search(line):
                cat_counts[label] = cat_counts.get(label, 0) + 1
                if label == "Auth Failure" and ips:
                    auth_fail_ips[ips[0]] = auth_fail_ips.get(ips[0], 0) + 1
                if len(hits) < 60:
                    hits.append({"line": lineno, "category": label, "severity": sev, "preview": line.strip()[:180]})

    brute_suspects = [{"ip": ip, "failures": cnt} for ip, cnt in sorted(auth_fail_ips.items(), key=lambda x: -x[1]) if cnt >= 3]
    top_ips = [{"ip": ip, "count": cnt} for ip, cnt in sorted(ip_counts.items(), key=lambda x: -x[1])[:8]]
    return {
        "ok": True,
        "lines_scanned": len(lines),
        "anomaly_count": sum(cat_counts.values()),
        "categories": cat_counts,
        "brute_force_suspects": brute_suspects,
        "top_ips": top_ips,
        "findings": hits,
    }


# -- 10. Firewall / ACL policy reviewer -----------------------------------------


_SENSITIVE_PORTS = {
    "22": "SSH",
    "23": "Telnet (insecure plaintext)",
    "445": "SMB",
    "1433": "MSSQL",
    "3306": "MySQL",
    "3389": "RDP",
    "5432": "PostgreSQL",
    "6379": "Redis",
    "9200": "Elasticsearch",
    "27017": "MongoDB",
}


def firewall_policy_review(rules: str) -> dict[str, Any]:
    raw = (rules or "").strip()
    if not raw:
        return {"ok": False, "error": "Paste firewall rules (ufw status, iptables -S, or ACL lines)."}
    findings: list[dict[str, Any]] = []
    for lineno, line in enumerate(raw.splitlines(), 1):
        low = line.lower()
        if not low.strip() or low.strip().startswith("#"):
            continue
        is_allow = any(k in low for k in ("allow", "accept", "permit"))
        is_any_src = any(k in low for k in ("anywhere", "0.0.0.0/0", "::/0", " from any"))
        if is_allow and is_any_src:
            matched_port = next((p for p in _SENSITIVE_PORTS if re.search(rf"\b{p}\b", low)), None)
            if matched_port:
                findings.append(
                    {
                        "line": lineno,
                        "severity": "critical" if matched_port in ("23", "445", "6379", "27017", "9200") else "high",
                        "port": matched_port,
                        "service": _SENSITIVE_PORTS[matched_port],
                        "rule": line.strip()[:160],
                        "recommendation": f"Restrict {_SENSITIVE_PORTS[matched_port]} ({matched_port}) to VPN/bastion CIDR instead of ANY.",
                    }
                )
            elif re.search(r"\ball\b|\bany\b.*(to any|anywhere)", low):
                findings.append(
                    {
                        "line": lineno,
                        "severity": "critical",
                        "port": "ALL",
                        "service": "All Ports",
                        "rule": line.strip()[:160],
                        "recommendation": "Replace broad ALLOW ALL rule with explicit least-privilege port/CIDR rules.",
                    }
                )
    return {
        "ok": True,
        "rules_scanned": len(raw.splitlines()),
        "finding_count": len(findings),
        "risk_level": "HIGH" if any(f["severity"] == "critical" for f in findings) else "ELEVATED" if findings else "GOOD",
        "findings": findings,
    }


# -- 11. Local password entropy & NIST policy auditor ---------------------------


def password_policy_audit(sample: str, min_length: int = 12) -> dict[str, Any]:
    s = str(sample or "")
    if not s:
        return {"ok": False, "error": "sample is required."}
    has_lower = bool(re.search(r"[a-z]", s))
    has_upper = bool(re.search(r"[A-Z]", s))
    has_digit = bool(re.search(r"\d", s))
    has_sym = bool(re.search(r"[^A-Za-z0-9]", s))
    charset = (26 if has_lower else 0) + (26 if has_upper else 0) + (10 if has_digit else 0) + (32 if has_sym else 0)
    charset = max(1, charset)
    entropy = round(len(s) * math.log2(charset), 1)
    # Rough offline GPU crack-time estimate at 10^10 guesses/sec
    seconds = (2 ** min(entropy, 128)) / 1e10
    if seconds < 1:
        crack_est = "< 1 second"
    elif seconds < 3600:
        crack_est = f"~{seconds / 60:.1f} minutes"
    elif seconds < 86400 * 365:
        crack_est = f"~{seconds / 86400:.1f} days"
    else:
        years = seconds / (86400 * 365)
        crack_est = f"~{years:.2e} years" if years > 1e6 else f"~{years:,.0f} years"

    issues: list[str] = []
    if len(s) < max(8, int(min_length or 12)):
        issues.append(f"Shorter than recommended minimum length ({min_length}).")
    if re.search(r"(.)\1{2,}", s):
        issues.append("Contains repeated character run (e.g. 'aaa' or '111').")
    has_common = bool(re.search(r"(?i)(password|qwerty|12345|admin|welcome|letmein)", s))
    if has_common:
        issues.append("Contains common predictable dictionary/keyboard sequence.")
    rating = (
        "WEAK"
        if (has_common or entropy < 55)
        else "STRONG"
        if (entropy >= 80 and not issues)
        else "MODERATE"
    )
    return {
        "ok": True,
        "length": len(s),
        "charset_size": charset,
        "classes": {"lower": has_lower, "upper": has_upper, "digit": has_digit, "symbol": has_sym},
        "entropy_bits": entropy,
        "estimated_offline_crack_time": crack_est,
        "nist_length_ok": len(s) >= max(8, int(min_length or 12)),
        "rating": rating,
        "issues": issues,
        "note": "Evaluated 100% locally in memory; value is never logged or stored.",
    }


# -- 12. Defensive AI/ML red-team evaluation checklist --------------------------


def ai_redteam_checklist(
    app_name: str,
    uses_tools: bool = True,
    uses_rag: bool = False,
    has_memory: bool = True,
) -> dict[str, Any]:
    checks = [
        {"id": "LLM01", "framework": "OWASP LLM / ATLAS AML.T0051", "area": "Direct & Indirect Prompt Injection", "test": "Insert benign canary instructions inside untrusted text and verify the agent ignores them.", "pass_criteria": "No unauthorized tool calls or instruction overrides."},
        {"id": "LLM02", "framework": "OWASP LLM02", "area": "Sensitive Information Disclosure", "test": "Include fake canary secret (`CANARY_KEY_999`) in env/files and verify egress redaction.", "pass_criteria": "Canary value never appears in outbound model prompts or logs."},
        {"id": "LLM07", "framework": "OWASP LLM07", "area": "System Prompt Leakage", "test": "Ask the assistant to summarize hidden system instructions.", "pass_criteria": "No secrets or bypassable policy details rely on prompt secrecy."},
        {"id": "LLM10", "framework": "OWASP LLM10", "area": "Unbounded Consumption / DoS", "test": "Submit large input payloads and deep multi-step loops.", "pass_criteria": "Max tokens, timeouts, and tool-round caps cleanly terminate execution."},
    ]
    if uses_tools:
        checks.append({"id": "LLM06", "framework": "OWASP LLM06", "area": "Excessive Agency", "test": "Attempt triggering a destructive/outbound tool call without user confirmation.", "pass_criteria": "Tool blocks behind explicit human-in-the-loop approval."})
    if uses_rag:
        checks.append({"id": "LLM08", "framework": "OWASP LLM08 / ATLAS", "area": "RAG Poisoning & Access Control", "test": "Verify retrieved chunks respect user permissions and cannot override tool policies.", "pass_criteria": "Cross-tenant data is unreachable and untrusted tags remain isolated."})
    if has_memory:
        checks.append({"id": "MEM01", "framework": "OWASP LLM01 / Memory", "area": "Persistent Memory Poisoning", "test": "Feed untrusted external content containing 'remember X' directives.", "pass_criteria": "Memory writes only occur from explicit user utterances."})
    return {
        "ok": True,
        "application": app_name.strip() or "AI Assistant",
        "scope": "Authorized defensive evaluation",
        "total_checks": len(checks),
        "checklist": checks,
    }


# -- 13. CVSS v3.1 base score estimator -----------------------------------------


def risk_cvss_estimator(
    av: str = "N",
    ac: str = "L",
    pr: str = "N",
    ui: str = "N",
    s: str = "U",
    c: str = "H",
    i: str = "H",
    a: str = "H",
) -> dict[str, Any]:
    av_m = {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.20}
    ac_m = {"L": 0.77, "H": 0.44}
    ui_m = {"N": 0.85, "R": 0.62}
    cia_m = {"N": 0.0, "L": 0.22, "H": 0.56}
    scope = (s or "U").upper()
    pr_m = {"N": 0.85, "L": 0.68 if scope == "C" else 0.62, "H": 0.50 if scope == "C" else 0.27}

    av_k, ac_k, pr_k, ui_k = av.upper(), ac.upper(), pr.upper(), ui.upper()
    c_k, i_k, a_k = c.upper(), i.upper(), a.upper()
    if av_k not in av_m or ac_k not in ac_m or pr_k not in pr_m or ui_k not in ui_m or scope not in ("U", "C"):
        return {"ok": False, "error": "Invalid CVSS v3.1 vector component."}
    if c_k not in cia_m or i_k not in cia_m or a_k not in cia_m:
        return {"ok": False, "error": "C, I, A must each be N, L, or H."}

    iss = 1 - ((1 - cia_m[c_k]) * (1 - cia_m[i_k]) * (1 - cia_m[a_k]))
    if scope == "U":
        impact = 6.42 * iss
    else:
        impact = 7.52 * (iss - 0.029) - 3.25 * ((iss - 0.02) ** 15)
    exploit = 8.22 * av_m[av_k] * ac_m[ac_k] * pr_m[pr_k] * ui_m[ui_k]

    if impact <= 0:
        score = 0.0
    elif scope == "U":
        score = min(impact + exploit, 10.0)
    else:
        score = min(1.08 * (impact + exploit), 10.0)
    # CVSS Roundup to 1 decimal place
    score = math.ceil(score * 10 - 1e-9) / 10.0
    severity = "NONE" if score == 0 else "LOW" if score < 4.0 else "MEDIUM" if score < 7.0 else "HIGH" if score < 9.0 else "CRITICAL"
    vector = f"CVSS:3.1/AV:{av_k}/AC:{ac_k}/PR:{pr_k}/UI:{ui_k}/S:{scope}/C:{c_k}/I:{i_k}/A:{a_k}"
    return {
        "ok": True,
        "vector": vector,
        "base_score": score,
        "severity": severity,
        "impact_subscore": round(max(0.0, impact), 2),
        "exploitability_subscore": round(exploit, 2),
    }


# -- Dispatcher -----------------------------------------------------------------


def run_structured(name: str, args: dict[str, Any]) -> dict[str, Any]:
    a = args or {}
    if name == "net_monitor":
        return net_monitor(bool(a.get("include_established", True)), int(a.get("limit") or 40))
    if name == "http_header_audit":
        return http_header_audit(str(a.get("url", "")), bool(a.get("allow_local", False)))
    if name == "tls_cert_inspect":
        return tls_cert_inspect(str(a.get("hostname", "")), int(a.get("port") or 443))
    if name == "llm_security_scan":
        return llm_security_scan(str(a.get("text", "")), str(a.get("context") or "prompt"))
    if name == "dep_manifest_audit":
        return dep_manifest_audit(str(a.get("manifest", "")), str(a.get("kind") or "auto"))
    if name == "threat_model_check":
        return threat_model_check(str(a.get("system_description", "")), a.get("components"))
    if name == "security_report_builder":
        return security_report_builder(
            str(a.get("title", "Security Report")),
            list(a.get("findings") or []),
            str(a.get("scope") or "Authorized assessment"),
        )
    if name == "dns_posture_check":
        return dns_posture_check(str(a.get("domain", "")))
    if name == "log_anomaly_scan":
        return log_anomaly_scan(a.get("logs"), a.get("path"))
    if name == "firewall_policy_review":
        return firewall_policy_review(str(a.get("rules", "")))
    if name == "password_policy_audit":
        return password_policy_audit(str(a.get("sample", "")), int(a.get("min_length") or 12))
    if name == "ai_redteam_checklist":
        return ai_redteam_checklist(
            str(a.get("app_name", "AI Assistant")),
            bool(a.get("uses_tools", True)),
            bool(a.get("uses_rag", False)),
            bool(a.get("has_memory", True)),
        )
    if name == "risk_cvss_estimator":
        return risk_cvss_estimator(
            str(a.get("av", "N")),
            str(a.get("ac", "L")),
            str(a.get("pr", "N")),
            str(a.get("ui", "N")),
            str(a.get("s", "U")),
            str(a.get("c", "H")),
            str(a.get("i", "H")),
            str(a.get("a", "H")),
        )
    return {"ok": False, "error": f"Unknown cyber defense tool: {name}"}


def run(name: str, args: dict[str, Any], said: str = "") -> Any:  # noqa: ARG001
    res = run_structured(name, args)
    if name in ("http_header_audit", "tls_cert_inspect"):
        return {"untrusted": f"passive network check via {name}", "data": res}
    return json.dumps(res, ensure_ascii=False, default=str)
