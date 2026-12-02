"""Build the ICE server data passed from the Streamlit entry point to WebRTC.

``app.py`` reads optional TURN values from environment variables and calls
``build_ice_servers``. STUN handles public connectivity; TURN is included only
when a complete, syntactically supported deployment configuration is supplied.
"""

from __future__ import annotations


STUN_URL = "stun:stun.l.google.com:19302"


def build_ice_servers(
    turn_urls: str | None = None,
    turn_username: str | None = None,
    turn_credential: str | None = None,
) -> list[dict[str, str | list[str]]]:
    """Build browser ICE configuration, optionally adding a deployment TURN.

    The returned dictionaries match the WebRTC ``iceServers`` shape consumed by
    ``streamlit_webrtc`` in ``app.py``. Validation fails early so bad credentials
    are not passed into browser negotiation as a confusing connection failure.
    """
    ice_servers: list[dict[str, str | list[str]]] = [{"urls": [STUN_URL]}]
    # Accept multiple TURN endpoints from one env value, ignoring empty entries.
    urls = [url.strip() for url in (turn_urls or "").split(",") if url.strip()]
    has_credentials = bool(turn_username and turn_credential)

    if not urls:
        if turn_username or turn_credential:
            raise ValueError("TURN_USERNAME and TURN_CREDENTIAL require TURN_URLS.")
        return ice_servers
    if not all(url.lower().startswith(("turn:", "turns:")) for url in urls):
        raise ValueError("TURN_URLS must contain comma-separated turn: or turns: URLs.")
    if not has_credentials:
        raise ValueError("TURN_URLS requires both TURN_USERNAME and TURN_CREDENTIAL.")

    ice_servers.append(
        {
            "urls": urls,
            "username": turn_username or "",
            "credential": turn_credential or "",
        }
    )
    return ice_servers
