"""Live OS process/software graph, icon extension-pack resolver, and software lookup."""

from __future__ import annotations

import json
import os
import re
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable

ICON_CACHE_DIR = Path.home() / ".dhiyami" / "icon-pack"

# Map process/software tokens -> SimpleIcons slug + local icon filenames + architectural profile
SOFTWARE_CATALOG: dict[str, dict[str, Any]] = {
    "firedragon": {
        "display": "FireDragon Browser",
        "slug": "firefox",
        "localIcons": ["org.garudalinux.firedragon.png", "firedragon.png"],
        "group": "Browsers",
        "impact": "warning",
        "looksLike": "Dark privacy-focused Gecko web browser window with multi-tab sidebar and WebGL HUD tab.",
        "needs": ["GPU Process", "WebExtensions", "Network Socket", "1.2+ GB RAM"],
        "pros": ["Strong tracker isolation", "Native Wayland/WebGL2 support", "Low background telemetry"],
        "cons": ["High multi-tab RAM usage", "GPU reset drops WebGL contexts"],
    },
    "firefox": {
        "display": "Firefox Browser",
        "slug": "firefox",
        "localIcons": ["firefox.png", "firefox.svg"],
        "group": "Browsers",
        "impact": "warning",
        "looksLike": "Gecko-based multi-process browser rendering active web UI tabs.",
        "needs": ["GPU Process", "Network", "Audio Output"],
        "pros": ["Open-source engine", "Strong container isolation"],
        "cons": ["Isolated Web Content tabs consume significant RAM"],
    },
    "chrome": {
        "display": "Google Chrome",
        "slug": "googlechrome",
        "localIcons": ["google-chrome.png", "chromium.png"],
        "group": "Browsers",
        "impact": "warning",
        "looksLike": "Chromium-based browser with Web Speech API and DevTools support.",
        "needs": ["GPU Process", "Sandbox", "Network"],
        "pros": ["Full Web Speech API", "Fast V8 JIT"],
        "cons": ["High memory footprint under many tabs"],
    },
    "brave": {
        "display": "Brave Browser",
        "slug": "brave",
        "localIcons": ["brave-desktop.png"],
        "group": "Browsers",
        "impact": "warning",
        "looksLike": "Shield-protected Chromium browser with dark tab bar.",
        "needs": ["GPU Process", "Network"],
        "pros": ["Built-in ad/tracker blocking", "Chromium compatibility"],
        "cons": ["Heavy background renderer processes"],
    },
    "vivaldi": {
        "display": "Vivaldi Browser",
        "slug": "vivaldi",
        "localIcons": ["vivaldi.png"],
        "group": "Browsers",
        "impact": "safe",
        "looksLike": "Customizable Chromium browser with tiled tabs and side panels.",
        "needs": ["GPU Process", "Network"],
        "pros": ["Power-user tab tiling", "Low coupling to core services"],
        "cons": ["UI layer adds slight memory overhead"],
    },
    "antigravity": {
        "display": "Antigravity IDE",
        "slug": "visualstudiocode",
        "localIcons": ["antigravity.png", "code.png"],
        "group": "Developer IDEs",
        "impact": "critical",
        "looksLike": "Dark AI-native IDE workspace with file explorer, editor panes, terminal, and agent chat.",
        "needs": ["Electron Runtime", "tsserver", "Node.js", "Filesystem Access"],
        "pros": ["Integrated AI coding agents", "Live workspace diagnostics & terminal"],
        "cons": ["Multiple helper processes use ~2+ GB RAM"],
    },
    "code": {
        "display": "VS Code",
        "slug": "visualstudiocode",
        "localIcons": ["code.png", "vscode.png"],
        "group": "Developer IDEs",
        "impact": "warning",
        "looksLike": "Dark modular code editor with integrated terminal and extension host.",
        "needs": ["Electron", "Language Servers", "Git"],
        "pros": ["Rich extension ecosystem", "Fast TypeScript IntelliSense"],
        "cons": ["Extension host spikes CPU on large workspaces"],
    },
    "electron": {
        "display": "Electron Shell",
        "slug": "electron",
        "localIcons": ["ai.opencode.desktop.png"],
        "group": "Desktop Runtimes",
        "impact": "critical",
        "looksLike": "Chromium + Node desktop container hosting desktop UI applications.",
        "needs": ["Wayland/X11 Compositor", "GPU Driver", "Node.js"],
        "pros": ["Cross-platform native desktop shell", "IPC OS integration"],
        "cons": ["High baseline RAM per app instance"],
    },
    "next-server": {
        "display": "Next.js AURA Server",
        "slug": "nextdotjs",
        "localIcons": [],
        "group": "AI Services",
        "impact": "critical",
        "looksLike": "Full-stack React 19 + App Router web server and SSE API gateway on port 3000.",
        "needs": ["Node.js 22+", "SQLite DB", "Port 3000"],
        "pros": ["Single deployable UI + API + SSE", "Sub-second local responses"],
        "cons": ["Stopping it immediately drops port 3000 Web UI"],
    },
    "node": {
        "display": "Node.js / Vite Runtime",
        "slug": "nodedotjs",
        "localIcons": [],
        "group": "Runtimes",
        "impact": "critical",
        "looksLike": "V8 JavaScript runtime powering Vite HMR frontend and API tooling.",
        "needs": ["TCP Ports (5173/3000)", "Filesystem Watchers"],
        "pros": ["Fast async I/O & HMR", "Native TypeScript execution in Node 26"],
        "cons": ["Single-threaded event loop blocks on heavy sync CPU work"],
    },
    "vite": {
        "display": "Vite Dev Server",
        "slug": "vite",
        "localIcons": [],
        "group": "Frontend Tooling",
        "impact": "warning",
        "looksLike": "Fast ESM dev server & proxy serving React/Tailwind frontend on port 5173.",
        "needs": ["Node.js", "Port 5173", "Backend Proxy :8100"],
        "pros": ["Instant HMR updates", "Clean WebSocket/API proxy"],
        "cons": ["Dev mode only; production uses static bundle"],
    },
    "python": {
        "display": "Python 3.14 Engine",
        "slug": "python",
        "localIcons": [],
        "group": "AI Backends",
        "impact": "critical",
        "looksLike": "Python runtime executing Dhiyami Ops-Lite, AURA Orchestrator, and Voice Worker.",
        "needs": ["Ports 8000 / 8001 / 8100", "psutil / stdlib HTTP"],
        "pros": ["Zero-dependency HTTP server", "Direct OS & ML integration"],
        "cons": ["Stopping it halts backend APIs & automations"],
    },
    "sway": {
        "display": "Sway Wayland Compositor",
        "slug": "linux",
        "localIcons": ["swayimg.png", "xfce4-logo.png"],
        "group": "OS Display",
        "impact": "critical",
        "looksLike": "Tiling Wayland window manager compositing every desktop application.",
        "needs": ["DRM/KMS GPU", "Wayland Clients"],
        "pros": ["Ultra-low latency tiling", "Clean Wayland isolation"],
        "cons": ["Crash terminates all graphical GUI sessions"],
    },
    "vlc": {
        "display": "VLC Media Player",
        "slug": "vlcmediaplayer",
        "localIcons": ["vlc.png"],
        "group": "Media",
        "impact": "safe",
        "looksLike": "Orange-cone multimedia player decoding local audio/video streams.",
        "needs": ["Audio Sink", "Video Decoder"],
        "pros": ["Plays virtually every codec", "Independent from assistant core"],
        "cons": ["Hardware decoding depends on GPU driver"],
    },
    "docker": {
        "display": "Docker Engine",
        "slug": "docker",
        "localIcons": [],
        "group": "Containers",
        "impact": "warning",
        "looksLike": "Container runtime managing isolated PostgreSQL, Redis, and sandbox services.",
        "needs": ["cgroups v2", "OverlayFS"],
        "pros": ["Reproducible service isolation", "Clean resource limits"],
        "cons": ["Daemon restart interrupts running containers"],
    },
    "ollama": {
        "display": "Ollama Local LLM",
        "slug": "ollama",
        "localIcons": [],
        "group": "AI Backends",
        "impact": "warning",
        "looksLike": "Local model server exposing OpenAI-compatible inference on port 11434.",
        "needs": ["4+ GB VRAM/RAM", "Port 11434"],
        "pros": ["100% offline privacy", "$0 API token cost"],
        "cons": ["High RAM/VRAM usage during generation"],
    },
    "opencode": {
        "display": "OpenCode CLI",
        "slug": "gnubash",
        "localIcons": ["ai.opencode.desktop.png"],
        "group": "Developer Tools",
        "impact": "safe",
        "looksLike": "Terminal-first AI coding assistant running in shell.",
        "needs": ["Terminal PTY", "LLM API Key"],
        "pros": ["Lightweight CLI workflow", "Isolated from web UI"],
        "cons": ["Independent session state"],
    },
    "systemd": {
        "display": "systemd Manager",
        "slug": "linux",
        "localIcons": [],
        "group": "OS Core",
        "impact": "critical",
        "looksLike": "Core Linux service & user-session supervisor managing all system daemons and user scopes.",
        "needs": ["Kernel cgroups v2", "D-Bus Socket"],
        "pros": ["Auto-restarts services", "Clean cgroup resource tracking"],
        "cons": ["Terminating user systemd collapses desktop & audio units"],
    },
    "dbus": {
        "display": "D-Bus Message Bus",
        "slug": "linux",
        "localIcons": [],
        "group": "OS Core",
        "impact": "critical",
        "looksLike": "IPC message bus routing desktop notifications, portals, audio, and network events.",
        "needs": ["Unix Domain Sockets", "systemd"],
        "pros": ["Fast local IPC", "Standardized desktop portals"],
        "cons": ["Stopping it freezes portals, clipboard, and desktop integrations"],
    },
    "pipewire": {
        "display": "PipeWire Audio Graph",
        "slug": "linux",
        "localIcons": ["multimedia-volume-control.png"],
        "group": "Audio & Media",
        "impact": "warning",
        "looksLike": "Low-latency multimedia router handling mic capture and dhiyami speech playback.",
        "needs": ["ALSA Kernel Drivers", "WirePlumber Session"],
        "pros": ["Sub-10ms mic + audio routing", "PulseAudio & JACK compatibility"],
        "cons": ["Restart briefly mutes microphone input in dhiyami voice mode"],
    },
    "wireplumber": {
        "display": "WirePlumber Session",
        "slug": "linux",
        "localIcons": [],
        "group": "Audio & Media",
        "impact": "warning",
        "looksLike": "Policy controller managing audio endpoints and default mic/speaker devices.",
        "needs": ["PipeWire", "D-Bus"],
        "pros": ["Automatic headset switching", "Low memory footprint"],
        "cons": ["Misconfiguration can mute default sink"],
    },
    "waybar": {
        "display": "Waybar Status Bar",
        "slug": "linux",
        "localIcons": [],
        "group": "OS Display",
        "impact": "safe",
        "looksLike": "Top Wayland panel displaying workspaces, network speed, CPU/RAM meters, and clock.",
        "needs": ["Sway Compositor", "GTK3"],
        "pros": ["Real-time bar metrics", "Easily restartable"],
        "cons": ["Safe to restart without affecting running apps"],
    },
    "foot": {
        "display": "Foot Terminal",
        "slug": "gnubash",
        "localIcons": ["foot.png"],
        "group": "Developer Tools",
        "impact": "safe",
        "looksLike": "Ultra-fast GPU-accelerated Wayland terminal emulator.",
        "needs": ["Wayland", "Shell / PTY"],
        "pros": ["Minimal RAM footprint", "Server/client daemon support"],
        "cons": ["Closing terminal ends attached foreground shells"],
    },
    "networkmanager": {
        "display": "NetworkManager",
        "slug": "linux",
        "localIcons": ["network-workgroup.png"],
        "group": "Networking",
        "impact": "critical",
        "looksLike": "Network connection daemon managing Wi-Fi, Ethernet, DNS, and routes.",
        "needs": ["wpa_supplicant", "D-Bus", "Kernel Netlink"],
        "pros": ["Automatic Wi-Fi/DNS failover"],
        "cons": ["Stopping it drops internet connectivity for Cloud AI & Web search"],
    },
    "polkit": {
        "display": "Polkit Auth Agent",
        "slug": "linux",
        "localIcons": [],
        "group": "Security",
        "impact": "warning",
        "looksLike": "Privilege authorization daemon gating privileged desktop actions.",
        "needs": ["D-Bus", "PAM"],
        "pros": ["Principle of least privilege"],
        "cons": ["Desktop sudo prompts fail if stopped"],
    },
    "bash": {
        "display": "Shell / Terminal",
        "slug": "gnubash",
        "localIcons": ["foot.png"],
        "group": "System",
        "impact": "safe",
        "looksLike": "Interactive command-line shell executing scripts and dev servers.",
        "needs": ["TTY", "PATH Binaries"],
        "pros": ["Direct system automation", "Minimal memory overhead"],
        "cons": ["Mistyped commands can alter files"],
    },
}


