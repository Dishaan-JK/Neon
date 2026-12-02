"""Per-session video pipeline connecting WebRTC frames to pose and exercise logic.

``app.py`` creates one ``WorkoutProcessor`` per selected exercise and registers
it as the ``streamlit_webrtc`` frame callback. Each invocation calls
``PoseDetector.detect`` and ``update_exercise``, then renders overlays using
``pose.draw_pose`` and ``pose.draw_status``. The instance owns counters and
smoothing so concurrent browser sessions do not share workout state.
"""

from __future__ import annotations

import threading

import av
import cv2
import numpy as np

from .exercises import (
    SEATED_OVERHEAD_TRICEP_EXTENSION,
    ExerciseState,
    ExerciseThresholds,
    update_exercise,
)
from .pose import LandmarkSmoother, PoseDetector, draw_pose, draw_status


class WorkoutProcessor:
    """Owns one user's exercise state while the WebRTC stream is active."""

    def __init__(
        self,
        exercise: str,
        detector: PoseDetector,
        thresholds: ExerciseThresholds | None = None,
    ):
        """Create the stateful callback and its per-stream processing lock."""
        self.exercise_state = ExerciseState(exercise=exercise)
        self.detector = detector
        self.thresholds = thresholds or ExerciseThresholds()
        self.lock = threading.Lock()
        self.landmark_smoother = LandmarkSmoother()

    def reset(self) -> None:
        """Clear completed and partial reps plus temporal landmark history."""
        with self.lock:
            self.exercise_state.reset()
            self.landmark_smoother.reset()

    def update_thresholds(self, thresholds: ExerciseThresholds) -> None:
        """Apply UI settings and discard partial cycles affected by the change."""
        with self.lock:
            if thresholds != self.thresholds:
                self.exercise_state.interrupt()
                self.landmark_smoother.reset()
            self.thresholds = thresholds

    def __call__(self, frame: av.VideoFrame) -> av.VideoFrame:
        """Process one browser frame and return the same frame with coach overlays.

        The lock keeps reset/configuration changes from interleaving with a
        frame's inference and counter update. A missing pose interrupts partial
        movements so a rep cannot bridge a tracking gap.
        """
        image = frame.to_ndarray(format="bgr24")
        # Smaller inference frames keep browser streaming responsive on CPU.
        height, width = image.shape[:2]
        if width > 720:
            new_height = int(height * 720 / width)
            image = cv2.resize(image, (720, new_height), interpolation=cv2.INTER_AREA)
        aspect_ratio = image.shape[1] / image.shape[0]
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        with self.lock:
            # Keep reset/configuration atomic with the complete frame update.
            landmarks = self.detector.detect(rgb)
            if landmarks:
                stable_landmarks = self.landmark_smoother.apply(landmarks, aspect_ratio)
                update_exercise(
                    self.exercise_state,
                    stable_landmarks,
                    aspect_ratio=aspect_ratio,
                    thresholds=self.thresholds,
                    measurement_landmarks=landmarks,
                )
                draw_pose(
                    image,
                    stable_landmarks,
                    upper_body_only=(
                        self.exercise_state.exercise
                        == SEATED_OVERHEAD_TRICEP_EXTENSION
                    ),
                )
            else:
                self.landmark_smoother.reset()
                self.exercise_state.interrupt()
                self.exercise_state.phase = "No pose"
                self.exercise_state.feedback = ["Move into view; keep your full body visible"]
            draw_status(
                image,
                self.exercise_state.phase,
                self.exercise_state.reps,
                self.exercise_state.feedback,
                self.exercise_state.angles,
                self.exercise_state.arm_reps if self.exercise_state.exercise == "Bicep Curl" else None,
            )
        return av.VideoFrame.from_ndarray(image, format="bgr24")
