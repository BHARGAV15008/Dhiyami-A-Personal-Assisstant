#!/usr/bin/env python3
"""Unified OS Operator & Full-System Tool Runtime for Dhiyami.

Gives Dhiyami real, cross-platform (Linux/Wayland/Sway/X11-first with macOS & Windows
fallbacks) capabilities to do everything a user can do on their workstation via natural
conversation or voice:
- Open-port / active-connection scanning & network posture (`ss`, `net_monitor`, `nmap`, `nmcli`)
- Hardware/CPU/RAM/Disk/Battery telemetry, process inspection & signaling, systemd services
- Controlled local shell/terminal execution (`run_shell`) with catastrophic-command blocking
  and confirmation gating for destructive/privileged mutations
- File & folder management (list, find, grep, read, write/edit, mkdir, rename, copy, move, delete)
- App launching, window/workspace/tab control, keyboard typing, shortcuts, pointer/zoom, clipboard,
  desktop notifications & screen capture
- Defensive security audits, web lookup/fetch, persistent memory/reminders & multi-agent swarms
"""

from __future__ import annotations

import ipaddress
import json
import os
import platform
import re
import shlex
import shutil
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

import aura_bridge_helper
import hand_gesture_helper
import pc_manager_helper
import pentest_bounty_helper
import system_graph_helper
from dhiyami.server import cyber_defense_tools, multi_agent

ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = Path(os.environ.get("DHIYAMI_CONFIG_DIR") or (Path.home() / ".dhiyami")).expanduser()
MEMORY_PATH = CONFIG_DIR / "ops_memory.json"
REMINDERS_PATH = CONFIG_DIR / "ops_reminders.json"

_PENDING_LOCK = threading.RLock()
_PENDING_ACTIONS: dict[str, dict[str, Any]] = {}
_PENDING_TTL_S = 180.0

_YES_RE = re.compile(
    r"^\s*(?:yes|yeah|yep|yup|ok(?:ay)?|sure|confirm(?:ed)?|go ahead|do it|proceed|run it|"
    r"haan?|ha|ji|kar do|kardo|chalao)\b[\s.!?,]*(?:please|dhiyami|sir)?[\s.!?,]*$",
    re.I,
)
_NO_RE = re.compile(
    r"^\s*(?:no|nope|nah|cancel|stop|abort|don'?t|mat|nahi|rehne do)\b",
    re.I,
)

# Catastrophic commands that must never be executed automatically or via chat
_HARD_BLOCK_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(?:^|[;&|]\s*)rm\s+[^\n]*--no-preserve-root", re.I), "Refusing `--no-preserve-root` wipe."),
    (re.compile(r"(?:^|[;&|]\s*)rm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:/\s*$|/\*\s*$|~/?\s*$|\$HOME/?\s*$)", re.I), "Refusing root/home recursive wipe."),
    (re.compile(r"\bmkfs(?:\.[a-z0-9]+)?\b", re.I), "Refusing filesystem formatting (`mkfs`)."),
    (re.compile(r"\bdd\b[^\n]*\bof=/dev/(?:sd|nvme|vd|hd|loop|mapper)", re.I), "Refusing raw block-device overwrite (`dd of=/dev/...`)."),
    (re.compile(r":\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:", re.I), "Refusing fork bomb."),
    (re.compile(r">\s*/dev/(?:sd|nvme|vd|hd)[a-z0-9]*\b", re.I), "Refusing direct write to block device."),
    (re.compile(r"\bwipefs\b|\bshred\b[^\n]*/dev/", re.I), "Refusing raw disk wipe command."),
)

# Mutating / privileged shell actions that require user confirmation before running
_CONFIRM_SHELL_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(?:^|[;&|]\s*)(?:sudo|doas|pkexec)\b", re.I), "Elevated privilege (`sudo`/`pkexec`) command"),
    (re.compile(r"(?:^|[;&|]\s*)rm\s+", re.I), "File deletion (`rm`) command"),
    (re.compile(r"(?:^|[;&|]\s*)(?:rmdir|unlink|shred)\b", re.I), "Deletion command"),
    (re.compile(r"(?:^|[;&|]\s*)(?:shutdown|reboot|poweroff|halt)\b", re.I), "System power state change"),
    (re.compile(r"(?:^|[;&|]\s*)systemctl\s+(?:--user\s+)?(?:stop|restart|disable|mask|kill)\b", re.I), "Service stop/restart change"),
    (re.compile(r"(?:^|[;&|]\s*)(?:kill|pkill|killall)\b", re.I), "Process termination command"),
    (re.compile(r"(?:^|[;&|]\s*)(?:pacman|yay|paru|apt|apt-get|dnf|pip3?)\s+(?:-S|-R|-U|install|remove|uninstall|purge|upgrade)\b", re.I), "Package install/remove/upgrade command"),
    (re.compile(r"(?:^|[;&|]\s*)chmod\s+-R\s+777\b", re.I), "Recursive world-writable permission change"),
)


def _runtime_env() -> dict[str, str]:
    try:
        return pc_manager_helper._runtime_wayland_env()
    except Exception:
        return dict(os.environ)


def get_host_environment_summary() -> str:
    """Return accurate local OS/runtime context so the LLM never guesses Windows or denies OS access."""
    sys_name = platform.system()
    rel = platform.release()
    node = platform.node()
    arch = platform.machine()
    distro = ""
    try:
        os_rel = Path("/etc/os-release")
        if os_rel.exists():
            for line in os_rel.read_text(encoding="utf-8", errors="ignore").splitlines():
                if line.startswith("PRETTY_NAME="):
                    distro = line.split("=", 1)[1].strip().strip('"')
                    break
    except Exception:
        pass
    env = _runtime_env()
    session_bits = []
    if env.get("SWAYSOCK"):
        session_bits.append("Sway/Wayland")
    elif env.get("WAYLAND_DISPLAY"):
        session_bits.append(f"Wayland ({env['WAYLAND_DISPLAY']})")
    elif env.get("DISPLAY"):
        session_bits.append(f"X11 ({env['DISPLAY']})")
    tools_present = [
        cmd
        for cmd in ("ss", "nmap", "swaymsg", "wtype", "grim", "pactl", "brightnessctl", "wl-copy", "notify-send", "systemctl", "git", "python3")
        if shutil.which(cmd)
    ]
    return (
        f"Host OS: {distro or sys_name} ({sys_name} {rel}, {arch}), host={node}, "
        f"user={os.environ.get('USER') or Path.home().name}, home={Path.home()}, workspace={ROOT}, "
        f"display={'/'.join(session_bits) or 'headless'}, cli=[{', '.join(tools_present)}]."
    )


