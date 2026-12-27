#!/usr/bin/env python3
"""
Dhiyami Local PC Hand-Control Bridge (Optional Companion Script)
----------------------------------------------------------------
Run this ONLY on your own laptop when you want Dhiyami's Air Cursor and
Hand Gestures to control external OS apps (mouse move, click, cut, copy,
paste, select all, undo, scroll, and Alt+Tab / Cmd+Tab window switching).

Supports:
  - Linux (Wayland / Sway / Hyprland / GNOME / KDE & X11) natively via /dev/uinput
    with ZERO external Python packages required.
  - macOS & Windows (or Linux fallback) via pyautogui + stdlib HTTP server.

Safety guarantees:
  - Binds strictly to 127.0.0.1:47821 (loopback only, never exposed to network).
  - Requires explicit startup in your own terminal.
  - Zero keylogging, zero screenshots, zero hidden persistence.
  - Press Ctrl+C in this terminal anytime to stop immediately.

Quick start:
  python3 dhiyami_pc_bridge.py
"""

from __future__ import annotations

import fcntl
import json
import os
import platform
import secrets
import struct
import subprocess
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

IS_LINUX = platform.system() == "Linux"
IS_MAC = platform.system() == "Darwin"
MOD_KEY = "command" if IS_MAC else "ctrl"
APP_SWITCH_MOD = "command" if IS_MAC else "alt"

TOKEN = os.environ.get("DHIYAMI_BRIDGE_TOKEN", "").strip() or secrets.token_urlsafe(16)


def _detect_screen_size() -> tuple[int, int]:
    if IS_LINUX:
        try:
            out = subprocess.check_output(["swaymsg", "-t", "get_outputs"], text=True, timeout=1.5)
            outputs = json.loads(out)
            for item in outputs:
                if item.get("active"):
                    rect = item.get("rect") or {}
                    w = int(rect.get("width", 0))
                    h = int(rect.get("height", 0))
                    if w > 0 and h > 0:
                        return w, h
        except Exception:
            pass
    try:
        import pyautogui  # type: ignore
        return tuple(int(v) for v in pyautogui.size())  # type: ignore
    except Exception:
        return 1920, 1080


class LinuxUInputController:
    """Zero-dependency Linux /dev/uinput virtual mouse, wheel, and keyboard."""

    UI_SET_EVBIT = 0x40045564
    UI_SET_KEYBIT = 0x40045565
    UI_SET_RELBIT = 0x40045566
    UI_SET_ABSBIT = 0x40045567
    UI_DEV_SETUP = 0x405C5503
    UI_ABS_SETUP = 0x401C5504
    UI_DEV_CREATE = 0x5501
    UI_DEV_DESTROY = 0x5502

    EV_SYN = 0x00
    EV_KEY = 0x01
    EV_REL = 0x02
    EV_ABS = 0x03
    SYN_REPORT = 0

    ABS_X = 0x00
    ABS_Y = 0x01
    ABS_MAX = 65535

    REL_HWHEEL = 0x06
    REL_WHEEL = 0x08

    BTN_LEFT = 0x110
    BTN_RIGHT = 0x111

    KEY_0 = 11
    KEY_MINUS = 12
    KEY_EQUAL = 13
    KEY_TAB = 15
    KEY_LEFTCTRL = 29
    KEY_A = 30
    KEY_X = 45
    KEY_C = 46
    KEY_V = 47
    KEY_Z = 44
    KEY_LEFTALT = 56

    def __init__(self) -> None:
        self.fd = os.open("/dev/uinput", os.O_WRONLY | os.O_NONBLOCK)
        try:
            for ev in (self.EV_SYN, self.EV_KEY, self.EV_REL, self.EV_ABS):
                fcntl.ioctl(self.fd, self.UI_SET_EVBIT, ev)

            for key in (
                self.BTN_LEFT,
                self.BTN_RIGHT,
                self.KEY_LEFTCTRL,
                self.KEY_LEFTALT,
                self.KEY_TAB,
                self.KEY_C,
                self.KEY_X,
                self.KEY_V,
                self.KEY_A,
                self.KEY_Z,
                self.KEY_EQUAL,
                self.KEY_MINUS,
                self.KEY_0,
            ):
                fcntl.ioctl(self.fd, self.UI_SET_KEYBIT, key)

            for rel in (self.REL_WHEEL, self.REL_HWHEEL):
                fcntl.ioctl(self.fd, self.UI_SET_RELBIT, rel)

            for axis in (self.ABS_X, self.ABS_Y):
                fcntl.ioctl(self.fd, self.UI_SET_ABSBIT, axis)
                abs_setup = struct.pack("H2x6i", axis, 0, 0, self.ABS_MAX, 0, 0, 0)
                fcntl.ioctl(self.fd, self.UI_ABS_SETUP, abs_setup)

            name = b"Dhiyami Virtual Hand Pointer".ljust(80, b"\x00")[:80]
            # struct uinput_setup: input_id (4 x H = 8B), name (80B), ff_effects_max (I = 4B) = 92B
            dev_setup = struct.pack("4H80sI", 0x03, 0x1D50, 0xD17A, 0x0001, name, 0)
            fcntl.ioctl(self.fd, self.UI_DEV_SETUP, dev_setup)
            fcntl.ioctl(self.fd, self.UI_DEV_CREATE)
            time.sleep(0.15)
        except Exception:
            os.close(self.fd)
            raise

    def _emit(self, ev_type: int, code: int, value: int) -> None:
        now = time.time()
        sec = int(now)
        usec = int((now - sec) * 1_000_000)
        os.write(self.fd, struct.pack("llHHi", sec, usec, ev_type, code, value))

    def _syn(self) -> None:
        self._emit(self.EV_SYN, self.SYN_REPORT, 0)

    def move(self, nx: float, ny: float) -> None:
        ax = max(0, min(self.ABS_MAX, int(nx * self.ABS_MAX)))
        ay = max(0, min(self.ABS_MAX, int(ny * self.ABS_MAX)))
        self._emit(self.EV_ABS, self.ABS_X, ax)
        self._emit(self.EV_ABS, self.ABS_Y, ay)
        self._syn()

    def click(self, button: int = BTN_LEFT, count: int = 1) -> None:
        for _ in range(count):
            self._emit(self.EV_KEY, button, 1)
            self._syn()
            time.sleep(0.015)
            self._emit(self.EV_KEY, button, 0)
            self._syn()
            if count > 1:
                time.sleep(0.04)

    def mouse_down(self) -> None:
        self._emit(self.EV_KEY, self.BTN_LEFT, 1)
        self._syn()

    def mouse_up(self) -> None:
        self._emit(self.EV_KEY, self.BTN_LEFT, 0)
        self._syn()

    def hotkey(self, mod: int, key: int) -> None:
        self._emit(self.EV_KEY, mod, 1)
        self._syn()
        time.sleep(0.01)
        self._emit(self.EV_KEY, key, 1)
        self._syn()
        time.sleep(0.015)
        self._emit(self.EV_KEY, key, 0)
        self._syn()
        self._emit(self.EV_KEY, mod, 0)
        self._syn()

    def scroll(self, dy: int = 0, dx: int = 0) -> None:
        if dy:
            self._emit(self.EV_REL, self.REL_WHEEL, dy)
        if dx:
            self._emit(self.EV_REL, self.REL_HWHEEL, dx)
        self._syn()

    def close(self) -> None:
        try:
            fcntl.ioctl(self.fd, self.UI_DEV_DESTROY)
        except Exception:
            pass
        try:
            os.close(self.fd)
        except Exception:
            pass