GROUP_COLORS: dict[str, str] = {
    "Core AI Brain": "#22d3ee",
    "AI Backends": "#6366f1",
    "AI Services": "#818cf8",
    "Browsers": "#f59e0b",
    "Developer IDEs": "#38bdf8",
    "Desktop Runtimes": "#a855f7",
    "Runtimes": "#10b981",
    "Frontend Tooling": "#34d399",
    "OS Display": "#ec4899",
    "OS Core": "#60a5fa",
    "Audio & Media": "#fb7185",
    "Media": "#fb923c",
    "Containers": "#0ea5e9",
    "Developer Tools": "#2dd4bf",
    "Networking": "#f43f5e",
    "Security": "#c084fc",
    "System": "#94a3b8",
    "System Processes": "#64748b",
}


def _read_comm(pid: int, fallback: str) -> str:
    try:
        raw = Path(f"/proc/{pid}/comm").read_text(encoding="utf-8").strip()
        if raw:
            return raw
    except Exception:
        pass
    first = fallback.strip().split()[0] if fallback.strip() else ""
    return first.rsplit("/", 1)[-1] or first or "process"


def _match_catalog(comm: str, args: str) -> tuple[str, dict[str, Any]]:
    hay = f"{comm} {args}".lower()
    for key, meta in SOFTWARE_CATALOG.items():
        if key in hay:
            return key, meta
    if comm.lower().startswith("isolated web") or "firefox" in hay and "firedragon" in hay:
        return "firedragon", SOFTWARE_CATALOG["firedragon"]
    if "chrome" in hay or "chromium" in hay:
        return "chrome", SOFTWARE_CATALOG["chrome"]
    clean = re.sub(r"[^a-z0-9._-]+", "", comm.lower()) or "process"
    return clean, {
        "display": comm.strip() or "System Process",
        "slug": clean,
        "localIcons": [],
        "group": "System Processes",
        "impact": "safe",
        "looksLike": f"Active OS process ({comm}) running on {os.uname().sysname}.",
        "needs": ["OS Scheduler", "Virtual Memory"],
        "pros": ["Managed by OS kernel", "Low coupling"],
        "cons": ["Resource usage scales with workload"],
    }


