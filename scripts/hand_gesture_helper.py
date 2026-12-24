"""Cross-platform OS Hand-Gesture & Fullscreen Desktop Control Engine for Dhiyami.

Features:
- Sub-millisecond Sway IPC UNIX socket cursor movement, clicks, and drag-and-drop
- Pinch-In / Pinch-Out / Zoom-In / Zoom-Out / Zoom-Reset OS & app zooming
- System-wide Cut (Ctrl+X), Copy (Ctrl+C), Paste (Ctrl+V), Select All (Ctrl+A), Undo (Ctrl+Z)
- Tab/History navigation, floating toggle, workspace switching, volume, brightness, media
- Fast live OS capture with cropped per-window thumbnails for Dhiyami's Window Tab
"""

from __future__ import annotations

import base64
import io
import json
import os
import platform
import re
import shutil
import socket
import struct
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

import pc_manager_helper

CONFIG_PATH = Path.home() / ".dhiyami" / "hand_gestures.json"

DEFAULT_GESTURE_MAPPINGS: dict[str, str] = {
    "Thumb_Up": "volume_up",
    "Thumb_Down": "volume_down",
    "Closed_Fist": "pause_gestures",
    "Victory": "cursor_click",
    "Three_Fingers": "cursor_right_click",
    "Four_Fingers": "edit_select_all",
    "ILoveYou": "edit_paste",
    "Pointing_Up": "brightness_up",
    "Open_Palm": "window_scan",
    "Pinky_Up": "edit_cut",
    "Call_Me": "tab_next",
    "Rock_On": "media_play_pause",
    "OK_Sign": "key_enter",
    "Ring_Pinch": "edit_undo",
    "Pinky_Pinch": "volume_mute",
    "Swipe_Left": "workspace_prev",
    "Swipe_Right": "workspace_next",
    "Swipe_Up": "scroll_up",
    "Swipe_Down": "scroll_down",
    "Pinch_Tap": "zoom_out",
    "Middle_Pinch": "edit_copy",
    "TwoHand_Zoom_In": "zoom_in",
    "TwoHand_Zoom_Out": "zoom_out",
    "TwoHand_Overview": "window_scan",
    "TwoHand_Fists": "pause_gestures",
    "TwoHand_Victory": "screenshot",
    "TwoHand_ThumbsUp": "zoom_reset",
    "TwoHand_ThumbsDown": "brightness_down",
    "TwoHand_Pointing": "window_next",
    "TwoHand_ILoveYou": "dhiyami_ask",
    "TwoHand_Rock": "media_next",
    "TwoHand_OK": "window_fullscreen",
    "TwoHand_CallMe": "tab_prev",
    "TwoHand_Stop_Speak": "dhiyami_stop",
    "TwoHand_DoubleClap": "toggle_nodes",
}

DEFAULT_CONFIG: dict[str, Any] = {
    "enabled": True,
    "osControlEnabled": True,
    "airMouseEnabled": True,
    "twoHandEnabled": True,
    "singleHandPinchZoom": True,
    "fistDragEnabled": True,
    "zoomTarget": "wheel",  # "wheel" (inner map/canvas/3D) | "ctrl_wheel" (PDF/Figma/VSCode) | "page" (Ctrl+±)
    "cursorAnchor": "palm",  # "palm" (shift cursor where hand lies) | "tip"
    "sensitivity": 1.15,
    "holdMs": 700,
    "cooldownMs": 1000,
    "pinchMode": "zoom",  # "zoom" (thumb+finger zoom) | "click" | "volume" | "brightness"
    "mappings": dict(DEFAULT_GESTURE_MAPPINGS),
}

SUPPORTED_ACTIONS: list[dict[str, str]] = [
    {"id": "cursor_click", "label": "Left Mouse Click", "category": "Mouse"},
    {"id": "cursor_double_click", "label": "Double Click", "category": "Mouse"},
    {"id": "cursor_right_click", "label": "Right Click", "category": "Mouse"},
    {"id": "zoom_in", "label": "Zoom In / Pinch Out (Ctrl+=)", "category": "Zoom"},
    {"id": "zoom_out", "label": "Zoom Out / Pinch In (Ctrl+-)", "category": "Zoom"},
    {"id": "zoom_reset", "label": "Zoom Reset 100% (Ctrl+0)", "category": "Zoom"},
    {"id": "point_zoom_loupe", "label": "Point Magnifier / Zoom at Cursor", "category": "Zoom"},
    {"id": "scroll_up", "label": "Scroll Up", "category": "Mouse"},
    {"id": "scroll_down", "label": "Scroll Down", "category": "Mouse"},
    {"id": "edit_select_all", "label": "Select All (Ctrl+A)", "category": "Edit"},
    {"id": "edit_copy", "label": "Copy Selection (Ctrl+C)", "category": "Edit"},
    {"id": "edit_cut", "label": "Cut Selection (Ctrl+X)", "category": "Edit"},
    {"id": "edit_paste", "label": "Paste Clipboard (Ctrl+V)", "category": "Edit"},
    {"id": "edit_undo", "label": "Undo (Ctrl+Z)", "category": "Edit"},
    {"id": "tab_next", "label": "Next Browser/App Tab", "category": "Navigation"},
    {"id": "tab_prev", "label": "Previous Browser/App Tab", "category": "Navigation"},
    {"id": "browser_back", "label": "Back (Alt+Left)", "category": "Navigation"},
    {"id": "browser_forward", "label": "Forward (Alt+Right)", "category": "Navigation"},
    {"id": "key_enter", "label": "Press Enter", "category": "Edit"},
    {"id": "key_escape", "label": "Press Escape", "category": "Edit"},
    {"id": "volume_up", "label": "Volume Up (+6%)", "category": "Audio"},
    {"id": "volume_down", "label": "Volume Down (-6%)", "category": "Audio"},
    {"id": "volume_mute", "label": "Mute / Unmute Audio", "category": "Audio"},
    {"id": "brightness_up", "label": "Brightness Up (+8%)", "category": "Display"},
    {"id": "brightness_down", "label": "Brightness Down (-8%)", "category": "Display"},
    {"id": "media_play_pause", "label": "Media Play / Pause", "category": "Media"},
    {"id": "media_next", "label": "Next Media Track", "category": "Media"},
    {"id": "media_prev", "label": "Previous Media Track", "category": "Media"},
    {"id": "workspace_next", "label": "Next Workspace", "category": "Windows"},
    {"id": "workspace_prev", "label": "Previous Workspace", "category": "Windows"},
    {"id": "window_next", "label": "Switch Next Window / App", "category": "Windows"},
    {"id": "window_fullscreen", "label": "Toggle Window Fullscreen", "category": "Windows"},
    {"id": "window_floating_toggle", "label": "Toggle Floating Window", "category": "Windows"},
    {"id": "window_scan", "label": "Live Window Scan", "category": "Dhiyami"},
    {"id": "screenshot", "label": "Capture Screen Snapshot", "category": "Dhiyami"},
    {"id": "dhiyami_ask", "label": "Ask Dhiyami (Camera)", "category": "Dhiyami"},
    {"id": "dhiyami_stop", "label": "Stop Dhiyami Speech", "category": "Dhiyami"},
    {"id": "toggle_nodes", "label": "Show / Hide Process Nodes", "category": "Dhiyami"},
    {"id": "pause_gestures", "label": "Pause / Resume Gestures", "category": "Safety"},
    {"id": "none", "label": "Disabled (No Action)", "category": "Safety"},
]

