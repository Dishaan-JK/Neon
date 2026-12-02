"""Form checks and repetition state machines for the root Python coach.

``stream.WorkoutProcessor`` calls ``update_exercise`` once per detected frame.
That dispatcher routes to curl, seated tricep, or squat logic below. Geometry
comes from ``angles``; MediaPipe landmark indices are named here so all exercise
rules share the same point mapping. ``ExerciseState`` and ``CurlArmState`` own
per-session state; the loop bodies below advance that state from one frame to
the next and preserve completed counts when a partial movement is interrupted.
"""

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
SEATED_OVERHEAD_TRICEP_EXTENSION = "Seated Overhead Dumbbell Tricep Extension"
LEFT_SHOULDER, RIGHT_SHOULDER = 11, 12
LEFT_ELBOW, RIGHT_ELBOW = 13, 14
LEFT_WRIST, RIGHT_WRIST = 15, 16
LEFT_HIP, RIGHT_HIP = 23, 24
LEFT_KNEE, RIGHT_KNEE = 25, 26
LEFT_ANKLE, RIGHT_ANKLE = 27, 28
LEFT_FOOT_INDEX, RIGHT_FOOT_INDEX = 31, 32

HEAD_HEIGHT_LANDMARKS = (0, 2, 5, 7, 8)
ARM_HEIGHT_LANDMARKS = {
    "Left": (LEFT_ELBOW, LEFT_WRIST, (17, 19, 21)),
    "Right": (RIGHT_ELBOW, RIGHT_WRIST, (18, 20, 22)),
}
TRICEP_ARM_CHAINS = {
    "Left": (LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST),
    "Right": (RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST),
}
TORSO_SIDE_CHAINS = {
    "Left": (LEFT_SHOULDER, LEFT_HIP),
    "Right": (RIGHT_SHOULDER, RIGHT_HIP),
}
SQUAT_SIDE_CHAINS = {
    "Left": (LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE),
    "Right": (RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE),
}
SQUAT_HEIGHT_POINTS = {
    "left": (LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE, LEFT_FOOT_INDEX),
    "right": (RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE, RIGHT_FOOT_INDEX),
}

MIN_VISIBILITY = 0.35
ARM_VISIBILITY_GRACE_FRAMES = 4
TORSO_LEAN_FEEDBACK_ANGLE = 30.0
TORSO_TILT_MOVEMENT_MARGIN = 20.0
TRICEP_MAX_TORSO_TILT = 35.0
TRICEP_ENDPOINT_CONFIRMATION_FRAMES = 3
TRICEP_REFERENCE_SCALE = 4.0
SQUAT_MAX_TRUNK_TILT = 55.0
SQUAT_HEIGHT_ORDER_TOLERANCE = 0.24
SQUAT_ARM_HEIGHT_TOLERANCE = 0.18


