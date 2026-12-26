"""Internet voice ID routing and user voice-demo cloning helpers for Dhiyami."""

from __future__ import annotations

import io
import json
import math
import os
import re
import shutil
import statistics
import struct
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import wave
from pathlib import Path
from typing import Any

CONFIG_DIR = Path(os.environ.get("DHIYAMI_CONFIG_DIR") or (Path.home() / ".dhiyami")).expanduser()
CLONES_PATH = CONFIG_DIR / "voice_clones.json"
DEMOS_DIR = CONFIG_DIR / "voice_demos"

_CLONE_LOCK = threading.RLock()
_EDGE_CATALOG_LOCK = threading.Lock()
_EDGE_CATALOG_CACHE: dict[str, Any] = {"ts": 0.0, "voices": []}
_OPENAI_VOICES = frozenset({"alloy", "ash", "ballad", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer", "verse"})
_UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)

# Verified ultra-natural human neural voices (zero metallic DSP).
FEATURED_INTERNET_VOICES: list[dict[str, Any]] = [
    {
        "voiceId": "en-US-AvaMultilingualNeural",
        "provider": "edge",
        "label": "Ava Multilingual · Warm Lady (Companion)",
        "gender": "Female",
        "locale": "en-US",
        "style": "Expressive, Caring, Conversational (HD)",
        "requiresKey": False,
    },
    {
        "voiceId": "en-US-EmmaMultilingualNeural",
        "provider": "edge",
        "label": "Emma Multilingual · Bright Lady / Girl",
        "gender": "Female",
        "locale": "en-US",
        "style": "Cheerful, Clear, Conversational (HD)",
        "requiresKey": False,
    },
    {
        "voiceId": "en-IN-NeerjaExpressiveNeural",
        "provider": "edge",
        "label": "Neerja Expressive · Indian Lady",
        "gender": "Female",
        "locale": "en-IN",
        "style": "Friendly, Natural Indian English",
        "requiresKey": False,
    },
    {
        "voiceId": "hi-IN-SwaraNeural",
        "provider": "edge",
        "label": "Swara · Hindi Lady",
        "gender": "Female",
        "locale": "hi-IN",
        "style": "Natural Hindi Female",
        "requiresKey": False,
    },
    {
        "voiceId": "en-US-JennyNeural",
        "provider": "edge",
        "label": "Jenny · Friendly Girl",
        "gender": "Female",
        "locale": "en-US",
        "style": "Warm, Youthful, Comforting",
        "requiresKey": False,
    },
    {
        "voiceId": "en-GB-HollieNeural",
        "provider": "edge",
        "label": "Hollie · British Lady",
        "gender": "Female",
        "locale": "en-GB",
        "style": "Warm British Female",
        "requiresKey": False,
    },
    {
        "voiceId": "en-US-AndrewMultilingualNeural",
        "provider": "edge",
        "label": "Andrew Multilingual · Warm Man",
        "gender": "Male",
        "locale": "en-US",
        "style": "Warm, Confident, Authentic (HD)",
        "requiresKey": False,
    },
    {
        "voiceId": "en-US-BrianMultilingualNeural",
        "provider": "edge",
        "label": "Brian Multilingual · Casual Man",
        "gender": "Male",
        "locale": "en-US",
        "style": "Approachable, Sincere (HD)",
        "requiresKey": False,
    },
    {
        "voiceId": "en-IN-PrabhatNeural",
        "provider": "edge",
        "label": "Prabhat · Indian Man",
        "gender": "Male",
        "locale": "en-IN",
        "style": "Friendly Indian English Male",
        "requiresKey": False,
    },
    {
        "voiceId": "hi-IN-MadhurNeural",
        "provider": "edge",
        "label": "Madhur · Hindi Man",
        "gender": "Male",
        "locale": "hi-IN",
        "style": "Natural Hindi Male",
        "requiresKey": False,
    },
    {
        "voiceId": "en-GB-OliverNeural",
        "provider": "edge",
        "label": "Oliver · British Man",
        "gender": "Male",
        "locale": "en-GB",
        "style": "Natural British Male",
        "requiresKey": False,
    },
    # Popular ElevenLabs internet voice IDs (active when ELEVENLABS_API_KEY is set)
    {
        "voiceId": "21m00Tcm4TlvDq8ikWAM",
        "provider": "elevenlabs",
        "label": "ElevenLabs · Rachel (Warm Calm Lady)",
        "gender": "Female",
        "locale": "en-US",
        "style": "ElevenLabs Premade ID",
        "requiresKey": True,
    },
    {
        "voiceId": "EXAVITQu4vr4xnSDxMaL",
        "provider": "elevenlabs",
        "label": "ElevenLabs · Sarah / Bella (Soft Girl)",
        "gender": "Female",
        "locale": "en-US",
        "style": "ElevenLabs Premade ID",
        "requiresKey": True,
    },
    {
        "voiceId": "JBFqnCBsd6RMkjVDRZzb",
        "provider": "elevenlabs",
        "label": "ElevenLabs · George (Warm Man)",
        "gender": "Male",
        "locale": "en-GB",
        "style": "ElevenLabs Premade ID",
        "requiresKey": True,
    },
    # OpenAI TTS HD voices (active when OPENAI_API_KEY is set)
    {
        "voiceId": "nova",
        "provider": "openai",
        "label": "OpenAI HD · Nova (Warm Lady)",
        "gender": "Female",
        "locale": "multi",
        "style": "OpenAI tts-1-hd",
        "requiresKey": True,
    },
    {
        "voiceId": "shimmer",
        "provider": "openai",
        "label": "OpenAI HD · Shimmer (Bright Girl)",
        "gender": "Female",
        "locale": "multi",
        "style": "OpenAI tts-1-hd",
        "requiresKey": True,
    },
    {
        "voiceId": "onyx",
        "provider": "openai",
        "label": "OpenAI HD · Onyx (Deep Man)",
        "gender": "Male",
        "locale": "multi",
        "style": "OpenAI tts-1-hd",
        "requiresKey": True,
    },
]


def infer_provider(voice_id: str, provider: str = "auto") -> str:
    """Infer cloud TTS provider from a user-supplied internet voice ID."""
    prov = (provider or "auto").strip().lower()
    if prov in ("edge", "elevenlabs", "cartesia", "openai"):
        return prov
    vid = (voice_id or "").strip()
    low = vid.lower()
    if vid.endswith("Neural") or "-" in vid and low.endswith("neural"):
        return "edge"
    if low in _OPENAI_VOICES:
        return "openai"
    if _UUID_RE.match(vid):
        return "cartesia"
    return "elevenlabs"


_EDGE_CATALOG_REFRESHING = False


def _refresh_edge_catalog_bg(edge_runner: str) -> None:
    global _EDGE_CATALOG_REFRESHING
    try:
        if not os.path.basename(edge_runner).startswith("python"):
            return
        code = (
            "import asyncio, json, edge_tts\n"
            "async def main():\n"
            "    vs = await edge_tts.list_voices()\n"
            "    print(json.dumps([{'voiceId': v['ShortName'], 'gender': v.get('Gender',''), "
            "'locale': v.get('Locale',''), 'style': ', '.join((v.get('VoiceTag') or {}).get('VoicePersonalities') or [])} for v in vs]))\n"
            "asyncio.run(main())\n"
        )
        raw = subprocess.check_output([edge_runner, "-c", code], timeout=25, stderr=subprocess.DEVNULL)
        parsed = json.loads(raw.decode("utf-8"))
        voices = [
            {
                "voiceId": v["voiceId"],
                "provider": "edge",
                "label": f"{v['voiceId'].replace('Neural', '')} · {v.get('locale', '')} ({v.get('gender', '')})",
                "gender": v.get("gender") or "",
                "locale": v.get("locale") or "",
                "style": v.get("style") or "Neural Internet Voice",
                "requiresKey": False,
            }
            for v in parsed
            if isinstance(v, dict) and v.get("voiceId")
        ]
        if voices:
            with _EDGE_CATALOG_LOCK:
                _EDGE_CATALOG_CACHE["ts"] = time.time()
                _EDGE_CATALOG_CACHE["voices"] = voices
    except Exception:
        pass
    finally:
        with _EDGE_CATALOG_LOCK:
            _EDGE_CATALOG_REFRESHING = False


def fetch_edge_internet_voices(edge_runner: str | None) -> list[dict[str, Any]]:
    """Return cached live Edge Neural internet voices immediately; refresh asynchronously in background."""
    global _EDGE_CATALOG_REFRESHING
    if not edge_runner:
        return []
    now = time.time()
    with _EDGE_CATALOG_LOCK:
        cached = list(_EDGE_CATALOG_CACHE["voices"])
        stale = (not cached) or (now - float(_EDGE_CATALOG_CACHE["ts"]) >= 3600)
        if stale and not _EDGE_CATALOG_REFRESHING:
            _EDGE_CATALOG_REFRESHING = True
            threading.Thread(
                target=_refresh_edge_catalog_bg,
                args=(edge_runner,),
                name="edge-voice-catalog",
                daemon=True,
            ).start()
    return cached


def fetch_elevenlabs_voices(api_key: str, base_url: str = "") -> list[dict[str, Any]]:
    """List user & library voices from ElevenLabs when ELEVENLABS_API_KEY is available."""
    key = (api_key or "").strip()
    if not key:
        return []
    el_base = (base_url or os.environ.get("ELEVENLABS_BASE_URL") or "https://api.elevenlabs.io/v1").rstrip("/")
    req = urllib.request.Request(
        f"{el_base}/voices",
        headers={"xi-api-key": key, "User-Agent": "Dhiyami/2.0"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        out = []
        for v in data.get("voices") or []:
            vid = str(v.get("voice_id") or "").strip()
            if not vid:
                continue
            labels = v.get("labels") or {}
            gender = str(labels.get("gender") or "").title()
            out.append({
                "voiceId": vid,
                "provider": "elevenlabs",
                "label": f"ElevenLabs · {v.get('name', vid)}",
                "gender": gender or "Neutral",
                "locale": str(labels.get("accent") or "multi"),
                "style": str(labels.get("description") or v.get("category") or "ElevenLabs Voice"),
                "requiresKey": True,
            })
        return out
    except Exception:
        return []


def get_catalog(
    keys: dict[str, str],
    edge_runner: str | None,
    *,
    query: str = "",
    gender: str = "",
    provider: str = "all",
) -> list[dict[str, Any]]:
    """Return searchable internet voices (Edge Neural + ElevenLabs + OpenAI + featured)."""
    seen: set[tuple[str, str]] = set()
    combined: list[dict[str, Any]] = []

    def _add(item: dict[str, Any]) -> None:
        k = (str(item.get("provider") or ""), str(item.get("voiceId") or ""))
        if k in seen or not k[1]:
            return
        seen.add(k)
        combined.append(item)

    for v in FEATURED_INTERNET_VOICES:
        _add(v)
    if provider in ("all", "elevenlabs") and keys.get("ELEVENLABS_API_KEY"):
        for v in fetch_elevenlabs_voices(keys["ELEVENLABS_API_KEY"]):
            _add(v)
    if provider in ("all", "edge"):
        for v in fetch_edge_internet_voices(edge_runner):
            _add(v)

    q = query.strip().lower()
    g = gender.strip().lower()
    p = provider.strip().lower()
    out = []
    for item in combined:
        if p and p != "all" and item.get("provider", "").lower() != p:
            continue
        if g and g != "all" and item.get("gender", "").lower() != g:
            continue
        if q:
            hay = " ".join(str(item.get(f) or "") for f in ("voiceId", "label", "locale", "style", "provider")).lower()
            if q not in hay:
                continue
        out.append(item)
    return out[:180]


import base64


_EDGE_POOL_SIZE = 3
_EDGE_POOL_INIT_LOCK = threading.Lock()
_EDGE_POOL_SLOTS: list[dict[str, Any]] = [
    {"lock": threading.Lock(), "proc": None} for _ in range(_EDGE_POOL_SIZE)
]
_EDGE_POOL_IDX = 0
_EDGE_WORKER_CODE = (
    "import aiohttp, asyncio, base64, edge_tts, json, socket, sys\n"
    "orig_tc = aiohttp.TCPConnector\n"
    "class _IPv4Connector(orig_tc):\n"
    "    def __init__(self, *a, **kw):\n"
    "        kw.setdefault('family', socket.AF_INET)\n"
    "        super().__init__(*a, **kw)\n"
    "aiohttp.TCPConnector = _IPv4Connector\n"
    "async def _synth(req):\n"
    "    buf = bytearray()\n"
    "    c = edge_tts.Communicate(req['text'], req['voice'], rate=req.get('rate','+0%'), pitch=req.get('pitch','+0Hz'))\n"
    "    async for ch in c.stream():\n"
    "        if ch['type'] == 'audio':\n"
    "            buf.extend(ch['data'])\n"
    "    return bytes(buf)\n"
    "async def _main():\n"
    "    print(json.dumps({'ready': True}), flush=True)\n"
    "    while True:\n"
    "        raw = sys.stdin.readline()\n"
    "        if not raw:\n"
    "            break\n"
    "        raw = raw.strip()\n"
    "        if not raw:\n"
    "            continue\n"
    "        try:\n"
    "            req = json.loads(raw)\n"
    "            audio = await asyncio.wait_for(_synth(req), timeout=16.0)\n"
    "            if not audio:\n"
    "                print(json.dumps({'ok': False, 'error': 'empty'}), flush=True)\n"
    "            else:\n"
    "                print(json.dumps({'ok': True, 'b64': base64.b64encode(audio).decode('ascii')}), flush=True)\n"
    "        except Exception as exc:\n"
    "            print(json.dumps({'ok': False, 'error': str(exc)}), flush=True)\n"
    "asyncio.run(_main())\n"
)


def _start_slot_worker(slot: dict[str, Any], edge_runner: str) -> subprocess.Popen[str] | None:
    proc = slot.get("proc")
    if proc is not None and proc.poll() is None:
        return proc
    try:
        proc = subprocess.Popen(
            [edge_runner, "-u", "-c", _EDGE_WORKER_CODE],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            bufsize=1,
        )
        assert proc.stdout is not None
        ready_line = proc.stdout.readline().strip()
        if ready_line and json.loads(ready_line).get("ready"):
            slot["proc"] = proc
            return proc
        proc.kill()
    except Exception:
        slot["proc"] = None
    return None


def warm_edge_worker(edge_runner: str | None) -> bool:
    """Ensure persistent IPv4 Edge-TTS pool workers are warm and ready."""
    if not edge_runner or not os.path.basename(edge_runner).startswith("python"):
        return False
    ok_any = False
    for slot in _EDGE_POOL_SLOTS:
        with slot["lock"]:
            if _start_slot_worker(slot, edge_runner) is not None:
                ok_any = True
    return ok_any


def _synthesize_edge_id(
    text: str,
    voice_id: str,
    edge_runner: str,
    *,
    rate: str = "+0%",
    pitch: str = "+0Hz",
) -> bytes:
    """Synthesize Edge Neural MP3 via parallel persistent IPv4 worker pool (with 1 retry)."""
    global _EDGE_POOL_IDX
    if not edge_runner:
        raise RuntimeError("edge-tts runner not found")
    if os.path.basename(edge_runner).startswith("python"):
        payload = json.dumps({"text": text, "voice": voice_id, "rate": rate, "pitch": pitch}) + "\n"
        with _EDGE_POOL_INIT_LOCK:
            idx = _EDGE_POOL_IDX % _EDGE_POOL_SIZE
            _EDGE_POOL_IDX += 1
        last_err = "Edge worker failed"
        for attempt in range(2):
            slot = _EDGE_POOL_SLOTS[(idx + attempt) % _EDGE_POOL_SIZE]
            with slot["lock"]:
                proc = _start_slot_worker(slot, edge_runner)
                if proc is None or not proc.stdin or not proc.stdout:
                    continue
                try:
                    proc.stdin.write(payload)
                    proc.stdin.flush()
                    resp_line = proc.stdout.readline().strip()
                    if not resp_line:
                        proc.kill()
                        slot["proc"] = None
                        continue
                    res = json.loads(resp_line)
                    if res.get("ok") and res.get("b64"):
                        return base64.b64decode(res["b64"])
                    last_err = str(res.get("error") or "empty audio")
                except Exception as exc:
                    last_err = str(exc)
                    try:
                        proc.kill()
                    except Exception:
                        pass
                    slot["proc"] = None
        raise RuntimeError(last_err)

    tmp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
            tmp_path = tf.name
        cmd = [edge_runner, "--voice", voice_id, f"--rate={rate}", f"--pitch={pitch}", "--text", text, "--write-media", tmp_path]
        subprocess.run(cmd, check=True, timeout=16, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        data = Path(tmp_path).read_bytes()
        if not data:
            raise RuntimeError("Empty audio returned from Edge TTS")
        return data
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def _post_audio(url: str, payload: dict[str, Any], headers: dict[str, str], provider_name: str) -> bytes:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "Dhiyami/2.0", **headers},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.read()
    except urllib.error.HTTPError as exc:
        try:
            body = exc.read().decode("utf-8", errors="replace")[:220]
        finally:
            exc.close()
        raise RuntimeError(f"{provider_name} error HTTP {exc.code}: {body}") from None


def synthesize_with_provider(
    text: str,
    voice_id: str,
    provider: str,
    keys: dict[str, str],
    edge_runner: str | None,
    *,
    rate: str = "+0%",
    pitch: str = "+0Hz",
) -> tuple[bytes, str]:
    """Synthesize natural speech using a specific internet voice ID."""
    prov = infer_provider(voice_id, provider)
    if prov == "elevenlabs":
        api_key = (keys.get("ELEVENLABS_API_KEY") or "").strip()
        if not api_key:
            raise RuntimeError("ELEVENLABS_API_KEY is required for ElevenLabs Voice IDs.")
        el_base = (keys.get("ELEVENLABS_BASE_URL") or os.environ.get("ELEVENLABS_BASE_URL") or "https://api.elevenlabs.io/v1").rstrip("/")
        el_model = (keys.get("ELEVENLABS_TTS_MODEL") or os.environ.get("ELEVENLABS_TTS_MODEL") or "eleven_multilingual_v2").strip()
        mp3 = _post_audio(
            f"{el_base}/text-to-speech/{urllib.parse.quote(voice_id)}?output_format=mp3_44100_128",
            {"text": text, "model_id": el_model},
            {"xi-api-key": api_key},
            "ElevenLabs",
        )
        return mp3, "audio/mpeg"
    if prov == "cartesia":
        api_key = (keys.get("CARTESIA_API_KEY") or "").strip()
        if not api_key:
            raise RuntimeError("CARTESIA_API_KEY is required for Cartesia Voice IDs.")
        ct_base = (keys.get("CARTESIA_BASE_URL") or os.environ.get("CARTESIA_BASE_URL") or "https://api.cartesia.ai").rstrip("/")
        mp3 = _post_audio(
            f"{ct_base}/tts/bytes",
            {
                "model_id": keys.get("CARTESIA_MODEL") or os.environ.get("CARTESIA_MODEL") or "sonic-3",
                "transcript": text,
                "voice": {"mode": "id", "id": voice_id},
                "output_format": {"container": "mp3", "sample_rate": 24000, "encoding": "mp3"},
                "language": "hi" if re.search(r"[\u0900-\u097f]", text) else "en",
            },
            {"X-API-Key": api_key, "Cartesia-Version": "2025-04-16"},
            "Cartesia",
        )
        return mp3, "audio/mpeg"
    if prov == "openai":
        api_key = (keys.get("OPENAI_API_KEY") or "").strip()
        if not api_key:
            raise RuntimeError("OPENAI_API_KEY is required for OpenAI TTS voices.")
        oai_base = (keys.get("OPENAI_BASE_URL") or os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        oai_tts_model = (keys.get("OPENAI_TTS_MODEL") or os.environ.get("OPENAI_TTS_MODEL") or "tts-1-hd").strip()
        mp3 = _post_audio(
            f"{oai_base}/audio/speech",
            {"model": oai_tts_model, "input": text, "voice": voice_id, "response_format": "mp3"},
            {"Authorization": f"Bearer {api_key}"},
            "OpenAI TTS",
        )
        return mp3, "audio/mpeg"
    mp3 = _synthesize_edge_id(text, voice_id, edge_runner or "", rate=rate, pitch=pitch)
    return mp3, "audio/mpeg"


def list_clones() -> list[dict[str, Any]]:
    with _CLONE_LOCK:
        try:
            if CLONES_PATH.exists():
                raw = json.loads(CLONES_PATH.read_text(encoding="utf-8"))
                if isinstance(raw, list):
                    return raw
        except Exception:
            pass
        return []


def _save_clones(clones: list[dict[str, Any]]) -> None:
    with _CLONE_LOCK:
        CLONES_PATH.parent.mkdir(parents=True, exist_ok=True)
        CLONES_PATH.write_text(json.dumps(clones, indent=2, ensure_ascii=False), encoding="utf-8")


def get_clone(clone_id: str) -> dict[str, Any] | None:
    cid = (clone_id or "").removeprefix("clone:").strip()
    for c in list_clones():
        if c.get("id") == cid:
            return c
    return None


def delete_clone(clone_id: str) -> bool:
    cid = (clone_id or "").removeprefix("clone:").strip()
    with _CLONE_LOCK:
        clones = list_clones()
        kept = [c for c in clones if c.get("id") != cid]
        if len(kept) == len(clones):
            return False
        _save_clones(kept)
    demo_file = DEMOS_DIR / f"{cid}.wav"
    if demo_file.exists():
        try:
            demo_file.unlink()
        except OSError:
            pass
    return True


def _normalize_to_mono_wav(raw_bytes: bytes, ext_hint: str = ".webm") -> bytes:
    """Convert any uploaded/recorded audio demo into 16kHz 16-bit mono WAV."""
    if raw_bytes.startswith(b"RIFF") and b"WAVE" in raw_bytes[:16] and not shutil.which("ffmpeg"):
        return raw_bytes
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg is needed to decode non-WAV audio samples")
    in_path: str | None = None
    out_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=ext_hint or ".bin", delete=False) as tf_in:
            tf_in.write(raw_bytes)
            in_path = tf_in.name
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf_out:
            out_path = tf_out.name
        subprocess.run(
            ["ffmpeg", "-y", "-i", in_path, "-t", "30", "-ac", "1", "-ar", "16000", "-sample_fmt", "s16", out_path],
            check=True,
            timeout=15,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return Path(out_path).read_bytes()
    finally:
        for p in (in_path, out_path):
            if p:
                try:
                    os.unlink(p)
                except OSError:
                    pass


def analyze_wav_acoustics(wav_bytes: bytes) -> dict[str, Any]:
    """Measure vocal pitch F0 (Hz), brightness (ZCR), and duration from 16kHz mono PCM WAV."""
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        nframes = wf.getnframes()
        pcm = wf.readframes(min(nframes, sr * 25))
    duration_sec = round(nframes / max(1, sr), 2)
    if sampwidth != 2 or nframes < sr // 10:
        return {"f0Hz": 185.0, "durationSec": duration_sec, "gender": "Female", "zcr": 0.08}
    total_samples = len(pcm) // 2
    samples = struct.unpack(f"<{total_samples}h", pcm)
    if nch > 1:
        samples = samples[::nch]

    frame_len = max(320, int(sr * 0.03))  # 30ms
    hop = max(160, int(sr * 0.015))
    min_lag = max(20, int(sr / 340))  # up to 340 Hz
    max_lag = min(frame_len - 2, int(sr / 75))  # down to 75 Hz
    f0_estimates: list[float] = []
    zcr_vals: list[float] = []

    for start in range(0, len(samples) - frame_len, hop):
        seg = samples[start : start + frame_len]
        rms = math.sqrt(sum(s * s for s in seg) / frame_len)
        if rms < 450.0:
            continue
        zc = sum(1 for i in range(1, frame_len) if (seg[i - 1] >= 0) != (seg[i] >= 0)) / frame_len
        zcr_vals.append(zc)
        e0 = sum(s * s for s in seg[: frame_len - max_lag])
        if e0 <= 1.0:
            continue
        best_lag = 0
        best_corr = 0.0
        for lag in range(min_lag, max_lag + 1):
            corr = sum(seg[i] * seg[i + lag] for i in range(frame_len - max_lag)) / e0
            if corr > best_corr:
                best_corr = corr
                best_lag = lag
        if best_lag > 0 and best_corr > 0.35:
            f0_estimates.append(sr / best_lag)

    f0_hz = round(statistics.median(f0_estimates), 1) if f0_estimates else 185.0
    avg_zcr = round(sum(zcr_vals) / max(1, len(zcr_vals)), 3)
    detected_gender = "Female" if f0_hz >= 162.0 else "Male"
    return {"f0Hz": f0_hz, "durationSec": duration_sec, "gender": detected_gender, "zcr": avg_zcr}


def _elevenlabs_instant_clone(api_key: str, name: str, wav_bytes: bytes, filename: str = "demo.wav") -> str:
    boundary = f"----dhiyamiClone{uuid.uuid4().hex[:12]}"
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n{name}\r\n'.encode("utf-8"),
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="files"; filename="{filename}"\r\n'
            f"Content-Type: audio/wav\r\n\r\n"
        ).encode("utf-8") + wav_bytes + b"\r\n",
        f"--{boundary}--\r\n".encode("utf-8"),
    ]
    body = b"".join(parts)
    el_base = (os.environ.get("ELEVENLABS_BASE_URL") or "https://api.elevenlabs.io/v1").rstrip("/")
    req = urllib.request.Request(
        f"{el_base}/voices/add",
        data=body,
        headers={
            "xi-api-key": api_key.strip(),
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "User-Agent": "Dhiyami/2.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=35) as resp:
        res = json.loads(resp.read().decode("utf-8"))
    vid = str(res.get("voice_id") or "").strip()
    if not vid:
        raise RuntimeError("ElevenLabs did not return a cloned voice_id")
    return vid


def _cartesia_instant_clone(api_key: str, name: str, wav_bytes: bytes) -> str:
    boundary = f"----dhiyamiCartesia{uuid.uuid4().hex[:12]}"
    body = b"".join([
        f'--{boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n{name}\r\n'.encode("utf-8"),
        b'--' + boundary.encode("utf-8") + b'\r\nContent-Disposition: form-data; name="language"\r\n\r\nen\r\n',
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="clip"; filename="demo.wav"\r\n'
            f"Content-Type: audio/wav\r\n\r\n"
        ).encode("utf-8") + wav_bytes + b"\r\n",
        f"--{boundary}--\r\n".encode("utf-8"),
    ])
    ct_base = (os.environ.get("CARTESIA_BASE_URL") or "https://api.cartesia.ai").rstrip("/")
    req = urllib.request.Request(
        f"{ct_base}/voices/clone",
        data=body,
        headers={
            "X-API-Key": api_key.strip(),
            "Cartesia-Version": "2025-04-16",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "User-Agent": "Dhiyami/2.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=35) as resp:
        res = json.loads(resp.read().decode("utf-8"))
    vid = str(res.get("id") or "").strip()
    if not vid:
        raise RuntimeError("Cartesia did not return a cloned voice id")
    return vid


def clone_voice_from_demo(
    raw_bytes: bytes,
    filename: str,
    name: str,
    *,
    gender: str = "auto",
    accent: str = "us",
    keys: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Copy or clone a user's voice demo via ElevenLabs/Cartesia or local acoustic twin."""
    if not raw_bytes or len(raw_bytes) < 512:
        raise ValueError("Voice demo audio is too short or empty.")
    ext = Path(filename or "demo.webm").suffix.lower() or ".webm"
    wav_bytes = _normalize_to_mono_wav(raw_bytes, ext_hint=ext)
    acoustics = analyze_wav_acoustics(wav_bytes)

    clean_name = (name or "My Cloned Voice").strip()[:48] or "My Cloned Voice"
    clone_id = f"vc_{uuid.uuid4().hex[:8]}"
    DEMOS_DIR.mkdir(parents=True, exist_ok=True)
    demo_path = DEMOS_DIR / f"{clone_id}.wav"
    demo_path.write_bytes(wav_bytes)
    try:
        os.chmod(demo_path, 0o600)
    except OSError:
        pass

    g_req = (gender or "auto").strip().lower()
    final_gender = acoustics["gender"] if g_req not in ("female", "male", "lady", "girl", "man") else (
        "Female" if g_req in ("female", "lady", "girl") else "Male"
    )
    f0 = float(acoustics["f0Hz"])
    acc = (accent or "us").strip().lower()

    if final_gender == "Female":
        if acc in ("in", "indian", "hindi"):
            base_voice, base_f0 = "en-IN-NeerjaExpressiveNeural", 215.0
        elif acc in ("uk", "british"):
            base_voice, base_f0 = "en-GB-HollieNeural", 210.0
        elif f0 >= 225.0 or g_req == "girl":
            base_voice, base_f0 = "en-US-EmmaMultilingualNeural", 222.0
        else:
            base_voice, base_f0 = "en-US-AvaMultilingualNeural", 198.0
    else:
        if acc in ("in", "indian", "hindi"):
            base_voice, base_f0 = "en-IN-PrabhatNeural", 122.0
        elif acc in ("uk", "british"):
            base_voice, base_f0 = "en-GB-OliverNeural", 120.0
        else:
            base_voice, base_f0 = "en-US-AndrewMultilingualNeural", 118.0

    pitch_ratio = round(max(0.84, min(1.20, f0 / base_f0)), 3)
    keys = keys or {}
    backend = "acoustic-neural-twin"
    remote_voice_id = ""
    if keys.get("ELEVENLABS_API_KEY"):
        try:
            remote_voice_id = _elevenlabs_instant_clone(keys["ELEVENLABS_API_KEY"], clean_name, wav_bytes, f"{clone_id}.wav")
            backend = "elevenlabs-clone"
        except Exception:
            pass
    elif keys.get("CARTESIA_API_KEY"):
        try:
            remote_voice_id = _cartesia_instant_clone(keys["CARTESIA_API_KEY"], clean_name, wav_bytes)
            backend = "cartesia-clone"
        except Exception:
            pass

    rec = {
        "id": clone_id,
        "name": clean_name,
        "backend": backend,
        "remoteVoiceId": remote_voice_id,
        "baseVoiceId": base_voice,
        "gender": final_gender,
        "f0Hz": f0,
        "pitchRatio": pitch_ratio,
        "zcr": acoustics["zcr"],
        "durationSec": acoustics["durationSec"],
        "createdAt": int(time.time()),
    }
    clones = [c for c in list_clones() if c.get("id") != clone_id]
    clones.insert(0, rec)
    _save_clones(clones[:24])
    return rec


def _pitch_shift_mp3_clean(mp3_bytes: bytes, pitch_ratio: float) -> bytes:
    """Apply clean formant-preserving pitch matching via ffmpeg rubberband (no metallic FX)."""
    if abs(pitch_ratio - 1.0) < 0.025 or not shutil.which("ffmpeg"):
        return mp3_bytes
    in_path: str | None = None
    out_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf_in:
            tf_in.write(mp3_bytes)
            in_path = tf_in.name
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf_out:
            out_path = tf_out.name
        # First check rubberband filter availability quickly by running ffmpeg; fallback cleanly if missing.
        filt = f"rubberband=pitch={pitch_ratio:.3f}:formant=preserved"
        subprocess.run(
            ["ffmpeg", "-y", "-i", in_path, "-af", filt, "-b:a", "128k", out_path],
            check=True,
            timeout=15,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        shifted = Path(out_path).read_bytes()
        return shifted if shifted else mp3_bytes
    except Exception:
        return mp3_bytes
    finally:
        for p in (in_path, out_path):
            if p:
                try:
                    os.unlink(p)
                except OSError:
                    pass


def synthesize_cloned_voice(
    text: str,
    clone_rec: dict[str, Any],
    keys: dict[str, str],
    edge_runner: str | None,
) -> tuple[bytes, str]:
    """Synthesize speech using a cloned cloud voice ID or local acoustic twin."""
    backend = str(clone_rec.get("backend") or "acoustic-neural-twin")
    remote_id = str(clone_rec.get("remoteVoiceId") or "").strip()
    if backend == "elevenlabs-clone" and remote_id and keys.get("ELEVENLABS_API_KEY"):
        return synthesize_with_provider(text, remote_id, "elevenlabs", keys, edge_runner)
    if backend == "cartesia-clone" and remote_id and keys.get("CARTESIA_API_KEY"):
        return synthesize_with_provider(text, remote_id, "cartesia", keys, edge_runner)

    is_hindi = bool(re.search(r"[\u0900-\u097f]", text))
    is_male = str(clone_rec.get("gender") or "").lower() == "male"
    voice_id = (
        ("hi-IN-MadhurNeural" if is_male else "hi-IN-SwaraNeural")
        if is_hindi
        else str(clone_rec.get("baseVoiceId") or "en-US-AvaMultilingualNeural")
    )
    mp3 = _synthesize_edge_id(text, voice_id, edge_runner or "", rate="+0%", pitch="+0Hz")
    ratio = float(clone_rec.get("pitchRatio") or 1.0)
    return _pitch_shift_mp3_clean(mp3, ratio), "audio/mpeg"
