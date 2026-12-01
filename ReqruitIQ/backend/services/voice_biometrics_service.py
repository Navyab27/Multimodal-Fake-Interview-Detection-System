"""
Voice biometrics — anti-impersonation guard for Alex (docs/alex-interviewer.md §5).

Phase 1  Enrollment: the candidate reads a calibration sentence; we keep only the
         voiced audio (Silero VAD) and store an L2-normalised ECAPA-TDNN
         192-d voiceprint for the session.
Phase 2  Verification: every spoken answer is embedded and compared with cosine
         similarity. Besides the whole-answer score, the answer is scanned with
         2-second sliding windows, so a proxy who whispers *part* of an answer is
         caught even when the candidate spoke the rest.

Thresholds (calibrated for ECAPA cosine scores, which are lower than the
0.78 quoted in docs/alex-interviewer.md — real same-speaker pairs across sentences typically
land at 0.5-0.85, different speakers below ~0.35):

    similarity ≥ 0.50          verified
    0.35 ≤ similarity < 0.50   borderline (noise, mic change, very short answer)
    similarity < 0.35          mismatch  → "voice_mismatch" proctoring event
    ≥ 2 consecutive windows < 0.30  → partial mismatch (someone else spoke part of it)

Everything runs locally; audio is never stored, only embeddings + scores, in memory.
"""

from __future__ import annotations

import io
import threading
import time
from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from services import voice_models

VERIFIED_AT = 0.50
BORDERLINE_AT = 0.35
WINDOW_MISMATCH_AT = 0.30
MIN_ENROLL_SPEECH_S = 2.5
MIN_VERIFY_SPEECH_S = 1.0
WINDOW_S = 2.0
HOP_S = 1.0
SESSION_TTL_S = 6 * 3600

# Silero VAD is a stateful RNN and the models are shared → serialise inference.
_infer_lock = threading.Lock()


# ─────────────────────────────────────────────────────────────────────────────
# Audio helpers
# ─────────────────────────────────────────────────────────────────────────────

def decode_audio(data: bytes) -> np.ndarray:
    """Decode WAV/FLAC/OGG bytes → mono float32 @ 16 kHz."""
    import soundfile as sf

    audio, sr = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
    audio = audio.mean(axis=1)
    return resample(audio, sr)


def resample(audio: np.ndarray, sr: int, target: int = voice_models.SAMPLE_RATE) -> np.ndarray:
    if sr == target or audio.size == 0:
        return audio.astype(np.float32, copy=False)
    import torch
    import torchaudio.functional as AF

    return AF.resample(torch.from_numpy(audio.astype(np.float32)), sr, target).numpy()


def pcm16_to_float(data: bytes) -> np.ndarray:
    return np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768.0


def speech_only(audio: np.ndarray) -> np.ndarray:
    """Keep only voiced segments (drops silence/background so the voiceprint is clean)."""
    if audio.size < 512:
        return np.zeros(0, dtype=np.float32)
    import torch
    from silero_vad import get_speech_timestamps

    stamps = get_speech_timestamps(
        torch.from_numpy(audio), voice_models.get_vad(), sampling_rate=voice_models.SAMPLE_RATE,
        threshold=0.5, min_speech_duration_ms=200, min_silence_duration_ms=150, speech_pad_ms=60,
    )
    if not stamps:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate([audio[s["start"]:s["end"]] for s in stamps]).astype(np.float32)


def _embed(audio: np.ndarray) -> np.ndarray:
    import torch

    with torch.no_grad():
        emb = voice_models.get_ecapa().encode_batch(torch.from_numpy(audio)[None]).squeeze()
    emb = emb.numpy().astype(np.float32)
    return emb / (np.linalg.norm(emb) + 1e-9)


def _classify(score: float) -> str:
    if score >= VERIFIED_AT:
        return "verified"
    if score >= BORDERLINE_AT:
        return "borderline"
    return "mismatch"


# ─────────────────────────────────────────────────────────────────────────────
# Session store
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class VoiceSession:
    reference: np.ndarray
    enroll_speech_s: float
    created: float = field(default_factory=time.time)
    checks: list[dict] = field(default_factory=list)


_sessions: dict[str, VoiceSession] = {}


def _gc() -> None:
    cutoff = time.time() - SESSION_TTL_S
    for sid in [s for s, v in _sessions.items() if v.created < cutoff]:
        _sessions.pop(sid, None)


def enroll(session_id: str, audio: np.ndarray) -> dict:
    """Phase 1 — build the reference voiceprint from the calibration sentence."""
    with _infer_lock:
        return _enroll(session_id, audio)