@dataclass(frozen=True)
class ExerciseThresholds:
    """Per-session angle and stability settings for rep detection."""

    curl_flexed_angle: float = 75.0
    curl_extended_angle: float = 145.0
    tricep_flexed_angle: float = 100.0
    tricep_extended_angle: float = 150.0
    squat_bottom_angle: float = 105.0
    squat_standing_angle: float = 155.0
    torso_movement_margin: float = 0.25
    torso_tilt_movement_margin: float = TORSO_TILT_MOVEMENT_MARGIN

    def __post_init__(self) -> None:
        """Reject impossible thresholds before they reach frame-by-frame logic."""
        angle_values = (
            self.curl_flexed_angle,
            self.curl_extended_angle,
            self.tricep_flexed_angle,
            self.tricep_extended_angle,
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
        if self.tricep_flexed_angle >= self.tricep_extended_angle:
            raise ValueError("Tricep flexed angle must be below the extended angle.")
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
    """Torso-gated high-flex-high elbow counter for one arm."""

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
    flexed_candidate_frames: int = 0
    extended_candidate_frames: int = 0

    def interrupt(self) -> None:
        """Cancel an incomplete elbow cycle after a lost or invalid pose."""
        self.phase = "Find extension"
        self.endpoint = None
        self.visibility_miss_frames = 0
        self.flexed_candidate_frames = 0
        self.extended_candidate_frames = 0
        self.torso_rejected_this_frame = False
        self._clear_cycle()

    def _clear_cycle(self) -> None:
        """Discard the current movement baseline while retaining rep totals."""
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
        """Capture torso position and tilt at an extended endpoint."""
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
        """Invalidate a rep cycle if torso displacement or lean exceeds limits."""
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
        *,
        flexed_angle: float | None = None,
        extended_angle: float | None = None,
        allow_flexed_start: bool = True,
        flexed_confirmation_frames: int = 1,
        extended_confirmation_frames: int = 1,
    ) -> float:
        """Advance an elbow cycle and count on its first high-angle return."""
        # Consecutive endpoint candidates suppress single-frame threshold noise.
        self.torso_rejected_this_frame = False
        flexed_limit = (
            thresholds.curl_flexed_angle
            if flexed_angle is None
            else flexed_angle
        )
        extended_limit = (
            thresholds.curl_extended_angle
            if extended_angle is None
            else extended_angle
        )
        # Use this frame's measured angle for endpoint decisions and the
        # displayed readout; callers can require stable consecutive frames.
        target = (
            "extended" if raw_angle >= extended_limit
            else "flexed" if raw_angle <= flexed_limit
            else None
        )
        if target == "flexed":
            self.flexed_candidate_frames += 1
            if self.flexed_candidate_frames < max(1, flexed_confirmation_frames):
                target = None
        else:
            self.flexed_candidate_frames = 0
        if target == "extended":
            self.extended_candidate_frames += 1
            if self.extended_candidate_frames < max(1, extended_confirmation_frames):
                target = None
        else:
            self.extended_candidate_frames = 0

        if self.endpoint is None:
            if target == "extended":
                self.endpoint = "extended"
                self.phase = "Extended"
                self._begin_cycle(torso_center, torso_length, torso_tilt)
            elif target == "flexed" and allow_flexed_start:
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
                # Refresh the torso baseline while the elbow is extended so
                # the stability check covers the whole movement from its start.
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
    tricep_arm_state: CurlArmState = field(default_factory=CurlArmState)
    tricep_side: str | None = None
    torso_side: str | None = None
    squat_side: str | None = None
    _entered_bottom: bool = False
    _squat_ready: bool = False

    def reset(self) -> None:
        """Reset counts, selected sides, feedback, and every partial movement."""
        self.reps = 0
        self.phase = "Ready"
        self.feedback = ["Position yourself in frame"]
        self.angles.clear()
        self.arm_reps = {"Left": 0, "Right": 0}
        self.arm_phases = {"Left": "Find extension", "Right": "Find extension"}
        self.arm_states = {"Left": CurlArmState(), "Right": CurlArmState()}
        self.tricep_arm_state = CurlArmState()
        self.tricep_side = None
        self.torso_side = None
        self.squat_side = None
        self._entered_bottom = False
        self._squat_ready = False

    def interrupt(self) -> None:
        """Clear partial repetitions while preserving completed counts."""
        # A gap cancels only pending cycles; completed workout progress survives.
        for arm_state in self.arm_states.values():
            arm_state.interrupt()
        self.tricep_arm_state.interrupt()
        self.tricep_side = None
        self.arm_phases = {"Left": "Find extension", "Right": "Find extension"}
        self.angles.clear()
        self._entered_bottom = False
        self._squat_ready = False


def _point(landmarks: list[Any], index: int) -> tuple[float, float]:
    """Read one landmark as a plain pair for geometry helpers."""
    item = landmarks[index]
    return float(item.x), float(item.y)


