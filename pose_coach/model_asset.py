"""Locate and verify the pinned MediaPipe model used by ``pose_coach.pose``.

``ensure_model`` consumes this module's path and integrity checks before it
opens a model or replaces it with a download. The fixed digest ensures the
runtime never silently accepts a truncated or different model file.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "pose_landmarker_lite.task"
MODEL_SHA256 = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"
MIN_MODEL_SIZE = 1_000_000


def sha256_file(path: Path) -> str:
    """Hash a model incrementally so large assets do not load wholly in RAM.

    Called by ``is_valid_model`` and by ``pose.ensure_model`` after download.
    The loop ends only when ``read`` returns an empty byte string.
    """
    digest = hashlib.sha256()
    with path.open("rb") as model_file:
        for chunk in iter(lambda: model_file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_valid_model(path: Path) -> bool:
    """Require a regular, plausibly sized file with the pinned SHA-256 digest."""
    return (
        path.is_file()
        and path.stat().st_size >= MIN_MODEL_SIZE
        and sha256_file(path) == MODEL_SHA256
    )
