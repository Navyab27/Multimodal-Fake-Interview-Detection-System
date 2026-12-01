"""
Download the open-source voice + face models used by Alex's live voice and anti-impersonation features.

    python setup_voice_models.py            # ~760 MB into backend/voice_models/
    python setup_voice_models.py --small    # skip distil-small (uses whisper base.en only)

Uses `curl` on purpose: pip-system-certs/truststore can make Python HTTPS clients
recurse on some macOS setups. Files that already exist are skipped.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "voice_models"
HF = "https://huggingface.co/{repo}/resolve/main/{file}"

MODELS: dict[str, list[tuple[str, str]]] = {
    # Speaker verification — SpeechBrain ECAPA-TDNN trained on VoxCeleb (Apache-2.0)
    "ecapa": [(HF.format(repo="speechbrain/spkrec-ecapa-voxceleb", file=f), f) for f in (
        "hyperparams.yaml", "embedding_model.ckpt", "mean_var_norm_emb.ckpt", "classifier.ckpt", "label_encoder.txt",
    )],
    # Speech-to-text — faster-whisper base.en (MIT) — small fallback
    "whisper-base.en": [(HF.format(repo="Systran/faster-whisper-base.en", file=f), f) for f in (
        "config.json", "model.bin", "tokenizer.json", "vocabulary.txt",
    )],
    # Speech-to-text — distil-whisper small.en (MIT) — default, better technical vocabulary
    "whisper-distil-small.en": [(HF.format(repo="Systran/faster-distil-whisper-small.en", file=f), f) for f in (
        "config.json", "model.bin", "tokenizer.json", "vocabulary.json", "preprocessor_config.json",
    )],
    # Face verification (anti-impersonation) — OpenCV Zoo YuNet detector (MIT) + SFace recognizer (Apache-2.0)
    "face": [
        ("https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx",
         "face_detection_yunet_2023mar.onnx"),
        ("https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx",
         "face_recognition_sface_2021dec.onnx"),
    ],
    # Text-to-speech — Kokoro-82M ONNX (Apache-2.0)
    "kokoro": [
        ("https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx", "kokoro-v1.0.onnx"),
        ("https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin", "voices-v1.0.bin"),
    ],
}


def main() -> int:
    if not shutil.which("curl"):
        print("curl is required to download the models.")
        return 1
    skip = {"whisper-distil-small.en"} if "--small" in sys.argv else set()
    for folder, files in MODELS.items():
        if folder in skip:
            continue
        target = ROOT / folder
        target.mkdir(parents=True, exist_ok=True)
        for url, name in files:
            dest = target / name
            if dest.exists() and dest.stat().st_size > 0:
                print(f"  ✓ {folder}/{name}")
                continue
            print(f"  ↓ {folder}/{name}")
            result = subprocess.run(["curl", "-sSfL", "-o", str(dest), url])
            if result.returncode != 0:
                dest.unlink(missing_ok=True)
                print(f"    failed: {url}")
                return 1
    print(f"Voice models ready in {ROOT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