def _enroll(session_id: str, audio: np.ndarray) -> dict:
    _gc()
    voiced = speech_only(audio)
    speech_s = voiced.size / voice_models.SAMPLE_RATE
    if speech_s < MIN_ENROLL_SPEECH_S:
        return {
            "enrolled": False,
            "speech_seconds": round(speech_s, 2),
            "reason": f"Only {speech_s:.1f}s of speech detected — please read the full sentence clearly (need {MIN_ENROLL_SPEECH_S:.0f}s+).",
        }

    # Average embeddings of the two halves → a slightly more robust reference,
    # and their agreement tells us whether the enrollment itself was clean.
    half = voiced.size // 2
    e1, e2 = _embed(voiced[:half]), _embed(voiced[half:])
    reference = _embed(voiced)
    consistency = float(np.dot(e1, e2))
    _sessions[session_id] = VoiceSession(reference=reference, enroll_speech_s=speech_s)
    return {
        "enrolled": True,
        "speech_seconds": round(speech_s, 2),
        "consistency": round(consistency, 3),
        "quality": "good" if consistency >= 0.55 else "fair" if consistency >= 0.40 else "noisy",
        "reason": "" if consistency >= 0.40 else "Background noise or a second voice may be present in the enrollment sample.",
    }


def verify(session_id: str, audio: np.ndarray, turn: Optional[int] = None, label: str = "") -> dict:
    """Phase 2 — compare one spoken answer with the enrolled voiceprint."""
    with _infer_lock:
        return _verify(session_id, audio, turn, label)


def _verify(session_id: str, audio: np.ndarray, turn: Optional[int] = None, label: str = "") -> dict:
    sess = _sessions.get(session_id)
    if sess is None:
        return {"status": "not_enrolled", "flagged": False, "similarity": None, "turn": turn}

    voiced = speech_only(audio)
    speech_s = voiced.size / voice_models.SAMPLE_RATE
    if speech_s < MIN_VERIFY_SPEECH_S:
        result = {
            "status": "insufficient_audio", "flagged": False, "similarity": None,
            "min_window_similarity": None, "speech_seconds": round(speech_s, 2), "turn": turn,
        }
        sess.checks.append({**result, "label": label, "at": time.time()})
        return result

    overall = float(np.dot(sess.reference, _embed(voiced)))

    # Sliding-window scan for partial impersonation.
    sr = voice_models.SAMPLE_RATE
    win, hop = int(WINDOW_S * sr), int(HOP_S * sr)
    window_scores: list[float] = []
    if voiced.size >= win + hop:
        for start in range(0, voiced.size - win + 1, hop):
            window_scores.append(float(np.dot(sess.reference, _embed(voiced[start:start + win]))))
    min_window = min(window_scores) if window_scores else None
    consecutive_low = 0
    worst_run = 0
    for s in window_scores:
        consecutive_low = consecutive_low + 1 if s < WINDOW_MISMATCH_AT else 0
        worst_run = max(worst_run, consecutive_low)

    status = _classify(overall)
    partial = status != "mismatch" and worst_run >= 2
    if partial:
        status = "mismatch"

    result = {
        "status": status,
        "flagged": status == "mismatch",
        "partial": partial,
        "similarity": round(overall, 3),
        "min_window_similarity": round(min_window, 3) if min_window is not None else None,
        "speech_seconds": round(speech_s, 2),
        "turn": turn,
    }
    sess.checks.append({**result, "label": label, "at": time.time()})
    return result


def report(session_id: str) -> dict:
    sess = _sessions.get(session_id)
    if sess is None:
        return {"enrolled": False, "checks": [], "verdict": "not_enrolled", "flagged_count": 0}
    scored = [c for c in sess.checks if c.get("similarity") is not None]
    flagged = [c for c in sess.checks if c.get("flagged")]
    borderline = [c for c in sess.checks if c.get("status") == "borderline"]
    verdict = "review" if flagged else "borderline" if len(borderline) >= 2 else "verified" if scored else "no_checks"
    return {
        "enrolled": True,
        "enroll_speech_seconds": round(sess.enroll_speech_s, 2),
        "checks": [{k: v for k, v in c.items() if k != "at"} for c in sess.checks],
        "average_similarity": round(float(np.mean([c["similarity"] for c in scored])), 3) if scored else None,
        "flagged_count": len(flagged),
        "verdict": verdict,
        "thresholds": {"verified": VERIFIED_AT, "borderline": BORDERLINE_AT, "window_mismatch": WINDOW_MISMATCH_AT},
    }


def forget(session_id: str) -> None:
    _sessions.pop(session_id, None)


def is_enrolled(session_id: str) -> bool:
    return session_id in _sessions
