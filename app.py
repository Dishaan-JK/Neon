"""Live exercise posture and repetition coach."""

from __future__ import annotations

import streamlit as st
from streamlit_webrtc import WebRtcMode, webrtc_streamer

from pose_coach.pose import PoseDetector, ensure_model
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
    <p>Live posture cues and repetition counting for bicep curls and squats.</p></div>
    """,
    unsafe_allow_html=True,
)

with st.sidebar:
    st.header("Workout setup")
    exercise = st.selectbox("Exercise", ["Bicep Curl", "Squat"])
    st.caption("Use a side view. Keep the exercise area well lit and your body visible.")
    st.divider()
    st.subheader("Camera setup")
    if exercise == "Bicep Curl":
        st.write("Stand side-on to the camera. Keep your shoulder, elbow and wrist in view.")
    else:
        st.write("Stand side-on to the camera. Keep your shoulder, hip, knee and ankle in view.")
    st.caption("A single camera gives approximate 2D angles. Feedback is a movement guide, not a medical assessment.")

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
    st.info("Check your internet connection; the model is downloaded automatically on first launch.")
    st.stop()

processor_key = f"workout_processor_{exercise.lower().replace(' ', '_')}"
processor = st.session_state.get(processor_key)
if processor is None:
    processor = WorkoutProcessor(exercise, detector)
    st.session_state[processor_key] = processor

rtc_configuration = {"iceServers": [{"urls": ["stun:stun.l.google.com:19302"]}]}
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
st.markdown("**Rep counting:** a curl counts after a full bend and return to extension. A squat counts after reaching the configured depth and standing back up.")
