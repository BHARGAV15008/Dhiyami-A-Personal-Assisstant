"""Companion modes, female voice profiles and instant voice switching."""

from __future__ import annotations

from pathlib import Path

import pytest

from dhiyami import dhiyami_voice, languages
from dhiyami.server import dhiyami_brain, ops_router


@pytest.fixture(autouse=True)
def _isolated_ops_prefs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(ops_router, "get_config_dir", lambda: tmp_path)
    monkeypatch.delenv("DHIYAMI_DEFAULT_VOICE_PROFILE", raising=False)


def test_companion_modes_are_registered_with_prompts():
    assert {"friend", "girlfriend", "romantic"} <= set(ops_router.MODES)
    expected = {
        "friend": ("Best Friend", "emerald", "best friend"),
        "girlfriend": ("Girlfriend", "crimson", "Girlfriend"),
        "romantic": ("Romantic Partner", "violet", "Romantic Partner"),
    }
    for mode_id, (label, accent, prompt_word) in expected.items():
        mode = ops_router.MODES[mode_id]
        assert mode["label"] == label
        assert mode["accent"] == accent
        assert prompt_word in mode["prompt"]
        assert ops_router.get_mode_prompt(mode_id) == mode["prompt"]


def test_default_prompt_tracks_persisted_ops_mode():
    assert ops_router.get_mode_prompt("default") == ""
    ops_router.save_prefs({"mode": "girlfriend"})
    assert "Affectionate Girlfriend" in ops_router.get_mode_prompt()


def test_load_prefs_defaults_to_female_companion_voice(monkeypatch: pytest.MonkeyPatch):
    prefs = ops_router.load_prefs()
    assert prefs["voice_profile"] == "aria"
    assert prefs["mode"] == "default"

    monkeypatch.setenv("DHIYAMI_DEFAULT_VOICE_PROFILE", "kavya")
    assert ops_router.load_prefs()["voice_profile"] == "kavya"

    monkeypatch.setenv("DHIYAMI_DEFAULT_VOICE_PROFILE", "not-a-voice")
    assert ops_router.load_prefs()["voice_profile"] == "aria"


def test_invalid_saved_voice_falls_back_to_default_and_save_ignores_unknown():
    (ops_router.get_config_dir() / "ops_prefs.json").write_text(
        '{"mode": "unknown", "voice_profile": "unknown"}', encoding="utf-8"
    )
    prefs = ops_router.load_prefs()
    assert prefs["mode"] == "default"
    assert prefs["voice_profile"] == "aria"

    ops_router.save_prefs({"voice_profile": "not-a-voice", "mode": "not-a-mode"})
    saved = ops_router.load_prefs()
    assert saved["voice_profile"] == "aria"
    assert saved["mode"] == "default"

    ops_router.save_prefs({"voice_profile": "arjun", "mode": "romantic"})
    saved = ops_router.load_prefs()
    assert saved["voice_profile"] == "arjun"
    assert saved["mode"] == "romantic"


@pytest.mark.parametrize(
    ("phrase", "mode", "voice"),
    [
        ("switch to friend mode", "friend", "maya"),
        ("be my friend", "friend", "maya"),
        ("be my best friend", "friend", "maya"),
        ("switch to girlfriend mode", "girlfriend", "aria"),
        ("be my gf", "girlfriend", "aria"),
        ("romantic partner mode", "romantic", "aria"),
        ("become my soulmate", "romantic", "aria"),
    ],
)
def test_quick_command_switches_companion_mode_and_female_voice(
    phrase: str, mode: str, voice: str
):
    ops_router.save_prefs({"voice_profile": "arjun", "mode": "default"})
    reply = dhiyami_brain._quick_mode_or_voice(phrase)
    assert reply is not None
    assert "mode" in reply
    prefs = ops_router.load_prefs()
    assert prefs["mode"] == mode
    assert prefs["voice_profile"] == voice
    assert "voice" in reply.lower()


@pytest.mark.parametrize("custom", ["custom", "clone:vc_ab12cd"])
def test_quick_command_preserves_custom_and_cloned_voice(custom: str):
    ops_router.save_prefs({"mode": "default", "voice_profile": custom})
    assert ops_router.load_prefs()["voice_profile"] == custom

    reply = dhiyami_brain._quick_mode_or_voice("be my friend")
    assert reply == "Switched to Best Friend mode."
    prefs = ops_router.load_prefs()
    assert prefs["mode"] == "friend"
    assert prefs["voice_profile"] == custom


def test_specialist_mode_switch_does_not_override_voice():
    ops_router.save_prefs({"voice_profile": "kavya", "mode": "default"})
    reply = dhiyami_brain._quick_mode_or_voice("switch to coder mode")
    assert reply == "Switched to Principal Engineer mode."
    prefs = ops_router.load_prefs()
    assert prefs["mode"] == "coder"
    assert prefs["voice_profile"] == "kavya"


@pytest.mark.parametrize(
    ("phrase", "voice"),
    [
        ("switch your voice to arjun", "arjun"),
        ("use aria voice", "aria"),
        ("switch voice to maya", "maya"),
        ("set your voice to natural", "clean"),
        ("speak like a lady", "aria"),
        ("speak like a man", "andrew"),
        ("speak like an indian lady", "kavya"),
        ("speak with a british lady", "dhiyami"),
        ("switch voice to oliver", "Urvashi"),
    ],
)
def test_quick_command_sets_voice_profile(phrase: str, voice: str):
    reply = dhiyami_brain._quick_mode_or_voice(phrase)
    assert reply is not None
    assert reply.startswith("Voice profile set to")
    assert ops_router.load_prefs()["voice_profile"] == voice


def test_legacy_urvashi_mode_maps_to_default():
    ops_router.save_prefs({"mode": "coder", "voice_profile": "aria"})
    reply = dhiyami_brain._quick_mode_or_voice("Urvashi mode")
    assert reply == "Switched to Dhiyami Concise mode."
    assert ops_router.load_prefs()["mode"] == "default"


def test_voice_resolution_is_case_insensitive_and_keeps_gender_localized():
    assert dhiyami_voice.HINDI_VOICE == "hi-IN-SwaraNeural"
    assert languages.get("hi")["tts_voice"] == dhiyami_voice.HINDI_VOICE
    assert dhiyami_voice.Urvashi_HINDI_VOICE == "hi-IN-MadhurNeural"

    english, chosen, rate, pitch, fx_amount = dhiyami_voice._resolve_voice(
        "Hello there", profile="ARIA"
    )
    assert english == chosen == "en-US-AvaNeural"
    assert rate == "-2%"
    assert pitch == "+0Hz"
    assert fx_amount == 0.0

    urvashi, _, _, _, _ = dhiyami_voice._resolve_voice("Hello there", profile="urvashi")
    assert urvashi == "en-GB-OliverNeural"

    female_hindi, _, _, _, _ = dhiyami_voice._resolve_voice("नमस्ते", profile="maya")
    assert female_hindi == dhiyami_voice.HINDI_VOICE

    male_hindi, _, _, _, _ = dhiyami_voice._resolve_voice("नमस्ते", profile="URVASHI")
    assert male_hindi == dhiyami_voice.Urvashi_HINDI_VOICE
    male_hindi_arjun, _, _, _, _ = dhiyami_voice._resolve_voice("नमस्ते", profile="arjun")
    assert male_hindi_arjun == dhiyami_voice.Urvashi_HINDI_VOICE