def _sample_os_processes(limit: int = 96) -> list[dict[str, Any]]:
    try:
        out = subprocess.check_output(
            ["ps", "-eww", "-o", "pid=,ppid=,pcpu=,pmem=,rss=,user=,stat=,args=", "--sort=-pcpu"],
            text=True,
            timeout=3,
        )
        rows: list[dict[str, Any]] = []
        pat = re.compile(r"^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)(?:\s+(.*))?$")
        for line in out.splitlines():
            if not line.strip():
                continue
            m = pat.match(line)
            if not m:
                continue
            pid = int(m.group(1))
            ppid = int(m.group(2))
            if pid <= 1 or ppid == 2:
                continue
            args = (m.group(8) or "").strip()
            if args.startswith("ps ") and "ppid=" in args:
                continue
            comm = _read_comm(pid, args)
            stat = m.group(7)
            if comm in ("kthreadd", "ps") or stat.startswith(("T", "Z", "X")):
                continue
            rows.append({
                "pid": pid,
                "ppid": ppid,
                "cpu": round(float(m.group(3) or 0), 1),
                "mem": round(float(m.group(4) or 0), 1),
                "rssMb": round(int(m.group(5) or 0) / 1024),
                "user": m.group(6),
                "stat": stat,
                "comm": comm,
                "args": args[:160],
            })
            if len(rows) >= limit:
                break
        return rows
    except Exception:
        return [
            {
                "pid": os.getpid(),
                "ppid": os.getppid(),
                "cpu": 1.2,
                "mem": 1.8,
                "rssMb": 48,
                "user": os.environ.get("USER", "user"),
                "stat": "S",
                "comm": "python3",
                "args": "ops_dev_server.py",
            },
        ]


