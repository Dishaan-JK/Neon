"""MediaPipe inference, landmark smoothing, and OpenCV visualization.

``stream.WorkoutProcessor`` uses ``ensure_model`` before constructing
``PoseDetector``. For each video frame it calls ``detect``; ``LandmarkSmoother``
reduces jitter before ``exercises.update_exercise`` consumes coordinates, and
``draw_pose``/``draw_status`` return visual feedback to the WebRTC stream.
Model location and digest rules live in the sibling ``model_asset`` module.
"""

from __future__ import annotations

from dataclasses import dataclass
import importlib
import shutil
import sys
import time
from pathlib import Path
from threading import Lock
from typing import Any
import urllib.request
import uuid
import weakref

import cv2
import numpy as np

from .angles import normalized_distance
from .model_asset import MIN_MODEL_SIZE, MODEL_PATH, MODEL_SHA256, is_valid_model, sha256_file


def _import_video_mediapipe() -> Any:
    """Import video-only MediaPipe without probing its unused audio backend.

    This temporary module-cache override avoids optional audio-device probing
    on headless hosts, then restores Python's normal import behavior in finally.
    """
    missing = object()
    cached_sounddevice = sys.modules.get("sounddevice", missing)
    if cached_sounddevice is missing:
        # MediaPipe eagerly imports an audio-recording module. This app only
        # processes browser video, and PortAudio probing can hang on headless
        # machines. Make that optional import unavailable during MediaPipe's
        # package initialization, then restore normal import behavior.
        sys.modules["sounddevice"] = None
    try:
        return importlib.import_module("mediapipe")
    finally:
        if cached_sounddevice is missing:
            sys.modules.pop("sounddevice", None)


mp = _import_video_mediapipe()

MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
    "pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
)

POSE_CONNECTIONS = (
    (11, 12), (11, 13), (13, 15), (12, 14), (14, 16),
    (11, 23), (12, 24), (23, 24), (23, 25), (25, 27), (27, 31),
    (24, 26), (26, 28), (28, 32), (27, 29), (28, 30), (29, 31), (30, 32),
    (0, 11), (0, 12),
)
UPPER_BODY_POSE_CONNECTIONS = tuple(
    (start, end)
    for start, end in POSE_CONNECTIONS
    if start < 23 and end < 23
)


def ensure_model() -> Path:
    """Return the pinned model, downloading and verifying it if needed.

    Uses path, minimum-size, and SHA-256 helpers from ``model_asset``. Download
    bytes go to a unique temporary file; only a fully verified file replaces the
    model, and exception cleanup removes the partial download.
    """
    if is_valid_model(MODEL_PATH):
        return MODEL_PATH
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = MODEL_PATH.with_name(f".{MODEL_PATH.name}.{uuid.uuid4().hex}.download")
    try:
        with urllib.request.urlopen(MODEL_URL, timeout=30) as response, temporary.open("wb") as output:
            shutil.copyfileobj(response, output)
        if temporary.stat().st_size < MIN_MODEL_SIZE:
            raise RuntimeError("Downloaded pose model is incomplete.")
        if sha256_file(temporary) != MODEL_SHA256:
            raise RuntimeError("Downloaded pose model failed SHA-256 verification.")
        temporary.replace(MODEL_PATH)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    return MODEL_PATH