def _visibility(landmarks: list[Any], indexes: tuple[int, ...]) -> float:
    """Return the weakest confidence in a chain, since every joint is required."""
    return min(float(getattr(landmarks[i], "visibility", 0.0)) for i in indexes)


def _best_side(
    landmarks: list[Any], chains: dict[str, tuple[int, ...]]
) -> tuple[str, tuple[int, ...], float]:
    """Select the side with the strongest minimum confidence across its chain."""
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
    """Measure a stable shoulder/hip reference, reacquiring a visible side.

    When both sides are visible, their midpoint reduces one-sided landmark
    jitter. The hip center anchors movement so arm motion does not mimic sway.
    """
    torso_chains = TORSO_SIDE_CHAINS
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
    # Measurement points can be raw for immediate endpoint checks while the
    # separate display/smoothing points remain stable for confidence decisions.
    settings = thresholds or ExerciseThresholds()
    measurements = measurement_landmarks if measurement_landmarks is not None else landmarks
    if state.exercise == "Bicep Curl":
        _update_curl(state, landmarks, measurements, aspect_ratio, settings)
    elif state.exercise == SEATED_OVERHEAD_TRICEP_EXTENSION:
        _update_tricep_extension(state, landmarks, measurements, aspect_ratio, settings)
    elif state.exercise == "Squat":
        _update_squat(state, landmarks, measurements, aspect_ratio, settings)
    else:
        state.phase = "Unsupported exercise"
        state.feedback = ["Choose a supported exercise"]


def _update_curl(
    state: ExerciseState,
    landmarks: list[Any],
    measurement_landmarks: list[Any],
    aspect_ratio: float,
    thresholds: ExerciseThresholds,
) -> None:
    """Update both arm counters independently and combine them into total reps."""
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
    # Each arm has its own visibility grace period and high-flex-high cycle.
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


def _visible_landmark_point(
    landmarks: list[Any], index: int
) -> tuple[float, float] | None:
    """Return coordinates only when the point is in range and confident."""
    if index >= len(landmarks):
        return None
    landmark = landmarks[index]
    x, y = float(landmark.x), float(landmark.y)
    visibility = float(getattr(landmark, "visibility", 0.0))
    if (
        not math.isfinite(visibility)
        or visibility < MIN_VISIBILITY
        or not math.isfinite(x)
        or not math.isfinite(y)
    ):
        return None
    return x, y


def _visible_landmark_y(landmarks: list[Any], index: int) -> float | None:
    """Convenience accessor used by the vertical squat posture checks."""
    point = _visible_landmark_point(landmarks, index)
    return point[1] if point is not None else None


def _visible_head_points(landmarks: list[Any]) -> list[tuple[float, float]]:
    """Collect usable face points to estimate the top of the head."""
    return [
        point
        for index in HEAD_HEIGHT_LANDMARKS
        if (point := _visible_landmark_point(landmarks, index)) is not None
    ]


def _top_visible_head_y(landmarks: list[Any]) -> float | None:
    """Return the smallest image y among visible face points."""
    head_points = _visible_head_points(landmarks)
    return min((point[1] for point in head_points), default=None)


def _tricep_upper_torso_measure(
    landmarks: list[Any], aspect_ratio: float
) -> tuple[tuple[float, float], float, float, float, float, float] | None:
    """Estimate upper-body stability from head and shoulders only."""
    # This exercise deliberately avoids hip/leg dependency so seated framing works.
    head_points = _visible_head_points(landmarks)
    shoulders = [
        point
        for index in (LEFT_SHOULDER, RIGHT_SHOULDER)
        if (point := _visible_landmark_point(landmarks, index)) is not None
    ]
    if not head_points or not shoulders:
        return None

    head_center = (
        sum(point[0] for point in head_points) / len(head_points),
        sum(point[1] for point in head_points) / len(head_points),
    )
    shoulder_center = (
        sum(point[0] for point in shoulders) / len(shoulders),
        sum(point[1] for point in shoulders) / len(shoulders),
    )
    head_to_shoulders = math.hypot(
        (shoulder_center[0] - head_center[0]) * aspect_ratio,
        shoulder_center[1] - head_center[1],
    )
    torso_tilt = signed_angle_from_vertical_with_aspect(
        head_center, shoulder_center, aspect_ratio
    )
    if head_to_shoulders <= 1e-6 or not math.isfinite(torso_tilt):
        return None
    reference_length = head_to_shoulders * TRICEP_REFERENCE_SCALE
    center = (head_center[0] * aspect_ratio, head_center[1])
    return (
        center,
        reference_length,
        torso_tilt,
        min(point[1] for point in head_points),
        shoulder_center[1],
        head_to_shoulders,
    )