def build_system_graph(
    actions: list[dict[str, Any]],
    automations: list[dict[str, Any]],
    agents_state: dict[str, Any],
) -> dict[str, Any]:
    now_ms = int(time.time() * 1000)
    procs = _sample_os_processes(96)
    hostname = os.uname().nodename or "host"

    nodes: list[dict[str, Any]] = [
        {
            "id": "core-Urvashi",
            "name": f"Dhiyami × AURA ({hostname})",
            "layer": 0,
            "shape": "sphere",
            "group": "Core AI Brain",
            "color": "#22d3ee",
            "iconSlug": "python",
            "pid": os.getpid(),
            "ppid": os.getppid(),
            "cpu": 2.4,
            "mem": 2.1,
            "rssMb": 64,
            "instances": len(procs),
            "status": "running",
            "impactIfStopped": "critical",
            "looksLike": f"Unified Big Bang Intelligence Core orchestrating {len(procs)} live OS processes on {hostname}.",
            "needs": ["Python 3.14", "Port 8100", "Groq / NVIDIA LLM Key"],
            "pros": ["Real-time multi-agent + AURA RAG + 3D telemetry"],
            "cons": ["Central hub: stopping it disconnects Unified UI & Voice HUD"],
        }
    ]
    links: list[dict[str, Any]] = []

    # Group all live OS processes by application / service key (just like Assistant's full constellation)
    grouped: dict[str, dict[str, Any]] = {}
    for p in procs:
        key, meta = _match_catalog(p["comm"], p["args"])
        g = grouped.setdefault(key, {
            "key": key,
            "meta": meta,
            "procs": [],
            "cpu": 0.0,
            "mem": 0.0,
            "rssMb": 0,
        })
        g["procs"].append(p)
        g["cpu"] = round(g["cpu"] + p["cpu"], 1)
        g["mem"] = round(g["mem"] + p["mem"], 1)
        g["rssMb"] += p["rssMb"]

    sw_keys: list[str] = []
    # Sort software clusters by instance count + CPU usage
    sorted_groups = sorted(
        grouped.values(),
        key=lambda item: (len(item["procs"]), item["cpu"], item["rssMb"]),
        reverse=True,
    )

    for g in sorted_groups:
        key = g["key"]
        meta = g["meta"]
        gprocs = g["procs"]
        primary = gprocs[0]
        sw_id = f"sw-{key}"
        sw_keys.append(sw_id)
        group_name = meta["group"]
        color = GROUP_COLORS.get(group_name, "#38bdf8")

        impact = meta["impact"]
        if g["cpu"] >= 45 or g["mem"] >= 15:
            impact = "critical"
        elif impact == "safe" and (g["cpu"] >= 12 or len(gprocs) >= 6):
            impact = "warning"

        nodes.append({
            "id": sw_id,
            "name": meta["display"],
            "layer": 2,
            "shape": "card",
            "group": group_name,
            "color": color,
            "iconSlug": key,
            "parentId": "core-Urvashi",
            "pid": primary["pid"],
            "ppid": primary["ppid"],
            "cpu": g["cpu"],
            "mem": g["mem"],
            "rssMb": g["rssMb"],
            "instances": len(gprocs),
            "status": "warning" if g["cpu"] >= 35 else "running",
            "impactIfStopped": impact,
            "looksLike": f"{meta['looksLike']} ({len(gprocs)} live process instances, {g['rssMb']} MB RAM).",
            "needs": meta["needs"],
            "pros": meta["pros"],
            "cons": meta["cons"],
        })
        links.append({
            "source": "core-Urvashi",
            "target": sw_id,
            "impact": impact,
            "reason": f"{len(gprocs)} instance(s), {g['cpu']}% CPU, {g['rssMb']} MB RSS",
        })

        # Layer 1: emit EVERY process in this cluster orbiting its owning Software world!
        for idx, p in enumerate(gprocs):
            proc_id = f"proc-{p['pid']}"
            p_impact = (
                "critical"
                if p["stat"].startswith("Z") or p["cpu"] >= 45 or p["mem"] >= 15
                else "warning"
                if p["cpu"] >= 10 or p["mem"] >= 4 or idx == 0 and impact == "critical"
                else "safe"
            )
            nodes.append({
                "id": proc_id,
                "name": f"{p['comm']} ({p['pid']})",
                "layer": 1,
                "shape": "hex",
                "group": group_name,
                "color": color,
                "iconSlug": meta["slug"],
                "parentId": sw_id,
                "pid": p["pid"],
                "ppid": p["ppid"],
                "cpu": p["cpu"],
                "mem": p["mem"],
                "rssMb": p["rssMb"],
                "instances": 1,
                "status": "warning" if p["cpu"] > 20.0 else "running",
                "impactIfStopped": p_impact,
                "looksLike": f"OS Process PID {p['pid']} (user={p['user']}, stat={p['stat']}, {p['rssMb']} MB RSS): {p['args'][:90]}",
                "needs": meta["needs"],
                "pros": meta["pros"],
                "cons": meta["cons"],
            })
            links.append({
                "source": sw_id,
                "target": proc_id,
                "impact": p_impact,
                "reason": (
                    f"Primary/hotspot PID {p['pid']} ({p['cpu']}% CPU, {p['rssMb']} MB)"
                    if p_impact != "safe"
                    else f"Worker PID {p['pid']} inside {meta['display']}"
                ),
            })

    # Layer 3: Combine Dhiyami Tasks/Automations/Agents + AURA Digitalisation/Memory/KB/Security activities!
    task_items: list[dict[str, Any]] = []
    for act in actions[:8]:
        tname = str(act.get("tool") or "ops_task")
        task_items.append({
            "id": f"task-act-{tname}-{int(act.get('ts', 0))}-{len(task_items)}",
            "name": tname.replace("_", " ").title(),
            "impact": "warning" if any(k in tname for k in ("scan", "audit", "roe", "digi")) else "safe",
            "detail": str(act.get("result", ""))[:120],
            "needs": ["Backend API :8100", "Tool Registry"],
            "pros": ["Audited execution", "Live telemetry feedback"],
            "cons": ["Depends on active backend session"],
        })

    for job in automations[:4]:
        jname = str(job.get("name") or job.get("id") or "automation")
        task_items.append({
            "id": f"task-auto-{job.get('id', jname)}",
            "name": f"Job: {jname}",
            "impact": "safe",
            "detail": f"Schedule: {job.get('schedule', 'interval')}",
            "needs": ["Scheduler Loop", "Background Worker"],
            "pros": ["Runs hands-free on schedule", "Restartable safely"],
            "cons": ["Missed ticks if backend stops"],
        })

    for ag in (agents_state.get("agents") or [])[:4]:
        aname = str(ag.get("name") or ag.get("id") or "agent")
        task_items.append({
            "id": f"task-ag-{aname}",
            "name": f"Agent: {aname}",
            "impact": "warning",
            "detail": f"Role: {ag.get('role', 'specialist')}",
            "needs": ["Multi-Agent Bus", "LLM Provider"],
            "pros": ["Parallel specialist reasoning", "Context isolation"],
            "cons": ["Consumes LLM quota when active"],
        })

    # Merge AURA unified modules into Layer 3 constellation cleanly
    try:
        import aura_bridge_helper  # local scripts import
        arch = aura_bridge_helper.get_unified_architecture_snapshot(len(actions))
        c = arch["counts"]
        task_items.extend([
            {
                "id": "task-aura-digi",
                "name": f"Digitalisation ({c['digitalisedDocs']} docs)",
                "impact": "safe",
                "detail": "Magic-byte signature, Shannon entropy & entity extractor",
                "needs": ["Binary/OCR Parser", "KB Index"],
                "pros": ["Converts binaries, PDFs, images & camera frames to structured knowledge"],
                "cons": ["Large scans require pdftotext/tesseract"],
            },
            {
                "id": "task-aura-memory",
                "name": f"Hybrid Memory ({c['memoriesSaved']}+{c['memoriesGlobal']})",
                "impact": "warning",
                "detail": f"{c['memoriesSaved']} Saved + {c['memoriesGlobal']} Global memories + BM25 RAG ({c['kbChunks']} chunks)",
                "needs": ["Saved/Global Store", "Web Search", "Cloud AI"],
                "pros": ["Never gets stuck on saved memory alone; cascades to Web + AI"],
                "cons": ["External lookup needs internet"],
            },
            {
                "id": "task-aura-security",
                "name": f"ROE Security Chain ({c['securityAudits']} blocks)",
                "impact": "critical",
                "detail": f"{c['roeScopes']} authorized CIDR/host scopes guarding execution",
                "needs": ["ROE Registry", "SHA-256 Chain"],
                "pros": ["Prevents out-of-scope probes & logs tamper-evident hashes"],
                "cons": ["Strict allowlist blocks unapproved hosts"],
            },
        ])
    except Exception:
        pass

    if not task_items:
        task_items = [
            {
                "id": "task-live-monitor",
                "name": "Telemetry Watcher",
                "impact": "safe",
                "detail": "Streams live OS process and health metrics every 3s",
                "needs": ["Ops-Lite :8100"],
                "pros": ["Zero-latency health visibility"],
                "cons": ["Polling stops if backend restarts"],
            }
        ]

    for idx, t in enumerate(task_items[:14]):
        tid = t["id"]
        parent_sw = sw_keys[idx % len(sw_keys)] if sw_keys else "core-Urvashi"
        nodes.append({
            "id": tid,
            "name": t["name"],
            "layer": 3,
            "shape": "diamond",
            "group": "Tasks & Activities",
            "color": "#34d399" if t["impact"] == "safe" else "#fbbf24" if t["impact"] == "warning" else "#ff4d5e",
            "iconSlug": "activity",
            "parentId": parent_sw,
            "pid": None,
            "ppid": None,
            "cpu": 0.4,
            "mem": 0.3,
            "rssMb": 12,
            "instances": 1,
            "status": "running",
            "impactIfStopped": t["impact"],
            "looksLike": t["detail"] or "Live background activity node",
            "needs": t["needs"],
            "pros": t["pros"],
            "cons": t["cons"],
        })
        links.append({
            "source": parent_sw,
            "target": tid,
            "impact": t["impact"],
            "reason": f"Unified activity hosted on {parent_sw.replace('sw-', '')}",
        })
        if idx % 2 == 0:
            links.append({
                "source": "core-Urvashi",
                "target": tid,
                "impact": "safe" if t["impact"] == "safe" else "warning",
                "reason": "Orchestrated telemetry & command link",
            })

    return {
        "ts": now_ms,
        "layers": [
            {"layer": 0, "name": "Core AI Brain"},
            {"layer": 1, "name": f"System Processes ({len(procs)})"},
            {"layer": 2, "name": f"Running Software ({len(sorted_groups)})"},
            {"layer": 3, "name": f"Tasks & Unified Activities ({min(14, len(task_items))})"},
        ],
        "nodes": nodes,
        "links": links,
    }


