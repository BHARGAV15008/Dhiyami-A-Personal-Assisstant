"""Find words on a screenshot with on-device OCR (nothing leaves the PC).

Windows uses its built-in OCR engine (``ocr.ps1``). Linux/macOS fall back to a
local ``tesseract`` install so screen reading also works off Windows without
sending screenshots anywhere. The legacy ``ocr_image_bytes`` /
``find_text_target`` helpers remain for callers that already have PNG bytes or
plain word boxes.
"""

from __future__ import annotations

import csv
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

_SCRIPT = Path(__file__).with_name("ocr.ps1")
_MAX_SIDE = 10000  # OcrEngine.MaxImageDimension
# Words that describe the kind of thing, not what is written on it.
_KIND = re.compile(
    r"^(the|a|an) | (button|link|tab|menu|menu item|text|label|option|word|icon)$",
    re.I,
)
# The words for it in the languages Dhiyami speaks; OCR may drop the cedilla.
_SECRET = re.compile(
    r"\b(password|passcode|pass code|pin|cvv|cvc|parola\w*|[sş]ifre\w*|senha)\b|पासवर्ड",
    re.I,
)


def _scan_scale(img: Any, scale: int) -> int:
    largest = max(1, int(getattr(img, "width", 1)), int(getattr(img, "height", 1)))
    return max(1, min(int(scale), _MAX_SIDE // largest))


def _windows_ocr(img: Any, scale: int) -> list[list[list]] | None:
    """Lines of [word, x, y, width, height] using Windows' built-in OCR."""
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "screen.png")
        resized = img.resize((img.width * scale, img.height * scale))
        resized.save(path)
        try:
            r = subprocess.run(
                ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]
                + [str(_SCRIPT), path],
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=30,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except (OSError, subprocess.TimeoutExpired):
            return None
    if r.returncode:
        return None
    lines = []
    for raw in (r.stdout or "").splitlines():
        if not raw.startswith("["):
            continue
        try:
            words = json.loads(raw)
        except ValueError:
            continue
        if words and isinstance(words[0], str):  # a one-word line isn't nested
            words = [words]
        lines.append(
            [
                [t, x / scale, y / scale, bw / scale, bh / scale]
                for t, x, y, bw, bh in words
            ]
        )
    return lines


def _tesseract_ocr(img: Any, scale: int) -> list[list[list]] | None:
    """Lines of [word, x, y, width, height] using a local tesseract binary."""
    tess = shutil.which("tesseract")
    if not tess:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "screen.png")
        img.resize((img.width * scale, img.height * scale)).save(path)
        try:
            proc = subprocess.run(
                [tess, path, "stdout", "--psm", "11", "tsv"],
                capture_output=True,
                timeout=20,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            return None
        if proc.returncode != 0:
            return None
        tsv_text = proc.stdout.decode("utf-8", errors="replace")

    grouped: dict[tuple[int, int, int], list[list[Any]]] = {}
    order: list[tuple[int, int, int]] = []
    reader = csv.DictReader(io.StringIO(tsv_text), delimiter="\t")
    for row in reader:
        word = (row.get("text") or "").strip()
        if not word:
            continue
        try:
            conf = float(row.get("conf") or -1)
            left = int(row.get("left") or 0)
            top = int(row.get("top") or 0)
            width = int(row.get("width") or 0)
            height = int(row.get("height") or 0)
            key = (
                int(row.get("block_num") or 0),
                int(row.get("par_num") or 0),
                int(row.get("line_num") or 0),
            )
        except ValueError:
            continue
        if conf < 30 or width <= 0 or height <= 0:
            continue
        if key not in grouped:
            grouped[key] = []
            order.append(key)
        grouped[key].append(
            [word, left / scale, top / scale, width / scale, height / scale]
        )
    return [grouped[k] for k in order]


def ocr(img: Any, scale: int = 2) -> list[list[list]] | None:
    """Lines of [word, x, y, width, height] in *img* pixels; None if OCR can't run."""
    # small UI text reads better enlarged
    scale = _scan_scale(img, scale)
    if sys.platform == "win32":
        return _windows_ocr(img, scale)
    return _tesseract_ocr(img, scale)


def _plain(text: str) -> str:
    return re.sub(r"[^\w]+", " ", text).strip().casefold()


def find(lines: list[list[list]], target: str) -> list[tuple[int, int, str]]:
    """Every place the target's words are written: (x, y of the middle, whole line)."""
    want = target.strip().strip("\"'“”")
    while (cut := _KIND.sub("", want)) != want:
        want = cut
    want = _plain(want)
    hits = []
    for words in lines if want else []:
        for i in range(len(words)):
            for j in range(i + 1, len(words) + 1):
                if _plain(" ".join(w[0] for w in words[i:j])) != want:
                    continue
                left, right = words[i][1], words[j - 1][1] + words[j - 1][3]
                top = min(w[2] for w in words[i:j])
                bottom = max(w[2] + w[4] for w in words[i:j])
                line = " ".join(w[0] for w in words)
                hits.append(
                    (round((left + right) / 2), round((top + bottom) / 2), line)
                )
    return hits


def asks_for_secret(lines: list[list[list]]) -> bool:
    """A password, PIN or card-code label is written there."""
    return any(_SECRET.search(" ".join(w[0] for w in words)) for words in lines)


# -- legacy helpers (PNG bytes -> word boxes) ---------------------------------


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
