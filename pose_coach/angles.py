"""Geometry helpers for pose landmarks.

This module is the math layer used by ``pose_coach.exercises`` to turn
MediaPipe's normalized landmark coordinates into distances and joint angles.
It has no dependency on MediaPipe or OpenCV, so the geometry can be reused and
tested independently. The ``*_with_aspect`` functions correct x coordinates
before measuring because normalized x and y values use different pixel scales.
"""

from __future__ import annotations

import math
from typing import Sequence


def normalized_distance(
    a: Sequence[float], b: Sequence[float], aspect_ratio: float = 1.0
) -> float:
    """Return aspect-corrected point distance; invalid geometry yields infinity.

    ``exercises`` uses this to compare landmark movement across frames without
    treating horizontal and vertical normalized units as the same pixel size.
    """
    if not math.isfinite(aspect_ratio) or aspect_ratio <= 0:
        return float("inf")
    dx = (float(b[0]) - float(a[0])) * aspect_ratio
    dy = float(b[1]) - float(a[1])
    if not math.isfinite(dx) or not math.isfinite(dy):
        return float("inf")
    return math.hypot(dx, dy)


def angle_degrees(
    a: Sequence[float],
    b: Sequence[float],
    c: Sequence[float],
    aspect_ratio: float = 1.0,
) -> float:
    """Return angle ABC in degrees, forwarding to the aspect-corrected helper.

    This convenience entry point keeps callers that do not need to name the
    correction explicitly on the same geometry implementation.
    """
    return angle_degrees_with_aspect(a, b, c, aspect_ratio=aspect_ratio)


def angle_degrees_with_aspect(
    a: Sequence[float],
    b: Sequence[float],
    c: Sequence[float],
    aspect_ratio: float,
) -> float:
    """Return an image-space angle for normalized coordinates.

    MediaPipe normalizes x by frame width and y by frame height. Scaling x by
    width/height restores equal pixel units without needing the original size.
    ``pose_coach.exercises`` supplies shoulder/elbow/wrist or hip/knee/ankle
    triples. Invalid aspect ratios, coordinates, and zero-length segments
    return NaN so state machines can reject the measurement instead of counting.
    """
    if not math.isfinite(aspect_ratio) or aspect_ratio <= 0:
        return float("nan")
    a_x, a_y = float(a[0]) * aspect_ratio, float(a[1])
    b_x, b_y = float(b[0]) * aspect_ratio, float(b[1])
    c_x, c_y = float(c[0]) * aspect_ratio, float(c[1])
    if not all(math.isfinite(value) for value in (a_x, a_y, b_x, b_y, c_x, c_y)):
        return float("nan")
    ba_x, ba_y = a_x - b_x, a_y - b_y
    bc_x, bc_y = c_x - b_x, c_y - b_y
    denom = math.hypot(ba_x, ba_y) * math.hypot(bc_x, bc_y)
    if denom < 1e-8:
        return float("nan")
    cosine = (ba_x * bc_x + ba_y * bc_y) / denom
    return math.degrees(math.acos(max(-1.0, min(1.0, cosine))))


def angle_from_vertical(
    a: Sequence[float], b: Sequence[float], aspect_ratio: float = 1.0
) -> float:
    """Return the absolute angle of segment A->B from image vertical.

    Used by form checks that care about torso inclination but not its direction.
    """
    return angle_from_vertical_with_aspect(a, b, aspect_ratio=aspect_ratio)


def angle_from_vertical_with_aspect(
    a: Sequence[float], b: Sequence[float], aspect_ratio: float
) -> float:
    """Return a pixel-corrected angle from vertical for normalized points.

    Non-finite or degenerate inputs return NaN for the caller's validation path.
    """
    if not math.isfinite(aspect_ratio) or aspect_ratio <= 0:
        return float("nan")
    dx = (float(b[0]) - float(a[0])) * aspect_ratio
    dy = float(b[1]) - float(a[1])
    if not math.isfinite(dx) or not math.isfinite(dy):
        return float("nan")
    if math.hypot(dx, dy) < 1e-8:
        return float("nan")
    return math.degrees(math.atan2(abs(dx), abs(dy)))


def signed_angle_from_vertical_with_aspect(
    a: Sequence[float], b: Sequence[float], aspect_ratio: float
) -> float:
    """Return signed torso tilt from vertical for normalized coordinates.

    The sign distinguishes leaning left from right; curl/tricep cycle checks use
    the change in this value to invalidate reps with excessive torso movement.
    """
    if not math.isfinite(aspect_ratio) or aspect_ratio <= 0:
        return float("nan")
    dx = (float(b[0]) - float(a[0])) * aspect_ratio
    dy = float(b[1]) - float(a[1])
    if not math.isfinite(dx) or not math.isfinite(dy):
        return float("nan")
    if math.hypot(dx, dy) < 1e-8:
        return float("nan")
    return math.degrees(math.atan2(dx, abs(dy)))
