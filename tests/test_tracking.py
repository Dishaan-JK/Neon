"""Focused checks for angle math and Python exercise state transitions.

The production path is ``stream.WorkoutProcessor`` -> ``pose`` ->
``exercises.update_exercise`` -> ``angles``. These unit tests inject synthetic
landmarks so geometry, cycle gating, and side-selection rules are checked
without camera input or MediaPipe inference.
"""

from __future__ import annotations

import unittest
from types import SimpleNamespace

from pose_coach.angles import angle_degrees_with_aspect, normalized_distance
from pose_coach.exercises import (
    CurlArmState,
    ExerciseState,
    ExerciseThresholds,
    LEFT_ANKLE,
    LEFT_HIP,
    LEFT_KNEE,
    LEFT_SHOULDER,
    RIGHT_ANKLE,
    RIGHT_HIP,
    RIGHT_KNEE,
    RIGHT_SHOULDER,
    update_exercise,
)


class GeometryTests(unittest.TestCase):
    """Check aspect correction shared by angle and landmark movement logic."""

    def test_angle_corrects_normalized_coordinates_for_wide_frame(self) -> None:
        """A wide normalized frame still produces the expected pixel-space angle."""
        angle = angle_degrees_with_aspect(
            (0.45, 0.5), (0.5, 0.5), (0.5, 0.6), aspect_ratio=2.0
        )
        self.assertAlmostEqual(angle, 90.0)

    def test_landmark_jump_gate_uses_aspect_corrected_distance(self) -> None:
        """Horizontal normalized motion is scaled into comparable image units."""
        self.assertAlmostEqual(
            normalized_distance((0.2, 0.2), (0.3, 0.2), aspect_ratio=2.0),
            0.2,
        )


class CurlTrackingTests(unittest.TestCase):
    """Exercise the elbow cycle's endpoint, torso guard, and interruption rules."""

    def setUp(self) -> None:
        """Share default valid thresholds across each independent cycle test."""
        self.thresholds = ExerciseThresholds()

    def _start_extended(self, arm: CurlArmState) -> None:
        """Place a new state at the required starting endpoint."""
        arm.update(150.0, (0.5, 0.5), 1.0, 0.0, self.thresholds)
        self.assertEqual(arm.endpoint, "extended")

    def test_counts_on_first_extension_after_one_flexed_frame(self) -> None:
        arm = CurlArmState()
        self._start_extended(arm)

        arm.update(40.0, (0.5, 0.5), 1.0, 0.0, self.thresholds)
        self.assertEqual(arm.endpoint, "flexed")
        self.assertEqual(arm.reps, 0)

        arm.update(155.0, (0.5, 0.5), 1.0, 0.0, self.thresholds)

        self.assertEqual(arm.reps, 1)
        self.assertEqual(arm.endpoint, "extended")

    def test_rejects_cycle_when_torso_moves_beyond_margin(self) -> None:
        arm = CurlArmState()
        self._start_extended(arm)
        arm.update(40.0, (0.5, 0.5), 1.0, 0.0, self.thresholds)
        arm.update(155.0, (0.8, 0.5), 1.0, 0.0, self.thresholds)

        self.assertEqual(arm.reps, 0)
        self.assertTrue(arm.torso_rejected_this_frame)

    def test_torso_guard_starts_at_the_extended_position(self) -> None:
        arm = CurlArmState()
        self._start_extended(arm)
        arm.update(40.0, (0.8, 0.5), 1.0, 0.0, self.thresholds)
        arm.update(155.0, (0.5, 0.5), 1.0, 0.0, self.thresholds)

        self.assertEqual(arm.reps, 0)


    def test_interruption_requires_extension_before_another_rep(self) -> None:
        arm = CurlArmState()
        self._start_extended(arm)
        arm.update(40.0, (0.5, 0.5), 1.0, 0.0, self.thresholds)
        arm.interrupt()
        self.assertIsNone(arm.endpoint)
        self.assertEqual(arm.phase, "Find extension")


class SquatTrackingTests(unittest.TestCase):
    """Verify squat-side selection stays stable and reset releases the lock."""

    @staticmethod
    def _landmarks() -> list[SimpleNamespace]:
        """Create a full-sized, initially invisible MediaPipe-shaped fixture."""
        return [SimpleNamespace(x=0.5, y=0.5, visibility=0.0) for _ in range(33)]

    def test_selected_squat_side_does_not_switch_mid_session(self) -> None:
        landmarks = self._landmarks()
        for index in (LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE):
            landmarks[index].visibility = 0.8
        for index in (RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE):
            landmarks[index].visibility = 0.6

        state = ExerciseState(exercise="Squat")
        update_exercise(state, landmarks)
        self.assertEqual(state.squat_side, "Left")

        for index in (LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE):
            landmarks[index].visibility = 0.5
        for index in (RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE):
            landmarks[index].visibility = 0.99

        update_exercise(state, landmarks)
        self.assertEqual(state.squat_side, "Left")

    def test_reset_releases_selected_side(self) -> None:
        state = ExerciseState(exercise="Squat", squat_side="Right", reps=3)
        state.reset()
        self.assertIsNone(state.squat_side)
        self.assertEqual(state.reps, 0)


class TorsoTrackingTests(unittest.TestCase):
    """Check fallback torso reacquisition and cancellation after squat tracking loss."""

    @staticmethod
    def _landmarks() -> list[SimpleNamespace]:
        """Create mutable landmark fixtures for confidence changes between frames."""
        return [SimpleNamespace(x=0.5, y=0.5, visibility=0.0) for _ in range(33)]

    def test_reacquires_visible_torso_side_when_no_curl_is_in_motion(self) -> None:
        landmarks = self._landmarks()
        landmarks[LEFT_SHOULDER].visibility = 0.1
        landmarks[LEFT_HIP].visibility = 0.1
        landmarks[RIGHT_SHOULDER].visibility = 0.9
        landmarks[RIGHT_HIP].visibility = 0.9
        state = ExerciseState(exercise="Bicep Curl", torso_side="Left")

        update_exercise(state, landmarks)

        self.assertEqual(state.torso_side, "Right")

    def test_lost_squat_side_cancels_partial_rep_before_reselection(self) -> None:
        landmarks = self._landmarks()
        for index in (LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE):
            landmarks[index].visibility = 0.8
        for index in (RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE):
            landmarks[index].visibility = 0.6
        state = ExerciseState(exercise="Squat", squat_side="Left", _entered_bottom=True)

        for index in (LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE):
            landmarks[index].visibility = 0.1
        for index in (RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE):
            landmarks[index].visibility = 0.99

        update_exercise(state, landmarks)
        self.assertFalse(state._entered_bottom)
        self.assertIsNone(state.squat_side)
        self.assertEqual(state.reps, 0)


class ThresholdTests(unittest.TestCase):
    """Protect threshold invariants required by state-machine endpoint ordering."""

    def test_rejects_overlapping_flexed_and_extended_thresholds(self) -> None:
        """Reject curl settings where flexion and extension endpoints overlap."""
        with self.assertRaises(ValueError):
            ExerciseThresholds(curl_flexed_angle=150, curl_extended_angle=145)

if __name__ == "__main__":
    unittest.main()