class PyAutoGuiController:
    def __init__(self, screen_w: int, screen_h: int) -> None:
        import pyautogui  # type: ignore

        pyautogui.FAILSAFE = True
        pyautogui.PAUSE = 0.02
        self.pg = pyautogui
        self.screen_w = screen_w
        self.screen_h = screen_h

    def move(self, nx: float, ny: float) -> None:
        self.pg.moveTo(int(nx * self.screen_w), int(ny * self.screen_h), duration=0)

    def execute(self, action: str, data: dict) -> str | None:
        if action == "move":
            nx = max(0.0, min(1.0, float(data.get("nx", 0.5))))
            ny = max(0.0, min(1.0, float(data.get("ny", 0.5))))
            self.move(nx, ny)
        elif action == "air_click":
            self.pg.click()
        elif action == "drag_start":
            self.pg.mouseDown()
        elif action == "drag_end":
            self.pg.mouseUp()
        elif action in ("double_click", "air_double_click"):
            self.pg.doubleClick()
        elif action in ("right_click", "air_right_click"):
            self.pg.rightClick()
        elif action == "zoom_in":
            self.pg.hotkey(MOD_KEY, "=")
        elif action == "zoom_out":
            self.pg.hotkey(MOD_KEY, "-")
        elif action == "zoom_reset":
            self.pg.hotkey(MOD_KEY, "0")
        elif action == "edit_copy":
            self.pg.hotkey(MOD_KEY, "c")
        elif action == "edit_cut":
            self.pg.hotkey(MOD_KEY, "x")
        elif action == "edit_paste":
            self.pg.hotkey(MOD_KEY, "v")
        elif action == "edit_select_all":
            self.pg.hotkey(MOD_KEY, "a")
        elif action == "edit_undo":
            self.pg.hotkey(MOD_KEY, "z")
        elif action == "window_switch":
            self.pg.hotkey(APP_SWITCH_MOD, "tab")
        elif action == "scroll_up":
            self.pg.scroll(320)
        elif action == "scroll_down":
            self.pg.scroll(-320)
        elif action == "scroll_left":
            self.pg.hscroll(-320)
        elif action == "scroll_right":
            self.pg.hscroll(320)
        elif action == "type_text":
            text = str(data.get("text", ""))
            if text:
                self.pg.write(text, interval=0.01)
        elif action == "open_url":
            import webbrowser
            url = str(data.get("url", "")).strip()
            if url.startswith(("http://", "https://")):
                webbrowser.open(url)
        else:
            return f"Unsupported action: {action}"
        return None