def _hold_confirmation(session_key: str, summary: str, tool_name: str, args: dict[str, Any]) -> dict[str, Any]:
    with _PENDING_LOCK:
        _PENDING_ACTIONS[session_key] = {
            "ts": time.time(),
            "summary": summary,
            "tool": tool_name,
            "args": args,
        }
    return {
        "ok": False,
        "requires_confirmation": True,
        "message": f"Confirmation required: {summary}. Reply 'yes' to proceed or 'cancel' to abort.",
    }


def check_pending_confirmation(session_key: str, user_text: str) -> str | None:
    """If the user replied yes/no to a pending confirmation in this session, execute or abort it."""
    txt = (user_text or "").strip()
    if not txt:
        return None
    with _PENDING_LOCK:
        pending = _PENDING_ACTIONS.get(session_key)
        if not pending:
            return None
        if time.time() - float(pending.get("ts") or 0.0) > _PENDING_TTL_S:
            _PENDING_ACTIONS.pop(session_key, None)
            return None
        if _NO_RE.match(txt):
            _PENDING_ACTIONS.pop(session_key, None)
            return f"Cancelled: {pending['summary']}."
        if _YES_RE.match(txt):
            _PENDING_ACTIONS.pop(session_key, None)
            args = dict(pending["args"] or {})
            args["confirmed"] = True
            res = execute_tool(str(pending["tool"]), args, session_key=session_key)
            return _format_confirmation_outcome(str(pending["tool"]), res)
    return None


def _format_confirmation_outcome(tool_name: str, res: dict[str, Any]) -> str:
    if not res.get("ok"):
        return f"Action failed ({tool_name}): {res.get('error') or res.get('detail') or json.dumps(res)}"
    if tool_name == "run_shell":
        out = (res.get("stdout") or "").strip()
        err = (res.get("stderr") or "").strip()
        body = out or err or f"exit {res.get('returncode', 0)}"
        return f"Executed confirmed command `{res.get('command', '')}` (exit {res.get('returncode', 0)}):\n```text\n{body[:2500]}\n```"
    return str(res.get("detail") or res.get("message") or f"Completed confirmed {tool_name}.")


# -- 1. Open Ports & Network Inspection ----------------------------------------


def _parse_ss_output(raw: str, limit: int = 80) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line in (raw or "").splitlines()[1:]:
        parts = line.split(None, 5)
        if len(parts) < 5:
            continue
        proto, state, _recv_q, _send_q, local_addr = parts[:5]
        rest = parts[5] if len(parts) > 5 else ""
        proc_match = re.search(r'users:\(\("([^"]+)",pid=(\d+)', rest)
        proc_name = proc_match.group(1) if proc_match else ""
        pid = int(proc_match.group(2)) if proc_match else None
        host_part, _, port_part = local_addr.rpartition(":")
        host_clean = host_part.strip("[]")
        exposed = state.upper() == "LISTEN" and host_clean in ("0.0.0.0", "*", "::")
        port_num = int(port_part) if port_part.isdigit() else port_part
        rows.append({
            "proto": proto.lower(),
            "state": state.upper(),
            "local": local_addr,
            "address": host_clean,
            "port": port_num,
            "pid": pid,
            "process": proc_name,
            "exposed_all_interfaces": exposed,
        })
    rows.sort(key=lambda r: (0 if r["state"] == "LISTEN" else 1, int(r["port"]) if isinstance(r["port"], int) else 99999, r["proto"]))
    return rows[:limit]


def scan_open_ports(include_udp: bool = True, include_established: bool = False, use_nmap: bool = False, limit: int = 80) -> dict[str, Any]:
    """Scan local open/listening TCP & UDP ports with owning PID/process name, plus optional local nmap audit."""
    cap = max(1, min(200, int(limit or 80)))
    sockets: list[dict[str, Any]] = []
    source = "net_monitor"
    ss_bin = shutil.which("ss")
    if ss_bin:
        flags = "-tulnp" if (include_udp and not include_established) else ("-tuapn" if include_udp else ("-tlpn" if not include_established else "-tapn"))
        try:
            proc = subprocess.run([ss_bin, flags], capture_output=True, text=True, timeout=6, check=False)
            if proc.returncode == 0 and proc.stdout.strip():
                sockets = _parse_ss_output(proc.stdout, limit=cap)
                source = f"ss {flags}"
        except Exception:
            sockets = []

    fallback_info: dict[str, Any] = {}
    if not sockets:
        fallback_info = cyber_defense_tools.net_monitor(include_established=include_established, limit=cap)
        sockets = [
            {
                "proto": s.get("proto", "tcp"),
                "state": s.get("state", "LISTEN"),
                "local": s.get("local", ""),
                "port": s.get("local_port"),
                "pid": None,
                "process": "",
                "exposed_all_interfaces": bool(s.get("exposed_all_interfaces")),
            }
            for s in (fallback_info.get("sockets") or [])
        ]
        source = str(fallback_info.get("source") or "net_monitor")

    listening = [s for s in sockets if s.get("state") in ("LISTEN", "UNCONN")]
    exposed = [s for s in listening if s.get("exposed_all_interfaces")]
    nmap_result: dict[str, Any] | None = None
    if use_nmap and shutil.which("nmap"):
        try:
            nmap_result = pentest_bounty_helper.run_nmap_service_audit("127.0.0.1", top_ports=30)
        except Exception as exc:
            nmap_result = {"ok": False, "error": str(exc)}

    return {
        "ok": True,
        "host": platform.node(),
        "platform": platform.system(),
        "source": source,
        "listening_count": len(listening),
        "exposed_all_interfaces_count": len(exposed),
        "sockets": sockets[:cap],
        "nmap": nmap_result,
    }


