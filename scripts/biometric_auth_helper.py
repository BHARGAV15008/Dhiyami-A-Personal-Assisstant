"""Local Voiceprint & 3D Facial Biometric Authentication Engine for Dhiyami.

Provides speaker verification (via ffmpeg 16kHz PCM + 34-D spectral/MFCC/F0 embedding)
and 3D craniofacial verification (via MediaPipe 478-pt FaceLandmarker geometric signature
+ normalized 16x16 facial appearance template) with central execution gating for
voice commands, hand gestures, and agent chat.
"""

from __future__ import annotations

import base64
import cmath
import io
import json
import math
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps

AUTH_PATH = Path.home() / ".dhiyami" / "biometrics" / "owner_auth.json"
SR = 16000
VOICE_LINES = [
    "Dhiyami, verify my voice and unlock system control.",
    "Dhiyami, scan current windows and authorize my workspace.",
    "Dhiyami, remember my biometrics and protect all commands.",
]

_LOCK = threading.Lock()
_MEL_FILTER_CACHE: list[list[float]] | None = None
_TWIDDLE_512: list[complex] | None = None


DEFAULT_AUTH_STATE: dict[str, Any] = {
    "ownerName": "Owner",
    "authMode": "off",  # off | voice_or_face | voice_only | face_only | voice_and_face
    "gateGestures": True,
    "gateVoice": True,
    "gateChat": True,
    "voiceThreshold": 0.78,
    "faceThreshold": 0.93,
    "leaseSeconds": 30.0,
    "manualLocked": False,
    "voiceEmbedding": None,
    "voiceEnrolledAt": None,
    "faceEmbedding": None,
    "facePatch": None,
    "faceEnrolledAt": None,
    "lastVoiceVerifiedAt": 0.0,
    "lastVoiceScore": None,
    "lastFaceVerifiedAt": 0.0,
    "lastFaceScore": None,
    "auditLog": [],
}


