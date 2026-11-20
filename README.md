<<<<<<< HEAD
# Neon
A Web-App which detects body movements and assists in fitness exercises
=======
# Form Coach

A live Streamlit web app for approximate posture feedback and repetition counting for bicep curls and squats. It uses `streamlit-webrtc` to receive the browser camera stream, OpenCV to draw the overlay, and the MediaPipe Pose Landmarker task model to detect body landmarks.

## Requirements

- Python 3.10 or newer, with wheels available for the selected packages
- A webcam and a modern browser with camera permission
- Internet access on the first launch to download the official MediaPipe Lite pose model

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
python -m pip install --upgrade pip
pip install -r requirements.txt
streamlit run app.py
```

PyArrow is included because Streamlit needs it to render the WebRTC custom component. NumPy 2 is required by current PyArrow builds.

Open the local URL shown by Streamlit and press **Start** in the video panel. The model is downloaded to `models/pose_landmarker_lite.task` on first launch.

## Run on another device / deploy

The camera is captured by the user's browser and sent to the Python host using WebRTC. When users access the app from another device, deploy behind HTTPS so browser camera permission is available. Some networks block direct WebRTC connections; configure a TURN server in `rtc_configuration` for those environments. The current STUN setting is suitable for a local prototype, not a guarantee for every network.

For LAN use, run `streamlit run app.py --server.address 0.0.0.0` and open the host computer's LAN address from the other device. Browser camera access generally requires a secure context; localhost is treated specially by browsers, while LAN HTTP may be blocked. Use HTTPS for reliable remote camera access.

## Exercise rules

- **Bicep curl:** tracks left and right arms independently; each counts after the elbow bends to 75° or less and returns to 145° or more. Endpoint dwell, angle smoothing, and a minimum curl duration reject brief camera-jitter spikes. It also estimates torso tilt and prompts the user to stand tall.
- **Squat:** chooses the more visible side; counts after knee flexion reaches 105° or less and returns to 155° or more. It displays knee, hip and torso angles and gives simple depth / chest cues.
- Each WebRTC callback owns an `ExerciseState`, so rep count, phase and feedback are isolated per user session. Each Streamlit session also owns its detector, protected by a lock while processing frames.

The live pose task uses video tracking, and the overlay smooths landmark positions while briefly holding landmarks through low-confidence frames. Thresholds are starting values and should be calibrated for camera placement, mobility, and exercise style. Keep the arm being counted visible; an arm hidden behind the body pauses its own counter. A single RGB camera provides 2D estimates and cannot reliably assess every alignment or diagnose injury.

## Project layout

```text
app.py                 Streamlit UI, camera session and session state
pose_coach/angles.py   Joint-angle geometry
pose_coach/exercises.py Form rules and per-session rep state machines
pose_coach/pose.py     MediaPipe model, download and OpenCV overlay
pose_coach/stream.py   WebRTC frame processing callback
```
>>>>>>> 6e18687 (Initial Commit with basic movement tracking)
