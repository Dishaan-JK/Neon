"""Geometry helpers for pose landmarks."""

from __future__ import annotations

import math
from typing import Sequence


def angle_degrees(a: Sequence[float], b: Sequence[float], c: Sequence[float]) -> float:
    """Return the 2D angle ABC in degrees, with the vertex at B."""
    ba_x, ba_y = float(a[0]) - float(b[0]), float(a[1]) - float(b[1])
    bc_x, bc_y = float(c[0]) - float(b[0]), float(c[1]) - float(b[1])
    denom = math.hypot(ba_x, ba_y) * math.hypot(bc_x, bc_y)
    if denom < 1e-8:
        return float("nan")
    cosine = (ba_x * bc_x + ba_y * bc_y) / denom
    return math.degrees(math.acos(max(-1.0, min(1.0, cosine))))


def angle_from_vertical(a: Sequence[float], b: Sequence[float]) -> float:
    """Return the absolute angle of segment A->B from image vertical."""
    dx, dy = float(b[0]) - float(a[0]), float(b[1]) - float(a[1])
    if math.hypot(dx, dy) < 1e-8:
        return float("nan")
    return math.degrees(math.atan2(abs(dx), abs(dy)))