def format_open_ports_markdown(scan: dict[str, Any]) -> str:
    sockets = list(scan.get("sockets") or [])
    if not sockets:
        return f"No open listening ports detected on `{scan.get('host', 'localhost')}` via `{scan.get('source', 'socket scan')}`."
    lines = [
        f"Scanned **{len(sockets)}** local open port(s)/socket(s) on **{scan.get('host', 'localhost')}** ({scan.get('platform', 'Linux')}, via `{scan.get('source', 'ss')}`)"
        + (f" — **{scan.get('exposed_all_interfaces_count', 0)}** bound to all interfaces (`0.0.0.0` / `::`):" if scan.get("exposed_all_interfaces_count") else ":"),
        "",
        "| Proto | Port | Local Address | Process / PID | Exposure |",
        "|---|---:|---|---|---|",
    ]
    for s in sockets[:30]:
        proc_lbl = f"{s['process']} ({s['pid']})" if s.get("process") and s.get("pid") else (s.get("process") or (str(s["pid"]) if s.get("pid") else "kernel/unprivileged"))
        exp_lbl = "all interfaces (`0.0.0.0`/`::`)" if s.get("exposed_all_interfaces") else "loopback/local"
        lines.append(f"| `{s.get('proto', 'tcp')}` | **{s.get('port', '-')}** | `{s.get('local', '')}` | {proc_lbl} | {exp_lbl} |")
    if len(sockets) > 30:
        lines.append(f"\n_...and {len(sockets) - 30} more sockets._")
    return "\n".join(lines)


def get_network_info(ping_host: str = "") -> dict[str, Any]:
    interfaces: list[dict[str, Any]] = []
    if shutil.which("ip"):
        try:
            proc = subprocess.run(["ip", "-j", "addr"], capture_output=True, text=True, timeout=4, check=False)
            if proc.returncode == 0:
                for iface in json.loads(proc.stdout or "[]"):
                    addrs = [
                        f"{a.get('local')}/{a.get('prefixlen')}"
                        for a in (iface.get("addr_info") or [])
                        if a.get("family") in ("inet", "inet6")
                    ]
                    if addrs:
                        interfaces.append({
                            "name": iface.get("ifname"),
                            "state": iface.get("operstate"),
                            "addresses": addrs,
                        })
        except Exception:
            pass

    routes = ""
    if shutil.which("ip"):
        try:
            routes = subprocess.check_output(["ip", "route", "show", "default"], text=True, timeout=3).strip()
        except Exception:
            pass

    wifi = ""
    if shutil.which("nmcli"):
        try:
            out = subprocess.check_output(["nmcli", "-t", "-f", "ACTIVE,SSID,SIGNAL,DEVICE", "dev", "wifi"], text=True, timeout=4)
            active = [ln for ln in out.splitlines() if ln.startswith("yes:")]
            if active:
                wifi = active[0]
        except Exception:
            pass

    dns_servers: list[str] = []
    try:
        resolv = Path("/etc/resolv.conf")
        if resolv.exists():
            for ln in resolv.read_text(encoding="utf-8", errors="ignore").splitlines():
                if ln.strip().startswith("nameserver"):
                    dns_servers.append(ln.split()[1])
    except Exception:
        pass

    ping_summary = ""
    target = (ping_host or "").strip()
    if target and re.fullmatch(r"[a-zA-Z0-9.:-]+", target) and shutil.which("ping"):
        try:
            p = subprocess.run(["ping", "-c", "2", "-W", "2", target], capture_output=True, text=True, timeout=6, check=False)
            ping_summary = (p.stdout or p.stderr or "").strip()[-400:]
        except Exception as exc:
            ping_summary = str(exc)

    return {
        "ok": True,
        "hostname": platform.node(),
        "interfaces": interfaces,
        "default_route": routes,
        "wifi": wifi,
        "dns_servers": dns_servers,
        "ping": ping_summary or None,
    }


def _read_battery_thermal() -> dict[str, Any]:
    batteries: list[dict[str, Any]] = []
    ps_dir = Path("/sys/class/power_supply")
    if ps_dir.is_dir():
        for entry in sorted(ps_dir.iterdir()):
            cap_f = entry / "capacity"
            stat_f = entry / "status"
            if cap_f.exists():
                try:
                    batteries.append({
                        "name": entry.name,
                        "capacityPct": int(cap_f.read_text(encoding="utf-8").strip()),
                        "status": stat_f.read_text(encoding="utf-8").strip() if stat_f.exists() else "Unknown",
                    })
                except Exception:
                    pass
    temps: list[dict[str, Any]] = []
    th_dir = Path("/sys/class/thermal")
    if th_dir.is_dir():
        for z in sorted(th_dir.glob("thermal_zone*")):
            t_f = z / "temp"
            type_f = z / "type"
            if t_f.exists():
                try:
                    mc = int(t_f.read_text(encoding="utf-8").strip())
                    temps.append({
                        "zone": type_f.read_text(encoding="utf-8").strip() if type_f.exists() else z.name,
                        "celsius": round(mc / 1000.0, 1),
                    })
                except Exception:
                    pass
    return {"batteries": batteries, "thermals": temps[:8]}


def get_system_health_full() -> dict[str, Any]:
    health = pc_manager_helper.get_pc_system_health()
    health.update(_read_battery_thermal())
    health["ok"] = True
    return health


def list_processes(query: str = "", limit: int = 25) -> dict[str, Any]:
    procs = system_graph_helper._sample_os_processes(120)
    q = (query or "").strip().lower()
    if q:
        procs = [p for p in procs if q in str(p.get("comm") or "").lower() or q in str(p.get("args") or "").lower()]
    return {"ok": True, "count": len(procs), "processes": procs[: max(1, min(80, int(limit or 25)))]}


