"""Live exercise posture and repetition coach."""

from __future__ import annotations

import os

import streamlit as st
from streamlit_webrtc import WebRtcMode, webrtc_streamer

from pose_coach.exercises import (
    ExerciseThresholds,
    SEATED_OVERHEAD_TRICEP_EXTENSION,
)
from pose_coach.pose import PoseDetector, ensure_model
from pose_coach.rtc import build_ice_servers
from pose_coach.stream import WorkoutProcessor

st.set_page_config(page_title="Form Coach", page_icon="🏋️", layout="wide")

st.markdown(
    """
    <style>
      .stApp { background: #0b1220; color: #eef4f8; }
      [data-testid="stSidebar"] { background: #111c2b; }
      .hero { padding: 1rem 0 .5rem; }
      .hero h1 { margin: 0; letter-spacing: -.04em; }
      .hero p, .muted { color: #a9bac9; }
      div[data-testid="stMetric"] { background: #111c2b; padding: 14px 18px; border-radius: 12px; }
    </style>
    <div class="hero"><h1>Form Coach</h1>
    <p>Live posture cues and repetition counting for curls, squats, and tricep extensions.</p></div>
    """,
    unsafe_allow_html=True,
)

with st.sidebar:
    st.header("Workout setup")
    exercise = st.selectbox(
        "Exercise", ["Bicep Curl", "Squat", SEATED_OVERHEAD_TRICEP_EXTENSION]
    )
    if exercise == "Bicep Curl":
        st.caption("Use a clear front or side view. Keep the exercise area well lit and your body visible.")
    elif exercise == "Squat":
        st.caption(
            "Use a side view. Keep your head and feet visible, stay upright, "
            "and keep your hands between head and knee height."
        )
    else:
        st.caption(
            "Sit upright in a side view. Keep your head, shoulders, elbow and "
            "wrist visible; hips and legs do not need to be in frame."
        )
    st.divider()
    st.subheader("Camera setup")
    if exercise == "Bicep Curl":
        st.write(
            "Face the camera or stand side-on. Keep your working shoulder, elbow, and wrist visible, and avoid blocking the arm with your torso."
        )
    elif exercise == "Squat":
        st.write(
            "Stand side-on. Keep your head, shoulder, hip, knee, ankle, and "
            "toes visible; keep at least one elbow and hand between head and "
            "knee height throughout the squat."
        )
    else:
        st.write(
            "Sit tall with your head above your shoulders. Keep the elbow above "
            "your head at the start of each rep. Bend it to lower the dumbbell "
            "behind your head, then extend overhead again."
        )
    st.caption(
        "Joint angles are approximate 2D camera measurements."
    )
    with st.expander("Movement calibration", expanded=False):
        st.caption("Tune these session-only values for your camera view and comfortable range of motion.")
        curl_flexed_angle = 75
        curl_extended_angle = 145
        tricep_flexed_angle = 100
        tricep_extended_angle = 150
        squat_bottom_angle = 105
        squat_standing_angle = 155
        torso_movement_percent = 25
        torso_tilt_degrees = 20
        if exercise == "Bicep Curl":
            curl_flexed_angle = st.slider(
                "Curl flexed elbow (at or below)", 45, 90, 75,
                key="curl_flexed_angle",
            )
            curl_extended_angle = st.slider(
                "Curl extended elbow (at or above)", 120, 170, 145,
                key="curl_extended_angle",
            )
        elif exercise == "Squat":
            squat_bottom_angle = st.slider(
                "Squat bottom knee (at or below)", 75, 125, 105,
                key="squat_bottom_angle",
            )
            squat_standing_angle = st.slider(
                "Squat standing knee (at or above)", 140, 175, 155,
                key="squat_standing_angle",
            )
        else:
            tricep_flexed_angle = st.slider(
                "Bent tricep elbow (at or below)", 60, 120, 100,
                key="tricep_flexed_angle",
            )
            tricep_extended_angle = st.slider(
                "Overhead extended elbow (at or above)", 135, 180, 150,
                key="tricep_extended_angle",
            )
        if exercise != "Squat":
            torso_movement_percent = st.slider(
                (
                    "Allowed upper-body drift (% of reference length)"
                    if exercise == SEATED_OVERHEAD_TRICEP_EXTENSION
                    else "Allowed torso drift (% of torso length)"
                ),
                2,
                30,
                25,
                key="torso_movement_percent_v3",
            )
            torso_tilt_degrees = st.slider(
                "Allowed torso tilt change per rep (degrees)",
                5,
                35,
                20,
                key="torso_tilt_degrees",
            )
    thresholds = ExerciseThresholds(
        curl_flexed_angle=float(curl_flexed_angle),
        curl_extended_angle=float(curl_extended_angle),
        tricep_flexed_angle=float(tricep_flexed_angle),
        tricep_extended_angle=float(tricep_extended_angle),
        squat_bottom_angle=float(squat_bottom_angle),
        squat_standing_angle=float(squat_standing_angle),
        torso_movement_margin=torso_movement_percent / 100.0,
        torso_tilt_movement_margin=float(torso_tilt_degrees),
    )

st.markdown("### Live session")

try:
    with st.spinner("Preparing the pose model…"):
        model_path = ensure_model()
        detector = st.session_state.get("pose_detector")
        if detector is None:
            detector = PoseDetector(model_path)
            st.session_state.pose_detector = detector
except Exception as exc:
    st.error(f"Could not prepare MediaPipe pose model: {exc}")
    st.info("Check internet access and model-file integrity; the official pose model is verified during download.")
    st.stop()

processor_key = f"workout_processor_{exercise.lower().replace(' ', '_')}"
processor = st.session_state.get(processor_key)
if processor is None:
    processor = WorkoutProcessor(exercise, detector, thresholds)
    st.session_state[processor_key] = processor
else:
    processor.update_thresholds(thresholds)

try:
    ice_servers = build_ice_servers(
        turn_urls=os.getenv("TURN_URLS"),
        turn_username=os.getenv("TURN_USERNAME"),
        turn_credential=os.getenv("TURN_CREDENTIAL"),
    )
except ValueError as exc:
    st.error(f"Invalid WebRTC ICE configuration: {exc}")
    st.stop()

rtc_configuration = {"iceServers": ice_servers}
context = webrtc_streamer(
    key=f"exercise-camera-{exercise.lower().replace(' ', '-')}",
    mode=WebRtcMode.SENDRECV,
    video_frame_callback=processor,
    rtc_configuration=rtc_configuration,
    media_stream_constraints={"video": {"facingMode": "user"}, "audio": False},
    async_processing=True,
)

col1, col2, col3 = st.columns([1, 1, 2])
with col1:
    if st.button("Reset reps", use_container_width=True):
        processor.reset()
with col2:
    if context.state.playing:
        st.success("Camera connected")
    else:
        st.info("Start the camera above")
with col3:
    st.caption("Allow camera access in your browser. For deployment over a network, the site must use HTTPS and WebRTC may need TURN configuration on restrictive networks.")

st.markdown("---")
st.markdown(
    "**Rep counting:** a curl counts after a full bend and return to extension. "
    "A squat counts after reaching the configured depth and standing back up "
    "while the head-to-feet height order and upright torso stay valid. A seated "
    "tricep extension starts extended, bends the elbow, then counts when the "
    "elbow returns to extension with the torso steady."
)