def _find_local_icon(candidates: list[str], name: str) -> tuple[bytes, str] | None:
    search_dirs = [
        Path("/usr/share/icons/hicolor/128x128/apps"),
        Path("/usr/share/icons/hicolor/48x48/apps"),
        Path("/usr/share/icons/hicolor/scalable/apps"),
        Path("/usr/share/pixmaps"),
    ]
    names = list(candidates) + [f"{name}.png", f"{name}.svg"]
    for d in search_dirs:
        if not d.exists():
            continue
        for fname in names:
            p = d / fname
            if p.is_file():
                mime = "image/svg+xml" if fname.endswith(".svg") else "image/png"
                return p.read_bytes(), mime
    return None


def _fallback_svg(name: str) -> bytes:
    n = name.lower()
    color = "#38bdf8"
    path_d = "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm0 4a3 3 0 1 1-3 3 3 3 0 0 1 3-3Zm0 12a7.2 7.2 0 0 1-5.8-2.9c.03-1.9 3.87-3 5.8-3s5.77 1.1 5.8 3A7.2 7.2 0 0 1 12 18Z"
    if any(k in n for k in ("chrome", "firefox", "brave", "vivaldi", "firedragon", "browser")):
        color = "#fb923c"
        path_d = "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm6.9 6h-5.2a4.5 4.5 0 0 1 2.2 6.4L13.5 18a8 8 0 0 0 5.4-10ZM12 8.5a3.5 3.5 0 1 1-3.5 3.5A3.5 3.5 0 0 1 12 8.5ZM5.1 8a8 8 0 0 0 6.5 11.9l2.1-3.6A4.5 4.5 0 0 1 8 10.6Z"
    elif any(k in n for k in ("code", "antigravity", "ide", "node", "vite", "next", "python")):
        color = "#60a5fa"
        path_d = "M8.7 16.7 3.5 12l5.2-4.7 1.4 1.5L6.5 12l3.6 3.2-1.4 1.5Zm6.6 0-1.4-1.5 3.6-3.2-3.6-3.2 1.4-1.5L20.5 12l-5.2 4.7Z"
    elif any(k in n for k in ("bash", "terminal", "opencode", "shell")):
        color = "#34d399"
        path_d = "M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2.5 4.5L10 12l-3.5 2.5 1.2 1.6L12.8 12 7.7 7.9 6.5 9.5Zm6.5 5.5h5v-2h-5v2Z"
    elif any(k in n for k in ("activity", "task", "agent")):
        color = "#fbbf24"
        path_d = "M3 12h4l3-7 4 14 3-7h4"
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="{color}" '
            f'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="{path_d}"/></svg>'
        ).encode("utf-8")

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="{color}">'
        f'<path d="{path_d}"/></svg>'
    ).encode("utf-8")