def _load_state() -> dict[str, Any]:
    state = json.loads(json.dumps(DEFAULT_AUTH_STATE))
    if AUTH_PATH.exists():
        try:
            raw = json.loads(AUTH_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                for k, v in raw.items():
                    if k in state:
                        state[k] = v
        except Exception:
            pass
    return state


def _save_state(state: dict[str, Any]) -> None:
    AUTH_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = AUTH_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    tmp.replace(AUTH_PATH)


def _append_audit(state: dict[str, Any], channel: str, allowed: bool, detail: str, score: float | None = None) -> None:
    log = list(state.get("auditLog") or [])
    log.insert(
        0,
        {
            "ts": time.time(),
            "time": time.strftime("%H:%M:%S"),
            "channel": channel,
            "allowed": bool(allowed),
            "score": round(score, 3) if score is not None else None,
            "detail": detail,
        },
    )
    state["auditLog"] = log[:40]


def _normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        return [0.0 for _ in vec]
    return [v / norm for v in vec]


def cosine_similarity(a: list[float], b: list[float]) -> float:
    n = min(len(a), len(b))
    if n == 0:
        return 0.0
    dot = sum(a[i] * b[i] for i in range(n))
    na = math.sqrt(sum(a[i] * a[i] for i in range(n)))
    nb = math.sqrt(sum(b[i] * b[i] for i in range(n)))
    if na <= 1e-12 or nb <= 1e-12:
        return 0.0
    return max(-1.0, min(1.0, dot / (na * nb)))


# ---- Pure-Python FFT + 24-Band Mel Spectral + F0 Speaker Embedding ----

def _fft512(real_frame: list[float]) -> list[float]:
    """Cooley-Tukey radix-2 512-point FFT magnitude-squared spectrum (first 257 bins)."""
    n = 512
    buf = [complex(real_frame[i] if i < len(real_frame) else 0.0, 0.0) for i in range(n)]
    # Bit-reversal permutation
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            buf[i], buf[j] = buf[j], buf[i]

    size = 2
    while size <= n:
        half = size // 2
        angle = -2.0 * math.pi / size
        w_step = cmath.rect(1.0, angle)
        for start in range(0, n, size):
            w = 1.0 + 0.0j
            for k in range(half):
                u = buf[start + k]
                t = w * buf[start + k + half]
                buf[start + k] = u + t
                buf[start + k + half] = u - t
                w *= w_step
        size <<= 1
    return [(buf[k].real * buf[k].real + buf[k].imag * buf[k].imag) for k in range(257)]


def _mel_filters() -> list[list[float]]:
    global _MEL_FILTER_CACHE
    if _MEL_FILTER_CACHE is not None:
        return _MEL_FILTER_CACHE
    num_bands = 24
    fft_bins = 257

    def hz_to_mel(hz: float) -> float:
        return 2595.0 * math.log10(1.0 + hz / 700.0)

    def mel_to_hz(mel: float) -> float:
        return 700.0 * (10.0 ** (mel / 2595.0) - 1.0)

    lo_mel = hz_to_mel(80.0)
    hi_mel = hz_to_mel(SR / 2.0)
    mels = [lo_mel + (hi_mel - lo_mel) * i / (num_bands + 1) for i in range(num_bands + 2)]
    bins = [min(fft_bins - 1, max(0, int(round(512 * mel_to_hz(m) / SR)))) for m in mels]
    bank: list[list[float]] = []
    for b in range(1, num_bands + 1):
        row = [0.0] * fft_bins
        f_m_minus, f_m, f_m_plus = bins[b - 1], bins[b], bins[b + 1]
        for k in range(f_m_minus, max(f_m, f_m_minus + 1)):
            row[k] = (k - f_m_minus) / max(1, f_m - f_m_minus)
        for k in range(f_m, max(f_m_plus, f_m + 1)):
            row[k] = (f_m_plus - k) / max(1, f_m_plus - f_m)
        bank.append(row)
    _MEL_FILTER_CACHE = bank
    return bank


def decode_audio_bytes_to_pcm16(audio_bytes: bytes) -> bytes:
    """Decode arbitrary browser audio container (webm/ogg/wav/mp3) to 16kHz 16-bit mono PCM."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg not found on PATH for voice decoding")
    proc = subprocess.run(
        [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-f", "s16le", "-acodec", "pcm_s16le", "-ac", "1", "-ar", str(SR), "pipe:1"],
        input=audio_bytes,
        capture_output=True,
        timeout=15,
        check=False,
    )
    if proc.returncode != 0 or not proc.stdout:
        raise RuntimeError(f"Audio decode failed: {proc.stderr.decode('utf-8', 'replace')[:120]}")
    return proc.stdout


def extract_voice_embedding(pcm_s16le: bytes, sample_rate: int = SR) -> tuple[list[float] | None, dict[str, Any]]:
    """Compute a 34-D unit speaker embedding from 16-bit mono PCM audio."""
    import struct

    n_total = len(pcm_s16le) // 2
    if n_total < 400:
        return None, {"too_short": True, "voiced_sec": 0.0}
    raw_samples = struct.unpack(f"<{n_total}h", pcm_s16le[: n_total * 2])

    # Resample linearly to 16kHz if source rate differs
    if sample_rate != SR and sample_rate > 0:
        ratio = sample_rate / SR
        out_len = int(n_total / ratio)
        samples = []
        for idx in range(out_len):
            pos = idx * ratio
            i0 = min(n_total - 1, int(pos))
            i1 = min(n_total - 1, i0 + 1)
            frac = pos - i0
            samples.append((raw_samples[i0] * (1.0 - frac) + raw_samples[i1] * frac) / 32768.0)
    else:
        samples = [s / 32768.0 for s in raw_samples]

    frame_len = 400  # 25 ms at 16 kHz
    hop = 160        # 10 ms hop
    if len(samples) < frame_len:
        return None, {"too_short": True, "voiced_sec": 0.0}

    # Measure RMS per frame for Voice Activity Detection
    frame_rms: list[float] = []
    starts = list(range(0, len(samples) - frame_len + 1, hop))
    for st in starts:
        seg = samples[st : st + frame_len]
        rms = math.sqrt(sum(v * v for v in seg) / frame_len)
        frame_rms.append(rms)

    max_rms = max(frame_rms) if frame_rms else 0.0
    if max_rms <= 0.004:
        return None, {"too_short": True, "voiced_sec": 0.0}

    thresh = max(0.008, 0.16 * max_rms)
    voiced_indices = [i for i, r in enumerate(frame_rms) if r >= thresh]
    voiced_sec = len(voiced_indices) * (hop / SR)
    if voiced_sec < 0.45 or len(voiced_indices) < 25:
        return None, {"too_short": True, "voiced_sec": round(voiced_sec, 2)}

    # Cap analyzed frames to keep latency under ~18ms
    if len(voiced_indices) > 220:
        step = len(voiced_indices) / 220.0
        voiced_indices = [voiced_indices[int(k * step)] for k in range(220)]

    hamming = [0.54 - 0.46 * math.cos(2.0 * math.pi * k / (frame_len - 1)) for k in range(frame_len)]
    mel_bank = _mel_filters()
    num_bands = len(mel_bank)

    mel_vectors: list[list[float]] = []
    f0_estimates: list[float] = []
    centroids: list[float] = []

    for idx in voiced_indices:
        st = starts[idx]
        seg = samples[st : st + frame_len]
        # Pre-emphasis + Hamming window
        win_frame = [0.0] * frame_len
        prev = seg[0]
        win_frame[0] = seg[0] * hamming[0]
        for k in range(1, frame_len):
            cur = seg[k]
            win_frame[k] = (cur - 0.97 * prev) * hamming[k]
            prev = cur

        power = _fft512(win_frame)
        # Spectral centroid normalized to [0..1]
        total_p = sum(power) + 1e-9
        cent = sum(k * power[k] for k in range(len(power))) / (total_p * len(power))
        centroids.append(cent)

        # 24 log-mel band energies, per-frame zero-meaned so gain invariance holds
        log_mel = [0.0] * num_bands
        for b in range(num_bands):
            filt = mel_bank[b]
            e = sum(power[k] * filt[k] for k in range(len(power)) if filt[k] > 0.0)
            log_mel[b] = math.log(max(1e-7, e))
        mean_e = sum(log_mel) / num_bands
        mel_vectors.append([v - mean_e for v in log_mel])

        # Fundamental pitch F0 via normalized autocorrelation in [70..350 Hz] => lag [45..228]
        seg_zero = [v - (sum(seg) / frame_len) for v in seg]
        denom = sum(v * v for v in seg_zero)
        if denom > 1e-6:
            best_lag = 0
            best_corr = 0.0
            for lag in range(45, 228, 2):
                c = sum(seg_zero[k] * seg_zero[k + lag] for k in range(frame_len - lag)) / denom
                if c > best_corr:
                    best_corr = c
                    best_lag = lag
            if best_corr > 0.42 and best_lag > 0:
                f0_estimates.append(SR / best_lag)

    n_v = len(mel_vectors)
    mean_mel = [sum(mel_vectors[t][b] for t in range(n_v)) / n_v for b in range(num_bands)]
    # Group into 8 coarse spectral standard deviations (speaker expressiveness/timbre)
    coarse_stds: list[float] = []
    for g in range(8):
        b0, b1 = g * 3, g * 3 + 3
        vals = [sum(mel_vectors[t][b0:b1]) / 3.0 for t in range(n_v)]
        m_g = sum(vals) / n_v
        coarse_stds.append(math.sqrt(sum((v - m_g) ** 2 for v in vals) / n_v))

    f0_med = sorted(f0_estimates)[len(f0_estimates) // 2] if f0_estimates else 145.0
    f0_norm = max(-1.0, min(1.5, (f0_med - 150.0) / 85.0))
    cent_mean = sum(centroids) / max(1, len(centroids))

    # Weight timbre & pitch into unified 34-D unit vector
    emb = [v * 1.0 for v in mean_mel] + [v * 0.6 for v in coarse_stds] + [f0_norm * 2.2, (cent_mean - 0.15) * 3.0]
    return _normalize(emb), {"too_short": False, "voiced_sec": round(voiced_sec, 2), "f0_hz": round(f0_med, 1)}


# ---- Facial Patch Template (Pillow) ----

def _extract_face_patch(image_data_url: str | None) -> list[float] | None:
    if not image_data_url or not isinstance(image_data_url, str):
        return None
    try:
        b64 = image_data_url.split(",", 1)[-1]
        raw = base64.b64decode(b64)
        img = Image.open(io.BytesIO(raw))
        gray = ImageOps.grayscale(img)
        eq = ImageOps.equalize(gray)
        small = eq.resize((16, 16), Image.Resampling.BILINEAR)
        pixels = list(small.getdata())
        mean_p = sum(pixels) / max(1, len(pixels))
        centered = [float(p) - mean_p for p in pixels]
        return _normalize(centered)
    except Exception:
        return None


# ---- Enrollment & Verification APIs ----

def get_status() -> dict[str, Any]:
    with _LOCK:
        st = _load_state()
    return _public_status(st)


def _public_status(st: dict[str, Any]) -> dict[str, Any]:
    now = time.time()
    lease = float(st.get("leaseSeconds") or 30.0)
    voice_enrolled = isinstance(st.get("voiceEmbedding"), list) and len(st["voiceEmbedding"]) > 0
    face_enrolled = isinstance(st.get("faceEmbedding"), list) and len(st["faceEmbedding"]) > 0
    voice_fresh = voice_enrolled and (now - float(st.get("lastVoiceVerifiedAt") or 0.0)) <= max(lease, 90.0)
    face_fresh = face_enrolled and (now - float(st.get("lastFaceVerifiedAt") or 0.0)) <= lease
    auth_mode = str(st.get("authMode") or "off")
    manual_locked = bool(st.get("manualLocked", False))
    authorized, reason = _evaluate_policy(st, now)
    return {
        "ok": True,
        "ownerName": st.get("ownerName", "Owner"),
        "authMode": auth_mode,
        "gateGestures": bool(st.get("gateGestures", True)),
        "gateVoice": bool(st.get("gateVoice", True)),
        "gateChat": bool(st.get("gateChat", True)),
        "voiceThreshold": float(st.get("voiceThreshold") or 0.78),
        "faceThreshold": float(st.get("faceThreshold") or 0.88),
        "leaseSeconds": lease,
        "manualLocked": manual_locked,
        "voiceEnrolled": voice_enrolled,
        "voiceEnrolledAt": st.get("voiceEnrolledAt"),
        "faceEnrolled": face_enrolled,
        "faceEnrolledAt": st.get("faceEnrolledAt"),
        "voiceVerified": voice_fresh,
        "faceVerified": face_fresh,
        "lastVoiceScore": st.get("lastVoiceScore"),
        "lastFaceScore": st.get("lastFaceScore"),
        "authorized": authorized,
        "reason": reason,
        "lines": VOICE_LINES,
        "auditLog": (st.get("auditLog") or [])[:25],
    }


def _evaluate_policy(st: dict[str, Any], now: float | None = None) -> tuple[bool, str]:
    now = now or time.time()
    mode = str(st.get("authMode") or "off")
    if mode == "off":
        return True, "Authentication disabled"
    voice_enrolled = isinstance(st.get("voiceEmbedding"), list) and len(st["voiceEmbedding"]) > 0
    face_enrolled = isinstance(st.get("faceEmbedding"), list) and len(st["faceEmbedding"]) > 0
    if not voice_enrolled and not face_enrolled:
        return True, "No biometrics enrolled yet"
    if st.get("manualLocked"):
        return False, "Locked by owner — verify Face or Voice to unlock"

    lease = float(st.get("leaseSeconds") or 30.0)
    voice_ok = voice_enrolled and (now - float(st.get("lastVoiceVerifiedAt") or 0.0)) <= max(lease, 90.0)
    face_ok = face_enrolled and (now - float(st.get("lastFaceVerifiedAt") or 0.0)) <= lease

    if mode == "voice_only":
        if not voice_enrolled:
            return True, "Voice not enrolled yet"
        return (True, "Voice verified") if voice_ok else (False, "Speak to verify owner voice")
    if mode == "face_only":
        if not face_enrolled:
            return True, "Face not enrolled yet"
        return (True, "Face verified") if face_ok else (False, "Show owner face on camera")
    if mode == "voice_and_face":
        missing = []
        if face_enrolled and not face_ok:
            missing.append("Face")
        if voice_enrolled and not voice_ok:
            missing.append("Voice")
        if not missing:
            return True, "Strict MFA (Face + Voice) verified"
        return False, f"Strict MFA requires: {' + '.join(missing)}"
    # Default: voice_or_face
    if voice_ok or face_ok:
        who = "Face & Voice" if (voice_ok and face_ok) else ("Face" if face_ok else "Voice")
        return True, f"{who} verified"
    return False, "Authentication required: verify Face or Voice"


def check_gate(channel: str) -> tuple[bool, str]:
    """Central authorization guard checked before running voice/chat/gesture commands."""
    with _LOCK:
        st = _load_state()
        mode = str(st.get("authMode") or "off")
        if mode == "off":
            return True, "Auth disabled"
        if channel == "gesture" and not st.get("gateGestures", True):
            return True, "Gesture gate disabled"
        if channel == "voice" and not st.get("gateVoice", True):
            return True, "Voice gate disabled"
        if channel == "chat" and not st.get("gateChat", True):
            return True, "Chat gate disabled"
        ok, reason = _evaluate_policy(st)
        return ok, reason


def enroll_voice(raw_clips: list[bytes]) -> dict[str, Any]:
    embeddings: list[list[float]] = []
    for raw in raw_clips[:5]:
        pcm = decode_audio_bytes_to_pcm16(raw)
        emb, meta = extract_voice_embedding(pcm, SR)
        if emb is None:
            raise ValueError(f"Recording too short or silent ({meta.get('voiced_sec', 0)}s voiced speech)")
        embeddings.append(emb)
    if len(embeddings) < 3:
        raise ValueError("Need 3 clear voice recordings of at least 1.5 seconds each")
    dim = len(embeddings[0])
    mean_emb = _normalize([sum(e[i] for e in embeddings) / len(embeddings) for i in range(dim)])
    with _LOCK:
        st = _load_state()
        st["voiceEmbedding"] = mean_emb
        st["voiceEnrolledAt"] = time.strftime("%Y-%m-%d %H:%M:%S")
        st["lastVoiceVerifiedAt"] = time.time()
        st["lastVoiceScore"] = 1.0
        st["manualLocked"] = False
        if st.get("authMode") == "off":
            st["authMode"] = "voice_or_face"
        _append_audit(st, "voice", True, "Owner voiceprint enrolled (3 samples)", 1.0)
        _save_state(st)
        return _public_status(st)


def forget_voice() -> dict[str, Any]:
    with _LOCK:
        st = _load_state()
        had = st.get("voiceEmbedding") is not None
        st["voiceEmbedding"] = None
        st["voiceEnrolledAt"] = None
        st["lastVoiceVerifiedAt"] = 0.0
        st["lastVoiceScore"] = None
        if st.get("faceEmbedding") is None and st.get("authMode") != "off":
            st["authMode"] = "off"
        _append_audit(st, "voice", True, "Voiceprint erased")
        _save_state(st)
        return {"forgot": had, **_public_status(st)}


def verify_voice_pcm(pcm_s16le: bytes, rate: int = SR, allow_short: bool = False) -> dict[str, Any]:
    """Verify speaker identity from 16-bit mono PCM audio."""
    with _LOCK:
        st = _load_state()
        ref = st.get("voiceEmbedding")
        mode = str(st.get("authMode") or "off")
        thresh = float(st.get("voiceThreshold") or 0.78)
        if not ref or mode == "face_only":
            # If voiceprint is absent and face-only is active, evaluate face gate instead
            if mode == "face_only":
                ok, reason = _evaluate_policy(st)
                return {"owner": ok, "score": None, "too_short": False, "reason": reason}
            return {"owner": True, "score": None, "too_short": False, "enrolled": False}

    emb, meta = extract_voice_embedding(pcm_s16le, rate)
    if emb is None:
        # Very brief words ("stop") may be too short unless strict/short rejection desired
        if not allow_short:
            return {"owner": False, "score": None, "too_short": True, "meta": meta}
        return {"owner": True, "score": None, "too_short": True, "meta": meta}

    score = cosine_similarity(emb, ref)
    is_match = score >= thresh

    with _LOCK:
        st = _load_state()
        st["lastVoiceScore"] = round(score, 3)
        if is_match:
            st["lastVoiceVerifiedAt"] = time.time()
            st["manualLocked"] = False
            _append_audit(st, "voice", True, f"Owner voice verified ({round(score * 100)}%)", score)
        else:
            st["lastVoiceVerifiedAt"] = 0.0
            _append_audit(st, "voice", False, f"Unauthorized voice blocked ({round(score * 100)}% < {round(thresh * 100)}%)", score)
        _save_state(st)
        authorized, reason = _evaluate_policy(st)
    return {
        "owner": bool(is_match),
        "authorized": authorized,
        "score": round(score, 3),
        "threshold": thresh,
        "too_short": False,
        "reason": reason,
    }


def verify_voice_blob(audio_bytes: bytes) -> dict[str, Any]:
    pcm = decode_audio_bytes_to_pcm16(audio_bytes)
    return verify_voice_pcm(pcm, SR)


def enroll_face(samples: list[dict[str, Any]], owner_name: str | None = None) -> dict[str, Any]:
    """Enroll owner's 3D facial geometry descriptors + illumination-normalized appearance patches."""
    descs: list[list[float]] = []
    patches: list[list[float]] = []
    for s in samples[:6]:
        d = s.get("descriptor")
        if isinstance(d, list) and len(d) >= 20:
            descs.append(_normalize([float(x) for x in d]))
        p = _extract_face_patch(s.get("imageDataUrl"))
        if p is not None:
            patches.append(p)
    if len(descs) < 1:
        raise ValueError("Need at least one valid 3D MediaPipe facial descriptor")
    dim = len(descs[0])
    mean_desc = _normalize([sum(d[i] for d in descs) / len(descs) for i in range(dim)])
    mean_patch = None
    if patches:
        pdim = len(patches[0])
        mean_patch = _normalize([sum(p[i] for p in patches) / len(patches) for i in range(pdim)])

    with _LOCK:
        st = _load_state()
        if owner_name and owner_name.strip():
            st["ownerName"] = owner_name.strip()[:48]
        st["faceEmbedding"] = mean_desc
        st["facePatch"] = mean_patch
        st["faceEnrolledAt"] = time.strftime("%Y-%m-%d %H:%M:%S")
        st["lastFaceVerifiedAt"] = time.time()
        st["lastFaceScore"] = 1.0
        st["manualLocked"] = False
        if st.get("authMode") == "off":
            st["authMode"] = "voice_or_face"
        _append_audit(st, "face", True, f"Owner face enrolled ({len(descs)} angles)", 1.0)
        _save_state(st)
        return _public_status(st)


def forget_face() -> dict[str, Any]:
    with _LOCK:
        st = _load_state()
        had = st.get("faceEmbedding") is not None
        st["faceEmbedding"] = None
        st["facePatch"] = None
        st["faceEnrolledAt"] = None
        st["lastFaceVerifiedAt"] = 0.0
        st["lastFaceScore"] = None
        if st.get("voiceEmbedding") is None and st.get("authMode") != "off":
            st["authMode"] = "off"
        _append_audit(st, "face", True, "Face profile erased")
        _save_state(st)
        return {"forgot": had, **_public_status(st)}


def verify_face(descriptor: list[float] | None, image_data_url: str | None = None, present: bool = True) -> dict[str, Any]:
    with _LOCK:
        st = _load_state()
        ref_desc = st.get("faceEmbedding")
        ref_patch = st.get("facePatch")
        thresh = float(st.get("faceThreshold") or 0.93)
        if not ref_desc:
            return {"owner": True, "enrolled": False, "score": None, "authorized": True}

        if not present or not isinstance(descriptor, list) or len(descriptor) < 20:
            # No face visible -> do not falsely log spoofing, just report not verified cleanly
            return {
                "owner": False,
                "enrolled": True,
                "present": False,
                "score": 0.0,
                "authorized": _evaluate_policy(st)[0],
                "reason": "No face detected in frame",
            }

        geo_score = cosine_similarity(_normalize([float(x) for x in descriptor]), ref_desc)
        patch = _extract_face_patch(image_data_url)
        patch_score = cosine_similarity(patch, ref_patch) if (patch and ref_patch) else None
        is_match = geo_score >= thresh and (patch_score is None or patch_score >= 0.62)

        prev_face_ok = (time.time() - float(st.get("lastFaceVerifiedAt") or 0.0)) <= float(st.get("leaseSeconds") or 30.0)
        st["lastFaceScore"] = round(geo_score, 3)
        if is_match:
            st["lastFaceVerifiedAt"] = time.time()
            st["manualLocked"] = False
            if not prev_face_ok:
                _append_audit(st, "face", True, f"Owner face verified ({round(geo_score * 100)}%)", geo_score)
        else:
            st["lastFaceVerifiedAt"] = 0.0
            _append_audit(st, "face", False, f"Unauthorized face detected ({round(geo_score * 100)}% < {round(thresh * 100)}%)", geo_score)
        _save_state(st)
        authorized, reason = _evaluate_policy(st)

    return {
        "owner": bool(is_match),
        "enrolled": True,
        "present": True,
        "authorized": authorized,
        "score": round(geo_score, 3),
        "patchScore": round(patch_score, 3) if patch_score is not None else None,
        "threshold": thresh,
        "reason": reason,
    }


def update_policy(patch: dict[str, Any]) -> dict[str, Any]:
    with _LOCK:
        st = _load_state()
        if "ownerName" in patch and str(patch["ownerName"]).strip():
            st["ownerName"] = str(patch["ownerName"]).strip()[:48]
        if "authMode" in patch and patch["authMode"] in ("off", "voice_or_face", "voice_only", "face_only", "voice_and_face"):
            st["authMode"] = patch["authMode"]
        for bkey in ("gateGestures", "gateVoice", "gateChat"):
            if bkey in patch:
                st[bkey] = bool(patch[bkey])
        if "voiceThreshold" in patch:
            st["voiceThreshold"] = max(0.55, min(0.95, float(patch["voiceThreshold"])))
        if "faceThreshold" in patch:
            st["faceThreshold"] = max(0.70, min(0.97, float(patch["faceThreshold"])))
        if "leaseSeconds" in patch:
            st["leaseSeconds"] = max(5.0, min(300.0, float(patch["leaseSeconds"])))
        if patch.get("lockNow"):
            st["manualLocked"] = True
            st["lastFaceVerifiedAt"] = 0.0
            st["lastVoiceVerifiedAt"] = 0.0
            _append_audit(st, "system", False, "Manually locked by owner")
        elif patch.get("manualLocked") is False:
            st["manualLocked"] = False
        _save_state(st)
        return _public_status(st)
