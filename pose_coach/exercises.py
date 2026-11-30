"""Exercise-specific form checks and repetition state machines."""

from __future__ import annotations

from dataclasses import dataclass, field
import math
from typing import Any

from .angles import (
    angle_degrees_with_aspect,
    angle_from_vertical_with_aspect,
    signed_angle_from_vertical_with_aspect,
)

# MediaPipe Pose landmark indexes.
LEFT_SHOULDER, RIGHT_SHOULDER = 11, 12
LEFT_ELBOW, RIGHT_ELBOW = 13, 14
LEFT_WRIST, RIGHT_WRIST = 15, 16
LEFT_HIP, RIGHT_HIP = 23, 24
LEFT_KNEE, RIGHT_KNEE = 25, 26
LEFT_ANKLE, RIGHT_ANKLE = 27, 28

MIN_VISIBILITY = 0.35
ARM_VISIBILITY_GRACE_FRAMES = 4
TORSO_LEAN_FEEDBACK_ANGLE = 30.0
TORSO_TILT_MOVEMENT_MARGIN = 20.0


@dataclass(frozen=True)
class ExerciseThresholds:
    """Per-session angle and stability settings for rep detection."""

    curl_flexed_angle: float = 75.0
    curl_extended_angle: float = 145.0
    squat_bottom_angle: float = 105.0
    squat_standing_angle: float = 155.0
    torso_movement_margin: float = 0.25
    torso_tilt_movement_margin: float = TORSO_TILT_MOVEMENT_MARGIN

    def __post_init__(self) -> None:
        angle_values = (
            self.curl_flexed_angle,
            self.curl_extended_angle,
            self.squat_bottom_angle,
            self.squat_standing_angle,
        )
        if not all(
            math.isfinite(value) and 0.0 <= value <= 180.0
            for value in angle_values
        ):
            raise ValueError("Exercise angle thresholds must be finite values from 0 to 180.")
        if self.curl_flexed_angle >= self.curl_extended_angle:
            raise ValueError("Curl flexed angle must be below the extended angle.")
        if self.squat_bottom_angle >= self.squat_standing_angle:
            raise ValueError("Squat bottom angle must be below the standing angle.")
        if (
            not math.isfinite(self.torso_movement_margin)
            or not 0.0 <= self.torso_movement_margin <= 0.5
        ):
            raise ValueError("Torso movement margin must be between 0 and 0.5.")
        if (
            not math.isfinite(self.torso_tilt_movement_margin)
            or not 0.0 <= self.torso_tilt_movement_margin <= 90.0
        ):
            raise ValueError("Torso tilt movement margin must be between 0 and 90 degrees.")


