#!/usr/bin/env python3
"""PC File/Folder Scanner, Wayland/Sway Window & Screen Inspector, and System Manager."""

from __future__ import annotations

import base64
import mimetypes
import os
import shutil
import signal
import subprocess
import time
from datetime import datetime
from pathlib import Path
from typing import Any
import json

SAFE_ROOTS = (
    Path("/home").resolve(),
    Path("/run/media").resolve(),
    Path("/tmp").resolve(),
)

DEFAULT_WORKSPACE_ROOT = Path(
    os.environ.get("DHIYAMI_WORKSPACE_ROOT") or Path.home()
).resolve()

PROTECTED_EXACT = {
    Path("/").resolve(),
    Path("/home").resolve(),
    Path.home().resolve(),
    Path("/run/media").resolve(),
    DEFAULT_WORKSPACE_ROOT,
}

CRITICAL_PROC_NAMES = {
    "systemd", "init", "kthreadd", "sway", "dbus-daemon", "dbus-broker",
    "polkitd", "NetworkManager", "pipewire", "wireplumber", "sshd", "login",
}

CODE_EXTS = {".py", ".ts", ".tsx", ".js", ".jsx", ".rs", ".go", ".c", ".cpp", ".h", ".java", ".sh", ".json", ".yaml", ".yml", ".toml", ".css", ".html"}
DOC_EXTS = {".md", ".txt", ".pdf", ".docx", ".doc", ".csv", ".xlsx", ".pptx", ".log"}
IMG_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp", ".ico"}
ARC_EXTS = {".zip", ".tar", ".gz", ".xz", ".bz2", ".7z", ".deb", ".rpm"}

CATEGORY_COLORS = {
    "folder": "#38bdf8",
    "code": "#818cf8",
    "doc": "#10b981",
    "image": "#f59e0b",
    "archive": "#a855f7",
    "other": "#94a3b8",
}


def _safe_resolve(raw_path: str | None) -> Path:
    text = (raw_path or "").strip()
    if not text or text == "~":
        p = Path.home().resolve()
    elif text.startswith("~/"):
        p = (Path.home() / text[2:]).resolve()
    else:
        p = Path(text).expanduser().resolve()

    if not any(p == root or p.is_relative_to(root) for root in SAFE_ROOTS):
        raise PermissionError(f"Path outside allowed user workspace roots: {p}")
    return p


def _categorize(name: str, is_dir: bool) -> str:
    if is_dir:
        return "folder"
    ext = Path(name).suffix.lower()
    if ext in CODE_EXTS:
        return "code"
    if ext in DOC_EXTS:
        return "doc"
    if ext in IMG_EXTS:
        return "image"
    if ext in ARC_EXTS:
        return "archive"
    return "other"


def scan_directory(path_str: str | None = None, show_hidden: bool = False, max_entries: int = 160) -> dict[str, Any]:
    target = _safe_resolve(path_str or str(DEFAULT_WORKSPACE_ROOT))
    if target.is_file():
        target = target.parent

    if not target.exists() or not target.is_dir():
        raise FileNotFoundError(f"Directory does not exist: {target}")

    entries: list[dict[str, Any]] = []
    cat_stats: dict[str, dict[str, Any]] = {}
    total_dirs = 0
    total_files = 0
    total_bytes = 0

    try:
        it = list(target.iterdir())
    except PermissionError as exc:
        raise PermissionError(f"Cannot read directory {target}: {exc}") from exc

    for child in it:
        name = child.name
        if not show_hidden and name.startswith("."):
            continue
        try:
            is_dir = child.is_dir()
            st = child.stat()
            size_b = 0 if is_dir else int(st.st_size)
            mtime = datetime.fromtimestamp(st.st_mtime).isoformat(timespec="minutes")
        except OSError:
            continue

        cat = _categorize(name, is_dir)
        ext = "" if is_dir else child.suffix.lower()
        child_count = None
        if is_dir:
            total_dirs += 1
            try:
                child_count = sum(1 for _ in child.iterdir())
            except OSError:
                child_count = 0
        else:
            total_files += 1
            total_bytes += size_b

        cs = cat_stats.setdefault(cat, {"category": cat, "count": 0, "bytes": 0, "color": CATEGORY_COLORS[cat]})
        cs["count"] += 1
        cs["bytes"] += size_b

        entries.append({
            "name": name,
            "path": str(child),
            "isDir": is_dir,
            "sizeBytes": size_b,
            "category": cat,
            "color": CATEGORY_COLORS[cat],
            "ext": ext,
            "modifiedIso": mtime,
            "childCount": child_count,
            "canDelete": child.resolve() not in PROTECTED_EXACT,
        })

    entries.sort(key=lambda e: (not e["isDir"], -e["sizeBytes"], e["name"].lower()))

    breadcrumbs: list[dict[str, str]] = []
    cur = target
    while cur != cur.parent:
        breadcrumbs.append({"name": cur.name or "/", "path": str(cur)})
        if cur in SAFE_ROOTS:
            break
        cur = cur.parent
    breadcrumbs.reverse()

    parent_path = str(target.parent) if any(target.parent == r or target.parent.is_relative_to(r) for r in SAFE_ROOTS) else None

    breakdown = sorted(cat_stats.values(), key=lambda c: (-c["bytes"], -c["count"]))
    return {
        "path": str(target),
        "parent": parent_path,
        "breadcrumbs": breadcrumbs,
        "summary": {
            "totalDirs": total_dirs,
            "totalFiles": total_files,
            "totalBytes": total_bytes,
            "categoryBreakdown": breakdown,
        },
        "entries": entries[:max_entries],
        "truncated": len(entries) > max_entries,
    }