_CONFIG_LOCK = threading.Lock()
_IPC_LOCK = threading.Lock()
_IPC_SOCK: socket.socket | None = None
_IPC_PATH: str | None = None
_VP_LOCK = threading.Lock()
_VP_CLIENT: "_WaylandVirtualPointer | None" = None
_OUTPUT_CACHE: dict[str, Any] = {"ts": 0.0, "width": 1920, "height": 1080, "x": 0, "y": 0, "extentW": 1920, "extentH": 1080}
_LAST_CURSOR_TS = 0.0

BTN_LEFT = 0x110   # 272
BTN_RIGHT = 0x111  # 273


class _WaylandVirtualPointer:
    """Persistent zwlr_virtual_pointer_v1 UNIX socket client emitting real Wayland motion, button & drag events."""

    def __init__(self) -> None:
        env = _wayland_env()
        runtime = env.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid() if hasattr(os, 'getuid') else 1000}"
        wl_disp = env.get("WAYLAND_DISPLAY") or "wayland-1"
        sock_path = wl_disp if wl_disp.startswith("/") else os.path.join(runtime, wl_disp)
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(1.5)
        self.sock.connect(sock_path)

        self._send(1, 1, struct.pack("<I", 2))  # wl_display.get_registry -> 2
        self._send(1, 0, struct.pack("<I", 3))  # wl_display.sync -> 3
        buf = b""
        mgr: tuple[int, int] | None = None
        seat: tuple[int, int] | None = None
        done = False
        while not done:
            chunk = self.sock.recv(4096)
            if not chunk:
                break
            buf += chunk
            while len(buf) >= 8:
                obj, op_sz = struct.unpack("<II", buf[:8])
                op, sz = op_sz & 0xFFFF, op_sz >> 16
                if sz < 8 or len(buf) < sz:
                    break
                payload = buf[8:sz]
                buf = buf[sz:]
                if obj == 2 and op == 0 and len(payload) >= 12:
                    name, slen = struct.unpack("<II", payload[:8])
                    iface = payload[8 : 8 + max(0, slen - 1)].decode("utf-8", "replace")
                    ver = struct.unpack("<I", payload[-4:])[0]
                    if iface == "zwlr_virtual_pointer_manager_v1":
                        mgr = (name, min(ver, 2))
                    elif iface == "wl_seat":
                        seat = (name, min(ver, 7))
                elif obj == 3 and op == 0:
                    done = True

        if mgr is None:
            self.sock.close()
            raise RuntimeError("zwlr_virtual_pointer_manager_v1 not supported")

        def wl_str(text: str) -> bytes:
            b = text.encode("utf-8") + b"\x00"
            pad = (4 - (len(b) % 4)) % 4
            return struct.pack("<I", len(b)) + b + (b"\x00" * pad)

        self._send(2, 0, struct.pack("<I", mgr[0]) + wl_str("zwlr_virtual_pointer_manager_v1") + struct.pack("<II", mgr[1], 4))
        seat_id = 0
        if seat is not None:
            self._send(2, 0, struct.pack("<I", seat[0]) + wl_str("wl_seat") + struct.pack("<II", seat[1], 5))
            seat_id = 5
        self._send(4, 0, struct.pack("<II", seat_id, 6))  # create_virtual_pointer -> id 6
        self._send(1, 0, struct.pack("<I", 7))  # wl_display.sync -> 7
        self.sock.settimeout(0.25)
        try:
            self.sock.recv(4096)
        except Exception:
            pass
        self.sock.settimeout(1.5)
        self.vp_id = 6

    def _send(self, obj: int, op: int, payload: bytes = b"") -> None:
        self.sock.sendall(struct.pack("<II", obj, ((len(payload) + 8) << 16) | op) + payload)

    @staticmethod
    def _t() -> int:
        return int(time.monotonic() * 1000) & 0xFFFFFFFF

    def move_abs(self, x: int, y: int, ext_w: int, ext_h: int) -> None:
        self._send(self.vp_id, 1, struct.pack("<IIIII", self._t(), max(0, x), max(0, y), max(1, ext_w), max(1, ext_h)))
        self._send(self.vp_id, 4)

    def button(self, btn_code: int, pressed: bool) -> None:
        self._send(self.vp_id, 2, struct.pack("<III", self._t(), btn_code, 1 if pressed else 0))
        self._send(self.vp_id, 4)

    def axis_vertical(self, delta: float) -> None:
        fixed = int(round(delta * 256.0))
        self._send(self.vp_id, 3, struct.pack("<IIi", self._t(), 0, fixed))
        self._send(self.vp_id, 4)

    def close(self) -> None:
        try:
            self.sock.close()
        except Exception:
            pass


def _vp_call(fn: Any) -> tuple[bool, str]:
    """Execute a virtual pointer operation safely with automatic socket reconnect."""
    global _VP_CLIENT
    with _VP_LOCK:
        for attempt in range(2):
            try:
                if _VP_CLIENT is None:
                    _VP_CLIENT = _WaylandVirtualPointer()
                fn(_VP_CLIENT)
                return True, "ok"
            except Exception as exc:
                if _VP_CLIENT is not None:
                    _VP_CLIENT.close()
                    _VP_CLIENT = None
                if attempt == 1:
                    return False, str(exc)
    return False, "Virtual pointer unavailable"


def _find_sway_sock() -> str | None:
    env_sock = os.environ.get("SWAYSOCK")
    if env_sock and Path(env_sock).exists():
        return env_sock
    uid = os.getuid() if hasattr(os, "getuid") else 1000
    runtime = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{uid}"
    try:
        for cand in sorted(Path(runtime).glob("sway-ipc.*.sock")):
            return str(cand)
    except Exception:
        pass
    return None