@dataclass
class CurlArmState:
    """Independent, torso-gated curl counter for one arm."""

    reps: int = 0
    phase: str = "Find extension"
    endpoint: str | None = None
    cycle_active: bool = False
    cycle_saw_flexion: bool = False
    cycle_valid: bool = False
    torso_origin: tuple[float, float] | None = None
    torso_reference_length: float | None = None
    torso_origin_tilt: float | None = None
    torso_rejected_this_frame: bool = False
    visibility_miss_frames: int = 0

    def interrupt(self) -> None:
        """Cancel an incomplete curl after a lost or invalid pose."""
        self.phase = "Find extension"
        self.endpoint = None
        self.visibility_miss_frames = 0
        self.torso_rejected_this_frame = False
        self._clear_cycle()

    def _clear_cycle(self) -> None:
        self.cycle_active = False
        self.cycle_saw_flexion = False
        self.cycle_valid = False
        self.torso_origin = None
        self.torso_reference_length = None
        self.torso_origin_tilt = None

    def _begin_cycle(
        self,
        torso_center: tuple[float, float] | None,
        torso_length: float | None,
        torso_tilt: float | None,
    ) -> None:
        self.cycle_active = True
        self.cycle_saw_flexion = False
        self.torso_origin = torso_center
        self.torso_reference_length = torso_length
        self.torso_origin_tilt = torso_tilt
        self.cycle_valid = (
            torso_center is not None
            and torso_length is not None
            and math.isfinite(torso_length)
            and torso_length > 1e-6
            and torso_tilt is not None
            and math.isfinite(torso_tilt)
        )

    def _observe_torso(
        self,
        torso_center: tuple[float, float] | None,
        torso_length: float | None,
        torso_tilt: float | None,
        movement_margin: float,
        tilt_movement_margin: float,
    ) -> None:
        if not self.cycle_active:
            return
        if (
            not self.cycle_valid
            or self.torso_origin is None
            or self.torso_reference_length is None
            or self.torso_origin_tilt is None
            or torso_center is None
            or torso_length is None
            or torso_tilt is None
            or not all(math.isfinite(value) for value in (*torso_center, torso_length, torso_tilt))
        ):
            self.cycle_valid = False
            return

        displacement = math.hypot(
            torso_center[0] - self.torso_origin[0],
            torso_center[1] - self.torso_origin[1],
        )
        orientation_change = abs(torso_tilt - self.torso_origin_tilt)
        if (
            displacement > movement_margin * self.torso_reference_length
            or orientation_change > tilt_movement_margin
        ):
            self.cycle_valid = False

    def update(
        self,
        raw_angle: float,
        torso_center: tuple[float, float] | None,
        torso_length: float | None,
        torso_tilt: float | None,
        thresholds: ExerciseThresholds,
    ) -> float:
        """Advance the curl state and count on its first full-cycle endpoint."""
        self.torso_rejected_this_frame = False
        # Use this frame's measured angle for both endpoint decisions and the
        # displayed readout so a clear flex and extension count immediately.
        target = (
            "extended" if raw_angle >= thresholds.curl_extended_angle
            else "flexed" if raw_angle <= thresholds.curl_flexed_angle
            else None
        )

        if self.endpoint is None:
            if target == "extended":
                self.endpoint = "extended"
                self.phase = "Extended"
                self._begin_cycle(torso_center, torso_length, torso_tilt)
            elif target == "flexed":
                # Tracking may start after the arm has already bent (for
                # example, while turning side-on). Count its first later
                # extension after observing one flexed frame.
                self.endpoint = "flexed"
                self.phase = "Flexed"
                self._begin_cycle(torso_center, torso_length, torso_tilt)
                self.cycle_saw_flexion = True
                self.torso_rejected_this_frame = not self.cycle_valid
            else:
                self.phase = "Find extension"
            return raw_angle

        if self.endpoint == "extended":
            if target == "extended":
                self.phase = "Extended"
                # Refresh the torso baseline while the arm is extended so the
                # stability check covers the whole curl, including its start.
                self._begin_cycle(torso_center, torso_length, torso_tilt)
                return raw_angle

            if not self.cycle_active:
                self._begin_cycle(torso_center, torso_length, torso_tilt)
            else:
                self._observe_torso(
                    torso_center,
                    torso_length,
                    torso_tilt,
                    thresholds.torso_movement_margin,
                    thresholds.torso_tilt_movement_margin,
                )
            if target == "flexed":
                self.endpoint = "flexed"
                self.cycle_saw_flexion = True
                self.phase = "Flexed"
            else:
                self.phase = "Moving"
            self.torso_rejected_this_frame = self.cycle_active and not self.cycle_valid
            return raw_angle

        self._observe_torso(
            torso_center,
            torso_length,
            torso_tilt,
            thresholds.torso_movement_margin,
            thresholds.torso_tilt_movement_margin,
        )
        self.torso_rejected_this_frame = self.cycle_active and not self.cycle_valid
        if target == "extended":
            if self.cycle_active and self.cycle_saw_flexion:
                if self.cycle_valid:
                    self.reps += 1
                else:
                    self.torso_rejected_this_frame = True
            self.endpoint = "extended"
            self.phase = "Extended"
            self._clear_cycle()
        elif target == "flexed":
            self.phase = "Flexed"
        else:
            self.phase = "Moving"
        return raw_angle


@dataclass
class ExerciseState:
    """All movement state is owned by one user's WebRTC processor."""

    exercise: str
    reps: int = 0
    phase: str = "Ready"
    feedback: list[str] = field(default_factory=lambda: ["Position yourself in frame"])
    angles: dict[str, float] = field(default_factory=dict)
    arm_reps: dict[str, int] = field(default_factory=lambda: {"Left": 0, "Right": 0})
    arm_phases: dict[str, str] = field(
        default_factory=lambda: {"Left": "Find extension", "Right": "Find extension"}
    )
    arm_states: dict[str, CurlArmState] = field(
        default_factory=lambda: {"Left": CurlArmState(), "Right": CurlArmState()}
    )
    torso_side: str | None = None
    squat_side: str | None = None
    _entered_bottom: bool = False

    def reset(self) -> None:
        self.reps = 0
        self.phase = "Ready"
        self.feedback = ["Position yourself in frame"]
        self.angles.clear()
        self.arm_reps = {"Left": 0, "Right": 0}
        self.arm_phases = {"Left": "Find extension", "Right": "Find extension"}
        self.arm_states = {"Left": CurlArmState(), "Right": CurlArmState()}
        self.torso_side = None
        self.squat_side = None
        self._entered_bottom = False

    def interrupt(self) -> None:
        """Clear partial repetitions while preserving completed counts."""
        for arm_state in self.arm_states.values():
            arm_state.interrupt()
        self.arm_phases = {"Left": "Find extension", "Right": "Find extension"}
        self.angles.clear()
        self._entered_bottom = False


def _point(landmarks: list[Any], index: int) -> tuple[float, float]:
    item = landmarks[index]
    return float(item.x), float(item.y)


