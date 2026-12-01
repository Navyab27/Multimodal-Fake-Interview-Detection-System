"""
Open-source voice model registry for Alex (100% free, runs locally on CPU).

  Speaker verification  SpeechBrain ECAPA-TDNN (VoxCeleb)   voice_models/ecapa/
  Speech-to-text        faster-whisper distil-small.en      voice_models/whisper-distil-small.en/ (or base.en)
  Text-to-speech        Kokoro-82M (ONNX)                   voice_models/kokoro/
  Voice activity        Silero VAD (ONNX, bundled in pip)

Weights are loaded from local folders only (never downloaded at runtime) —
run `python setup_voice_models.py` once to fetch them. Every import is lazy and
guarded so the rest of the API keeps working if the voice stack is missing.
"""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

# Never let Hugging Face libraries try to reach the network at runtime.
os.environ.setdefault("HF_HUB_OFFLINE", "1")

MODELS_DIR = Path(os.getenv("VOICE_MODELS_DIR", Path(__file__).resolve().parent.parent / "voice_models"))
ECAPA_DIR = MODELS_DIR / "ecapa"
# Prefer distil-small.en (much better on technical vocabulary); fall back to base.en.
WHISPER_DIR = next(
    (d for d in (
        MODELS_DIR / os.getenv("WHISPER_MODEL", "whisper-distil-small.en"),
        MODELS_DIR / "whisper-distil-small.en",
        MODELS_DIR / "whisper-base.en",
    ) if (d / "model.bin").exists()),
    MODELS_DIR / "whisper-distil-small.en",
)
KOKORO_MODEL = MODELS_DIR / "kokoro" / "kokoro-v1.0.onnx"
KOKORO_VOICES = MODELS_DIR / "kokoro" / "voices-v1.0.bin"

SAMPLE_RATE = 16000       # all analysis audio is 16 kHz mono float32
TTS_SAMPLE_RATE = 24000   # Kokoro output rate
DEFAULT_TTS_VOICE = os.getenv("ALEX_TTS_VOICE", "am_michael")

_lock = threading.Lock()
_cache: dict[str, Any] = {}
_errors: dict[str, str] = {}


def _load(name: str, factory):
    if name in _cache:
        return _cache[name]
    with _lock:
        if name in _cache:
            return _cache[name]
        try:
            _cache[name] = factory()
            _errors.pop(name, None)
            logger.info("[voice] %s model loaded", name)
        except Exception as e:  # noqa: BLE001 — surface any load failure via status()
            _errors[name] = f"{type(e).__name__}: {e}"
            logger.warning("[voice] %s model unavailable: %s", name, _errors[name])
            raise
        return _cache[name]


def get_ecapa():
    def factory():
        from speechbrain.inference.speaker import EncoderClassifier
        if not (ECAPA_DIR / "embedding_model.ckpt").exists():
            raise FileNotFoundError(f"ECAPA weights missing in {ECAPA_DIR}")
        return EncoderClassifier.from_hparams(
            source=str(ECAPA_DIR), savedir=str(ECAPA_DIR), run_opts={"device": "cpu"}
        )
    return _load("ecapa", factory)


def get_whisper():
    def factory():
        from faster_whisper import WhisperModel
        if not (WHISPER_DIR / "model.bin").exists():
            raise FileNotFoundError(f"Whisper weights missing in {WHISPER_DIR}")
        return WhisperModel(str(WHISPER_DIR), device="cpu", compute_type="int8")
    return _load("whisper", factory)


def get_kokoro():
    def factory():
        from kokoro_onnx import Kokoro
        if not KOKORO_MODEL.exists() or not KOKORO_VOICES.exists():
            raise FileNotFoundError(f"Kokoro model files missing in {KOKORO_MODEL.parent}")
        return Kokoro(str(KOKORO_MODEL), str(KOKORO_VOICES))
    return _load("kokoro", factory)


def get_vad():
    def factory():
        from silero_vad import load_silero_vad
        return load_silero_vad(onnx=True)
    return _load("vad", factory)


def new_vad_model():
    """Silero VAD is stateful (RNN) — each live stream needs its own instance."""
    from silero_vad import load_silero_vad
    return load_silero_vad(onnx=True)


_tts_rtf: float | None = None  # Kokoro synthesis time / audio duration measured on this machine


def _benchmark_tts() -> None:
    """Time one sentence so the frontend knows whether Kokoro can keep up in real time."""
    global _tts_rtf
    import time
    kokoro = get_kokoro()
    kokoro.create("Warm up.", voice=DEFAULT_TTS_VOICE, lang="en-us")
    t = time.perf_counter()
    audio, sr = kokoro.create("Thanks, that's a good start. Let's go a little deeper.", voice=DEFAULT_TTS_VOICE, lang="en-us")
    _tts_rtf = round((time.perf_counter() - t) / max(len(audio) / sr, 0.1), 2)
    logger.info("[voice] Kokoro real-time factor %.2f (<1 is faster than real time)", _tts_rtf)


def warm_up() -> None:
    """Load everything once (called in a background thread at startup)."""
    # Kokoro first: it's what makes Alex audible, so measure it before the heavier models load.
    for loader in (get_kokoro, _benchmark_tts, get_vad, get_ecapa, get_whisper):
        try:
            loader()
        except Exception:
            pass


def status() -> dict:
    def ok(name: str, files_present: bool) -> bool:
        return name in _cache or (files_present and name not in _errors)

    biometrics = ok("ecapa", (ECAPA_DIR / "embedding_model.ckpt").exists()) and ok("vad", True)
    live = (
        biometrics
        and ok("whisper", (WHISPER_DIR / "model.bin").exists())
        and ok("kokoro", KOKORO_MODEL.exists())
    )
    return {
        "biometrics_available": biometrics,
        "live_available": live,
        "loaded": sorted(_cache.keys()),
        "tts_rtf": _tts_rtf,
        "errors": dict(_errors),
        "engine": {
            "speaker_verification": "SpeechBrain ECAPA-TDNN (VoxCeleb)",
            "stt": f"faster-whisper {WHISPER_DIR.name.replace('whisper-', '')} (int8, CPU)",
            "tts": f"Kokoro-82M ONNX · voice {DEFAULT_TTS_VOICE}",
            "vad": "Silero VAD",
        },
    }