def read_file_preview(path_str: str) -> dict[str, Any]:
    target = _safe_resolve(path_str)
    if not target.is_file():
        raise FileNotFoundError(f"Not a readable file: {target}")
    size_b = target.stat().st_size
    ext = target.suffix.lower()
    mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"

    if ext in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg") and size_b <= 2_500_000:
        b64 = base64.b64encode(target.read_bytes()).decode("ascii")
        img_mime = "image/svg+xml" if ext == ".svg" else mime
        return {
            "path": str(target),
            "name": target.name,
            "kind": "image",
            "sizeBytes": size_b,
            "imageDataUrl": f"data:{img_mime};base64,{b64}",
            "text": "",
        }

    raw = target.read_bytes()[:65536]
    printable = sum(1 for b in raw[:512] if 32 <= b <= 126 or b in (9, 10, 13))
    is_text = bool(raw) and (printable / min(len(raw), 512)) >= 0.8
    if is_text or size_b == 0:
        return {
            "path": str(target),
            "name": target.name,
            "kind": "text",
            "sizeBytes": size_b,
            "text": raw.decode("utf-8", errors="replace")[:8000],
            "imageDataUrl": None,
        }
    return {
        "path": str(target),
        "name": target.name,
        "kind": "binary",
        "sizeBytes": size_b,
        "text": f"Binary file ({mime}, {size_b} bytes). Click 'Digitalise & Inspect' to compute SHA-256, 16-bin entropy & extract entities.",
        "imageDataUrl": None,
    }


def manage_filesystem(action: str, path_str: str, new_name: str = "", content: str = "") -> dict[str, Any]:
    target = _safe_resolve(path_str)
    act = action.strip().lower()

    if act == "mkdir":
        folder_name = new_name.strip().replace("/", "_")
        if not folder_name:
            raise ValueError("Folder name is required.")
        new_dir = _safe_resolve(str(target / folder_name))
        new_dir.mkdir(parents=True, exist_ok=True)
        return {"ok": True, "action": "mkdir", "path": str(new_dir)}

    if act == "write_file":
        fname = new_name.strip().replace("/", "_")
        if not fname:
            raise ValueError("Filename is required.")
        fpath = _safe_resolve(str((target if target.is_dir() else target.parent) / fname))
        fpath.write_text(content, encoding="utf-8")
        return {"ok": True, "action": "write_file", "path": str(fpath)}

    if act == "rename":
        clean_name = new_name.strip().replace("/", "_")
        if not clean_name:
            raise ValueError("New name is required.")
        if target in PROTECTED_EXACT:
            raise PermissionError("Cannot rename top-level protected directory.")
        dest = _safe_resolve(str(target.parent / clean_name))
        target.rename(dest)
        return {"ok": True, "action": "rename", "path": str(dest)}

    if act == "delete":
        if target in PROTECTED_EXACT or target in SAFE_ROOTS:
            raise PermissionError("Refusing to delete protected workspace or mount root.")
        if target.is_dir():
            shutil.rmtree(target)
        elif target.exists():
            target.unlink()
        else:
            raise FileNotFoundError(f"Target not found: {target}")
        return {"ok": True, "action": "delete", "path": str(target)}

    raise ValueError(f"Unsupported filesystem action: {action}")