def _visibility(landmarks: list[Any], indexes: tuple[int, ...]) -> float:
    return min(float(getattr(landmarks[i], "visibility", 0.0)) for i in indexes)


def _best_side(
    landmarks: list[Any], chains: dict[str, tuple[int, ...]]
) -> tuple[str, tuple[int, ...], float]:
    return max(
        ((name, chain, _visibility(landmarks, chain)) for name, chain in chains.items()),
        key=lambda row: row[2],
    )


def _torso_measure(
    state: ExerciseState,
    landmarks: list[Any],
    min_visibility: float,
    aspect_ratio: float,
) -> tuple[tuple[float, float], float, float] | None:
    torso_chains = {
        "Left": (LEFT_SHOULDER, LEFT_HIP),
        "Right": (RIGHT_SHOULDER, RIGHT_HIP),
    }
    if state.torso_side is not None:
        selected_chain = torso_chains[state.torso_side]
        if _visibility(landmarks, selected_chain) < min_visibility:
            # Reacquire the other shoulder/hip chain if the selected one drops
            # out. One side can be occluded by the arm without losing the torso.
            state.torso_side = None
    if state.torso_side is None:
        side, _, visibility = _best_side(landmarks, torso_chains)
        if visibility >= min_visibility:
            state.torso_side = side
    if state.torso_side is None:
        return None

    chain = torso_chains[state.torso_side]
    if _visibility(landmarks, chain) < min_visibility:
        return None

    visible_pairs = [
        pair
        for pair in torso_chains.values()
        if _visibility(landmarks, pair) >= min_visibility
    ]
    if len(visible_pairs) > 1:
        shoulder_points = [_point(landmarks, pair[0]) for pair in visible_pairs]
        hip_points = [_point(landmarks, pair[1]) for pair in visible_pairs]
        shoulder = (
            sum(point[0] for point in shoulder_points) / len(shoulder_points),
            sum(point[1] for point in shoulder_points) / len(shoulder_points),
        )
        hip = (
            sum(point[0] for point in hip_points) / len(hip_points),
            sum(point[1] for point in hip_points) / len(hip_points),
        )
    else:
        shoulder = _point(landmarks, chain[0])
        hip = _point(landmarks, chain[1])
    shoulder_x, shoulder_y = shoulder[0] * aspect_ratio, shoulder[1]
    hip_x, hip_y = hip[0] * aspect_ratio, hip[1]
    torso_length = math.hypot(hip_x - shoulder_x, hip_y - shoulder_y)
    torso_tilt = signed_angle_from_vertical_with_aspect(
        shoulder, hip, aspect_ratio
    )
    if torso_length <= 1e-6 or not math.isfinite(torso_tilt):
        return None
    # Use the hip center as the position anchor. Raising or flexing an arm can
    # move shoulder landmarks even when the trunk stays still; anchoring drift
    # at the hips prevents that arm motion from looking like torso sway.
    center = (hip_x, hip_y)
    return center, torso_length, torso_tilt


def update_exercise(
    state: ExerciseState,
    landmarks: list[Any],
    aspect_ratio: float = 1.0,
    thresholds: ExerciseThresholds | None = None,
    measurement_landmarks: list[Any] | None = None,
) -> None:
    """Update feedback and rep counts from one pose in normalized coordinates."""
    settings = thresholds or ExerciseThresholds()
    measurements = measurement_landmarks if measurement_landmarks is not None else landmarks
    if state.exercise == "Bicep Curl":
        _update_curl(state, landmarks, measurements, aspect_ratio, settings)
    else:
        _update_squat(state, landmarks, measurements, aspect_ratio, settings)


