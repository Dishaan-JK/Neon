"""Regression checks for the pinned pose-model asset."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from pose_coach.model_asset import MODEL_PATH, MODEL_SHA256, is_valid_model, sha256_file


class PoseAssetTests(unittest.TestCase):
    def test_bundled_model_matches_pinned_digest(self) -> None:
        self.assertTrue(is_valid_model(MODEL_PATH))
        self.assertEqual(sha256_file(MODEL_PATH), MODEL_SHA256)

    def test_large_but_modified_file_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            invalid_model = Path(temp_dir) / "modified.task"
            invalid_model.write_bytes(b"not the pose model" * 100_000)
            self.assertFalse(is_valid_model(invalid_model))


if __name__ == "__main__":
    unittest.main()