def _build_controller(screen_w: int, screen_h: int):
    if IS_LINUX and os.path.exists("/dev/uinput") and os.access("/dev/uinput", os.W_OK):
        return LinuxUInputController(), "linux-uinput"
    return PyAutoGuiController(screen_w, screen_h), "pyautogui"


SCREEN_W, SCREEN_H = _detect_screen_size()
CONTROLLER, BACKEND_NAME = _build_controller(SCREEN_W, SCREEN_H)


def _dispatch_action(action: str, data: dict) -> str | None:
    if isinstance(CONTROLLER, PyAutoGuiController):
        return CONTROLLER.execute(action, data)

    c = CONTROLLER
    if action == "move":
        nx = max(0.0, min(1.0, float(data.get("nx", 0.5))))
        ny = max(0.0, min(1.0, float(data.get("ny", 0.5))))
        c.move(nx, ny)
    elif action == "air_click":
        c.click(c.BTN_LEFT, 1)
    elif action == "drag_start":
        c.mouse_down()
    elif action == "drag_end":
        c.mouse_up()
    elif action in ("double_click", "air_double_click"):
        c.click(c.BTN_LEFT, 2)
    elif action in ("right_click", "air_right_click"):
        c.click(c.BTN_RIGHT, 1)
    elif action == "zoom_in":
        c.hotkey(c.KEY_LEFTCTRL, c.KEY_EQUAL)
    elif action == "zoom_out":
        c.hotkey(c.KEY_LEFTCTRL, c.KEY_MINUS)
    elif action == "zoom_reset":
        c.hotkey(c.KEY_LEFTCTRL, c.KEY_0)
    elif action == "edit_copy":
        c.hotkey(c.KEY_LEFTCTRL, c.KEY_C)
    elif action == "edit_cut":
        c.hotkey(c.KEY_LEFTCTRL, c.KEY_X)
    elif action == "edit_paste":
        c.hotkey(c.KEY_LEFTCTRL, c.KEY_V)
    elif action == "edit_select_all":
        c.hotkey(c.KEY_LEFTCTRL, c.KEY_A)
    elif action == "edit_undo":
        c.hotkey(c.KEY_LEFTCTRL, c.KEY_Z)
    elif action == "window_switch":
        c.hotkey(c.KEY_LEFTALT, c.KEY_TAB)
    elif action == "scroll_up":
        c.scroll(dy=3)
    elif action == "scroll_down":
        c.scroll(dy=-3)
    elif action == "scroll_left":
        c.scroll(dx=-3)
    elif action == "scroll_right":
        c.scroll(dx=3)
    elif action == "type_text":
        text = str(data.get("text", ""))
        if text:
            try:
                subprocess.run(["wtype", text], check=True, timeout=3)
            except Exception:
                return "type_text requires wtype on Wayland"
    elif action == "open_url":
        url = str(data.get("url", "")).strip()
        if not url.startswith(("http://", "https://")):
            return "open_url only permits http(s) URLs"
        subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        return f"Unsupported action: {action}"
    return None


class BridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        return

    def _cors_origin(self) -> str:
        origin = self.headers.get("Origin", "").strip()
        if origin:
            parsed = urlparse(origin)
            if parsed.hostname in ("localhost", "127.0.0.1"):
                return origin
        return "http://localhost:3000"

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", self._cors_origin())
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Dhiyami-Token")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", self._cors_origin())
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Dhiyami-Token")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0] == "/health":
            self._send_json(200, {
                "ok": True,
                "bridge": "dhiyami-pc-bridge",
                "backend": BACKEND_NAME,
                "os": platform.system(),
                "screenWidth": SCREEN_W,
                "screenHeight": SCREEN_H,
                "authRequired": True,
            })
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        if self.path.split("?", 1)[0] != "/action":
            self._send_json(404, {"error": "Not found"})
            return

        header = self.headers.get("X-Dhiyami-Token", "").strip()
        if not header or not secrets.compare_digest(header, TOKEN):
            self._send_json(403, {"error": "Missing or invalid X-Dhiyami-Token pairing token"})
            return

        length = int(self.headers.get("Content-Length", "0") or 0)
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            data = json.loads(raw.decode("utf-8")) if raw else {}
        except Exception:
            data = {}

        action = str(data.get("action", "")).strip()
        try:
            err = _dispatch_action(action, data)
            if err:
                self._send_json(400, {"error": err})
                return
            self._send_json(200, {"ok": True, "action": action})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 47821), BridgeHandler)
    print("=" * 60)
    print("  Dhiyami Local PC Hand-Control Bridge")
    print(f"  OS: {platform.system()} ({SCREEN_W}x{SCREEN_H}) | Backend: {BACKEND_NAME}")
    print("  Listening on: http://127.0.0.1:47821 (local only)")
    print(f"  Pairing Token (paste in Backup & Health > PC Bridge): {TOKEN}")
    print("  Press Ctrl+C to stop.")
    print("=" * 60)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        if isinstance(CONTROLLER, LinuxUInputController):
            CONTROLLER.close()