class PoseDetector:
    """Own one serialized MediaPipe VIDEO landmarker for a workout stream."""

    def __init__(self, model_path: Path):
        """Configure one-person tracking and register cleanup for native state."""
        base_options = mp.tasks.BaseOptions(model_asset_path=str(model_path))
        options = mp.tasks.vision.PoseLandmarkerOptions(
            base_options=base_options,
            running_mode=mp.tasks.vision.RunningMode.VIDEO,
            num_poses=1,
            min_pose_detection_confidence=0.5,
            min_pose_presence_confidence=0.5,
            min_tracking_confidence=0.5,
        )
        self._landmarker = mp.tasks.vision.PoseLandmarker.create_from_options(options)
        self._lock = Lock()
        self._last_timestamp_ms = -1
        self._finalizer = weakref.finalize(self, self._landmarker.close)

    def detect(self, rgb_frame: np.ndarray) -> list[Any]:
        """Infer landmarks for a frame with monotonically increasing timestamps.

        The lock protects MediaPipe's native video tracker from simultaneous
        callbacks. Returning an empty list gives ``WorkoutProcessor`` one common
        no-person path instead of exposing MediaPipe result structures there.
        """
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb_frame))
        with self._lock:
            if not self._finalizer.alive:
                raise RuntimeError("Pose detector is closed.")
            timestamp_ms = time.monotonic_ns() // 1_000_000
            timestamp_ms = max(timestamp_ms, self._last_timestamp_ms + 1)
            self._last_timestamp_ms = timestamp_ms
            result = self._landmarker.detect_for_video(image, timestamp_ms)
        return result.pose_landmarks[0] if result.pose_landmarks else []

    def close(self) -> None:
        """Close the native landmarker once, safely alongside an active call."""
        with self._lock:
            if self._finalizer.alive:
                self._finalizer()


@dataclass
class SmoothedLandmark:
    x: float
    y: float
    z: float
    visibility: float
    draw_visibility: float


class LandmarkSmoother:
    """EMA smoothing with short landmark hold and jump rejection."""

    def __init__(self, alpha: float = 0.42, max_jump: float = 0.16, hold_frames: int = 4):
        self.alpha = alpha
        self.max_jump = max_jump
        self.hold_frames = hold_frames
        self.previous: list[SmoothedLandmark | None] = []
        self.missing_frames: list[int] = []

    def reset(self) -> None:
        """Forget temporal state after a tracking gap or settings change."""
        self.previous.clear()
        self.missing_frames.clear()

    def apply(self, landmarks: list[Any], aspect_ratio: float = 1.0) -> list[SmoothedLandmark]:
        """Smooth each point, reject suspect jumps, and briefly hold missed points.

        The index loop preserves MediaPipe landmark ordering. Confidence controls
        whether a measurement updates the EMA; the hold counter is bounded so a
        stale point cannot remain usable after a sustained occlusion.
        """
        if len(self.previous) != len(landmarks):
            self.previous = [None] * len(landmarks)
            self.missing_frames = [0] * len(landmarks)

        output: list[SmoothedLandmark] = []
        for index, raw in enumerate(landmarks):
            confidence = float(getattr(raw, "visibility", 0.0))
            previous = self.previous[index]
            if confidence >= 0.25:
                if previous is None:
                    smooth = SmoothedLandmark(float(raw.x), float(raw.y), float(raw.z), confidence, confidence)
                    accepted_confidence = confidence
                else:
                    jump = normalized_distance(
                        (previous.x, previous.y),
                        (float(raw.x), float(raw.y)),
                        aspect_ratio,
                    )
                    # A confident fast wrist can legitimately move quickly; reject
                    # only large low-confidence jumps caused by pose swaps.
                    if not np.isfinite(jump) or (jump > self.max_jump and confidence < 0.8):
                        smooth = SmoothedLandmark(previous.x, previous.y, previous.z, 0.0, previous.draw_visibility * 0.72)
                        accepted_confidence = 0.0
                    else:
                        adaptive_alpha = min(0.52, self.alpha + max(0.0, confidence - 0.65) * 0.28)
                        smooth = SmoothedLandmark(
                            adaptive_alpha * float(raw.x) + (1 - adaptive_alpha) * previous.x,
                            adaptive_alpha * float(raw.y) + (1 - adaptive_alpha) * previous.y,
                            adaptive_alpha * float(raw.z) + (1 - adaptive_alpha) * previous.z,
                            confidence,
                            confidence,
                        )
                        accepted_confidence = confidence
                self.missing_frames[index] = 0
                self.previous[index] = smooth
                output.append(SmoothedLandmark(smooth.x, smooth.y, smooth.z, accepted_confidence, smooth.draw_visibility))
            else:
                self.missing_frames[index] += 1
                if previous is not None and self.missing_frames[index] <= self.hold_frames:
                    draw_confidence = previous.draw_visibility * (0.72 ** self.missing_frames[index])
                    held = SmoothedLandmark(previous.x, previous.y, previous.z, confidence, draw_confidence)
                    output.append(held)
                    self.previous[index] = held
                else:
                    output.append(SmoothedLandmark(float(raw.x), float(raw.y), float(raw.z), confidence, confidence))
                    self.previous[index] = None
        return output


