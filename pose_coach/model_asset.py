"""Integrity checks for the bundled MediaPipe task model."""

from __future__ import annotations

import hashlib
from pathlib import Path

MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "pose_landmarker_lite.task"
MODEL_SHA256 = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"
MIN_MODEL_SIZE = 1_000_000


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as model_file:
        for chunk in iter(lambda: model_file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_valid_model(path: Path) -> bool:
    return (
        path.is_file()
        and path.stat().st_size >= MIN_MODEL_SIZE
        and sha256_file(path) == MODEL_SHA256
    )