def resolve_app_icon(name: str) -> tuple[bytes, str, str]:
    """Return (bytes, mime_type, source) from OS icons, downloaded icon-pack cache, or vector SVG."""
    clean = re.sub(r"[^a-z0-9_-]+", "", name.lower()) or "app"
    cat = SOFTWARE_CATALOG.get(clean)
    local_candidates = cat.get("localIcons", []) if cat else []
    slug = cat.get("slug", clean) if cat else clean

    local_hit = _find_local_icon(local_candidates, clean)
    if local_hit:
        return local_hit[0], local_hit[1], "local-os-icon"

    ICON_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cached_svg = ICON_CACHE_DIR / f"{slug}.svg"
    if cached_svg.is_file():
        return cached_svg.read_bytes(), "image/svg+xml", "icon-pack-cache"

    # Attempt downloading official icon SVG from SimpleIcons CDN into local extension pack
    try:
        req = urllib.request.Request(
            f"https://cdn.simpleicons.org/{urllib.parse.quote(slug)}",
            headers={"User-Agent": "Dhiyami-IconPack/1.0"},
        )
        with urllib.request.urlopen(req, timeout=3) as resp:
            if resp.status == 200:
                svg_bytes = resp.read()
                if b"<svg" in svg_bytes.lower():
                    # Inject explicit bright fill so dark canvas icons stay vivid
                    colored = svg_bytes.replace(b"<svg ", b'<svg fill="#38bdf8" ', 1) if b"fill=" not in svg_bytes else svg_bytes
                    cached_svg.write_bytes(colored)
                    return colored, "image/svg+xml", "simpleicons-downloaded"
    except urllib.error.HTTPError as exc:
        exc.close()
    except Exception:
        pass

    return _fallback_svg(clean), "image/svg+xml", "vector-fallback"