LATEST_WINDOW_SCAN: dict[str, Any] = {}


def _pid_metrics_map(pids: list[int]) -> dict[int, tuple[float, int]]:
    clean = [str(p) for p in pids if isinstance(p, int) and p > 0]
    if not clean:
        return {}
    out_map: dict[int, tuple[float, int]] = {}
    try:
        raw = subprocess.check_output(
            ["ps", "-p", ",".join(clean), "-o", "pid=,pcpu=,rss="],
            text=True,
            timeout=2,
        )
        for line in raw.splitlines():
            parts = line.split()
            if len(parts) >= 3:
                out_map[int(parts[0])] = (round(float(parts[1] or 0), 1), round(int(parts[2] or 0) / 1024))
    except Exception:
        pass
    return out_map


def scan_windows_and_displays() -> dict[str, Any]:
    outputs: list[dict[str, Any]] = []
    workspaces: list[dict[str, Any]] = []
    windows: list[dict[str, Any]] = []

    if shutil.which("swaymsg"):
        try:
            raw_out = subprocess.check_output(["swaymsg", "-t", "get_outputs"], text=True, timeout=2)
            for o in json.loads(raw_out):
                mode = o.get("current_mode") or {}
                outputs.append({
                    "name": o.get("name") or "display",
                    "width": int(mode.get("width") or 1920),
                    "height": int(mode.get("height") or 1080),
                    "refreshHz": round(int(mode.get("refresh") or 60000) / 1000, 1),
                    "active": bool(o.get("active", True)),
                })
        except Exception:
            pass

        try:
            raw_ws = subprocess.check_output(["swaymsg", "-t", "get_workspaces"], text=True, timeout=2)
            for ws in json.loads(raw_ws):
                workspaces.append({
                    "num": ws.get("num"),
                    "name": str(ws.get("name") or ws.get("num") or "1"),
                    "focused": bool(ws.get("focused", False)),
                    "visible": bool(ws.get("visible", False)),
                    "output": str(ws.get("output") or ""),
                    "rect": ws.get("rect") or {},
                })
        except Exception:
            pass

        try:
            raw_tree = subprocess.check_output(["swaymsg", "-t", "get_tree"], text=True, timeout=2)
            tree = json.loads(raw_tree)

            def _walk(node: dict[str, Any], cur_ws: str = "") -> None:
                if node.get("type") == "workspace":
                    cur_ws = str(node.get("name") or cur_ws)
                app_id = node.get("app_id") or (node.get("window_properties") or {}).get("class")
                title = node.get("name")
                if node.get("type") in ("con", "floating_con") and (app_id or node.get("pid")) and title:
                    slug = str(app_id or title).split(".")[-1].lower().replace("-ide", "")
                    windows.append({
                        "id": node.get("id"),
                        "workspace": cur_ws or "1",
                        "app": str(app_id or "window"),
                        "iconSlug": "firefox" if "firedragon" in str(app_id).lower() else slug,
                        "title": str(title)[:120],
                        "pid": node.get("pid"),
                        "focused": bool(node.get("focused", False)),
                        "rect": node.get("rect") or {},
                    })
                for ch in (node.get("nodes") or []) + (node.get("floating_nodes") or []):
                    _walk(ch, cur_ws)

            _walk(tree)
        except Exception:
            pass

    pid_stats = _pid_metrics_map([int(w["pid"]) for w in windows if w.get("pid")])
    for w in windows:
        p = w.get("pid")
        cpu, rss = pid_stats.get(int(p), (0.0, 0)) if p else (0.0, 0)
        w["cpu"] = cpu
        w["rssMb"] = rss

    return {
        "compositor": "Sway Wayland" if shutil.which("swaymsg") else "Desktop",
        "canScreenshot": bool(shutil.which("grim")),
        "outputs": outputs,
        "workspaces": workspaces,
        "windows": windows,
    }


def focus_window(con_id: int) -> dict[str, Any]:
    if not shutil.which("swaymsg"):
        raise RuntimeError("Window focus requires swaymsg.")
    subprocess.run(["swaymsg", f"[con_id={int(con_id)}]", "focus"], check=True, timeout=3, capture_output=True)
    return {"ok": True, "focusedConId": int(con_id)}


