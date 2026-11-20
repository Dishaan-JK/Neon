"""Exercise-specific form checks and repetition state machines."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .angles import angle_degrees, angle_from_vertical

# MediaPipe Pose landmark indexes.
LEFT_SHOULDER, RIGHT_SHOULDER = 11, 12
LEFT_ELBOW, RIGHT_ELBOW = 13, 14
LEFT_WRIST, RIGHT_WRIST = 15, 16
LEFT_HIP, RIGHT_HIP = 23, 24
LEFT_KNEE, RIGHT_KNEE = 25, 26
LEFT_ANKLE, RIGHT_ANKLE = 27, 28


@dataclass
class CurlArmState:
    """Debounced rep state for one arm."""

    reps: int = 0
    phase: str = "Find extension"
    endpoint: str | None = None
    filtered_angle: float | None = None
    candidate: str | None = None
    candidate_since: float | None = None
    flexed_since: float | None = None

    def update(self, raw_angle: float, now: float) -> float:
        # Smooth pose-estimation jitter before applying angle thresholds.
        self.filtered_angle = (
            raw_angle if self.filtered_angle is None
            else 0.55 * raw_angle + 0.45 * self.filtered_angle
        )
        angle = self.filtered_angle

        # Wide hysteresis leaves a neutral band between the two endpoints.
        target = "extended" if angle >= 145 else "flexed" if angle <= 75 else None
        if target is None:
            self.candidate = None
            self.candidate_since = None
            if self.endpoint is not None:
                self.phase = "Moving"
            return angle

        if target != self.candidate:
            self.candidate = target
            self.candidate_since = now
            return angle

        # Require the endpoint for at least two camera samples at 30 fps.
        if self.candidate_since is None or now - self.candidate_since < 0.055:
            return angle

        if target == "extended":
            if self.endpoint == "flexed" and self.flexed_since is not None:
                # Reject tiny/noisy oscillations that cannot be a full curl.
                if now - self.flexed_since >= 0.18:
                    self.reps += 1
            self.endpoint = "extended"
            self.phase = "Extended"
            self.flexed_since = None
        elif self.endpoint == "extended":
            self.endpoint = "flexed"
            self.phase = "Flexed"
            self.flexed_since = now
        elif self.endpoint != "flexed":
            # A curl is only countable after an observed full extension.
            self.phase = "Find extension"
        return angle


@dataclass
class ExerciseState:
    """All movement state is owned by one user's WebRTC processor."""

    exercise: str
    reps: int = 0
    phase: str = "Ready"
    feedback: list[str] = field(default_factory=lambda: ["Position yourself in frame"])
    angles: dict[str, float] = field(default_factory=dict)
    arm_reps: dict[str, int] = field(default_factory=lambda: {"Left": 0, "Right": 0})
    arm_phases: dict[str, str] = field(default_factory=lambda: {"Left": "Find extension", "Right": "Find extension"})
    arm_states: dict[str, CurlArmState] = field(
        default_factory=lambda: {"Left": CurlArmState(), "Right": CurlArmState()}
    )
    _entered_bottom: bool = False

    def reset(self) -> None:
        self.reps = 0
        self.phase = "Ready"
        self.feedback = ["Position yourself in frame"]
        self.angles.clear()
        self.arm_reps = {"Left": 0, "Right": 0}
        self.arm_phases = {"Left": "Find extension", "Right": "Find extension"}
        self.arm_states = {"Left": CurlArmState(), "Right": CurlArmState()}
        self._entered_bottom = False


def _point(landmarks: list[Any], index: int) -> tuple[float, float]:
    item = landmarks[index]
    return float(item.x), float(item.y)


def _visibility(landmarks: list[Any], indexes: tuple[int, ...]) -> float:
    return min(float(getattr(landmarks[i], "visibility", 0.0)) for i in indexes)


def _best_side(landmarks: list[Any], chains: dict[str, tuple[int, ...]]) -> tuple[str, tuple[int, ...], float]:
    side, chain, score = max(
        ((name, chain, _visibility(landmarks, chain)) for name, chain in chains.items()),
        key=lambda row: row[2],
    )
    return side, chain, score


def update_exercise(
    state: ExerciseState,
    landmarks: list[Any],
    min_visibility: float = 0.35,
    now: float = 0.0,
) -> None:
    """Update form feedback and rep counts from one smoothed pose."""
    if state.exercise == "Bicep Curl":
        _update_curl(state, landmarks, min_visibility, now)
    else:
        _update_squat(state, landmarks, min_visibility)


