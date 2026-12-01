"""
Face biometrics — anti-impersonation guard that runs alongside the voice check.

Phase 1  Enrollment: while the candidate reads the voice calibration sentence, the
         browser captures several webcam frames. Each frame must contain exactly
         one usable face (size / sharpness / brightness checks); the aligned faces
         are embedded with SFace and averaged into an L2-normalised 128-d reference.
Phase 2  Live verification: during the interview the browser sends a frame every
         few seconds; it is embedded and compared with cosine similarity.

Models (OpenCV Zoo, run locally on CPU via OpenCV DNN — `python setup_voice_models.py`):
    YuNet  face_detection_yunet_2023mar.onnx    (MIT)         detection + 5 landmarks
    SFace  face_recognition_sface_2021dec.onnx  (Apache-2.0)  128-d face embedding

Thresholds — SFace's published same-identity cosine threshold is 0.363; webcam
pairs of the same person typically score 0.5-0.8, different people < 0.25:

    similarity ≥ 0.40          verified
    0.30 ≤ similarity < 0.40   borderline (pose, lighting, partial occlusion)
    similarity < 0.30          mismatch (low-quality frames: only below 0.20)
    2 consecutive mismatches   → flagged "face_mismatch" (one bad frame is never enough)
    > 1 face in frame          → flagged "multiple_faces"

Frames are never stored — only embeddings and scores, in memory, per session.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

import numpy as np

MODEL_DIR = Path(__file__).resolve().parent.parent / "voice_models" / "face"
DETECTOR_PATH = MODEL_DIR / "face_detection_yunet_2023mar.onnx"
RECOGNIZER_PATH = MODEL_DIR / "face_recognition_sface_2021dec.onnx"

VERIFIED_AT = 0.40
BORDERLINE_AT = 0.30
CLEAR_MISMATCH_AT = 0.20  # below this, even a low-quality frame counts as a mismatch
CONSECUTIVE_MISMATCHES_TO_FLAG = 2
MIN_ENROLL_FRAMES = 3
MIN_FACE_PX = 80          # face box shorter side, in pixels
MIN_SHARPNESS = 25.0      # variance of Laplacian on the face crop
MIN_BRIGHTNESS = 40.0
DETECT_SCORE = 0.8
MAX_SIDE = 960            # downscale big frames before detection
SESSION_TTL_S = 6 * 3600

_lock = threading.Lock()
_detector = None
_recognizer = None
_load_error: Optional[str] = None


# ─────────────────────────────────────────────────────────────────────────────
# Models
# ─────────────────────────────────────────────────────────────────────────────

def _load() -> None:
    global _detector, _recognizer, _load_error
    if _detector is not None or _load_error:
        return
    try:
        import cv2

        if not DETECTOR_PATH.exists() or not RECOGNIZER_PATH.exists():
            raise FileNotFoundError("face models missing — run `python setup_voice_models.py`")
        _detector = cv2.FaceDetectorYN.create(str(DETECTOR_PATH), "", (320, 320), DETECT_SCORE, 0.3, 5000)
        _recognizer = cv2.FaceRecognizerSF.create(str(RECOGNIZER_PATH), "")
    except Exception as e:  # noqa: BLE001
        _load_error = str(e)


def status() -> dict:
    with _lock:
        _load()
    return {"available": _detector is not None, "error": _load_error,
            "models": ["YuNet (2023mar)", "SFace (2021dec)"] if _detector is not None else []}


# ─────────────────────────────────────────────────────────────────────────────
# Image helpers
# ─────────────────────────────────────────────────────────────────────────────

def decode_image(data: bytes) -> np.ndarray:
    import cv2

    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("could not decode image (send JPEG or PNG)")
    h, w = img.shape[:2]
    scale = MAX_SIDE / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    return img


def _analyse(img: np.ndarray) -> dict:
    """Detect faces → {"status", "faces", "embedding"?, "quality"?, "reason"?}. Caller holds _lock."""
    import cv2

    _load()
    if _detector is None:
        raise RuntimeError(f"face models unavailable: {_load_error}")
    h, w = img.shape[:2]
    _detector.setInputSize((w, h))
    _, faces = _detector.detect(img)
    faces = [] if faces is None else [f for f in faces if f[14] >= DETECT_SCORE]
    if not faces:
        return {"status": "no_face", "faces": 0, "reason": "No face visible — look at the camera."}
    if len(faces) > 1:
        # Ignore tiny background faces (posters, far-away people) only if one face clearly dominates.
        areas = sorted((f[2] * f[3] for f in faces), reverse=True)
        if areas[1] > 0.25 * areas[0]:
            return {"status": "multiple_faces", "faces": len(faces), "reason": "More than one person is in the frame."}
    face = max(faces, key=lambda f: f[2] * f[3])
    fw, fh = float(face[2]), float(face[3])
    aligned = _recognizer.alignCrop(img, face)
    gray = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY)
    quality = {
        "face_px": int(min(fw, fh)),
        "sharpness": round(float(cv2.Laplacian(gray, cv2.CV_64F).var()), 1),
        "brightness": round(float(gray.mean()), 1),
        "detector_score": round(float(face[14]), 3),
    }
    problems = []
    if quality["face_px"] < MIN_FACE_PX:
        problems.append("move closer to the camera")
    if quality["sharpness"] < MIN_SHARPNESS:
        problems.append("hold still (image is blurry)")
    if quality["brightness"] < MIN_BRIGHTNESS:
        problems.append("add more light on your face")
    emb = _recognizer.feature(aligned).flatten().astype(np.float32)
    emb /= np.linalg.norm(emb) + 1e-9
    return {"status": "ok" if not problems else "low_quality", "faces": len(faces), "embedding": emb,
            "quality": quality, "reason": ("Please " + ", ".join(problems) + ".") if problems else ""}


def _classify(score: float) -> str:
    if score >= VERIFIED_AT:
        return "verified"
    if score >= BORDERLINE_AT:
        return "borderline"
    return "mismatch"


# ─────────────────────────────────────────────────────────────────────────────
# Sessions
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class FaceSession:
    reference: np.ndarray
    enroll_frames: int
    consistency: float
    created: float = field(default_factory=time.time)
    checks: list[dict] = field(default_factory=list)
    consecutive_mismatch: int = 0


_sessions: dict[str, FaceSession] = {}


def _gc() -> None:
    cutoff = time.time() - SESSION_TTL_S
    for sid in [s for s, v in _sessions.items() if v.created < cutoff]:
        _sessions.pop(sid, None)


def enroll(session_id: str, images: list[np.ndarray]) -> dict:
    """Phase 1 — build the reference face from frames captured during the voice calibration."""
    with _lock:
        _gc()
        usable, rejected = [], {"no_face": 0, "multiple_faces": 0, "low_quality": 0}
        reasons: list[str] = []
        for img in images:
            a = _analyse(img)
            if a["status"] == "ok":
                usable.append(a["embedding"])
            else:
                rejected[a["status"]] = rejected.get(a["status"], 0) + 1
                if a.get("reason"):
                    reasons.append(a["reason"])
        if rejected["multiple_faces"]:
            return {"enrolled": False, "frames_used": len(usable), "frames_total": len(images), "rejected": rejected,
                    "reason": "Another person appeared during calibration — only the candidate may be in the frame."}
        if len(usable) < MIN_ENROLL_FRAMES:
            hint = max(set(reasons), key=reasons.count) if reasons else "Keep your face centred in the camera."
            return {"enrolled": False, "frames_used": len(usable), "frames_total": len(images), "rejected": rejected,
                    "reason": f"Only {len(usable)} clear face frame(s) captured (need {MIN_ENROLL_FRAMES}). {hint}"}
        stack = np.stack(usable)
        reference = stack.mean(axis=0)
        reference /= np.linalg.norm(reference) + 1e-9
        # Every frame should agree with the average; a low minimum means two different faces were enrolled.
        consistency = float((stack @ reference).min())
        if consistency < VERIFIED_AT:
            return {"enrolled": False, "frames_used": len(usable), "frames_total": len(images), "rejected": rejected,
                    "consistency": round(consistency, 3),
                    "reason": "The captured frames don't look like the same person — keep only yourself in view and retry."}
        _sessions[session_id] = FaceSession(reference=reference, enroll_frames=len(usable), consistency=consistency)
        return {"enrolled": True, "frames_used": len(usable), "frames_total": len(images), "rejected": rejected,
                "consistency": round(consistency, 3),
                "quality": "good" if consistency >= 0.6 else "fair"}


def verify(session_id: str, img: np.ndarray, label: str = "") -> dict:
    """Phase 2 — compare one live frame with the enrolled face."""
    with _lock:
        sess = _sessions.get(session_id)
        if sess is None:
            return {"status": "not_enrolled", "flagged": False, "similarity": None}
        a = _analyse(img)
        result: dict
        if a["status"] in ("no_face", "multiple_faces"):
            result = {"status": a["status"], "similarity": None, "faces": a["faces"],
                      "flagged": a["status"] == "multiple_faces", "reason": a["reason"]}
            if a["status"] == "multiple_faces":
                sess.consecutive_mismatch = 0
        else:
            score = float(np.dot(sess.reference, a["embedding"]))
            status = _classify(score)
            # A low-quality frame near the threshold gets the benefit of the doubt; a clearly different
            # face (score < CLEAR_MISMATCH_AT) is a mismatch however small or blurry it is — otherwise an
            # impostor could avoid detection just by sitting further from the camera.
            if a["status"] == "low_quality" and status == "mismatch" and score >= CLEAR_MISMATCH_AT:
                status = "borderline"
            sess.consecutive_mismatch = sess.consecutive_mismatch + 1 if status == "mismatch" else 0
            flagged = sess.consecutive_mismatch >= CONSECUTIVE_MISMATCHES_TO_FLAG
            result = {"status": status, "similarity": round(score, 3), "faces": a["faces"], "flagged": flagged,
                      "consecutive_mismatches": sess.consecutive_mismatch, "quality": a.get("quality"),
                      "reason": "Face does not match the enrolled candidate." if flagged else a.get("reason", "")}
        sess.checks.append({**result, "label": label, "at": time.time()})
        if len(sess.checks) > 2000:
            sess.checks = sess.checks[-2000:]
        return result


def report(session_id: str) -> dict:
    sess = _sessions.get(session_id)
    if sess is None:
        return {"enrolled": False, "checks": 0, "verdict": "not_enrolled", "flagged_count": 0}
    scored = [c["similarity"] for c in sess.checks if c.get("similarity") is not None]
    flagged = [c for c in sess.checks if c.get("flagged")]
    no_face = sum(1 for c in sess.checks if c["status"] == "no_face")
    verdict = "review" if flagged else "verified" if scored else "no_checks"
    return {
        "enrolled": True,
        "enroll_frames": sess.enroll_frames,
        "enroll_consistency": round(sess.consistency, 3),
        "checks": len(sess.checks),
        "average_similarity": round(float(np.mean(scored)), 3) if scored else None,
        "min_similarity": round(float(np.min(scored)), 3) if scored else None,
        "flagged_count": len(flagged),
        "flag_events": [{"status": c["status"], "similarity": c.get("similarity"), "label": c.get("label", ""),
                         "seconds_into_session": round(c["at"] - sess.created)} for c in flagged][:50],
        "no_face_ratio": round(no_face / len(sess.checks), 3) if sess.checks else 0.0,
        "timeline": [{"t": round(c["at"] - sess.created), "s": c.get("similarity"), "st": c["status"]}
                     for c in sess.checks][-300:],
        "verdict": verdict,
        "thresholds": {"verified": VERIFIED_AT, "borderline": BORDERLINE_AT,
                       "consecutive_mismatches_to_flag": CONSECUTIVE_MISMATCHES_TO_FLAG},
    }


def forget(session_id: str) -> None:
    _sessions.pop(session_id, None)