def list_services(scope: str = "user", state: str = "", query: str = "", limit: int = 40) -> dict[str, Any]:
    sc = shutil.which("systemctl")
    if not sc:
        return {"ok": False, "error": "systemctl not available on this host"}
    cmd = [sc]
    if scope == "user":
        cmd.append("--user")
    cmd.extend(["list-units", "--type=service", "--no-pager", "--plain"])
    if state in ("running", "failed", "active", "inactive"):
        cmd.append(f"--state={state}")
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=6, check=False, env=_runtime_env())
        items: list[dict[str, str]] = []
        q = (query or "").strip().lower()
        for ln in (proc.stdout or "").splitlines():
            cols = ln.split(None, 4)
            if len(cols) >= 4 and cols[0].endswith(".service"):
                if q and q not in ln.lower():
                    continue
                items.append({
                    "unit": cols[0],
                    "load": cols[1],
                    "active": cols[2],
                    "sub": cols[3],
                    "description": cols[4] if len(cols) > 4 else "",
                })
        return {"ok": True, "scope": scope, "count": len(items), "services": items[: max(1, min(100, int(limit or 40)))]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


# -- 2. Controlled Shell Execution ---------------------------------------------


def run_shell_command(
    command: str,
    cwd: str = "",
    timeout_sec: int = 20,
    confirmed: bool = False,
    session_key: str = "default",
) -> dict[str, Any]:
    cmd_str = (command or "").strip()
    if not cmd_str:
        return {"ok": False, "error": "command is required"}

    for pat, msg in _HARD_BLOCK_PATTERNS:
        if pat.search(cmd_str):
            return {"ok": False, "blocked": True, "error": msg}

    if not confirmed:
        for pat, desc in _CONFIRM_SHELL_PATTERNS:
            if pat.search(cmd_str):
                return _hold_confirmation(
                    session_key,
                    f"Run {desc}: `{cmd_str[:120]}`",
                    "run_shell",
                    {"command": cmd_str, "cwd": cwd, "timeout_sec": timeout_sec},
                )

    work_dir = str(ROOT)
    if cwd:
        try:
            p = pc_manager_helper._safe_resolve(cwd)
            if p.is_dir():
                work_dir = str(p)
        except Exception as exc:
            return {"ok": False, "error": f"Invalid cwd: {exc}"}

    tout = max(1, min(90, int(timeout_sec or 20)))
    shell_bin = shutil.which("bash") or "/bin/sh"
    shell_cmd = [shell_bin, "-lc", cmd_str] if platform.system() != "Windows" else ["cmd", "/c", cmd_str]
    t0 = time.time()
    try:
        proc = subprocess.run(
            shell_cmd,
            cwd=work_dir,
            env=_runtime_env(),
            capture_output=True,
            text=True,
            timeout=tout,
            check=False,
        )
        return {
            "ok": proc.returncode == 0,
            "command": cmd_str,
            "cwd": work_dir,
            "returncode": proc.returncode,
            "elapsed_ms": int((time.time() - t0) * 1000),
            "stdout": (proc.stdout or "")[:8000],
            "stderr": (proc.stderr or "")[:3000],
        }
    except subprocess.TimeoutExpired as exc:
        return {
            "ok": False,
            "command": cmd_str,
            "error": f"Timed out after {tout}s",
            "stdout": ((exc.stdout or b"").decode("utf-8", errors="replace") if isinstance(exc.stdout, bytes) else (exc.stdout or ""))[:3000],
        }
    except Exception as exc:
        return {"ok": False, "command": cmd_str, "error": str(exc)}


# -- 3. Filesystem, Search & Clipboard -----------------------------------------


def find_files(root_path: str = "", pattern: str = "*", text_query: str = "", limit: int = 50) -> dict[str, Any]:
    base = pc_manager_helper._safe_resolve(root_path or str(ROOT))
    cap = max(1, min(150, int(limit or 50)))
    if text_query.strip():
        rg = shutil.which("rg")
        if rg:
            proc = subprocess.run(
                [rg, "-n", "--max-count", "3", "--max-filesize", "512K", text_query.strip(), str(base)],
                capture_output=True,
                text=True,
                timeout=8,
                check=False,
            )
            lines = (proc.stdout or "").splitlines()[:cap]
            return {"ok": True, "root": str(base), "query": text_query, "matches": lines}
    pat = (pattern or "*").strip()
    matches: list[str] = []
    for p in base.rglob(pat):
        if "/.git/" in str(p) or "/node_modules/" in str(p) or "/__pycache__/" in str(p):
            continue
        matches.append(str(p))
        if len(matches) >= cap:
            break
    return {"ok": True, "root": str(base), "pattern": pat, "matches": matches}


def read_file_lines(path: str, start_line: int = 1, end_line: int = 160) -> dict[str, Any]:
    p = pc_manager_helper._safe_resolve(path)
    if not p.is_file():
        return {"ok": False, "error": f"Not a file: {p}"}
    s = max(1, int(start_line or 1))
    e = max(s, min(s + 300, int(end_line or s + 159)))
    raw = p.read_text(encoding="utf-8", errors="replace").splitlines()
    slice_lines = raw[s - 1 : e]
    numbered = "\n".join(f"{s + idx}: {line}" for idx, line in enumerate(slice_lines))
    return {"ok": True, "path": str(p), "total_lines": len(raw), "start": s, "end": min(e, len(raw)), "content": numbered[:12000]}


def clipboard_rw(action: str = "read", text: str = "") -> dict[str, Any]:
    act = (action or "read").strip().lower()
    env = _runtime_env()
    if act == "write":
        if shutil.which("wl-copy"):
            subprocess.run(["wl-copy"], input=text, text=True, env=env, timeout=3, check=True)
            return {"ok": True, "action": "write", "length": len(text), "detail": "Copied text to Wayland clipboard."}
        if shutil.which("xclip"):
            subprocess.run(["xclip", "-selection", "clipboard"], input=text, text=True, env=env, timeout=3, check=True)
            return {"ok": True, "action": "write", "length": len(text), "detail": "Copied text to X11 clipboard."}
        return {"ok": False, "error": "No clipboard write utility (`wl-copy`/`xclip`) found"}

    if shutil.which("wl-paste"):
        p = subprocess.run(["wl-paste", "--no-newline"], capture_output=True, text=True, env=env, timeout=3, check=False)
        return {"ok": True, "action": "read", "text": (p.stdout or "")[:4000]}
    if shutil.which("xclip"):
        p = subprocess.run(["xclip", "-o", "-selection", "clipboard"], capture_output=True, text=True, env=env, timeout=3, check=False)
        return {"ok": True, "action": "read", "text": (p.stdout or "")[:4000]}
    return {"ok": False, "error": "No clipboard read utility (`wl-paste`/`xclip`) found"}


def send_desktop_notification(title: str, body: str = "", urgency: str = "normal") -> dict[str, Any]:
    nb = shutil.which("notify-send")
    if not nb:
        return {"ok": False, "error": "notify-send not installed"}
    urg = urgency if urgency in ("low", "normal", "critical") else "normal"
    subprocess.run([nb, "-u", urg, title[:120] or "Dhiyami", body[:500]], env=_runtime_env(), timeout=3, check=False)
    return {"ok": True, "detail": f"Sent desktop notification: {title[:80]}"}


# -- 4. Keyboard Typing & Desktop Input ---------------------------------------


def keyboard_type_text(text: str) -> dict[str, Any]:
    val = str(text or "")
    if not val:
        return {"ok": False, "error": "text is required"}
    env = _runtime_env()
    if shutil.which("wtype"):
        p = subprocess.run(["wtype", val[:1500]], env=env, capture_output=True, text=True, timeout=6, check=False)
        return {"ok": p.returncode == 0, "detail": f"Typed {len(val)} character(s) via wtype" if p.returncode == 0 else (p.stderr or "wtype failed")}
    if shutil.which("xdotool"):
        p = subprocess.run(["xdotool", "type", "--delay", "8", val[:1500]], env=env, capture_output=True, text=True, timeout=6, check=False)
        return {"ok": p.returncode == 0, "detail": f"Typed {len(val)} character(s) via xdotool" if p.returncode == 0 else (p.stderr or "xdotool failed")}
    return {"ok": False, "error": "Neither `wtype` nor `xdotool` is available"}


def press_hotkey(combo: str) -> dict[str, Any]:
    raw = (combo or "").strip()
    if not raw:
        return {"ok": False, "error": "combo is required (e.g. 'ctrl+c', 'alt+Tab', 'Return')"}
    parts = [p.strip() for p in re.split(r"[+\s]+", raw) if p.strip()]
    key = parts[-1]
    mods = [m.lower() for m in parts[:-1]]
    key_aliases = {
        "enter": "Return",
        "return": "Return",
        "esc": "Escape",
        "escape": "Escape",
        "tab": "Tab",
        "space": "space",
        "backspace": "BackSpace",
        "del": "Delete",
        "delete": "Delete",
        "up": "Up",
        "down": "Down",
        "left": "Left",
        "right": "Right",
    }
    xkb_key = key_aliases.get(key.lower(), key)
    ok, detail = hand_gesture_helper._send_wtype_combo(mods, xkb_key, f"Pressed {raw}")
    return {"ok": ok, "detail": detail}


# -- 5. Web Fetch & Quick Search -----------------------------------------------


def fetch_web_url(url: str, max_chars: int = 5000) -> dict[str, Any]:
    raw = (url or "").strip()
    if not raw:
        return {"ok": False, "error": "url is required"}
    if not re.match(r"^https?://", raw, re.I):
        raw = "https://" + raw
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return {"ok": False, "error": "Invalid HTTP/HTTPS URL"}
    req = urllib.request.Request(raw, headers={"User-Agent": "Dhiyami-WebFetch/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            ctype = str(resp.headers.get("Content-Type") or "")
            body = resp.read(250_000).decode("utf-8", errors="replace")
            if "html" in ctype.lower():
                body = re.sub(r"<(script|style)[^>]*>[\s\S]*?</\1>", " ", body, flags=re.I)
                body = re.sub(r"<[^>]+>", " ", body)
                body = re.sub(r"\s+", " ", body).strip()
            return {"ok": True, "url": raw, "status": resp.status, "content_type": ctype, "content": body[:max_chars]}
    except Exception as exc:
        return {"ok": False, "url": raw, "error": str(exc)}


# -- 6. Tool Definitions (OpenAI Function Calling Schema) ----------------------


def _fn(name: str, desc: str, props: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": desc,
            "parameters": {
                "type": "object",
                "properties": props,
                **({"required": required} if required else {}),
            },
        },
    }


SYSTEM_TOOLS: list[dict[str, Any]] = [
    _fn(
        "scan_open_ports",
        "Inspect THIS machine's live open TCP/UDP listening ports, local addresses, owning PIDs, process names, and optionally run a local nmap audit.",
        {
            "include_udp": {"type": "boolean", "description": "Include UDP sockets (default true)."},
            "include_established": {"type": "boolean", "description": "Include established connections (default false)."},
            "use_nmap": {"type": "boolean", "description": "Also run nmap -sV on 127.0.0.1 top ports (default false)."},
            "limit": {"type": "integer"},
        },
    ),
    _fn(
        "network_info",
        "Inspect network interfaces/IP addresses, default gateway, DNS servers, active Wi-Fi SSID/signal, and optionally ping a host.",
        {"ping_host": {"type": "string"}},
    ),
    _fn(
        "system_health",
        "Get live CPU cores/load, RAM, swap, mounted disks, uptime, battery capacity, thermal zones, and top resource-consuming processes.",
        {},
    ),
    _fn(
        "list_processes",
        "List running OS processes filtered by name/arguments.",
        {"query": {"type": "string"}, "limit": {"type": "integer"}},
    ),
    _fn(
        "manage_process",
        "Pause, resume, or terminate a running non-critical user process by PID (terminate requires user confirmation).",
        {
            "pid": {"type": "integer"},
            "action": {"type": "string", "enum": ["pause", "resume", "terminate"]},
            "confirmed": {"type": "boolean"},
        },
        ["pid", "action"],
    ),
    _fn(
        "service_status",
        "List systemd services (user or system scope) filtered by state ('running', 'failed', 'active') or search query.",
        {
            "scope": {"type": "string", "enum": ["user", "system"]},
            "state": {"type": "string"},
            "query": {"type": "string"},
        },
    ),
    _fn(
        "run_shell",
        "Execute a real terminal command on the user's workstation (read-only/workspace commands run immediately; destructive/privileged commands prompt for confirmation).",
        {
            "command": {"type": "string", "description": "Shell command to execute."},
            "cwd": {"type": "string", "description": "Optional working directory inside home/workspace/media."},
            "timeout_sec": {"type": "integer", "description": "Timeout in seconds (1-90, default 20)."},
        },
        ["command"],
    ),
    _fn(
        "list_files",
        "List files and directories inside a user folder (home, workspace, Downloads, /run/media, /tmp).",
        {"path": {"type": "string"}, "show_hidden": {"type": "boolean"}},
    ),
    _fn(
        "find_files",
        "Search files by glob pattern or ripgrep text match inside a directory.",
        {"root_path": {"type": "string"}, "pattern": {"type": "string"}, "text_query": {"type": "string"}, "limit": {"type": "integer"}},
    ),
    _fn(
        "read_file",
        "Read line-numbered text from a file in the user workspace or home directory.",
        {"path": {"type": "string"}, "start_line": {"type": "integer"}, "end_line": {"type": "integer"}},
        ["path"],
    ),
    _fn(
        "manage_file",
        "Create/overwrite a file ('write_file'), make a folder ('mkdir'), rename ('rename'), or delete ('delete', confirmation required).",
        {
            "action": {"type": "string", "enum": ["mkdir", "write_file", "rename", "delete"]},
            "path": {"type": "string", "description": "Target directory (for mkdir/write_file) or target path (for rename/delete)."},
            "new_name": {"type": "string", "description": "Filename or new name."},
            "content": {"type": "string", "description": "File text content when action is write_file."},
            "confirmed": {"type": "boolean"},
        },
        ["action", "path"],
    ),
    _fn(
        "open_path_or_url",
        "Open a folder ('downloads', '~/Projects', etc.) in the file manager or open an http/https URL in the user's browser.",
        {"target": {"type": "string"}},
        ["target"],
    ),
    _fn(
        "launch_app",
        "Launch an installed desktop application by name or alias (e.g. 'thunar', 'firefox', 'code', 'terminal', 'vlc').",
        {"app": {"type": "string"}, "target_arg": {"type": "string"}},
        ["app"],
    ),
    _fn(
        "window_control",
        "List open OS windows, focus/close a window by name, or trigger screen snapshot / window scan.",
        {
            "action": {"type": "string", "enum": ["list", "scan", "screenshot", "focus", "close"]},
            "query": {"type": "string", "description": "App or window title substring for focus/close."},
        },
        ["action"],
    ),
    _fn(
        "desktop_input",
        "Control real desktop input & media: type text, press hotkeys (ctrl+c, alt+tab), volume/brightness/media, scroll, zoom, tabs, clipboard, or send a desktop notification.",
        {
            "kind": {
                "type": "string",
                "enum": [
                    "type", "hotkey", "clipboard_read", "clipboard_write", "notify",
                    "volume_up", "volume_down", "volume_mute", "volume_set",
                    "brightness_up", "brightness_down", "brightness_set",
                    "media_play_pause", "media_next", "media_prev",
                    "tab_next", "tab_prev", "tab_close", "scroll_up", "scroll_down",
                    "zoom_in", "zoom_out", "zoom_reset",
                ],
            },
            "text": {"type": "string"},
            "level": {"type": "integer"},
        },
        ["kind"],
    ),
    _fn(
        "cyber_audit",
        "Run a real defensive/authorized security tool: 'http_headers', 'tls_cert', 'dns_posture', 'nmap_local', or 'secret_scan'.",
        {
            "check": {"type": "string", "enum": ["http_headers", "tls_cert", "dns_posture", "nmap_local", "secret_scan"]},
            "target": {"type": "string", "description": "URL, hostname, domain, or workspace path."},
        },
        ["check", "target"],
    ),
    _fn(
        "web_lookup",
        "Search the web for quick factual info or fetch readable text from a public URL.",
        {"query": {"type": "string"}, "url": {"type": "string"}},
    ),
    _fn(
        "memory_or_reminder",
        "Save/search persistent memory facts or set/list reminders for the user.",
        {
            "action": {"type": "string", "enum": ["remember", "recall", "set_reminder", "list_reminders", "search_kb"]},
            "text": {"type": "string"},
            "in_minutes": {"type": "integer"},
        },
        ["action"],
    ),
    _fn(
        "launch_agent_swarm",
        "Dispatch Dhiyami's grouped cyber/AI multi-agent swarm (Blue Team, Red Team, Bug Bounty, MLOps, LLM Safety, Data) on a goal.",
        {"goal": {"type": "string"}, "category": {"type": "string", "enum": ["", "cyber", "aiml"]}, "target": {"type": "string"}},
        ["goal"],
    ),
]


def _load_json_list(path: Path) -> list[dict[str, Any]]:
    try:
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return data
    except Exception:
        pass
    return []


def _save_json_list(path: Path, data: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def execute_tool(name: str, args: dict[str, Any] | None = None, session_key: str = "default") -> dict[str, Any]:
    """Execute one unified OS/system tool and return JSON-serializable structured output."""
    args = dict(args or {})
    tname = (name or "").strip()

    try:
        if tname == "scan_open_ports":
            return scan_open_ports(
                include_udp=bool(args.get("include_udp", True)),
                include_established=bool(args.get("include_established", False)),
                use_nmap=bool(args.get("use_nmap", False)),
                limit=int(args.get("limit") or 80),
            )

        if tname == "network_info":
            return get_network_info(ping_host=str(args.get("ping_host") or ""))

        if tname == "system_health":
            return get_system_health_full()

        if tname == "list_processes":
            return list_processes(query=str(args.get("query") or ""), limit=int(args.get("limit") or 25))

        if tname == "manage_process":
            pid = int(args.get("pid") or 0)
            act = str(args.get("action") or "pause").strip().lower()
            if act == "terminate" and not bool(args.get("confirmed", False)):
                return _hold_confirmation(session_key, f"Terminate process PID {pid}", "manage_process", {"pid": pid, "action": act})
            return pc_manager_helper.signal_user_process(pid, act)

        if tname == "service_status":
            return list_services(
                scope=str(args.get("scope") or "user"),
                state=str(args.get("state") or ""),
                query=str(args.get("query") or ""),
            )

        if tname == "run_shell":
            return run_shell_command(
                command=str(args.get("command") or ""),
                cwd=str(args.get("cwd") or ""),
                timeout_sec=int(args.get("timeout_sec") or 20),
                confirmed=bool(args.get("confirmed", False)),
                session_key=session_key,
            )

        if tname == "list_files":
            res = pc_manager_helper.scan_directory(
                str(args.get("path") or str(Path.home())),
                show_hidden=bool(args.get("show_hidden", False)),
                max_entries=80,
            )
            return {"ok": True, **res}

        if tname == "find_files":
            return find_files(
                root_path=str(args.get("root_path") or str(ROOT)),
                pattern=str(args.get("pattern") or "*"),
                text_query=str(args.get("text_query") or ""),
                limit=int(args.get("limit") or 50),
            )

        if tname == "read_file":
            return read_file_lines(
                path=str(args.get("path") or ""),
                start_line=int(args.get("start_line") or 1),
                end_line=int(args.get("end_line") or 160),
            )

        if tname == "manage_file":
            act = str(args.get("action") or "").strip().lower()
            tgt = str(args.get("path") or "")
            if act == "delete" and not bool(args.get("confirmed", False)):
                return _hold_confirmation(session_key, f"Delete path `{tgt}`", "manage_file", {"action": "delete", "path": tgt})
            return pc_manager_helper.manage_filesystem(
                act,
                tgt,
                new_name=str(args.get("new_name") or ""),
                content=str(args.get("content") or ""),
            )

        if tname == "open_path_or_url":
            return pc_manager_helper.open_folder_or_target(str(args.get("target") or ""))

        if tname == "launch_app":
            return pc_manager_helper.launch_application(str(args.get("app") or ""), str(args.get("target_arg") or ""))

        if tname == "window_control":
            act = str(args.get("action") or "list").strip().lower()
            if act == "list":
                return {"ok": True, **pc_manager_helper.scan_windows_and_displays()}
            if act == "scan":
                return {"ok": True, **pc_manager_helper.run_live_window_scan(trigger="agent_tool", capture_image=False)}
            if act == "screenshot":
                return {"ok": True, **pc_manager_helper.capture_screen_snapshot(scan_ocr=False, fast_jpeg=True)}
            if act in ("focus", "close"):
                return pc_manager_helper.control_window_by_name(str(args.get("query") or ""), act)
            return {"ok": False, "error": f"Unknown window_control action: {act}"}

        if tname == "desktop_input":
            kind = str(args.get("kind") or "").strip().lower()
            txt = str(args.get("text") or "")
            if kind == "type":
                return keyboard_type_text(txt)
            if kind == "hotkey":
                return press_hotkey(txt)
            if kind == "clipboard_read":
                return clipboard_rw("read")
            if kind == "clipboard_write":
                return clipboard_rw("write", txt)
            if kind == "notify":
                return send_desktop_notification("Dhiyami", txt)
            params: dict[str, Any] = {}
            if args.get("level") is not None:
                params["level"] = int(args["level"])
            return hand_gesture_helper.execute_action(kind, params)

        if tname == "cyber_audit":
            chk = str(args.get("check") or "").strip().lower()
            tgt = str(args.get("target") or "").strip()
            if chk == "http_headers":
                return cyber_defense_tools.http_header_audit(tgt, allow_local=tgt.startswith(("http://127.", "http://localhost", "https://localhost")))
            if chk == "tls_cert":
                return cyber_defense_tools.tls_cert_inspect(tgt)
            if chk == "dns_posture":
                return cyber_defense_tools.dns_posture_check(tgt)
            if chk == "nmap_local":
                return pentest_bounty_helper.run_nmap_service_audit(tgt or "127.0.0.1", top_ports=30)
            if chk == "secret_scan":
                import startup_studio_helper
                p = pc_manager_helper._safe_resolve(tgt or str(ROOT))
                return {"ok": True, **startup_studio_helper.scan_workspace_security(p, check_osv=False)}
            return {"ok": False, "error": f"Unknown cyber_audit check: {chk}"}

        if tname == "web_lookup":
            url = str(args.get("url") or "").strip()
            if url:
                return fetch_web_url(url)
            q = str(args.get("query") or "").strip()
            hit = aura_bridge_helper.web_quick_lookup(q)
            return {"ok": True, "query": q, "result": hit} if hit else {"ok": False, "error": f"No instant lookup found for '{q}'"}

        if tname == "memory_or_reminder":
            act = str(args.get("action") or "").strip().lower()
            txt = str(args.get("text") or "").strip()
            if act == "remember" and txt:
                mem = _load_json_list(MEMORY_PATH)
                item = {"id": int(time.time() * 1000) % 1_000_000, "fact": txt, "ts": time.time(), "ts_iso": datetime.now().isoformat(timespec="minutes")}
                mem.insert(0, item)
                _save_json_list(MEMORY_PATH, mem)
                return {"ok": True, **item}
            if act == "recall":
                mem = _load_json_list(MEMORY_PATH)
                hits = [m for m in mem if not txt or txt.lower() in str(m.get("fact", "")).lower()]
                return {"ok": True, "memories": hits[:15]}
            if act == "set_reminder" and txt:
                rems = _load_json_list(REMINDERS_PATH)
                mins = max(1, int(args.get("in_minutes") or 30))
                due = time.time() + mins * 60
                item = {"id": int(time.time() * 1000) % 1_000_000, "due": due, "due_iso": datetime.fromtimestamp(due).isoformat(timespec="minutes"), "text": txt, "done": False}
                rems.append(item)
                _save_json_list(REMINDERS_PATH, rems)
                return {"ok": True, **item}
            if act == "list_reminders":
                return {"ok": True, "reminders": _load_json_list(REMINDERS_PATH)[:20]}
            if act == "search_kb":
                return {"ok": True, **aura_bridge_helper.search_kb(txt or "overview", top_k=4)}
            return {"ok": False, "error": f"Invalid memory_or_reminder action: {act}"}

        if tname == "launch_agent_swarm":
            goal = str(args.get("goal") or "").strip()
            if not goal:
                return {"ok": False, "error": "goal is required"}
            cat = str(args.get("category") or "").strip()
            tgt = str(args.get("target") or "").strip()
            if cat in ("cyber", "aiml"):
                return {"ok": True, **multi_agent.dispatch_group_swarm(goal, category=cat, target=tgt, include_synthesis=True, run_tools=True)}
            return {"ok": True, **multi_agent.dispatch_ai_swarm(goal, target=tgt, include_synthesis=True, run_tools=True)}

        return {"ok": False, "error": f"Unknown tool: {tname}"}
    except Exception as exc:
        return {"ok": False, "tool": tname, "error": str(exc)}


# -- 7. Fast-Path Instant OS Commands (Zero-Latency Chat & Voice) --------------


def try_fast_os_command(prompt_text: str, session_key: str = "default") -> tuple[str, str] | None:
    """Handle common direct OS requests immediately (returns (reply_text, tool_name) or None)."""
    pending_out = check_pending_confirmation(session_key, prompt_text)
    if pending_out is not None:
        return pending_out, "confirmation_exec"

    raw = (prompt_text or "").strip()
    if not raw or len(raw) > 200:
        return None
    low = re.sub(r"[?!.]+$", "", raw.lower()).strip()

    # Open ports / listening sockets
    if re.search(r"\b(open\s*ports?|listening\s+ports?|port\s+scan|scan\s+.*ports?|netstat|open\s+sockets?)\b", low):
        use_nmap = "nmap" in low
        scan = scan_open_ports(include_udp=True, include_established=False, use_nmap=use_nmap)
        return format_open_ports_markdown(scan), "scan_open_ports"

    # System health / CPU / RAM / Disk / Battery
    if re.fullmatch(
        r"(?:check\s+|show\s+|what(?:'s| is)\s+(?:my\s+)?)?(?:system\s+(?:health|status|stats|info)|cpu(?:\s+and\s+ram|\s+usage)?|ram\s+usage|memory\s+usage|disk\s+(?:usage|space)|battery(?:\s+status)?)",
        low,
    ):
        h = get_system_health_full()
        mem = h.get("memory") or {}
        load = h.get("loadAvg") or {}
        disks = h.get("disks") or []
        disk_str = ", ".join(f"`{d['mount']}` {d['usedPct']}%" for d in disks[:4]) or "n/a"
        bat = h.get("batteries") or []
        bat_str = f" | Battery: **{bat[0]['capacityPct']}%** ({bat[0]['status']})" if bat else ""
        top = ", ".join(f"{p.get('comm', 'proc')} ({p.get('cpu', 0)}% CPU, {p.get('rssMb', 0)} MB)" for p in (h.get("processes") or [])[:4])
        msg = (
            f"**{h.get('hostname')}** (`{h.get('os')}`, {h.get('cpuCores')} cores): "
            f"Load `{load.get('m1', 0)}` | RAM **{mem.get('usedGb', 0)} / {mem.get('totalGb', 0)} GB ({mem.get('usedPct', 0)}%)**{bat_str}\n"
            f"- Disks: {disk_str}\n"
            f"- Top processes: {top or 'n/a'}"
        )
        return msg, "system_health"

    # Network / IP / Wi-Fi
    if re.fullmatch(r"(?:what(?:'s| is)\s+my\s+|show\s+|check\s+)?(?:ip\s*(?:address)?|local\s+ip|wifi(?:\s+status)?|network\s+(?:info|status))", low):
        net = get_network_info()
        ifaces = [
            f"`{i['name']}` ({', '.join(i['addresses'][:2])})"
            for i in (net.get("interfaces") or [])
            if i.get("name") != "lo"
        ]
        wifi_note = f"\n- Wi-Fi: `{net['wifi']}`" if net.get("wifi") else ""
        route_note = f"\n- Default route: `{net['default_route']}`" if net.get("default_route") else ""
        return (
            f"Network on **{net.get('hostname')}**: {', '.join(ifaces) or 'no active non-loopback interfaces'}"
            f"{wifi_note}{route_note}"
        ), "network_info"

    # Clipboard read
    if re.fullmatch(r"(?:what(?:'s| is)\s+in\s+(?:my\s+)?|read\s+|show\s+)?clipboard", low):
        cb = clipboard_rw("read")
        if cb.get("ok"):
            val = cb.get("text") or ""
            return (f"Clipboard:\n```text\n{val[:1000]}\n```" if val else "Clipboard is currently empty."), "desktop_input"

    # Quick desktop notification: "notify me <msg>" / "send notification <msg>"
    m_not = re.match(r"^(?:notify(?:\s+me)?|send\s+(?:a\s+)?notification)\s+(.+)$", raw, re.I)
    if m_not:
        res = send_desktop_notification("Dhiyami", m_not.group(1).strip())
        if res.get("ok"):
            return str(res["detail"]), "desktop_input"

    # Quick typing: "type <text>"
    m_type = re.match(r"^(?:please\s+)?type\s+(.+)$", raw, re.I)
    if m_type and len(m_type.group(1)) <= 300:
        res = keyboard_type_text(m_type.group(1))
        if res.get("ok"):
            return str(res["detail"]), "desktop_input"

    return None