def capture_screen_snapshot(scan_ocr: bool = True, fast_jpeg: bool = False) -> dict[str, Any]:
    if not shutil.which("grim"):
        raise RuntimeError("Server screenshot requires `grim` on Wayland.")
    if fast_jpeg:
        img_bytes = subprocess.check_output(["grim", "-s", "0.5", "-t", "jpeg", "-q", "72", "-"], timeout=4)
        mime = "image/jpeg"
        ext = "jpg"
    else:
        img_bytes = subprocess.check_output(["grim", "-t", "png", "-"], timeout=5)
        mime = "image/png"
        ext = "png"
    b64 = base64.b64encode(img_bytes).decode("ascii")
    scan_doc = None
    if scan_ocr:
        try:
            import aura_bridge_helper
            fname = f"desktop-screen-{datetime.now().strftime('%H%M%S')}.{ext}"
            scan_doc = aura_bridge_helper.scan_digitalisation_payload(img_bytes, fname, mime, True)
        except Exception:
            scan_doc = None
    return {
        "ok": True,
        "sizeBytes": len(img_bytes),
        "imageDataUrl": f"data:{mime};base64,{b64}",
        "scanDoc": scan_doc,
    }


def run_live_window_scan(trigger: str = "manual", capture_image: bool = True) -> dict[str, Any]:
    global LATEST_WINDOW_SCAN
    data = scan_windows_and_displays()
    windows = data.get("windows") or []
    focused = next((w for w in windows if w.get("focused")), None) or (windows[0] if windows else None)

    screenshot_url = None
    screenshot_bytes = 0
    if capture_image and shutil.which("grim"):
        try:
            shot = capture_screen_snapshot(scan_ocr=False, fast_jpeg=True)
            screenshot_url = shot.get("imageDataUrl")
            screenshot_bytes = int(shot.get("sizeBytes") or 0)
        except Exception:
            pass

    lines: list[str] = []
    if focused:
        r = focused.get("rect") or {}
        lines.append(
            f"**Focused Active Window / Tab:** {focused['title']} "
            f"(App `{focused['app']}`, Workspace {focused['workspace']}, PID {focused.get('pid') or '-'}, "
            f"{r.get('width', '?')}×{r.get('height', '?')}px, CPU {focused.get('cpu', 0)}%, RAM {focused.get('rssMb', 0)} MB)"
        )
    lines.append(f"\n**All Running OS Windows ({len(windows)} open across {len(data.get('workspaces') or [])} workspaces):**")
    for idx, w in enumerate(windows, 1):
        r = w.get("rect") or {}
        tag = " [ACTIVE FOCUS]" if w.get("focused") else ""
        lines.append(
            f"{idx}. **{w['title']}**{tag} — `{w['app']}` · WS {w['workspace']} · PID {w.get('pid') or '-'} · {r.get('width', '?')}×{r.get('height', '?')}px · CPU {w.get('cpu', 0)}% · {w.get('rssMb', 0)} MB"
        )
    if screenshot_url:
        lines.append(f"\nLive screen snapshot captured ({round(screenshot_bytes / 1024, 1)} KB) and displayed in the HUD.")

    payload = {
        "ts": int(time.time() * 1000),
        "tsIso": datetime.now().isoformat(timespec="seconds"),
        "trigger": trigger,
        "compositor": data.get("compositor"),
        "outputs": data.get("outputs") or [],
        "workspaces": data.get("workspaces") or [],
        "windows": windows,
        "focusedWindow": focused,
        "screenshotDataUrl": screenshot_url,
        "screenshotBytes": screenshot_bytes,
        "summaryText": "\n".join(lines),
    }
    LATEST_WINDOW_SCAN = payload
    return payload


def get_latest_window_scan() -> dict[str, Any]:
    if not LATEST_WINDOW_SCAN:
        return run_live_window_scan(trigger="initial", capture_image=False)
    return LATEST_WINDOW_SCAN