def _tricep_posture_feedback(
    head_top_y: float,
    shoulder_y: float,
    head_to_shoulders: float,
    torso_tilt: float,
) -> str | None:
    """Validate head-over-shoulders alignment without using hips or legs."""
    if shoulder_y <= head_top_y + 0.05 * head_to_shoulders:
        return "Keep your head above your shoulders"
    if abs(torso_tilt) > TRICEP_MAX_TORSO_TILT:
        return "Sit upright and keep your torso steady"
    return None


def _update_tricep_extension(
    state: ExerciseState,
    landmarks: list[Any],
    measurement_landmarks: list[Any],
    aspect_ratio: float,
    thresholds: ExerciseThresholds,
) -> None:
    """Track one visible arm and count only stable extended-bend-extended reps."""
    arm_state = state.tricep_arm_state
    if state.tricep_side is None:
        candidate_side, chain, visible = _best_side(landmarks, TRICEP_ARM_CHAINS)
        if visible >= MIN_VISIBILITY:
            state.tricep_side = candidate_side
    else:
        chain = TRICEP_ARM_CHAINS[state.tricep_side]
        visible = _visibility(landmarks, chain)

    if state.tricep_side is None or visible < MIN_VISIBILITY:
        if state.tricep_side is not None:
            arm_state.visibility_miss_frames += 1
            if arm_state.visibility_miss_frames > ARM_VISIBILITY_GRACE_FRAMES:
                arm_state.interrupt()
                state.tricep_side = None
        state.angles.clear()
        state.reps = arm_state.reps
        state.phase = "Find arm"
        state.feedback = ["Keep one shoulder, elbow and wrist visible"]
        return

    arm_state.visibility_miss_frames = 0
    torso = _tricep_upper_torso_measure(landmarks, aspect_ratio)
    if torso is None:
        arm_state.interrupt()
        state.angles.clear()
        state.reps = arm_state.reps
        state.phase = "Posture check"
        state.feedback = ["Keep your head and shoulders visible"]
        return

    (
        torso_center,
        torso_length,
        torso_tilt,
        head_top_y,
        shoulder_y,
        head_to_shoulders,
    ) = torso
    posture_error = _tricep_posture_feedback(
        head_top_y, shoulder_y, head_to_shoulders, torso_tilt
    )
    if posture_error is not None:
        arm_state.interrupt()
        state.angles.clear()
        state.reps = arm_state.reps
        state.phase = "Posture check"
        state.feedback = [posture_error]
        return

    shoulder, elbow, wrist = map(
        lambda index: _point(measurement_landmarks, index), chain
    )
    elbow_angle = angle_degrees_with_aspect(
        shoulder, elbow, wrist, aspect_ratio
    )
    if not math.isfinite(elbow_angle):
        arm_state.interrupt()
        state.angles.clear()
        state.reps = arm_state.reps
        state.phase = "Hold still"
        state.feedback = ["Keep your shoulder, elbow and wrist separated"]
        return

    elbow_y = _visible_landmark_y(landmarks, chain[1])
    if elbow_y is None:
        arm_state.interrupt()
        state.angles.clear()
        state.reps = arm_state.reps
        state.phase = "Posture check"
        state.feedback = ["Keep your elbow visible above your head"]
        return
    state.angles = {f"{state.tricep_side} elbow": elbow_angle}
    if (
        elbow_angle >= thresholds.tricep_extended_angle
        and elbow_y >= head_top_y
    ):
        arm_state.interrupt()
        state.reps = arm_state.reps
        state.phase = "Raise elbow"
        state.feedback = ["Lift your elbow above your head before each rep"]
        return

    previous_reps = arm_state.reps
    arm_state.update(
        elbow_angle,
        torso_center,
        torso_length,
        torso_tilt,
        thresholds,
        flexed_angle=thresholds.tricep_flexed_angle,
        extended_angle=thresholds.tricep_extended_angle,
        allow_flexed_start=False,
        flexed_confirmation_frames=TRICEP_ENDPOINT_CONFIRMATION_FRAMES,
        extended_confirmation_frames=TRICEP_ENDPOINT_CONFIRMATION_FRAMES,
    )
    state.reps = arm_state.reps
    if arm_state.torso_rejected_this_frame:
        state.feedback = ["Keep your torso still throughout the extension"]
    elif arm_state.reps > previous_reps:
        state.feedback = ["Rep complete; lower the dumbbell behind your head"]
    elif arm_state.phase == "Find extension":
        state.feedback = ["Start with your elbow extended overhead"]
    elif arm_state.endpoint == "extended":
        state.feedback = ["Bend your elbow and lower the dumbbell behind your head"]
    else:
        state.feedback = ["Extend your elbow overhead to finish the rep"]


