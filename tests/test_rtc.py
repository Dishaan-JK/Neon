"""Regression coverage for ICE configuration passed from ``app.py`` to WebRTC.

The tests exercise ``pose_coach.rtc.build_ice_servers`` without opening a camera
or network socket; each case checks a supported setup or an invalid env shape.
"""

from __future__ import annotations

import unittest

from pose_coach.rtc import STUN_URL, build_ice_servers


class RtcConfigurationTests(unittest.TestCase):
    """Cover STUN defaults and validation rules for optional TURN endpoints."""

    def test_defaults_to_stun_without_turn_credentials(self) -> None:
        """A local/default run needs no TURN account."""
        self.assertEqual(build_ice_servers(), [{"urls": [STUN_URL]}])

    def test_adds_configured_turn_servers(self) -> None:
        """Multiple supported TURN schemes and credentials reach browser config."""
        ice_servers = build_ice_servers(
            "turn:relay.example:3478, turns:relay.example:5349",
            "temporary-user",
            "temporary-credential",
        )
        self.assertEqual(ice_servers[1]["urls"], [
            "turn:relay.example:3478",
            "turns:relay.example:5349",
        ])
        self.assertEqual(ice_servers[1]["username"], "temporary-user")
        self.assertEqual(ice_servers[1]["credential"], "temporary-credential")

    def test_requires_credentials_for_turn_urls(self) -> None:
        """TURN relay URLs cannot be emitted without both credentials."""
        with self.assertRaises(ValueError):
            build_ice_servers("turn:relay.example:3478")

    def test_rejects_credentials_without_turn_urls(self) -> None:
        """Credentials alone are a configuration mistake, not a STUN override."""
        with self.assertRaises(ValueError):
            build_ice_servers(turn_username="user", turn_credential="secret")

    def test_rejects_non_turn_url(self) -> None:
        """Only TURN/TURNS URLs are accepted in the TURN-specific setting."""
        with self.assertRaises(ValueError):
            build_ice_servers("stun:relay.example", "user", "secret")


if __name__ == "__main__":
    unittest.main()
