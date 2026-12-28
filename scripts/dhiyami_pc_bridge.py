#!/usr/bin/env python3
"""
Dhiyami Local PC Hand-Control Bridge (Optional Companion Script)
----------------------------------------------------------------
Run this ONLY on your own laptop when you want Dhiyami's Air Cursor and
Hand Gestures to control external OS apps (mouse move, click, cut, copy,
paste, select all, undo, scroll, and Alt+Tab / Cmd+Tab window switching).

Safety guarantees:
  - Binds strictly to 127.0.0.1 (loopback only, never exposed to network).
  - Requires explicit startup in your own terminal.
  - Zero keylogging, zero screenshots, zero hidden persistence.
  - Press Ctrl+C in this terminal anytime to stop immediately.

Quick start:
  pip install pyautogui flask flask-cors
  python dhiyami_pc_bridge.py
"""

import os
import platform
import secrets
from flask import Flask, jsonify, request
from flask_cors import CORS
import pyautogui

pyautogui.FAILSAFE = True  # Move mouse to top-left corner to abort immediately
pyautogui.PAUSE = 0.02

IS_MAC = platform.system() == "Darwin"
MOD_KEY = "command" if IS_MAC else "ctrl"
APP_SWITCH_MOD = "command" if IS_MAC else "alt"

app = Flask(__name__)
CORS(
    app,
    origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_headers=["Content-Type", "X-Dhiyami-Token"],
)

TOKEN = os.environ.get("DHIYAMI_BRIDGE_TOKEN", "").strip() or secrets.token_urlsafe(16)
SCREEN_W, SCREEN_H = pyautogui.size()


def authorized() -> bool:
    header = request.headers.get("X-Dhiyami-Token", "").strip()
    return bool(header) and secrets.compare_digest(header, TOKEN)


@app.get("/health")
def health():
    return jsonify({
        "ok": True,
        "bridge": "dhiyami-pc-bridge",
        "os": platform.system(),
        "screenWidth": SCREEN_W,
        "screenHeight": SCREEN_H,
        "authRequired": True,
    })


@app.post("/action")
def run_action():
    if not authorized():
        return jsonify({"error": "Missing or invalid X-Dhiyami-Token pairing token"}), 403

    data = request.get_json(silent=True) or {}
    action = str(data.get("action", "")).strip()

    try:
        if action == "move":
            nx = max(0.0, min(1.0, float(data.get("nx", 0.5))))
            ny = max(0.0, min(1.0, float(data.get("ny", 0.5))))
            pyautogui.moveTo(int(nx * SCREEN_W), int(ny * SCREEN_H), duration=0)
        elif action == "air_click":
            pyautogui.click()
        elif action == "drag_start":
            pyautogui.mouseDown()
        elif action == "drag_end":
            pyautogui.mouseUp()
        elif action in ("double_click", "air_double_click"):
            pyautogui.doubleClick()
        elif action in ("right_click", "air_right_click"):
            pyautogui.rightClick()
        elif action == "zoom_in":
            pyautogui.hotkey(MOD_KEY, "=")
        elif action == "zoom_out":
            pyautogui.hotkey(MOD_KEY, "-")
        elif action == "zoom_reset":
            pyautogui.hotkey(MOD_KEY, "0")
        elif action == "edit_copy":
            pyautogui.hotkey(MOD_KEY, "c")
        elif action == "edit_cut":
            pyautogui.hotkey(MOD_KEY, "x")
        elif action == "edit_paste":
            pyautogui.hotkey(MOD_KEY, "v")
        elif action == "edit_select_all":
            pyautogui.hotkey(MOD_KEY, "a")
        elif action == "edit_undo":
            pyautogui.hotkey(MOD_KEY, "z")
        elif action == "window_switch":
            pyautogui.hotkey(APP_SWITCH_MOD, "tab")
        elif action == "scroll_up":
            pyautogui.scroll(320)
        elif action == "scroll_down":
            pyautogui.scroll(-320)
        elif action == "scroll_left":
            pyautogui.hscroll(-320)
        elif action == "scroll_right":
            pyautogui.hscroll(320)
        else:
            return jsonify({"error": f"Unsupported action: {action}"}), 400
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    return jsonify({"ok": True, "action": action})


if __name__ == "__main__":
    print("=" * 60)
    print("  Dhiyami Local PC Hand-Control Bridge")
    print(f"  OS: {platform.system()} ({SCREEN_W}x{SCREEN_H})")
    print("  Listening on: http://127.0.0.1:47821 (local only)")
    print(f"  Pairing Token (paste in Backup & Health > PC Bridge): {TOKEN}")
    print("  Emergency stop: Slam mouse to top-left corner or Ctrl+C")
    print("=" * 60)
    app.run(host="127.0.0.1", port=47821, debug=False)