def lookup_software_profile(
    name: str,
    llm_caller: Callable[[str, str, str], tuple[str, str, int]] | None = None,
) -> dict[str, Any]:
    clean = re.sub(r"[^a-z0-9 _.-]+", "", name).strip() or "Application"
    key = re.sub(r"[^a-z0-9]+", "", clean.lower())
    for k, meta in SOFTWARE_CATALOG.items():
        if k in key or key in k:
            return {
                "name": meta["display"],
                "looksLike": meta["looksLike"],
                "needs": meta["needs"],
                "pros": meta["pros"],
                "cons": meta["cons"],
                "source": "local-catalog",
            }

    # Try Wikipedia summary for unknown software
    wiki_desc = ""
    try:
        q = urllib.parse.quote(clean)
        req = urllib.request.Request(
            f"https://en.wikipedia.org/api/rest_v1/page/summary/{q}",
            headers={"User-Agent": "Dhiyami-SoftwareLookup/1.0"},
        )
        with urllib.request.urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data.get("extract"):
                wiki_desc = str(data["extract"])[:360]
    except urllib.error.HTTPError as exc:
        exc.close()
    except Exception:
        pass

    if llm_caller is not None:
        try:
            ans, model_used, _ = llm_caller(
                "Describe software concisely in JSON with keys looksLike, needs (array), pros (array), cons (array).",
                f"Explain the software/process '{clean}' ({wiki_desc}).",
                "",
            )
            m = re.search(r"\{[\s\S]*\}", ans)
            if m:
                parsed = json.loads(m.group(0))
                return {
                    "name": clean,
                    "looksLike": parsed.get("looksLike") or wiki_desc or f"Software runtime: {clean}",
                    "needs": parsed.get("needs") or ["OS CPU/RAM"],
                    "pros": parsed.get("pros") or ["Active system capability"],
                    "cons": parsed.get("cons") or ["Consumes host resources"],
                    "source": f"ai:{model_used}",
                }
        except Exception:
            pass

    return {
        "name": clean,
        "looksLike": wiki_desc or f"{clean} — running OS application/process.",
        "needs": ["CPU & Memory", "OS Runtime"],
        "pros": ["Provides active desktop or background functionality"],
        "cons": ["Stopping it interrupts its active task"],
        "source": "wikipedia" if wiki_desc else "runtime-metadata",
    }