def _update_curl(
    state: ExerciseState,
    landmarks: list[Any],
    measurement_landmarks: list[Any],
    aspect_ratio: float,
    thresholds: ExerciseThresholds,
) -> None:
    sides = {
        "Left": (LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST),
        "Right": (RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST),
    }
    state.angles = {}
    feedback: list[str] = []
    torso = _torso_measure(
        state,
        landmarks,
        MIN_VISIBILITY,
        aspect_ratio,
    )
    torso_center, torso_length, torso_tilt = (
        torso if torso is not None else (None, None, None)
    )
    torso_is_valid = torso is not None
    if torso_tilt is not None:
        state.angles["Torso tilt"] = abs(torso_tilt)
        if abs(torso_tilt) > TORSO_LEAN_FEEDBACK_ANGLE:
            feedback.append("Stand tall; avoid leaning back")

    visible_arms = 0
    for side, chain in sides.items():
        arm_state = state.arm_states[side]
        if _visibility(landmarks, chain) < MIN_VISIBILITY:
            arm_state.visibility_miss_frames += 1
            arm_state.torso_rejected_this_frame = False
            if arm_state.visibility_miss_frames > ARM_VISIBILITY_GRACE_FRAMES:
                arm_state.interrupt()
            state.arm_phases[side] = "Not visible"
            continue

        arm_state.visibility_miss_frames = 0
        visible_arms += 1
        shoulder, elbow, wrist = map(
            lambda i: _point(measurement_landmarks, i), chain
        )
        raw_angle = angle_degrees_with_aspect(
            shoulder, elbow, wrist, aspect_ratio
        )
        if not math.isfinite(raw_angle):
            arm_state.interrupt()
            state.arm_phases[side] = "Hold still"
            continue

        arm_state.update(
            raw_angle,
            torso_center if torso_is_valid else None,
            torso_length if torso_is_valid else None,
            torso_tilt if torso_is_valid else None,
            thresholds,
        )
        # Show the same current measurement used by the endpoint checks so
        # the angle readout cannot disagree with a threshold crossing.
        state.angles[f"{side} elbow"] = raw_angle
        state.arm_reps[side] = arm_state.reps
        state.arm_phases[side] = arm_state.phase

        if arm_state.torso_rejected_this_frame:
            feedback.append(f"{side}: keep your torso steady through the curl")
        elif arm_state.phase == "Find extension":
            feedback.append(f"{side}: extend your arm to begin tracking")
        elif arm_state.phase == "Flexed":
            feedback.append(f"{side}: extend your arm to complete the curl")
        elif arm_state.phase == "Extended":
            feedback.append(f"{side}: curl up; keep your elbow steady")

    state.reps = sum(arm_state.reps for arm_state in state.arm_states.values())
    state.phase = (
        "Tracking both arms"
        if visible_arms == 2
        else "Tracking one arm" if visible_arms == 1 else "Find arms"
    )
    if visible_arms == 0:
        feedback = ["Keep one shoulder, elbow and wrist visible"]
    elif torso_tilt is not None and abs(torso_tilt) > TORSO_LEAN_FEEDBACK_ANGLE:
        feedback = ["Stand tall; avoid leaning back"]
    elif torso is None and any(arm_state.cycle_active for arm_state in state.arm_states.values()):
        feedback.insert(0, "Keep one shoulder and hip visible; torso motion is not trackable")
    state.feedback = feedback[:2] or ["Good form—complete one flex and one extension"]


def _update_squat(
    state: ExerciseState,
    landmarks: list[Any],
    measurement_landmarks: list[Any],
    aspect_ratio: float,
    thresholds: ExerciseThresholds,
) -> None:
    sides = {
        "Left": (LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE),
        "Right": (RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE),
    }
    if state.squat_side is None:
        side, chain, visible = _best_side(landmarks, sides)
        if visible >= MIN_VISIBILITY:
            state.squat_side = side
    else:
        side = state.squat_side
        chain = sides[side]
        visible = _visibility(landmarks, chain)

    if state.squat_side is None or visible < MIN_VISIBILITY:
        state._entered_bottom = False
        state.phase = "Find your full body"
        state.squat_side = None
        state.feedback = ["Keep the same side visible through each squat; a lost track cancels the partial rep."]
        return

    shoulder, hip, knee, ankle = map(
        lambda i: _point(measurement_landmarks, i), chain
    )
    knee_angle = angle_degrees_with_aspect(hip, knee, ankle, aspect_ratio)
    hip_angle = angle_degrees_with_aspect(shoulder, hip, knee, aspect_ratio)
    trunk_tilt = angle_from_vertical_with_aspect(shoulder, hip, aspect_ratio)
    if not all(math.isfinite(value) for value in (knee_angle, hip_angle, trunk_tilt)):
        state._entered_bottom = False
        state.phase = "Hold still"
        state.feedback = ["Keep your shoulder, hip, knee and ankle separated and visible"]
        return

    state.angles = {"Knee": knee_angle, "Hip": hip_angle, "Torso tilt": trunk_tilt}
    messages: list[str] = []
    if trunk_tilt > 65:
        messages.append("Keep your chest lifted")

    if knee_angle <= thresholds.squat_bottom_angle:
        state.phase = "Bottom"
        state._entered_bottom = True
        if hip[1] < knee[1]:
            messages.append("Try a little more depth if comfortable")
    elif knee_angle >= thresholds.squat_standing_angle:
        state.phase = "Standing"
        if state._entered_bottom:
            state.reps += 1
            state._entered_bottom = False
            state.squat_side = None
    else:
        state.phase = "Descending" if not state._entered_bottom else "Rising"

    if not messages:
        if knee_angle > thresholds.squat_bottom_angle and not state._entered_bottom:
            messages.append("Sit hips back and bend your knees")
        elif knee_angle < thresholds.squat_standing_angle:
            messages.append("Drive up through your feet")
        else:
            messages.append("Good stance—begin your squat")
    state.feedback = messages