def get_pc_system_health() -> dict[str, Any]:
    uname = os.uname()
    cores = os.cpu_count() or 1
    try:
        l1, l5, l15 = os.getloadavg()
    except OSError:
        l1, l5, l15 = (0.0, 0.0, 0.0)

    uptime_s = 0
    try:
        uptime_s = int(float(Path("/proc/uptime").read_text(encoding="utf-8").split()[0]))
    except Exception:
        pass

    mem_total_kb = 0
    mem_avail_kb = 0
    swap_total_kb = 0
    swap_free_kb = 0
    try:
        for line in Path("/proc/meminfo").read_text(encoding="utf-8").splitlines():
            if line.startswith("MemTotal:"):
                mem_total_kb = int(line.split()[1])
            elif line.startswith("MemAvailable:"):
                mem_avail_kb = int(line.split()[1])
            elif line.startswith("SwapTotal:"):
                swap_total_kb = int(line.split()[1])
            elif line.startswith("SwapFree:"):
                swap_free_kb = int(line.split()[1])
    except Exception:
        pass

    mem_used_kb = max(0, mem_total_kb - mem_avail_kb)
    mem_pct = round((mem_used_kb / max(1, mem_total_kb)) * 100, 1)
    swap_used_kb = max(0, swap_total_kb - swap_free_kb)

    disks: list[dict[str, Any]] = []
    try:
        df_out = subprocess.check_output(["df", "-B1", "-P"], text=True, timeout=3)
        for line in df_out.splitlines()[1:]:
            parts = line.split()
            if len(parts) < 6:
                continue
            fs_name, total_s, used_s, avail_s, pct_s, mount = parts[:6]
            if not fs_name.startswith("/dev/") and fs_name not in ("tmpfs",):
                continue
            if fs_name == "tmpfs" and mount != "/tmp":
                continue
            disks.append({
                "filesystem": fs_name,
                "mount": mount,
                "totalBytes": int(total_s),
                "usedBytes": int(used_s),
                "availBytes": int(avail_s),
                "usedPct": int(pct_s.rstrip("%") or 0),
            })
    except Exception:
        pass

    # Top live running processes (excluding stopped/zombie)
    import system_graph_helper
    raw_procs = system_graph_helper._sample_os_processes(40)
    top_procs = []
    my_pid = os.getpid()
    for p in raw_procs:
        can_manage = (
            p["pid"] > 100
            and p["pid"] != my_pid
            and p["comm"] not in CRITICAL_PROC_NAMES
            and "antigravity" not in p["args"].lower()
        )
        top_procs.append({**p, "canManage": can_manage})

    return {
        "hostname": uname.nodename,
        "os": f"{uname.sysname} {uname.release}",
        "arch": uname.machine,
        "uptimeSec": uptime_s,
        "cpuCores": cores,
        "loadAvg": {"m1": round(l1, 2), "m5": round(l5, 2), "m15": round(l15, 2)},
        "memory": {
            "totalGb": round(mem_total_kb / (1024 * 1024), 2),
            "usedGb": round(mem_used_kb / (1024 * 1024), 2),
            "usedPct": mem_pct,
            "swapUsedGb": round(swap_used_kb / (1024 * 1024), 2),
            "swapTotalGb": round(swap_total_kb / (1024 * 1024), 2),
        },
        "disks": disks,
        "processes": top_procs,
    }


def signal_user_process(pid: int, action: str) -> dict[str, Any]:
    target_pid = int(pid)
    if target_pid <= 100 or target_pid == os.getpid():
        raise PermissionError("Refusing to signal core kernel or backend PID.")
    comm = ""
    try:
        comm = Path(f"/proc/{target_pid}/comm").read_text(encoding="utf-8").strip()
    except Exception:
        pass
    if comm in CRITICAL_PROC_NAMES:
        raise PermissionError(f"Refusing to stop critical OS service: {comm}")

    act = action.strip().lower()
    if act == "pause":
        os.kill(target_pid, signal.SIGSTOP)
    elif act == "resume":
        os.kill(target_pid, signal.SIGCONT)
    elif act == "terminate":
        os.kill(target_pid, signal.SIGTERM)
    else:
        raise ValueError(f"Unknown process signal action: {action}")
    return {"ok": True, "pid": target_pid, "comm": comm, "action": act}


_APP_ALIASES: dict[str, list[str]] = {
    "file manager": ["thunar", "dolphin", "nautilus", "pcmanfm", "nemo", "caja"],
    "files": ["thunar", "dolphin", "nautilus", "pcmanfm", "nemo"],
    "browser": ["firedragon", "firefox", "chromium", "google-chrome", "brave"],
    "terminal": ["foot", "kitty", "alacritty", "gnome-terminal", "konsole", "xterm"],
    "shell": ["foot", "kitty", "alacritty", "xterm"],
    "vscode": ["code", "codium"],
    "vs code": ["code", "codium"],
    "editor": ["code", "mousepad", "gedit", "kate"],
    "media player": ["vlc", "mpv", "celluloid"],
    "video player": ["vlc", "mpv"],
    "music player": ["vlc", "rhythmbox", "audacious"],
    "calculator": ["gnome-calculator", "galculator", "kcalc", "libreoffice"],
    "archive": ["file-roller", "ark", "xarchiver"],
}


