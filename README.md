# Form Coach

A Streamlit app that receives browser camera video and provides approximate posture cues and repetition counts for bicep curls, squats, and seated overhead dumbbell tricep extensions. Video frames are processed on the Python host with MediaPipe Pose Landmarker Lite. The app returns the annotated frames to the browser through WebRTC.

## Requirements

- Python 3.10 or newer with wheels available for the listed packages
- A webcam and a modern browser with camera permission
- Internet access on first launch if the verified MediaPipe task model is absent

## Run locally

```bash
python3 -m venv .venv
./.venv/bin/python -m pip install --upgrade pip
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python -m streamlit run app.py
```

Use `python -m streamlit` so the app runs with the project interpreter even if a global or pipx `streamlit` command appears earlier on `PATH`. Open the local URL and press **Start** in the camera panel. The pose model is stored at `models/pose_landmarker_lite.task` and checked against its pinned SHA-256 digest before use.

## Camera and streaming

The browser captures video and sends frames to the Python app using `streamlit-webrtc`. Audio is disabled. The app requests the user-facing camera and configures Google's public STUN server. For restrictive networks, optionally set `TURN_URLS` (comma-separated `turn:`/`turns:` URLs), `TURN_USERNAME`, and `TURN_CREDENTIAL`; the app validates these and adds the TURN server. ICE credentials are sent to the browser, so use short-lived, provider-issued credentials. Localhost is suitable for local camera use; remote browser camera access requires HTTPS.

Place the camera at roughly hip-to-chest height. Curls support a clear front or side view; keep the working shoulder, elbow, and wrist visible and avoid blocking the arm with your torso. Squats use a side view and require the shoulder, hip, knee, and ankle to remain visible. For each squat, the app keeps one visible side selected through the repetition. If tracking that side is lost, it cancels the partial rep before selecting a visible side again. Seated overhead tricep extensions use a side view and require the head, shoulders, and one shoulder-elbow-wrist chain to be visible; hips and legs can remain out of frame. Start with the elbow above your head and a high angle, bend it, then extend overhead to complete the rep. The app displays only upper-body landmarks for this exercise.

## Pose and movement processing

- MediaPipe Pose Landmarker Lite runs in video tracking mode and detects one person.
- OpenCV resizes wide frames to at most 720 pixels and draws the skeleton, angles, phase, rep count, and feedback.
- Landmark smoothing uses an exponential moving average, rejects some low-confidence jumps, and briefly holds missing points. Curl endpoint checks use the current pose measurement for immediate counts. Curl torso drift is anchored at the hip center, so arm motion that shifts a shoulder landmark does not count as torso sway. Tricep tracking uses a head-anchored upper-body proxy and does not use hips or lower-body landmarks.
- Joint angles use aspect-corrected 2D landmark coordinates. Front and side views are supported when the working arm remains visible; camera perspective and occlusion can still affect the projected angle.
- The **Movement calibration** controls tune exercise angle thresholds and movement stability for the current Streamlit session. Changing a setting clears a partial movement but preserves completed reps. Curl and tricep-extension counts complete on return to the high elbow-angle endpoint after flexion. For curls, default hip drift is 25% of torso length; tricep extensions apply the same 25% setting to a head-anchored upper-body reference. Torso tilt may change by up to 20 degrees during either movement.
- A squat counts after the selected knee reaches the bottom threshold and returns to the standing threshold.

Thresholds are starting points, not medical advice or a guarantee of form. Aspect-ratio correction addresses image scaling, while camera perspective, mobility, clothing, occlusion, and model estimates can still affect feedback. There is no calibration of camera intrinsics or 3D scene geometry. The app does not save workout history or declare completion of a set or workout; its completion event is an individual counted repetition.

## Project layout

```text
app.py                    Streamlit UI, session state, thresholds, and WebRTC setup
pose_coach/angles.py      Aspect-corrected 2D angle geometry
pose_coach/exercises.py   Curl, squat, and tricep-extension state machines
pose_coach/model_asset.py Pinned model path and SHA-256 validation
pose_coach/pose.py        Verified MediaPipe model, inference, smoothing, and overlays
pose_coach/stream.py      Per-session frame processing callback
tests/                    Geometry, integrity, and tracking regressions
pose_coach/rtc.py         STUN/TURN ICE configuration
requirements.txt          Runtime dependency ranges
```

The active app uses MediaPipe only. Local OpenVINO/ONNX models and GPU runtime files, if present, are experimental assets and are not selected by this source.

See [the technical report](docs/TECHNICAL_REPORT.md) for the stack, pose and torso positioning, WebRTC pipeline, rep-count rules, and known validation limits.

See the [codebase role and method guide](role.md) and its [interactive file and method flow map](docs/code_graph/code_flow_graph.html) for a detailed source walkthrough.