def _update_curl(
    state: ExerciseState, landmarks: list[Any], min_visibility: float, now: float
) -> None:
    # Evaluate both arms independently. A hidden arm pauses its tracker; it
    # never borrows the other arm's angle, phase, or repetitions.
    sides = {
        "Left": (LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST),
        "Right": (RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST),
    }
    state.angles = {}
    feedback: list[str] = []
    visible_arms = 0
    for side, chain in sides.items():
        if _visibility(landmarks, chain) < min_visibility:
            state.arm_phases[side] = "Not visible"
            continue

        visible_arms += 1
        shoulder, elbow, wrist = map(lambda i: _point(landmarks, i), chain)
        angle = angle_degrees(shoulder, elbow, wrist)
        if angle != angle:  # NaN means a degenerate joint triangle.
            state.arm_phases[side] = "Hold still"
            continue

        arm_state = state.arm_states[side]
        angle = arm_state.update(angle, now)
        state.angles[f"{side} elbow"] = angle
        state.arm_reps[side] = arm_state.reps
        state.arm_phases[side] = arm_state.phase

        if arm_state.phase == "Find extension":
            feedback.append(f"{side}: extend your arm to begin tracking")
        elif arm_state.phase == "Flexed":
            feedback.append(f"{side}: lower your arm with control")
        elif arm_state.phase == "Extended":
            feedback.append(f"{side}: curl up; keep your elbow steady")

    state.reps = sum(state.arm_reps.values())
    state.phase = "Tracking both arms" if visible_arms == 2 else "Tracking one arm" if visible_arms == 1 else "Find arms"

    # Torso feedback uses the best visible shoulder/hip pair, separately from
    # arm counting, so turning side-on does not switch the tracked arm.
    torso_chains = {
        "Left": (LEFT_SHOULDER, LEFT_HIP),
        "Right": (RIGHT_SHOULDER, RIGHT_HIP),
    }
    _, torso_chain, torso_visibility = _best_side(landmarks, torso_chains)
    if torso_visibility >= min_visibility:
        torso_tilt = angle_from_vertical(_point(landmarks, torso_chain[0]), _point(landmarks, torso_chain[1]))
        state.angles["Torso tilt"] = torso_tilt
        if torso_tilt > 30:
            feedback.insert(0, "Stand tall; avoid leaning back")

    if visible_arms == 0:
        feedback = ["Turn sideways and keep your shoulder, elbow and wrist visible"]
    state.feedback = feedback[:2] or ["Good form—complete a full bend and return"]


def _update_squat(state: ExerciseState, landmarks: list[Any], min_visibility: float) -> None:
    sides = {
        "Left": (LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE),
        "Right": (RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE),
    }
    side, chain, visible = _best_side(landmarks, sides)
    if visible < min_visibility:
        state.phase = "Find your full body"
        state.feedback = ["Turn sideways and keep your hips, knees and ankles visible"]
        return
    shoulder_i, hip_i, knee_i, ankle_i = chain
    shoulder, hip, knee, ankle = map(lambda i: _point(landmarks, i), chain)
    knee_angle = angle_degrees(hip, knee, ankle)
    hip_angle = angle_degrees(shoulder, hip, knee)
    trunk_tilt = angle_from_vertical(shoulder, hip)
    state.angles = {"Knee": knee_angle, "Hip": hip_angle, "Torso tilt": trunk_tilt}

    messages: list[str] = []
    if trunk_tilt > 65:
        messages.append("Keep your chest lifted")

    if knee_angle <= 105:
        state.phase = "Bottom"
        state._entered_bottom = True
        if hip[1] < knee[1]:
            messages.append("Try a little more depth if comfortable")
    elif knee_angle >= 155:
        state.phase = "Standing"
        if state._entered_bottom:
            state.reps += 1
            state._entered_bottom = False
    else:
        state.phase = "Descending" if not state._entered_bottom else "Rising"

    if not messages:
        if knee_angle > 105 and not state._entered_bottom:
            messages.append("Sit hips back and bend your knees")
        elif knee_angle < 155:
            messages.append("Drive up through your feet")
        else:
            messages.append("Good stance—begin your squat")
    state.feedback = messages