def _squat_height_profile(
    landmarks: list[Any], side: str, torso_length: float
) -> tuple[dict[str, float | None], str | None]:
    """Measure visible squat landmarks below the top of the head.

    Heights are vertical image-space distances normalized by torso length; zero
    is the topmost visible face landmark and positive values are lower in frame.
    """
    # Normalizing heights by torso length makes ordering limits less dependent
    # on how far the person stands from the camera.
    if not math.isfinite(torso_length) or torso_length <= 1e-6:
        return {}, "Move farther into view so your posture can be measured"

    head_y = _top_visible_head_y(landmarks)
    if head_y is None:
        return {}, "Keep your head visible; the squat needs an upright height check"

    shoulder_index, hip_index, knee_index, ankle_index = SQUAT_SIDE_CHAINS[side]

    def height(y: float | None) -> float | None:
        return None if y is None else (y - head_y) / torso_length

    shoulder_y = _visible_landmark_y(landmarks, shoulder_index)
    hip_y = _visible_landmark_y(landmarks, hip_index)
    knee_y = _visible_landmark_y(landmarks, knee_index)
    ankle_y = _visible_landmark_y(landmarks, ankle_index)
    toe_index = LEFT_FOOT_INDEX if side == "Left" else RIGHT_FOOT_INDEX
    toe_y = _visible_landmark_y(landmarks, toe_index)
    if toe_y is None:
        return {}, "Keep your toes in view so the full body height order can be checked"

    profile = {
        "head": 0.0,
        "shoulders": height(shoulder_y),
        "hips": height(hip_y),
        "knees": height(knee_y),
        "thighs": (
            height((hip_y + knee_y) / 2)
            if hip_y is not None and knee_y is not None
            else None
        ),
        "calves": (
            height((knee_y + ankle_y) / 2)
            if knee_y is not None and ankle_y is not None
            else None
        ),
        "toes": height(toe_y),
    }
    visible_arm = False
    # Hand and finger heights detect floor-level poses that resemble a squat
    # knee angle but do not keep the body in an upright standing posture.
    for arm_side, (elbow_index, wrist_index, finger_indexes) in ARM_HEIGHT_LANDMARKS.items():
        arm_suffix = arm_side.lower()
        elbow_y = _visible_landmark_y(landmarks, elbow_index)
        wrist_y = _visible_landmark_y(landmarks, wrist_index)
        if elbow_y is not None and wrist_y is not None:
            visible_arm = True
            profile[f"{arm_suffix}_elbow"] = height(elbow_y)
            profile[f"{arm_suffix}_hand"] = height(wrist_y)
        for finger_index in finger_indexes:
            finger_y = _visible_landmark_y(landmarks, finger_index)
            if finger_y is not None:
                profile[f"{arm_suffix}_finger_{finger_index}"] = height(finger_y)
    if not visible_arm:
        return {}, "Keep one elbow and hand visible above your hips"

    # Add each visible side independently; partial visibility can still produce
    # useful warnings, while the selected tracking side drives the rep angle.
    for body_side, indexes in SQUAT_HEIGHT_POINTS.items():
        side_y = [
            _visible_landmark_y(landmarks, index) for index in indexes
        ]
        for label, y in zip(
            ("shoulder", "hip", "knee", "ankle", "toe"), side_y
        ):
            if y is not None:
                profile[f"{body_side}_{label}"] = height(y)
        shoulder_y, hip_y, knee_y, ankle_y, _ = side_y
        if hip_y is not None and knee_y is not None:
            profile[f"{body_side}_thigh"] = height((hip_y + knee_y) / 2)
        if knee_y is not None and ankle_y is not None:
            profile[f"{body_side}_calf"] = height((knee_y + ankle_y) / 2)
    return profile, None