def draw_pose(
    frame: np.ndarray,
    landmarks: list[Any],
    *,
    upper_body_only: bool = False,
) -> np.ndarray:
    """Draw only sufficiently visible landmark connections onto ``frame``.

    ``upper_body_only`` is used by seated tricep tracking, which intentionally
    does not require hips or legs to be present in the camera image.
    """
    height, width = frame.shape[:2]
    points: dict[int, tuple[int, int]] = {}
    for index, lm in enumerate(landmarks):
        if upper_body_only and index >= 23:
            continue
        if float(getattr(lm, "draw_visibility", getattr(lm, "visibility", 0.0))) >= 0.35:
            points[index] = (int(lm.x * width), int(lm.y * height))
    connections = (
        UPPER_BODY_POSE_CONNECTIONS if upper_body_only else POSE_CONNECTIONS
    )
    # Draw an edge only when both endpoint indices survived visibility filtering.
    for start, end in connections:
        if start in points and end in points:
            cv2.line(frame, points[start], points[end], (63, 220, 170), 3, cv2.LINE_AA)
    # Draw points after edges so joints stay visible where several bones meet.
    for point in points.values():
        cv2.circle(frame, point, 5, (255, 215, 90), -1, cv2.LINE_AA)
        cv2.circle(frame, point, 7, (18, 27, 36), 1, cv2.LINE_AA)
    return frame


def draw_status(
    frame: np.ndarray,
    phase: str,
    reps: int,
    feedback: list[str],
    angles: dict[str, float],
    arm_reps: dict[str, int] | None = None,
) -> np.ndarray:
    """Render count, phase, concise feedback, and finite angle measurements."""
    height, width = frame.shape[:2]
    panel_height = min(170, max(140, height // 3))
    overlay = frame.copy()
    cv2.rectangle(overlay, (0, 0), (width, panel_height), (12, 22, 34), -1)
    cv2.addWeighted(overlay, 0.82, frame, 0.18, 0, frame)
    cv2.putText(frame, f"TOTAL  {reps}", (18, 34), cv2.FONT_HERSHEY_SIMPLEX, 0.76, (255, 255, 255), 2, cv2.LINE_AA)
    cv2.putText(frame, phase.upper()[:22], (width - 205, 34), cv2.FONT_HERSHEY_SIMPLEX, 0.56, (63, 220, 170), 2, cv2.LINE_AA)
    if arm_reps is not None:
        cv2.putText(
            frame,
            f"LEFT  {arm_reps.get('Left', 0)}        RIGHT  {arm_reps.get('Right', 0)}",
            (18, 64), cv2.FONT_HERSHEY_SIMPLEX, 0.58, (255, 215, 90), 2, cv2.LINE_AA,
        )
    y = 94
    # Limit overlay text to two short cues so it does not cover the camera view.
    for message in feedback[:2]:
        cv2.putText(frame, message[:66], (18, y), cv2.FONT_HERSHEY_SIMPLEX, 0.49, (232, 240, 246), 1, cv2.LINE_AA)
        y += 22
    if angles:
        label = "   ".join(f"{name}: {value:.0f}°" for name, value in angles.items() if np.isfinite(value))
        cv2.putText(frame, label[:100], (18, panel_height - 9), cv2.FONT_HERSHEY_SIMPLEX, 0.43, (170, 190, 205), 1, cv2.LINE_AA)
    return frame
