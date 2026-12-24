"""Tests for speech configuration."""

from dhiyami.core.config import SpeechConfig, DhiyamiConfig


def test_speech_config_defaults():
    cfg = SpeechConfig()
    assert cfg.backend == "auto"
    assert cfg.model == "base"
    assert cfg.language == ""
    assert cfg.device == "auto"
    assert cfg.compute_type == "float16"


def test_dhiyami_config_has_speech():
    cfg = DhiyamiConfig()
    assert hasattr(cfg, "speech")
    assert isinstance(cfg.speech, SpeechConfig)
    assert cfg.speech.backend == "auto"


def test_dhiyami_system_has_speech_backend():
    """DhiyamiSystem has a speech_backend attribute."""
    from dhiyami.system import DhiyamiSystem

    assert "speech_backend" in DhiyamiSystem.__dataclass_fields__