def _squat_height_feedback(
    profile: dict[str, float | None], trunk_tilt: float
) -> str | None:
    """Reject reclined or height-inverted poses before they affect rep state."""
    if trunk_tilt > SQUAT_MAX_TRUNK_TILT:
        return "Stand upright; lying or reclined knee bends do not count as squats"

    shoulder = profile["shoulders"]
    hip = profile["hips"]
    thigh = profile["thighs"]
    calf = profile["calves"]
    toe = profile["toes"]
    if shoulder is None or hip is None or thigh is None or calf is None or toe is None:
        return "Keep your head, shoulder, hip, knee, ankle and toe visible"
    # Check every visible elbow/hand/finger point against head-to-knee bounds.
    for name, value in profile.items():
        if any(part in name for part in ("elbow", "hand", "finger")) and value is not None:
            arm_side = name.split("_", maxsplit=1)[0]
            arm_knee = profile.get(f"{arm_side}_knee", profile["knees"])
            if arm_knee is None:
                arm_knee = profile["knees"]
            if arm_knee is None:
                continue
            if (
                value < -SQUAT_ARM_HEIGHT_TOLERANCE
                or value > arm_knee + SQUAT_ARM_HEIGHT_TOLERANCE
            ):
                return "Keep your elbows and hands between head and knee height"

    # Validate both visible sides so a mirrored/lying pose cannot pass on the
    # strength of only the side selected for knee-angle tracking.
    for body_side in ("left", "right"):
        side_shoulder = profile.get(f"{body_side}_shoulder")
        side_hip = profile.get(f"{body_side}_hip")
        side_thigh = profile.get(f"{body_side}_thigh")
        side_calf = profile.get(f"{body_side}_calf")
        side_toe = profile.get(f"{body_side}_toe")
        if side_shoulder is not None and side_shoulder <= 0.02:
            return "Keep your head above both shoulders"
        if (
            side_shoulder is not None
            and side_hip is not None
            and side_hip <= side_shoulder + 0.12
        ):
            return "Keep your shoulders above your hips"
        if side_hip is not None and side_hip <= 0:
            return "Keep your head above your hips"
        if (
            side_hip is not None
            and side_toe is not None
            and side_toe <= side_hip + 0.10
        ):
            return "Keep your hips above your feet in an upright stance"
        if (
            side_hip is not None
            and side_thigh is not None
            and side_thigh < side_hip - SQUAT_HEIGHT_ORDER_TOLERANCE
        ):
            return "Keep your hips above your thighs while squatting"
        if (
            side_thigh is not None
            and side_calf is not None
            and side_calf < side_thigh - SQUAT_HEIGHT_ORDER_TOLERANCE
        ):
            return "Keep your thighs above your calves while squatting"
        if (
            side_calf is not None
            and side_toe is not None
            and side_toe < side_calf - SQUAT_HEIGHT_ORDER_TOLERANCE
        ):
            return "Keep your calves above your toes with both feet visible"
    return None