def _runtime_wayland_env() -> dict[str, str]:
    env = dict(os.environ)
    uid = os.getuid() if hasattr(os, "getuid") else 1000
    runtime = env.get("XDG_RUNTIME_DIR") or f"/run/user/{uid}"
    env["XDG_RUNTIME_DIR"] = runtime
    if not env.get("SWAYSOCK"):
        for sock in sorted(Path(runtime).glob("sway-ipc.*.sock")):
            env["SWAYSOCK"] = str(sock)
            break
    if not env.get("WAYLAND_DISPLAY"):
        for wl in sorted(Path(runtime).glob("wayland-[0-9]")):
            if not wl.name.endswith(".lock"):
                env["WAYLAND_DISPLAY"] = wl.name
                break
    return env


def _spawn_desktop_cmd(cmd_str: str) -> tuple[bool, str]:
    import shlex

    clean_cmd = cmd_str.strip()
    if not clean_cmd:
        return False, "Empty command"
    env = _runtime_wayland_env()
    if shutil.which("swaymsg") and env.get("SWAYSOCK"):
        res = subprocess.run(
            ["swaymsg", "exec", clean_cmd],
            env=env,
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        if res.returncode == 0:
            return True, f"Launched `{clean_cmd}` on Sway workspace."
    parts = shlex.split(clean_cmd)
    subprocess.Popen(
        parts,
        env=env,
        start_new_session=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return True, f"Launched `{parts[0]}`."


def _find_desktop_exec(query_low: str) -> tuple[str, str] | None:
    import re

    desktop_dirs = [
        Path.home() / ".local" / "share" / "applications",
        Path("/usr/local/share/applications"),
        Path("/usr/share/applications"),
    ]
    tokens = [t for t in re.split(r"[\s,]+", query_low) if len(t) >= 2 and t not in ("app", "application", "manager", "software", "program", "please", "the")]
    best: tuple[int, str, str] | None = None
    for d in desktop_dirs:
        if not d.is_dir():
            continue
        for f in d.glob("*.desktop"):
            try:
                txt = f.read_text(encoding="utf-8", errors="replace")
            except Exception:
                continue
            name = ""
            generic = ""
            exec_line = ""
            no_display = False
            for line in txt.splitlines():
                if line.startswith("Name=") and not name:
                    name = line.split("=", 1)[1].strip()
                elif line.startswith("GenericName=") and not generic:
                    generic = line.split("=", 1)[1].strip()
                elif line.startswith("Exec=") and not exec_line:
                    exec_line = line.split("=", 1)[1].strip()
                elif line.strip() == "NoDisplay=true":
                    no_display = True
            if no_display or not exec_line:
                continue
            clean_exec = re.sub(r"\s+%[fFuUdDnNickvm]", "", exec_line).strip()
            if not clean_exec:
                continue
            hay = f"{f.stem.lower()} {name.lower()} {generic.lower()}"
            score = 0
            if query_low == f.stem.lower() or query_low == name.lower():
                score += 100
            elif query_low in hay:
                score += 40
            for tok in tokens:
                if tok in f.stem.lower() or tok in name.lower().split():
                    score += 25
                elif tok in hay:
                    score += 10
            if score > 0 and (best is None or score > best[0]):
                best = (score, name or f.stem, clean_exec)
    return (best[1], best[2]) if best else None


def launch_application(query: str, target_arg: str = "") -> dict[str, Any]:
    """Resolve an application name, alias, binary, or .desktop entry and launch it."""
    import re
    import shlex

    q = re.sub(r"\s+", " ", (query or "").strip())
    q_low = q.lower()
    if not q_low:
        raise ValueError("Specify an application name to open.")

    # 1. Alias lookup (e.g. "file manager" -> thunar)
    for alias, cands in _APP_ALIASES.items():
        if alias in q_low:
            # Prefer exact token candidate first if present (e.g. "file manager thunar")
            for c in cands:
                if c in q_low and shutil.which(c):
                    cmd = f"{c} {shlex.quote(target_arg)}" if target_arg else c
                    ok, msg = _spawn_desktop_cmd(cmd)
                    return {"ok": ok, "app": c, "detail": msg}
            for c in cands:
                if shutil.which(c):
                    cmd = f"{c} {shlex.quote(target_arg)}" if target_arg else c
                    ok, msg = _spawn_desktop_cmd(cmd)
                    return {"ok": ok, "app": c, "detail": msg}

    # 2. Direct safe binary check across words (prioritize rightmost specific app name like "thunar")
    words = [w for w in re.findall(r"[a-zA-Z0-9._+-]+", q_low) if w not in ("open", "launch", "start", "run", "app", "file", "manager", "the", "a", "please")]
    for w in reversed(words):
        if shutil.which(w):
            cmd = f"{w} {shlex.quote(target_arg)}" if target_arg else w
            ok, msg = _spawn_desktop_cmd(cmd)
            return {"ok": ok, "app": w, "detail": msg}

    # 3. Scan installed .desktop entries
    found = _find_desktop_exec(q_low)
    if found:
        app_name, exec_cmd = found
        cmd = f"{exec_cmd} {shlex.quote(target_arg)}" if target_arg else exec_cmd
        ok, msg = _spawn_desktop_cmd(cmd)
        return {"ok": ok, "app": app_name, "detail": msg}

    return {"ok": False, "app": q, "detail": f"Could not find installed application matching '{q}'."}


def open_folder_or_target(raw_target: str) -> dict[str, Any]:
    """Open a directory in file manager or a URL in browser."""
    import shlex

    text = (raw_target or "").strip().strip('"').strip("'")
    low = text.lower()
    known_dirs = {
        "home": str(Path.home()),
        "downloads": str(Path.home() / "Downloads"),
        "documents": str(Path.home() / "Documents"),
        "desktop": str(Path.home() / "Desktop"),
        "pictures": str(Path.home() / "Pictures"),
        "music": str(Path.home() / "Music"),
        "videos": str(Path.home() / "Videos"),
    }
    if low in known_dirs and Path(known_dirs[low]).exists():
        text = known_dirs[low]

    if text.startswith(("http://", "https://")) or ("." in text and " " not in text and not Path(text).exists()):
        url = text if text.startswith(("http://", "https://")) else f"https://{text}"
        opener = shutil.which("firedragon") or shutil.which("xdg-open") or "xdg-open"
        ok, msg = _spawn_desktop_cmd(f"{opener} {shlex.quote(url)}")
        return {"ok": ok, "target": url, "detail": msg}

    p = _safe_resolve(text)
    if not p.exists():
        raise FileNotFoundError(f"Path not found: {p}")
    fm = next((c for c in ("thunar", "dolphin", "nautilus", "pcmanfm", "xdg-open") if shutil.which(c)), "xdg-open")
    ok, msg = _spawn_desktop_cmd(f"{fm} {shlex.quote(str(p))}")
    return {"ok": ok, "target": str(p), "detail": f"Opened `{p}` in {fm}."}


def control_window_by_name(query: str, action: str = "focus") -> dict[str, Any]:
    """Focus or close a currently running OS window matching query."""
    q_low = (query or "").strip().lower()
    wins = scan_windows_and_displays().get("windows") or []
    match = next(
        (
            w
            for w in wins
            if q_low and (q_low in str(w.get("app") or "").lower() or q_low in str(w.get("title") or "").lower())
        ),
        None,
    )
    if not match:
        return {"ok": False, "detail": f"No open window matching '{query}'."}
    cid = int(match.get("id") or 0)
    app_label = str(match.get("app") or match.get("title") or query)
    if action == "close":
        env = _runtime_wayland_env()
        if shutil.which("swaymsg") and env.get("SWAYSOCK") and cid:
            subprocess.run(["swaymsg", f"[con_id={cid}] kill"], env=env, capture_output=True, timeout=2, check=False)
            return {"ok": True, "detail": f"Closed {app_label}."}
        pid = int(match.get("pid") or 0)
        if pid > 100 and pid != os.getpid():
            os.kill(pid, signal.SIGTERM)
            return {"ok": True, "detail": f"Terminated {app_label} (PID {pid})."}
        return {"ok": False, "detail": f"Unable to close {app_label}."}
    focus_window(cid)
    return {"ok": True, "detail": f"Focused {app_label}."}