def _wayland_env() -> dict[str, str]:
    env = dict(os.environ)
    uid = os.getuid() if hasattr(os, "getuid") else 1000
    runtime = env.get("XDG_RUNTIME_DIR") or f"/run/user/{uid}"
    env["XDG_RUNTIME_DIR"] = runtime
    sock = _find_sway_sock()
    if sock:
        env["SWAYSOCK"] = sock
    if not env.get("WAYLAND_DISPLAY"):
        try:
            for wl in sorted(Path(runtime).glob("wayland-[0-9]")):
                if not wl.name.endswith(".lock"):
                    env["WAYLAND_DISPLAY"] = wl.name
                    break
        except Exception:
            pass
    return env


def _sway_ipc(cmd_str: str, msg_type: int = 0) -> tuple[bool, Any]:
    """Send direct i3-ipc binary command over SWAYSOCK (<0.5ms, zero subprocess fork)."""
    global _IPC_SOCK, _IPC_PATH
    sock_path = _find_sway_sock()
    if not sock_path:
        return False, "No SWAYSOCK found"
    payload = cmd_str.encode("utf-8")
    packet = b"i3-ipc" + struct.pack("<II", len(payload), msg_type) + payload
    with _IPC_LOCK:
        for attempt in range(2):
            try:
                if _IPC_SOCK is None or _IPC_PATH != sock_path:
                    if _IPC_SOCK is not None:
                        try:
                            _IPC_SOCK.close()
                        except Exception:
                            pass
                    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                    s.settimeout(1.2)
                    s.connect(sock_path)
                    _IPC_SOCK = s
                    _IPC_PATH = sock_path
                _IPC_SOCK.sendall(packet)
                hdr = b""
                while len(hdr) < 14:
                    chunk = _IPC_SOCK.recv(14 - len(hdr))
                    if not chunk:
                        raise BrokenPipeError("Sway IPC EOF")
                    hdr += chunk
                _, length, _ = struct.unpack("<6sII", hdr)
                body = b""
                while len(body) < length:
                    chunk = _IPC_SOCK.recv(length - len(body))
                    if not chunk:
                        raise BrokenPipeError("Sway IPC body EOF")
                    body += chunk
                return True, json.loads(body.decode("utf-8", "replace")) if body else {}
            except Exception as exc:
                if _IPC_SOCK is not None:
                    try:
                        _IPC_SOCK.close()
                    except Exception:
                        pass
                _IPC_SOCK = None
                if attempt == 1:
                    return False, str(exc)
    return False, "Sway IPC failed"


