"""Cross-platform screen text OCR locator for Dhiyami desktop/Wayland & Windows.

Adapted from OpenDhiyami's OCR word matcher to support local Linux (`tesseract` + `grim`)
without sending screenshots off the device.
"""

from __future__ import annotations

import csv
import io
import os
import re
import shutil
import subprocess
import tempfile
from typing import Any

_KIND = re.compile(
    r"^(the|a|an) | (button|link|tab|menu|menu item|text|label|option|word|icon)$",
    re.I,
)
_SECRET = re.compile(
    r"\b(password|passcode|pass code|pin|cvv|cvc|parola\w*|senha)\b|पासवर्ड",
    re.I,
)


def ocr_image_bytes(png_bytes: bytes) -> list[dict[str, Any]]:
    """Return word bounding boxes [{text, x, y, w, h, conf}] using local tesseract."""
    tess = shutil.which("tesseract")
    if not tess or not png_bytes:
        return []
    with tempfile.TemporaryDirectory() as tmp:
        img_path = os.path.join(tmp, "screen.png")
        with open(img_path, "wb") as fh:
            fh.write(png_bytes)
        try:
            proc = subprocess.run(
                [tess, img_path, "stdout", "--psm", "11", "tsv"],
                capture_output=True,
                timeout=12,
                check=False,
            )
        except Exception:
            return []
        if proc.returncode != 0:
            return []
        tsv_text = proc.stdout.decode("utf-8", errors="replace")

    boxes: list[dict[str, Any]] = []
    reader = csv.DictReader(io.StringIO(tsv_text), delimiter="\t")
    for row in reader:
        word = (row.get("text") or "").strip()
        if not word or _SECRET.search(word):
            continue
        try:
            conf = float(row.get("conf") or -1)
            x = int(row.get("left") or 0)
            y = int(row.get("top") or 0)
            w = int(row.get("width") or 0)
            h = int(row.get("height") or 0)
        except ValueError:
            continue
        if conf >= 30 and w > 0 and h > 0:
            boxes.append({"text": word, "x": x, "y": y, "w": w, "h": h, "conf": conf})
    return boxes


def find_text_target(boxes: list[dict[str, Any]], query: str) -> tuple[int, int] | None:
    """Locate center (x, y) of best matching screen word/label."""
    clean_q = _KIND.sub("", (query or "").strip()).strip().lower()
    if not clean_q:
        return None
    for b in boxes:
        if b["text"].lower() == clean_q:
            return b["x"] + b["w"] // 2, b["y"] + b["h"] // 2
    for b in boxes:
        if clean_q in b["text"].lower():
            return b["x"] + b["w"] // 2, b["y"] + b["h"] // 2
    return None
