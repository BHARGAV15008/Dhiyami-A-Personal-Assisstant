"""dhiyami's voice: a mature, warm British female Edge neural voice with a subtle
holographic resonance. Urvashi is a crisp British male voice; clean is unprocessed.

Used by the desktop app, the HUD (/v1/dhiyami/speak) and Telegram voice notes.
ponytail: plain numpy/scipy filters (comb + doubling + ring mod), no DSP library.
Tune with DHIYAMI_VOICE / DHIYAMI_PITCH / DHIYAMI_FX (0 = clean, 0.32 = default, 1 = heavy).
"""

from __future__ import annotations

import asyncio
import io
import os
import re
import threading

import numpy as np

from dhiyami import languages

VOICE = os.environ.get("DHIYAMI_VOICE", "en-GB-HollieNeural")
PITCH = os.environ.get("DHIYAMI_PITCH", "+0Hz")
RATE = os.environ.get("DHIYAMI_RATE", "+0%")
DHIYAMI_PROFILE: dict[str, object] = {
    "voice": VOICE,
    "pitch": PITCH,
    "rate": RATE,
    "fx": float(os.environ.get("DHIYAMI_FX", "0.0")),
}
PROFILES: dict[str, dict[str, object]] = {
    # Natural British human male voice (zero robotic DSP).
    "Urvashi": {
        "voice": os.environ.get("Urvashi_VOICE", "en-GB-OliverNeural"),
        "pitch": os.environ.get("Urvashi_PITCH", "+0Hz"),
        "rate": os.environ.get("Urvashi_RATE", "+0%"),
        "fx": float(os.environ.get("Urvashi_FX", "0.0")),
    },
    # Warm conversational American human male voice.
    "andrew": {
        "voice": os.environ.get("ANDREW_VOICE", "en-US-AndrewNeural"),
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    # Friendly Indian-English human male voice.
    "arjun": {
        "voice": os.environ.get("ARJUN_VOICE", "en-IN-PrabhatNeural"),
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    # Natural warm British lady voice.
    "dhiyami": DHIYAMI_PROFILE,
    # Bright youthful best-friend girl voice.
    "maya": {
        "voice": os.environ.get("MAYA_VOICE", "en-US-JennyNeural"),
        "pitch": "+2Hz",
        "rate": "+2%",
        "fx": 0.0,
    },
    # Cute youthful girl voice.
    "ana": {
        "voice": os.environ.get("ANA_VOICE", "en-US-AnaNeural"),
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    # Warm, gentle girlfriend / romantic lady voice.
    "aria": {
        "voice": os.environ.get("ARIA_VOICE", "en-US-AvaNeural"),
        "pitch": "+0Hz",
        "rate": "-2%",
        "fx": 0.0,
    },
    # Natural warm Indian lady voice.
    "kavya": {
        "voice": os.environ.get("KAVYA_VOICE", "en-IN-NeerjaNeural"),
        "pitch": "+0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
    "clean": {
        "voice": os.environ.get("CLEAN_VOICE", "en-US-AriaNeural"),
        "pitch": "0Hz",
        "rate": "+0%",
        "fx": 0.0,
    },
}
# Dhiyami speaks with a female voice in every language. The base voice is English
# (mature British female); these localized female neural voices take over when the
# reply contains another script, so Hindi/Tamil/Arabic/etc. never fall back to a man.
HINDI_VOICE = os.environ.get("DHIYAMI_HINDI_VOICE", languages.get("hi")["tts_voice"])
FEMALE_VOICES: dict[str, str] = {
    "hi": HINDI_VOICE,
    "bn": os.environ.get("DHIYAMI_BENGALI_VOICE", "bn-IN-TanishaaNeural"),
    "ta": os.environ.get("DHIYAMI_TAMIL_VOICE", "ta-IN-PallaviNeural"),
    "te": os.environ.get("DHIYAMI_TELUGU_VOICE", "te-IN-ShrutiNeural"),
    "gu": os.environ.get("DHIYAMI_GUJARATI_VOICE", "gu-IN-DhwaniNeural"),
    "kn": os.environ.get("DHIYAMI_KANNADA_VOICE", "kn-IN-SapnaNeural"),
    "ml": os.environ.get("DHIYAMI_MALAYALAM_VOICE", "ml-IN-SobhanaNeural"),
    "mr": os.environ.get("DHIYAMI_MARATHI_VOICE", "mr-IN-AarohiNeural"),
    "pa": os.environ.get("DHIYAMI_PUNJABI_VOICE", "pa-IN-VaaniNeural"),
    "ur": os.environ.get("DHIYAMI_URDU_VOICE", "ur-IN-GulNeural"),
    "or": os.environ.get("DHIYAMI_ODIA_VOICE", "or-IN-SubhasiniNeural"),
    "as": os.environ.get("DHIYAMI_ASSAMESE_VOICE", "as-IN-YashicaNeural"),
    "ne": os.environ.get("DHIYAMI_NEPALI_VOICE", "ne-NP-HemkalaNeural"),
    "si": os.environ.get("DHIYAMI_SINHALA_VOICE", "si-LK-ThiliniNeural"),
    "ar": os.environ.get("DHIYAMI_ARABIC_VOICE", "ar-SA-ZariyahNeural"),
    "fa": os.environ.get("DHIYAMI_PERSIAN_VOICE", "fa-IR-DilaraNeural"),
    "zh": os.environ.get("DHIYAMI_CHINESE_VOICE", "zh-CN-XiaoxiaoNeural"),
    "ja": os.environ.get("DHIYAMI_JAPANESE_VOICE", "ja-JP-NanamiNeural"),
    "ko": os.environ.get("DHIYAMI_KOREAN_VOICE", "ko-KR-SunHiNeural"),
    "ru": os.environ.get("DHIYAMI_RUSSIAN_VOICE", "ru-RU-SvetlanaNeural"),
    "el": os.environ.get("DHIYAMI_GREEK_VOICE", "el-GR-AthinaNeural"),
    "he": os.environ.get("DHIYAMI_HEBREW_VOICE", "he-IL-HilaNeural"),
    "th": os.environ.get("DHIYAMI_THAI_VOICE", "th-TH-PremwadeeNeural"),
    "vi": os.environ.get("DHIYAMI_VIETNAMESE_VOICE", "vi-VN-HoaiMyNeural"),
    "tr": os.environ.get("DHIYAMI_TURKISH_VOICE", "tr-TR-EmelNeural"),
    "id": os.environ.get("DHIYAMI_INDONESIAN_VOICE", "id-ID-GadisNeural"),
    "ms": os.environ.get("DHIYAMI_MALAY_VOICE", "ms-MY-YasminNeural"),
    "fil": os.environ.get("DHIYAMI_FILIPINO_VOICE", "fil-PH-BlessicaNeural"),
    "de": os.environ.get("DHIYAMI_GERMAN_VOICE", "de-DE-KatjaNeural"),
    "fr": os.environ.get("DHIYAMI_FRENCH_VOICE", "fr-FR-DeniseNeural"),
    "es": os.environ.get("DHIYAMI_SPANISH_VOICE", "es-ES-ElviraNeural"),
    "pt": os.environ.get("DHIYAMI_PORTUGUESE_VOICE", "pt-BR-FranciscaNeural"),
    "it": os.environ.get("DHIYAMI_ITALIAN_VOICE", "it-IT-ElsaNeural"),
    "nl": os.environ.get("DHIYAMI_DUTCH_VOICE", "nl-NL-ColetteNeural"),
    "pl": os.environ.get("DHIYAMI_POLISH_VOICE", "pl-PL-ZofiaNeural"),
    "sv": os.environ.get("DHIYAMI_SWEDISH_VOICE", "sv-SE-SofieNeural"),
    "da": os.environ.get("DHIYAMI_DANISH_VOICE", "da-DK-ChristelNeural"),
    "fi": os.environ.get("DHIYAMI_FINNISH_VOICE", "fi-FI-NooraNeural"),
    "cs": os.environ.get("DHIYAMI_CZECH_VOICE", "cs-CZ-VlastaNeural"),
    "no": os.environ.get("DHIYAMI_NORWEGIAN_VOICE", "nb-NO-PernilleNeural"),
}
# Male profiles keep a male voice even when the reply is in Hindi or another language.
Urvashi_HINDI_VOICE = os.environ.get(
    "Urvashi_HINDI_VOICE",
    languages.get("hi").get("male_tts_voice") or "hi-IN-MadhurNeural",
)
MALE_VOICES: dict[str, str] = {
    "hi": Urvashi_HINDI_VOICE,
    "bn": "bn-IN-BashkarNeural",
    "ta": "ta-IN-ValluvarNeural",
    "te": "te-IN-MohanNeural",
    "gu": "gu-IN-NiranjanNeural",
    "kn": "kn-IN-GaganNeural",
    "ml": "ml-IN-MidhunNeural",
    "mr": "mr-IN-ManoharNeural",
    "pa": "pa-IN-OjasNeural",
    "ur": "ur-IN-SalmanNeural",
    "or": "or-IN-SukantNeural",
    "as": "as-IN-PriyomNeural",
    "ne": "ne-NP-SagarNeural",
    "si": "si-LK-SameeraNeural",
    "ar": "ar-SA-HamedNeural",
    "fa": "fa-IR-FaridNeural",
    "zh": "zh-CN-YunxiNeural",
    "ja": "ja-JP-KeitaNeural",
    "ko": "ko-KR-InJoonNeural",
    "ru": "ru-RU-DmitryNeural",
    "el": "el-GR-NestorasNeural",
    "he": "he-IL-AvriNeural",
    "th": "th-TH-NiwatNeural",
    "vi": "vi-VN-NamMinhNeural",
    "tr": "tr-TR-AhmetNeural",
    "id": "id-ID-ArdiNeural",
    "ms": "ms-MY-OsmanNeural",
    "fil": "fil-PH-AngeloNeural",
    "de": "de-DE-ConradNeural",
    "fr": "fr-FR-HenriNeural",
    "es": "es-ES-AlvaroNeural",
    "pt": "pt-BR-AntonioNeural",
    "it": "it-IT-DiegoNeural",
    "nl": "nl-NL-MaartenNeural",
    "pl": "pl-PL-MarekNeural",
    "sv": "sv-SE-MattiasNeural",
    "da": "da-DK-JeppeNeural",
    "fi": "fi-FI-HarriNeural",
    "cs": "cs-CZ-AntoninNeural",
    "no": "nb-NO-FinnNeural",
}
# Script ranges, checked in order (kana before Han, Urdu/Persian before Arabic).
_SCRIPT_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("hi", re.compile(r"[\u0900-\u097f]")),  # Devanagari: Hindi/Marathi
    ("bn", re.compile(r"[\u0980-\u09ff]")),
    ("pa", re.compile(r"[\u0a00-\u0a7f]")),  # Gurmukhi
    ("gu", re.compile(r"[\u0a80-\u0aff]")),
    ("or", re.compile(r"[\u0b00-\u0b7f]")),
    ("ta", re.compile(r"[\u0b80-\u0bff]")),
    ("te", re.compile(r"[\u0c00-\u0c7f]")),
    ("kn", re.compile(r"[\u0c80-\u0cff]")),
    ("ml", re.compile(r"[\u0d00-\u0d7f]")),
    ("si", re.compile(r"[\u0d80-\u0dff]")),
    ("th", re.compile(r"[\u0e00-\u0e7f]")),
    ("ja", re.compile(r"[\u3040-\u30ff]")),  # kana before Han
    ("ko", re.compile(r"[\uac00-\ud7af\u1100-\u11ff]")),
    ("zh", re.compile(r"[\u4e00-\u9fff]")),
    ("ru", re.compile(r"[\u0400-\u04ff]")),
    ("el", re.compile(r"[\u0370-\u03ff]")),
    ("he", re.compile(r"[\u0590-\u05ff]")),
    ("ur", re.compile(r"[\u0679\u0688\u0691\u06ba\u06d2\u06be]")),  # Urdu-specific letters
    ("fa", re.compile(r"[\u067e\u0686\u0698\u06af]")),  # Persian-specific letters
    ("ar", re.compile(r"[\u0600-\u06ff]")),
]
# Hindi in Latin letters ("haan sir, koi aur baat") too: the model often writes it that
# way, and the Hindi voice reads it far better (Whisper check: 0.97 vs 0.78 match).
# ponytail: a word list, not a language model; kept in the Hindi language pack.
_HINGLISH = set(languages.get("hi")["latin_words"])


def _is_hinglish(text: str) -> bool:
    words = re.findall(r"[a-z]+", text.lower())
    hits = sum(w in _HINGLISH for w in words)
    return hits >= 2 and hits >= 0.25 * len(words)


def detect_language(text: str) -> str | None:
    """Best-effort language family from the reply script, or None for plain English."""
    for code, rx in _SCRIPT_RULES:
        if rx.search(text):
            return code
    return "hi" if _is_hinglish(text) else None


def is_hindi(text: str) -> bool:
    """Devanagari, or mostly Hindi words written in Latin letters."""
    if re.search(languages.get("hi")["script"], text):
        return True
    return _is_hinglish(text)


def localized_voice(text: str, *, male: bool = False) -> str | None:
    """Pick a same-gender neural voice for the reply's script, if we know one."""
    lang = detect_language(text)
    if not lang:
        return None
    return (MALE_VOICES if male else FEMALE_VOICES).get(lang)


def fx(audio: np.ndarray, sr: int, amount: float | None = None) -> np.ndarray:
    """Metallic resonance + a second, slightly late voice + a faint digital buzz."""
    from scipy.signal import butter, lfilter

    k = float(os.environ.get("DHIYAMI_FX", "0.32")) if amount is None else amount
    x = audio.mean(axis=1) if audio.ndim > 1 else audio
    x = x.astype(np.float32)
    if k <= 0:
        return x
    d = int(sr * 0.0085)  # ~118 Hz comb = hollow metal-mask ring
    a = np.zeros(d + 1)
    a[0], a[d] = 1.0, -0.5
    comb = lfilter([1.0], a, x)
    late = np.concatenate([np.zeros(int(sr * 0.021), np.float32), x])[
        : len(x)
    ]  # layered "many voices"
    b, a2 = butter(2, 260 / (sr / 2))
    low = lfilter(b, a2, x)
    t = np.arange(len(x)) / sr
    ring = x * np.sin(2 * np.pi * 46 * t)
    y = x + k * (0.32 * comb + 0.28 * late + 0.55 * low + 0.12 * ring)
    peak = float(np.max(np.abs(y))) or 1.0
    return (y / peak * 0.9).astype(np.float32)


def warm() -> None:
    """Import the voice libraries in the background so the first reply isn't late.

    scipy.signal alone took ~40 s to import on a busy PC, and the HUD waited on
    it before speaking the first sentence after every server start.
    """

    def load() -> None:
        import edge_tts  # noqa: F401
        import scipy.signal  # noqa: F401
        import soundfile  # noqa: F401

    threading.Thread(target=load, name="dhiyami-voice-warm", daemon=True).start()


def _resolve_voice(
    text: str, voice: str | None = None, profile: str | None = None
) -> tuple[str, str, str, str, float | None]:
    """Pick target voice, base voice, rate, pitch and FX amount for a profile."""
    prof_key = (profile or "").strip().lower()
    prof = PROFILES.get(prof_key) or next(
        (v for k, v in PROFILES.items() if k.lower() == prof_key), None
    )
    chosen_voice = str(prof["voice"]) if prof and not voice else (voice or VOICE)
    chosen_rate = str(prof["rate"]) if prof else RATE
    chosen_pitch = str(prof["pitch"]) if prof else PITCH
    fx_amount = float(prof["fx"]) if prof else None  # type: ignore[arg-type]
    is_male = prof_key in ("urvashi", "andrew", "arjun")
    target_voice = localized_voice(text, male=is_male) or chosen_voice
    return target_voice, chosen_voice, chosen_rate, chosen_pitch, fx_amount


def synth(
    text: str, voice: str | None = None, profile: str | None = None
) -> tuple[np.ndarray, int]:
    """Text -> (mono float32 audio with selected voice profile, sample rate). Needs internet (Edge TTS)."""
    import edge_tts
    import soundfile as sf

    target_voice, chosen_voice, chosen_rate, chosen_pitch, fx_amount = _resolve_voice(
        text, voice, profile
    )

    async def grab(voice_name: str) -> bytes:
        buf = b""
        async for chunk in edge_tts.Communicate(
            text,
            voice_name,
            rate=chosen_rate,
            pitch=chosen_pitch,
        ).stream():
            if chunk["type"] == "audio":
                buf += chunk["data"]
        if not buf:
            raise RuntimeError("empty audio from TTS")
        return buf

    try:
        raw = asyncio.run(grab(target_voice))
    except Exception:
        if target_voice == chosen_voice:
            raise
        # A localized voice may be unavailable in the current Edge endpoint:
        # fall back to the selected profile voice rather than failing the reply.
        raw = asyncio.run(grab(chosen_voice))
    data, sr = sf.read(io.BytesIO(raw), dtype="float32")
    return fx(data, sr, amount=fx_amount), sr


def wav_bytes(
    audio: np.ndarray, sr: int, fmt: str = "WAV", subtype: str | None = None
) -> bytes:
    import soundfile as sf

    out = io.BytesIO()
    sf.write(out, audio, sr, format=fmt, subtype=subtype)
    return out.getvalue()


if __name__ == "__main__":
    import sys

    sr = 24000
    tone = np.sin(2 * np.pi * 220 * np.arange(sr) / sr).astype(np.float32) * 0.5
    y = fx(tone, sr)
    assert (
        y.shape == tone.shape and np.max(np.abs(y)) <= 0.91 and not np.allclose(y, tone)
    )
    assert np.allclose(fx(tone, sr, 0), tone)
    assert is_hindi("Haan, sir, Vishal sir ne kiya hai. Koi aur baat?")
    assert is_hindi(
        "Aaj Hyderabad mein clear sky hai, temperature 23.7°C aur feels like 24.9°C."
    )
    assert is_hindi("नमस्ते सर")
    assert not is_hindi("It's 12:26 AM. Your latest email is from GitHub.")
    assert not is_hindi("Open my email and read the latest message to me.")
    assert localized_voice("नमस्ते सर") == HINDI_VOICE
    assert localized_voice("こんにちは") == "ja-JP-NanamiNeural"
    assert localized_voice("नमस्ते सर", male=True) == Urvashi_HINDI_VOICE
    print("dhiyami fx ok")
    if len(sys.argv) > 1:  # python -m dhiyami.dhiyami_voice out.wav "text"
        a, r = synth(
            sys.argv[2] if len(sys.argv) > 2 else "I am dhiyami. How can I help, sir?"
        )
        open(sys.argv[1], "wb").write(wav_bytes(a, r))
        print("wrote", sys.argv[1])