def _run(cmd: list[str], timeout: float = 3.0) -> tuple[int, str, str]:
    try:
        res = subprocess.run(
            cmd,
            env=_wayland_env(),
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return res.returncode, res.stdout.strip(), res.stderr.strip()
    except Exception as exc:
        return 1, "", str(exc)


def load_config() -> dict[str, Any]:
    with _CONFIG_LOCK:
        cfg = json.loads(json.dumps(DEFAULT_CONFIG))
        if CONFIG_PATH.exists():
            try:
                raw = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    for k in (
                        "enabled",
                        "osControlEnabled",
                        "airMouseEnabled",
                        "twoHandEnabled",
                        "singleHandPinchZoom",
                        "fistDragEnabled",
                        "zoomTarget",
                        "cursorAnchor",
                        "sensitivity",
                        "holdMs",
                        "cooldownMs",
                        "pinchMode",
                    ):
                        if k in raw:
                            cfg[k] = raw[k]
                    if isinstance(raw.get("mappings"), dict):
                        cfg["mappings"].update({str(k): str(v) for k, v in raw["mappings"].items()})
            except Exception:
                pass
        return cfg


def save_config(patch: dict[str, Any]) -> dict[str, Any]:
    cfg = json.loads(json.dumps(DEFAULT_CONFIG)) if patch.get("reset") else load_config()
    with _CONFIG_LOCK:
        for k in ("enabled", "osControlEnabled", "airMouseEnabled", "twoHandEnabled", "singleHandPinchZoom", "fistDragEnabled", "zoomTarget", "cursorAnchor", "pinchMode"):
            if k in patch:
                cfg[k] = patch[k]
        if "sensitivity" in patch:
            cfg["sensitivity"] = max(0.5, min(2.5, float(patch["sensitivity"])))
        if "holdMs" in patch:
            cfg["holdMs"] = max(150, min(1800, int(patch["holdMs"])))
        if "cooldownMs" in patch:
            cfg["cooldownMs"] = max(250, min(3000, int(patch["cooldownMs"])))
        if isinstance(patch.get("mappings"), dict):
            valid_ids = {a["id"] for a in SUPPORTED_ACTIONS}
            for gk, act in patch["mappings"].items():
                if str(act) in valid_ids:
                    cfg["mappings"][str(gk)] = str(act)
        CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
        CONFIG_PATH.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
        return cfg


def _get_volume_state() -> tuple[int | None, bool | None]:
    if shutil.which("pactl"):
        rc, out, _ = _run(["pactl", "get-sink-volume", "@DEFAULT_SINK@"])
        vol = None
        muted = None
        if rc == 0:
            m = re.search(r"(\d{1,3})%", out)
            if m:
                vol = max(0, min(150, int(m.group(1))))
        rc_m, out_m, _ = _run(["pactl", "get-sink-mute", "@DEFAULT_SINK@"])
        if rc_m == 0:
            muted = "yes" in out_m.lower()
        return vol, muted
    if shutil.which("wpctl"):
        rc, out, _ = _run(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"])
        if rc == 0:
            m = re.search(r"Volume:\s*([0-9.]+)", out)
            vol = round(float(m.group(1)) * 100) if m else None
            return vol, ("MUTED" in out)
    return None, None


def _get_brightness_pct() -> int | None:
    if shutil.which("brightnessctl"):
        rc, out, _ = _run(["brightnessctl", "-m"])
        if rc == 0 and out:
            parts = out.splitlines()[0].split(",")
            if len(parts) >= 4:
                m = re.search(r"(\d{1,3})%", parts[3])
                if m:
                    return int(m.group(1))
    return None


def _get_clipboard_preview() -> str:
    if shutil.which("wl-paste"):
        rc, out, _ = _run(["wl-paste", "--no-newline"], timeout=1.0)
        if rc == 0 and out:
            return out[:140]
    return ""


def _get_focused_output_rect() -> dict[str, int]:
    now = time.time()
    if now - _OUTPUT_CACHE["ts"] < 4.0:
        return {
            "x": _OUTPUT_CACHE["x"],
            "y": _OUTPUT_CACHE["y"],
            "width": _OUTPUT_CACHE["width"],
            "height": _OUTPUT_CACHE["height"],
            "extentW": _OUTPUT_CACHE.get("extentW", _OUTPUT_CACHE["width"]),
            "extentH": _OUTPUT_CACHE.get("extentH", _OUTPUT_CACHE["height"]),
        }
    ok, outputs = _sway_ipc("", msg_type=3)  # GET_OUTPUTS = 3
    if ok and isinstance(outputs, list) and outputs:
        focused = next((o for o in outputs if o.get("focused")), None) or outputs[0]
        rect = (focused or {}).get("rect") or {}
        max_w = max(int((o.get("rect") or {}).get("x", 0)) + int((o.get("rect") or {}).get("width", 1920)) for o in outputs)
        max_h = max(int((o.get("rect") or {}).get("y", 0)) + int((o.get("rect") or {}).get("height", 1080)) for o in outputs)
        if rect.get("width") and rect.get("height"):
            _OUTPUT_CACHE.update({
                "ts": now,
                "x": int(rect.get("x") or 0),
                "y": int(rect.get("y") or 0),
                "width": int(rect["width"]),
                "height": int(rect["height"]),
                "extentW": max(1, max_w),
                "extentH": max(1, max_h),
            })
    return {
        "x": _OUTPUT_CACHE["x"],
        "y": _OUTPUT_CACHE["y"],
        "width": _OUTPUT_CACHE["width"],
        "height": _OUTPUT_CACHE["height"],
        "extentW": _OUTPUT_CACHE.get("extentW", _OUTPUT_CACHE["width"]),
        "extentH": _OUTPUT_CACHE.get("extentH", _OUTPUT_CACHE["height"]),
    }


def _scan_sway_windows_with_rects() -> list[dict[str, Any]]:
    base = pc_manager_helper.scan_windows_and_displays()
    windows = base.get("windows") or []
    rect_map: dict[int, dict[str, int]] = {}
    ok, tree = _sway_ipc("", msg_type=4)  # GET_TREE = 4
    if ok and isinstance(tree, dict):
        def _walk(node: dict[str, Any]) -> None:
            cid = node.get("id")
            r = node.get("rect")
            if cid and isinstance(r, dict) and r.get("width") and r.get("height"):
                rect_map[int(cid)] = {
                    "x": int(r.get("x") or 0),
                    "y": int(r.get("y") or 0),
                    "width": int(r["width"]),
                    "height": int(r["height"]),
                }
            for ch in (node.get("nodes") or []) + (node.get("floating_nodes") or []):
                _walk(ch)

        _walk(tree)
    for w in windows:
        cid = int(w.get("id") or 0)
        w["rect"] = rect_map.get(cid)
    return windows


def capture_live_os_windows(include_screen: bool = True, scale: float = 0.4) -> dict[str, Any]:
    windows = _scan_sway_windows_with_rects()
    out_rect = _get_focused_output_rect()
    screen_data_url = None

    if include_screen and shutil.which("grim"):
        scale = max(0.25, min(0.7, float(scale)))
        try:
            res = subprocess.run(
                ["grim", "-s", str(scale), "-t", "ppm", "-"],
                env=_wayland_env(),
                capture_output=True,
                timeout=3.5,
                check=False,
            )
            if res.returncode == 0 and res.stdout:
                try:
                    from PIL import Image

                    im = Image.open(io.BytesIO(res.stdout))
                    buf = io.BytesIO()
                    im.save(buf, format="JPEG", quality=68)
                    screen_data_url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

                    sw, sh = im.size
                    ow = max(1, out_rect["width"])
                    oh = max(1, out_rect["height"])
                    for w in windows:
                        r = w.get("rect")
                        if not r:
                            continue
                        x1 = max(0, min(sw - 1, int(((r["x"] - out_rect["x"]) / ow) * sw)))
                        y1 = max(0, min(sh - 1, int(((r["y"] - out_rect["y"]) / oh) * sh)))
                        x2 = max(x1 + 8, min(sw, int(((r["x"] - out_rect["x"] + r["width"]) / ow) * sw)))
                        y2 = max(y1 + 8, min(sh, int(((r["y"] - out_rect["y"] + r["height"]) / oh) * sh)))
                        if w.get("focused") and x2 - x1 > 16 and y2 - y1 > 16:
                            crop = im.crop((x1, y1, x2, y2))
                            cb = io.BytesIO()
                            crop.save(cb, format="JPEG", quality=62)
                            w["thumbnailDataUrl"] = "data:image/jpeg;base64," + base64.b64encode(cb.getvalue()).decode("ascii")
                except Exception:
                    pass
        except Exception:
            pass

    focused = next((w for w in windows if w.get("focused")), None)
    vol, muted = _get_volume_state()
    return {
        "ok": True,
        "compositor": os.environ.get("XDG_CURRENT_DESKTOP") or "sway",
        "screen": out_rect,
        "screenDataUrl": screen_data_url,
        "focusedWindow": focused,
        "windows": windows,
        "volumePct": vol,
        "muted": muted,
        "brightnessPct": _get_brightness_pct(),
        "clipboardPreview": _get_clipboard_preview(),
        "sampledAt": time.strftime("%H:%M:%S"),
    }


def capture_point_loupe(nx: float = 0.5, ny: float = 0.5, zoom_level: float = 2.4) -> dict[str, Any]:
    """Capture a crisp magnified desktop patch centered at normalized target point (nx, ny)."""
    nx = max(0.0, min(1.0, float(nx)))
    ny = max(0.0, min(1.0, float(ny)))
    zoom_level = max(1.4, min(5.0, float(zoom_level)))
    out_rect = _get_focused_output_rect()
    ow = max(1, int(out_rect.get("width") or 1920))
    oh = max(1, int(out_rect.get("height") or 1080))
    px = int(out_rect.get("x", 0) + nx * ow)
    py = int(out_rect.get("y", 0) + ny * oh)

    windows = _scan_sway_windows_with_rects()
    target_win = next(
        (
            w
            for w in windows
            if isinstance(w.get("rect"), dict)
            and w["rect"]["x"] <= px <= w["rect"]["x"] + w["rect"]["width"]
            and w["rect"]["y"] <= py <= w["rect"]["y"] + w["rect"]["height"]
        ),
        None,
    ) or next((w for w in windows if w.get("focused")), None)

    if not shutil.which("grim"):
        return {
            "ok": False,
            "x": nx,
            "y": ny,
            "px": px,
            "py": py,
            "zoomLevel": zoom_level,
            "targetWindow": target_win,
            "detail": "grim not found on PATH for Point Zoom Lens",
        }

    crop_w = max(140, int(round((ow * 0.42) / zoom_level)))
    crop_h = max(100, int(round((oh * 0.36) / zoom_level)))
    cx_rel = int(nx * ow)
    cy_rel = int(ny * oh)
    x0 = max(0, min(ow - crop_w, cx_rel - crop_w // 2))
    y0 = max(0, min(oh - crop_h, cy_rel - crop_h // 2))
    gx = int(out_rect.get("x", 0) + x0)
    gy = int(out_rect.get("y", 0) + y0)

    try:
        res = subprocess.run(
            ["grim", "-g", f"{gx},{gy} {crop_w}x{crop_h}", "-t", "ppm", "-"],
            env=_wayland_env(),
            capture_output=True,
            timeout=2.5,
            check=False,
        )
        if res.returncode != 0 or not res.stdout:
            return {"ok": False, "x": nx, "y": ny, "px": px, "py": py, "detail": "grim region capture failed"}

        from PIL import Image, ImageDraw

        im = Image.open(io.BytesIO(res.stdout)).resize((360, 220), Image.Resampling.BICUBIC)
        # Draw crisp target reticle inside zoomed lens at exact relative pointer spot
        draw = ImageDraw.Draw(im)
        rx = int(((cx_rel - x0) / max(1, crop_w)) * 360)
        ry = int(((cy_rel - y0) / max(1, crop_h)) * 220)
        draw.ellipse((rx - 10, ry - 10, rx + 10, ry + 10), outline=(56, 189, 248), width=2)
        draw.line((rx - 16, ry, rx + 16, ry), fill=(56, 189, 248), width=1)
        draw.line((rx, ry - 16, rx, ry + 16), fill=(56, 189, 248), width=1)

        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=84)
        return {
            "ok": True,
            "action": "point_zoom_loupe",
            "x": nx,
            "y": ny,
            "px": px,
            "py": py,
            "zoomLevel": round(zoom_level, 2),
            "targetWindow": target_win,
            "imageDataUrl": "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii"),
            "detail": f"Zoomed {round(zoom_level, 1)}x at ({px}, {py})",
        }
    except Exception as exc:
        return {"ok": False, "x": nx, "y": ny, "px": px, "py": py, "detail": str(exc)}


_CAPS_CACHE: dict[str, bool] | None = None


def get_system_status() -> dict[str, Any]:
    global _CAPS_CACHE
    vol, muted = _get_volume_state()
    bright = _get_brightness_pct()
    windows = _scan_sway_windows_with_rects()
    focused = next((w for w in windows if w.get("focused")), None)
    if _CAPS_CACHE is None:
        _CAPS_CACHE = {
            "sway": bool(_find_sway_sock() or shutil.which("swaymsg")),
            "audio": bool(shutil.which("pactl") or shutil.which("wpctl")),
            "brightness": bool(shutil.which("brightnessctl")),
            "media": bool(shutil.which("playerctl")),
            "keyboard": bool(shutil.which("wtype") or shutil.which("xdotool")),
            "cursor": bool(_find_sway_sock() or shutil.which("swaymsg") or shutil.which("xdotool")),
            "clipboard": bool(shutil.which("wl-paste") or shutil.which("wtype")),
            "screenCapture": bool(shutil.which("grim")),
        }
    caps = _CAPS_CACHE
    return {
        "ok": True,
        "platform": platform.system(),
        "compositor": os.environ.get("XDG_CURRENT_DESKTOP") or "desktop",
        "volumePct": vol,
        "muted": muted,
        "brightnessPct": bright,
        "clipboardPreview": _get_clipboard_preview(),
        "focusedWindow": focused,
        "windowCount": len(windows),
        "activeWorkspace": focused.get("workspace") if focused else None,
        "capabilities": caps,
        "supportedActions": SUPPORTED_ACTIONS,
        "config": load_config(),
        "sampledAt": time.strftime("%H:%M:%S"),
    }


def _cycle_next_window() -> dict[str, Any]:
    windows = _scan_sway_windows_with_rects()
    if not windows:
        return {"ok": False, "detail": "No running windows found to switch."}
    idx = next((i for i, w in enumerate(windows) if w.get("focused")), -1)
    target = windows[(idx + 1) % len(windows)]
    con_id = int(target.get("id") or 0)
    if con_id:
        pc_manager_helper.focus_window(con_id)
    return {"ok": True, "detail": f"Focused {target.get('app')}: {str(target.get('title') or '')[:42]}"}


def _send_wtype_combo(mods: list[str], key: str, label: str) -> tuple[bool, str]:
    if shutil.which("wtype"):
        args = ["wtype"]
        for m in mods:
            args.extend(["-M", m])
        if mods:
            args.extend(["-s", "18"])
        args.extend(["-k", key])
        if mods:
            args.extend(["-s", "18"])
        for m in reversed(mods):
            args.extend(["-m", m])
        rc, _, err = _run(args)
        return rc == 0, err or label
    if shutil.which("xdotool"):
        combo = "+".join([*mods, key])
        rc, _, err = _run(["xdotool", "key", combo])
        return rc == 0, err or label
    return False, "Install wtype or xdotool for keyboard shortcuts"


def _send_pointer_wheel_zoom(direction: str, with_ctrl: bool = False) -> tuple[bool, str]:
    """Emit real pointer wheel events at the hovered cursor so inner maps/canvases/images zoom instead of the whole tab."""
    is_in = direction == "in"
    sway_btn = "button4" if is_in else "button5"
    label = f"Zoomed {'In' if is_in else 'Out'} inside target element ({'Ctrl+Wheel' if with_ctrl else 'Wheel'})"

    if _find_sway_sock():
        ctrl_proc: subprocess.Popen[bytes] | None = None
        if with_ctrl and shutil.which("wtype"):
            try:
                ctrl_proc = subprocess.Popen(
                    ["wtype", "-M", "ctrl", "-s", "90", "-m", "ctrl"],
                    env=_wayland_env(),
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                time.sleep(0.025)
            except Exception:
                ctrl_proc = None
        ok1, r1 = _sway_ipc(f"seat - cursor press {sway_btn}")
        ok2, r2 = _sway_ipc(f"seat - cursor press {sway_btn}")
        if ctrl_proc is not None:
            try:
                ctrl_proc.wait(timeout=0.5)
            except Exception:
                pass
        return bool(ok1 and ok2), label if (ok1 and ok2) else f"Sway wheel error: {r1} {r2}"

    if shutil.which("xdotool"):
        xbtn = "4" if is_in else "5"
        if with_ctrl:
            rc, _, err = _run(["xdotool", "keydown", "ctrl", "click", "--repeat", "2", xbtn, "keyup", "ctrl"])
        else:
            rc, _, err = _run(["xdotool", "click", "--repeat", "2", xbtn])
        return rc == 0, err or label
    return False, "No pointer wheel backend available"


def _avoid_background_popup_focus() -> None:
    """If the sticky Background Hand popup holds focus, shift focus back to the main window on the current workspace."""
    if not _find_sway_sock():
        return
    windows = _scan_sway_windows_with_rects()
    focused = next((w for w in windows if w.get("focused")), None)
    if not focused or "Dhiyami Background Hand" not in str(focused.get("title") or ""):
        return
    ws = focused.get("workspace")
    candidates = [w for w in windows if w.get("id") != focused.get("id") and "Dhiyami Background Hand" not in str(w.get("title") or "")]
    same_ws = [w for w in candidates if w.get("workspace") == ws]
    # Stay on current workspace first so OpenCode/IDE/Foot/Thunar receives the gesture, not another workspace's browser
    if same_ws:
        non_dhiyami = next((w for w in same_ws if "dhiyami" not in str(w.get("title") or "").lower()), same_ws[0])
        target = non_dhiyami
    else:
        target = candidates[0] if candidates else None
    if target and target.get("id"):
        pc_manager_helper.focus_window(int(target["id"]))
        time.sleep(0.06)


def _mouse_click(button: str = "left", count: int = 1) -> tuple[bool, str]:
    vp_btn = BTN_RIGHT if button == "right" else BTN_LEFT
    if _find_sway_sock():
        def _do_click(vp: _WaylandVirtualPointer) -> None:
            for i in range(count):
                vp.button(vp_btn, True)
                time.sleep(0.022)
                vp.button(vp_btn, False)
                if i + 1 < count:
                    time.sleep(0.08)

        ok, err = _vp_call(_do_click)
        if ok:
            return True, f"{'Right' if button == 'right' else ('Double' if count == 2 else 'Left')} click executed"
        sbtn = "button3" if button == "right" else "button1"
        for i in range(count):
            ok1, r1 = _sway_ipc(f"seat - cursor press {sbtn}")
            time.sleep(0.018)
            ok2, r2 = _sway_ipc(f"seat - cursor release {sbtn}")
            if not (ok1 and ok2):
                return False, f"Sway click error: {r1} {r2} ({err})"
            if i + 1 < count:
                time.sleep(0.075)
        return True, f"{'Right' if button == 'right' else ('Double' if count == 2 else 'Left')} click executed"
    if shutil.which("xdotool"):
        xbtn = "3" if button == "right" else "1"
        rc, _, err = _run(["xdotool", "click", "--repeat", str(count), xbtn])
        return rc == 0, err or "Click executed"
    return False, "No cursor backend available"


def _get_focused_app_name() -> str:
    """Return lowercase app_id/class of the currently focused non-popup Sway window."""
    if not _find_sway_sock():
        return ""
    try:
        windows = _scan_sway_windows_with_rects()
        focused = next((w for w in windows if w.get("focused")), None)
        if focused and "Dhiyami Background Hand" not in str(focused.get("title") or ""):
            return str(focused.get("app") or "").lower()
    except Exception:
        pass
    return ""


def _is_desktop_shortcut_zoom_app(app_name: str) -> bool:
    """Apps (file managers, terminals, IDEs, viewers) where Ctrl+=/Ctrl+- zooms natively instead of plain wheel."""
    if not app_name:
        return False
    desktop_zoom_apps = (
        "thunar", "dolphin", "nautilus", "pcmanfm", "nemo", "caja",
        "foot", "kitty", "alacritty", "gnome-terminal", "konsole", "wezterm", "xterm",
        "antigravity", "code", "codium", "opencode",
        "evince", "okular", "atril", "zathura", "libreoffice", "gimp", "ristretto", "imv", "feh",
    )
    return any(tok in app_name for tok in desktop_zoom_apps)


def execute_action(action: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    """Execute one real OS system control action triggered by hand gesture or OS Tab."""
    global _LAST_CURSOR_TS
    params = params or {}
    act = (action or "").strip()

    if not act or act == "none":
        return {"ok": True, "action": "none", "detail": "No action configured"}

    target_con_id = int(params.get("conId") or 0)
    if target_con_id and act != "cursor_move":
        pc_manager_helper.focus_window(target_con_id)
        time.sleep(0.08)
    elif act in {
        "tab_next", "tab_prev", "tab_close", "browser_back", "browser_forward",
        "zoom_in", "zoom_out", "pinch_in", "pinch_out", "zoom_reset",
        "scroll_up", "scroll_down", "edit_select_all", "edit_copy", "edit_cut",
        "edit_paste", "edit_undo", "key_enter", "key_escape", "key_backspace",
    }:
        _avoid_background_popup_focus()

    # --- Fast Direct Sway IPC Cursor Move (up to ~80Hz, <0.5ms) ---
    if act == "cursor_move":
        now = time.time()
        if not params.get("force") and now - _LAST_CURSOR_TS < 0.012:
            return {"ok": True, "action": act, "throttled": True}
        _LAST_CURSOR_TS = now
        nx = max(0.0, min(1.0, float(params.get("x", 0.5))))
        ny = max(0.0, min(1.0, float(params.get("y", 0.5))))
        rect = _get_focused_output_rect()
        px = int(rect["x"] + nx * rect["width"])
        py = int(rect["y"] + ny * rect["height"])
        ext_w = int(rect.get("extentW") or rect["width"])
        ext_h = int(rect.get("extentH") or rect["height"])
        if _find_sway_sock():
            ok, err = _vp_call(lambda vp: vp.move_abs(px, py, ext_w, ext_h))
            if not ok:
                ok, err = _sway_ipc(f"seat - cursor set {max(1, px)} {max(1, py)}")
            return {"ok": ok, "action": act, "x": px, "y": py, "detail": f"Cursor ({px}, {py})" if ok else str(err)}
        if shutil.which("xdotool"):
            rc, _, err = _run(["xdotool", "mousemove", str(px), str(py)], timeout=1.0)
            return {"ok": rc == 0, "action": act, "x": px, "y": py, "detail": err or f"Cursor ({px}, {py})"}
        return {"ok": False, "action": act, "detail": "No cursor backend available"}

    # Snap OS cursor to explicit target point (x, y) ONLY for spatial pointer actions (never hijack keyboard edits in Thunar/IDE)
    has_point = "x" in params and "y" in params
    point_targeted = {
        "zoom_in", "zoom_out", "pinch_in", "pinch_out",
        "point_zoom_loupe", "scroll_up", "scroll_down",
    }
    if has_point and act in point_targeted:
        execute_action("cursor_move", {"x": params["x"], "y": params["y"], "force": True})

    if act == "cursor_click":
        if "x" in params and "y" in params:
            execute_action("cursor_move", {"x": params["x"], "y": params["y"], "force": True})
        ok, detail = _mouse_click("right" if params.get("button") == "right" else "left", 1)
        return {"ok": ok, "action": act, "detail": detail}

    if act == "cursor_double_click":
        if "x" in params and "y" in params:
            execute_action("cursor_move", {"x": params["x"], "y": params["y"], "force": True})
        ok, detail = _mouse_click("left", 2)
        return {"ok": ok, "action": act, "detail": detail}

    if act == "cursor_right_click":
        if "x" in params and "y" in params:
            execute_action("cursor_move", {"x": params["x"], "y": params["y"], "force": True})
        ok, detail = _mouse_click("right", 1)
        return {"ok": ok, "action": act, "detail": detail}

    if act == "cursor_drag_start":
        if "x" in params and "y" in params:
            execute_action("cursor_move", {"x": params["x"], "y": params["y"], "force": True})
            time.sleep(0.015)
        if _find_sway_sock():
            ok, err = _vp_call(lambda vp: vp.button(BTN_LEFT, True))
            if not ok:
                ok, err = _sway_ipc("seat - cursor press button1")
            return {"ok": ok, "action": act, "detail": "Drag & drop grabbed" if ok else str(err)}
        if shutil.which("xdotool"):
            rc, _, err = _run(["xdotool", "mousedown", "1"])
            return {"ok": rc == 0, "action": act, "detail": err or "Drag & drop grabbed"}
        return {"ok": False, "action": act, "detail": "No pointer drag backend available"}

    if act == "cursor_drag_end":
        if "x" in params and "y" in params:
            execute_action("cursor_move", {"x": params["x"], "y": params["y"], "force": True})
            time.sleep(0.015)
        if _find_sway_sock():
            ok, err = _vp_call(lambda vp: vp.button(BTN_LEFT, False))
            if not ok:
                ok, err = _sway_ipc("seat - cursor release button1")
            return {"ok": ok, "action": act, "detail": "Drag & drop released" if ok else str(err)}
        if shutil.which("xdotool"):
            rc, _, err = _run(["xdotool", "mouseup", "1"])
            return {"ok": rc == 0, "action": act, "detail": err or "Drag & drop released"}
        return {"ok": False, "action": act, "detail": "No pointer drag backend available"}

    # --- Zoom In / Zoom Out / Pinch In / Pinch Out (point-aware) ---
    if act == "point_zoom_loupe":
        nx = max(0.0, min(1.0, float(params.get("x", 0.5))))
        ny = max(0.0, min(1.0, float(params.get("y", 0.5))))
        z = float(params.get("zoomLevel") or 2.4)
        return capture_point_loupe(nx, ny, z)
    if act in ("zoom_in", "pinch_out", "zoom_out", "pinch_in"):
        _avoid_background_popup_focus()
        z_dir = "in" if act in ("zoom_in", "pinch_out") else "out"
        z_target = str(params.get("zoomTarget") or load_config().get("zoomTarget") or "wheel")
        focused_app = _get_focused_app_name()
        if z_target == "page" or (z_target == "wheel" and _is_desktop_shortcut_zoom_app(focused_app)):
            ok, detail = _send_wtype_combo(["ctrl"], "equal" if z_dir == "in" else "minus", f"Zoomed {'In' if z_dir == 'in' else 'Out'} ({focused_app or 'Page'})")
        elif z_target == "ctrl_wheel":
            ok, detail = _send_pointer_wheel_zoom(z_dir, with_ctrl=True)
        else:
            ok, detail = _send_pointer_wheel_zoom(z_dir, with_ctrl=False)
        return {"ok": ok, "action": act, "detail": detail, "targetPoint": {"x": params.get("x"), "y": params.get("y")} if has_point else None}
    if act == "zoom_reset":
        _avoid_background_popup_focus()
        z_target = str(params.get("zoomTarget") or load_config().get("zoomTarget") or "wheel")
        focused_app = _get_focused_app_name()
        if z_target == "page" or (z_target == "wheel" and _is_desktop_shortcut_zoom_app(focused_app)):
            ok, detail = _send_wtype_combo(["ctrl"], "0", "Zoom Reset 100%")
        else:
            ok, detail = True, "Inner Zoom Reset 100%"
        return {"ok": ok, "action": act, "detail": detail}

    # --- Selection / Cut / Copy / Paste / Undo ---
    edit_map = {
        "edit_select_all": ("a", "Selected all (Ctrl+A)"),
        "edit_copy": ("c", "Copied selection (Ctrl+C)"),
        "edit_cut": ("x", "Cut selection (Ctrl+X)"),
        "edit_paste": ("v", "Pasted clipboard (Ctrl+V)"),
        "edit_undo": ("z", "Undid last edit (Ctrl+Z)"),
    }
    if act in edit_map:
        key_letter, msg = edit_map[act]
        ok, detail = _send_wtype_combo(["ctrl"], key_letter, msg)
        if ok:
            time.sleep(0.06)
        return {"ok": ok, "action": act, "detail": detail, "clipboardPreview": _get_clipboard_preview()}

    # --- Browser / App Tab & Navigation Shortcuts ---
    if act == "tab_next":
        ok, detail = _send_wtype_combo(["ctrl"], "Next", "Switched to next tab")
        return {"ok": ok, "action": act, "detail": detail}
    if act == "tab_prev":
        ok, detail = _send_wtype_combo(["ctrl"], "Prior", "Switched to previous tab")
        return {"ok": ok, "action": act, "detail": detail}
    if act == "tab_close":
        ok, detail = _send_wtype_combo(["ctrl"], "w", "Closed active tab")
        return {"ok": ok, "action": act, "detail": detail}
    if act == "browser_back":
        ok, detail = _send_wtype_combo(["alt"], "Left", "Navigated back")
        return {"ok": ok, "action": act, "detail": detail}
    if act == "browser_forward":
        ok, detail = _send_wtype_combo(["alt"], "Right", "Navigated forward")
        return {"ok": ok, "action": act, "detail": detail}

    if act in ("key_enter", "key_escape", "key_backspace"):
        xkb = {"key_enter": "Return", "key_escape": "Escape", "key_backspace": "BackSpace"}[act]
        ok, detail = _send_wtype_combo([], xkb, f"Pressed {xkb}")
        return {"ok": ok, "action": act, "detail": detail}

    # --- Scroll ---
    if act in ("scroll_up", "scroll_down"):
        _avoid_background_popup_focus()
        is_up = act == "scroll_up"
        if _find_sway_sock():
            btn = "button4" if is_up else "button5"
            ok = all(_sway_ipc(f"seat - cursor press {btn}")[0] for _ in range(3))
            return {"ok": ok, "action": act, "detail": "Scrolled up" if is_up else "Scrolled down"}
        key = "Prior" if is_up else "Next"
        ok, detail = _send_wtype_combo([], key, "Scrolled up" if is_up else "Scrolled down")
        return {"ok": ok, "action": act, "detail": detail}

    # --- Audio Volume & Mute ---
    if act in ("volume_up", "volume_down", "volume_set", "volume_mute"):
        if shutil.which("pactl"):
            if act == "volume_up":
                rc, _, err = _run(["pactl", "set-sink-volume", "@DEFAULT_SINK@", "+6%"])
            elif act == "volume_down":
                rc, _, err = _run(["pactl", "set-sink-volume", "@DEFAULT_SINK@", "-6%"])
            elif act == "volume_set":
                lvl = max(0, min(100, int(params.get("level", 50))))
                rc, _, err = _run(["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{lvl}%"])
            else:
                rc, _, err = _run(["pactl", "set-sink-mute", "@DEFAULT_SINK@", "toggle"])
            vol, muted = _get_volume_state()
            return {
                "ok": rc == 0,
                "action": act,
                "volumePct": vol,
                "muted": muted,
                "detail": err or (f"Volume {'muted' if muted else str(vol) + '%'}" if vol is not None else "Audio updated"),
            }
        if shutil.which("wpctl"):
            arg = {"volume_up": "6%+", "volume_down": "6%-"}.get(act)
            if act == "volume_set":
                arg = f"{max(0, min(100, int(params.get('level', 50))))}%"
            cmd = ["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", "toggle"] if act == "volume_mute" else ["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", arg or "50%"]
            rc, _, err = _run(cmd)
            vol, muted = _get_volume_state()
            return {"ok": rc == 0, "action": act, "volumePct": vol, "muted": muted, "detail": err or "Audio updated"}
        return {"ok": False, "action": act, "detail": "Audio control (pactl/wpctl) unavailable"}

    # --- Display Brightness ---
    if act in ("brightness_up", "brightness_down", "brightness_set"):
        if shutil.which("brightnessctl"):
            if act == "brightness_up":
                rc, _, err = _run(["brightnessctl", "set", "+8%"])
            elif act == "brightness_down":
                rc, _, err = _run(["brightnessctl", "set", "8%-"])
            else:
                lvl = max(5, min(100, int(params.get("level", 60))))
                rc, _, err = _run(["brightnessctl", "set", f"{lvl}%"])
            bp = _get_brightness_pct()
            return {
                "ok": rc == 0,
                "action": act,
                "brightnessPct": bp,
                "detail": err or (f"Brightness {bp}%" if bp is not None else "Brightness updated"),
            }
        return {"ok": False, "action": act, "detail": "brightnessctl not available"}

    # --- Media Playback ---
    if act in ("media_play_pause", "media_next", "media_prev"):
        if shutil.which("playerctl"):
            sub = {"media_play_pause": "play-pause", "media_next": "next", "media_prev": "previous"}[act]
            rc, _, err = _run(["playerctl", sub])
            return {"ok": rc == 0 or "No players" in err, "action": act, "detail": err or f"Media {sub}"}
        return {"ok": False, "action": act, "detail": "playerctl not available"}

    # --- Workspaces & Window Management ---
    if act in ("workspace_next", "workspace_prev"):
        direction = "next" if act == "workspace_next" else "prev"
        if _find_sway_sock():
            ok, resp = _sway_ipc(f"workspace {direction}")
            return {"ok": ok, "action": act, "detail": f"Switched to {direction} workspace" if ok else str(resp)}
        return {"ok": False, "action": act, "detail": "sway IPC unavailable"}

    if act == "window_next":
        res = _cycle_next_window()
        return {"action": act, **res}

    if act == "window_fullscreen":
        if _find_sway_sock():
            ok, resp = _sway_ipc("fullscreen toggle")
            return {"ok": ok, "action": act, "detail": "Toggled fullscreen" if ok else str(resp)}
        return {"ok": False, "action": act, "detail": "sway IPC unavailable"}

    if act == "window_floating_toggle":
        if _find_sway_sock():
            ok, resp = _sway_ipc("floating toggle")
            return {"ok": ok, "action": act, "detail": "Toggled floating window" if ok else str(resp)}
        return {"ok": False, "action": act, "detail": "sway IPC unavailable"}

    if act == "fullscreen_self":
        if _find_sway_sock():
            mode = "enable" if params.get("enable", True) else "disable"
            ok, resp = _sway_ipc(f'[title=".*(?:Dhiyami|Dhiyami — |Dhiyami\\|).*"] fullscreen {mode}')
            return {"ok": ok, "action": act, "detail": f"Dhiyami fullscreen {mode}" if ok else str(resp)}
        return {"ok": True, "action": act, "detail": "Handled in browser fullscreen API"}

    if act == "pin_background_hand_window":
        if _find_sway_sock():
            out_rect = _get_focused_output_rect()
            px = int(out_rect.get("x", 0) + max(16, int(out_rect.get("width", 1920)) - 334))
            py = int(out_rect.get("y", 0) + 28)
            ok, resp = _sway_ipc(
                f'[title=".*Dhiyami Background Hand.*"] floating enable, sticky enable, border pixel 2, resize set 316 250, move position {px} {py}'
            )
            matched = ok and isinstance(resp, list) and all(bool(item.get("success")) for item in resp if isinstance(item, dict))
            if matched:
                _avoid_background_popup_focus()
            return {
                "ok": matched,
                "action": act,
                "detail": "Pinned sticky floating overlay across all workspaces & windows" if matched else f"Window match pending: {resp}",
            }
        return {"ok": True, "action": act, "detail": "Popup stays active across tabs"}

    if act == "window_scan":
        scan = pc_manager_helper.run_live_window_scan(trigger="hand_gesture", capture_image=False)
        cnt = len(scan.get("windows") or [])
        return {"ok": True, "action": act, "detail": f"Scanned {cnt} running OS windows", "scan": scan}

    if act == "screenshot":
        try:
            snap = pc_manager_helper.capture_screen_snapshot(scan_ocr=False, fast_jpeg=True)
            return {"ok": True, "action": act, "detail": f"Captured screen ({snap.get('sizeBytes', 0)} bytes)", "screenshot": snap}
        except Exception as exc:
            return {"ok": False, "action": act, "detail": str(exc)}

    return {"ok": False, "action": act, "detail": f"Unsupported gesture action: {act}"}
