"""Per-session frame callback for Streamlit WebRTC."""

from __future__ import annotations

import threading
import time

import av
import cv2
import numpy as np

from .exercises import ExerciseState, update_exercise
from .pose import LandmarkSmoother, PoseDetector, draw_pose, draw_status


class WorkoutProcessor:
    """Owns one user's exercise state while the WebRTC stream is active."""

    def __init__(self, exercise: str, detector: PoseDetector):
        self.exercise_state = ExerciseState(exercise=exercise)
        self.detector = detector
        self.lock = threading.Lock()
        self.landmark_smoother = LandmarkSmoother()

    def reset(self) -> None:
        with self.lock:
            self.exercise_state.reset()

    def __call__(self, frame: av.VideoFrame) -> av.VideoFrame:
        image = frame.to_ndarray(format="bgr24")
        # Smaller inference frames keep browser streaming responsive on CPU.
        height, width = image.shape[:2]
        if width > 720:
            new_height = int(height * 720 / width)
            image = cv2.resize(image, (720, new_height), interpolation=cv2.INTER_AREA)
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        landmarks = self.detector.detect(rgb)
        with self.lock:
            if landmarks:
                stable_landmarks = self.landmark_smoother.apply(landmarks)
                update_exercise(self.exercise_state, stable_landmarks, now=time.monotonic())
                draw_pose(image, stable_landmarks)
            else:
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