def _update_squat(
    state: ExerciseState,
    landmarks: list[Any],
    measurement_landmarks: list[Any],
    aspect_ratio: float,
    thresholds: ExerciseThresholds,
) -> None:
    """Count a squat only after a validated descent and return to standing."""
    sides = SQUAT_SIDE_CHAINS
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
        state._squat_ready = False
        state.phase = "Find your full body"
        state.squat_side = None
        state.feedback = ["Keep your head, arm, hip, knee, ankle and toes visible through each squat"]
        return

    shoulder, hip, knee, ankle = map(
        lambda i: _point(measurement_landmarks, i), chain
    )
    knee_angle = angle_degrees_with_aspect(hip, knee, ankle, aspect_ratio)
    hip_angle = angle_degrees_with_aspect(shoulder, hip, knee, aspect_ratio)
    posture_shoulder, posture_hip, _, _ = map(
        lambda i: _point(landmarks, i), chain
    )
    torso_length = math.hypot(
        (posture_hip[0] - posture_shoulder[0]) * aspect_ratio,
        posture_hip[1] - posture_shoulder[1],
    )
    trunk_tilt = angle_from_vertical_with_aspect(
        posture_shoulder, posture_hip, aspect_ratio
    )
    if not all(math.isfinite(value) for value in (knee_angle, hip_angle, trunk_tilt)):
        state._entered_bottom = False
        state._squat_ready = False
        state.phase = "Hold still"
        state.feedback = ["Keep your shoulder, hip, knee and ankle separated and visible"]
        return

    state.angles = {"Knee": knee_angle, "Hip": hip_angle, "Torso tilt": trunk_tilt}
    profile, profile_error = _squat_height_profile(landmarks, side, torso_length)
    posture_error = profile_error or _squat_height_feedback(profile, trunk_tilt)
    if posture_error is not None:
        state._entered_bottom = False
        state._squat_ready = False
        state.phase = "Posture check"
        state.feedback = [posture_error]
        return

    messages: list[str] = []

    # ``_squat_ready`` is armed only by standing; a first frame at depth cannot
    # count until the user has shown the standing endpoint and then descended.
    if knee_angle <= thresholds.squat_bottom_angle:
        if state._squat_ready:
            state.phase = "Bottom"
            state._entered_bottom = True
            if hip[1] < knee[1]:
                messages.append("Try a little more depth if comfortable")
        else:
            state.phase = "Stand to start"
            state._entered_bottom = False
            messages.append("Stand upright and straighten your legs before starting")
    elif knee_angle >= thresholds.squat_standing_angle:
        state.phase = "Standing"
        if state._entered_bottom and state._squat_ready:
            state.reps += 1
            state._entered_bottom = False
            state.squat_side = None
        state._squat_ready = True
    else:
        if state._squat_ready:
            state.phase = "Descending" if not state._entered_bottom else "Rising"
        else:
            state.phase = "Stand to start"

    if not messages:
        if not state._squat_ready:
            messages.append("Stand upright and straighten your legs before starting")
        elif knee_angle > thresholds.squat_bottom_angle and not state._entered_bottom:
            messages.append("Sit hips back and bend your knees")
        elif knee_angle < thresholds.squat_standing_angle:
            messages.append("Drive up through your feet")
        else:
            messages.append("Good stance—begin your squat")
    state.feedback = messages
