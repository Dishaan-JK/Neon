# Form Coach technical report

This report documents the active source in this checkout. It describes the local runtime configuration and the behavior implemented in `app.py` and `pose_coach/`; it does not claim a live camera or remote TURN-server test.

## Technology stack

| Layer | Technology | Role in this app |
| --- | --- | --- |
| Runtime | Python 3.10 or newer | Runs the Streamlit app and frame-processing callback. |
| UI and session | Streamlit | Renders exercise selection, calibration controls, rep count, and feedback. |
| Browser video transport | `streamlit-webrtc` / WebRTC | Captures browser camera frames and returns annotated video. |
| Pose estimation | MediaPipe Tasks Pose Landmarker Lite | Estimates body landmarks from each video frame. |
| Image and overlay work | OpenCV contrib | Resizes frames, converts color, and draws the skeleton and status panel. |
| Video frame type | PyAV (`av`) | Converts between WebRTC frames and NumPy images. |
| Arrays and geometry | NumPy plus Python math | Holds pixel data and calculates aspect-corrected 2D joint angles and distances. |

The dependency ranges are in `requirements.txt`. The app's active inference path uses MediaPipe; local OpenVINO/ONNX and GPU-runtime files are not selected by the current source. `pyarrow` is listed as a runtime dependency but is not imported directly by the exercise code.

Versions observed in this checkout's virtual environment on 2026-11-29: Python 3.14, Streamlit 1.67.0, streamlit-webrtc 0.79.1, MediaPipe 0.10.35, OpenCV contrib 4.14.0.94, PyAV 16.1.0, and NumPy 2.5.5. The project uses the broader ranges in `requirements.txt`, not these environment-specific pins.

## Pose model and positioning

The application uses Google's `pose_landmarker_lite/float16/1/pose_landmarker_lite.task` asset in MediaPipe video mode, with one pose and detection, presence, and tracking confidence thresholds set to `0.5`. The asset is stored at `models/pose_landmarker_lite.task`; the app verifies SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` before using or replacing it. A missing asset is fetched from `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task` with a timeout, checked for size and digest, then atomically moved into place.

MediaPipe is the positioning software: there is no separate tracker or external positioning service. The exercise logic uses face, shoulder, elbow, wrist/finger, hip, knee, ankle, and foot landmarks. It checks landmark visibility before measuring a joint chain. Joint angles are calculated from aspect-corrected 2D image coordinates; the app does not calibrate camera intrinsics or reconstruct a 3D scene.

Use a clear front or side view for curls and a side-on view for squats and seated overhead tricep extensions. Keep the working shoulder, elbow, and wrist visible for arm exercises; keep the shoulder, hip, knee, and ankle visible for squats. Tricep extensions require the head, shoulders, and one complete shoulder/elbow/wrist chain; hips and legs do not need to be in frame. The interface recommends a camera around hip-to-chest height and good lighting. Curl tracking averages visible shoulder/hip pairs for torso angle and anchors torso drift at the hip center. Tricep tracking uses the head and shoulder line for its upper-body posture and movement proxy. Squat tracking locks one visible side for the full repetition and cancels the partial rep if that side is lost.

## Streaming and per-frame processing

1. `webrtc_streamer` requests the browser's user-facing camera in `SENDRECV` mode. Browser audio capture is disabled.
2. Browser frames are sent to the Streamlit host through WebRTC. The `WorkoutProcessor` callback uses asynchronous frame processing.
3. The callback converts each `av.VideoFrame` to BGR, scales wide frames down to at most 720 pixels, and converts them to RGB.
4. A per-session `PoseDetector` calls MediaPipe's video landmarker. It serializes inference and uses increasing monotonic timestamps.
5. `LandmarkSmoother` applies an exponential moving average, rejects some large low-confidence jumps, and briefly holds missing landmarks. Current pose coordinates drive curl endpoints. Torso tracking uses smoothed shoulder/hip pairs for trunk tilt and length, averages both sides when visible, and uses the hip center as its drift anchor to reduce arm-driven shoulder jitter. Missing full poses clear the smoother and cancel partial exercise state.
6. The exercise state machine updates angles, feedback, and completed reps. OpenCV draws the smoothed skeleton and status panel, then the callback returns a new video frame to the browser.

The default ICE configuration uses Google's public STUN server. A deployment can add TURN with `TURN_URLS`, `TURN_USERNAME`, and `TURN_CREDENTIAL`; the application checks the URL scheme and that both credentials are present. TURN credentials are made available to the browser, so deployment should use short-lived credentials issued by its TURN provider. Local camera use can run on localhost. A remote site needs HTTPS for browser camera access, and restrictive networks may require TURN. No TURN provider or public deployment is bundled with this project.

MediaPipe's package initialization eagerly touches an optional audio-recording dependency. Since this app processes video only, the import temporarily marks `sounddevice` unavailable while loading MediaPipe, then restores normal module lookup. This avoids initializing the unused PortAudio backend on headless systems.

## Exercise completion and count rules

### Bicep curl

- Left and right arms have independent counters. The displayed total is the sum of those counters.
- A visible arm can start tracking from either endpoint. If tracking starts at extension (default elbow angle `>= 145°`), a later measured flexed frame (default `<= 75°`) and first subsequent extension complete the cycle. If tracking starts mid-curl at flexion, the first later extension completes that observed flex-to-extend cycle immediately; there is no endpoint dwell timer.
- Arm visibility gaps of up to four frames preserve the in-progress cycle. A longer loss cancels it; tracking can restart from either measured endpoint.
- The displayed elbow angle and endpoint detection both use the current MediaPipe pose measurement, so the readout matches the value that drives each threshold crossing.
- Both front and side views are accepted when one arm and a shoulder/hip chain remain visible. Torso tilt outside 30° of upright produces a posture cue but does not block counting; this avoids rejecting a curl solely because of camera orientation or a fixed lean.
- During the cycle, hip-center displacement must stay within the configured margin (default 25% of torso length), and torso tilt may change by up to 20°. Both movement margins are adjustable in the calibration panel. A failed torso check rejects that repetition and displays a steady-torso cue.

### Seated overhead dumbbell tricep extension

- The app selects the more visible shoulder/elbow/wrist chain and measures its aspect-corrected elbow angle.
- Before measuring a rep, the topmost visible face landmark must be above the shoulders, with the head-to-shoulder axis within 35° of vertical. The selected elbow must be above that visible face-height proxy whenever it reaches the extended angle, including the start and return endpoints. The pose model does not provide a scalp landmark, so this check uses the topmost visible eye, ear, or nose landmark. Hips and lower-body landmarks are not used by this exercise, and its video overlay omits them.
- A rep starts at an extended elbow angle (default `>= 150°`), passes through a bent angle (default `<= 100°`), and counts on the first return to the extended threshold. Both endpoints must be observed for three consecutive frames; starting at the bent endpoint does not count.
- The head anchor must remain within the same 25% movement margin and the head-to-shoulder axis within the same 20° tilt-change limit used for curls. The displacement scale is estimated from four times the head-to-shoulder span because hips are excluded. These margins can be adjusted in **Movement calibration**. A posture, visibility, overhead-elbow, or stability failure cancels the partial rep. The elbow-angle endpoints must each persist for three consecutive frames to filter brief pose jitter.

### Squat

- The app selects one visible side using shoulder, hip, knee, and ankle visibility, then builds a per-frame relative-height profile from the topmost visible face landmark. Each vertical image-space distance is normalized by the aspect-corrected shoulder-to-hip torso length. The profile includes visible shoulders, elbows, wrists/hands, fingers, hips, thigh and calf midpoints, knees, ankles, and foot/toe landmarks.
- A squat requires the torso to stay within 55° of image vertical, with head above shoulders and hips above the lower-body chain. Elbows, wrists/hands, and visible fingers may move anywhere in the head-to-knee height band throughout the rep, with 0.18 torso-length tolerance. The lower-body order has 0.24 torso-length tolerance for squat geometry and landmark noise. The user must stand upright with straight legs before counting starts; bending the knees while lying down or reclined cancels the partial repetition and cannot be completed into a count.
- A knee angle at or below the configured bottom value (default `105°`) records entry into the squat. Returning to or above the standing value (default `155°`) increments the count once.
- Losing the selected landmark chain cancels the partial squat and releases the side lock so tracking can reacquire.

Angle thresholds, torso displacement, and torso tilt tolerance are adjustable in the session's **Movement calibration** panel. Changing a calibration value clears partial movement but preserves completed reps. The app reports individual repetitions; it does not implement set targets, workout-completion events, workout history, or session persistence. Rep feedback is a movement aid, not medical assessment.

### Clip-based tuning note

The supplied screencast was inspected locally and was not uploaded. In a side-facing frame, the near arm is visible and its elbow readout is about `63°`, but the feedback says “extend your arm to begin tracking.” This indicates the angle was measured while the state machine still lacked a starting endpoint, likely after the arm or its landmarks were lost while turning. Side views often expose only one arm; the far arm is occluded, and a blurred wrist or arm crossing the torso can interrupt tracking. Curl tracking now accepts a flexed frame as the start when it begins mid-cycle and preserves the arm state through up to four missing-visibility frames. The screencast is rendered app output rather than raw camera telemetry, so it cannot prove live landmark accuracy.

## Dependency setup and known limits

The reported `ModuleNotFoundError: No module named 'streamlit_webrtc'` came from launching the app with Streamlit installed in a separate pipx environment. The package is declared in `requirements.txt`; install requirements into the project virtual environment and launch Streamlit through that same interpreter:

```bash
python3 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python -m streamlit run app.py
```

This repository cannot establish browser camera permission, fresh live video, actual user pose quality, or remote ICE connectivity without exercising a browser and network deployment. The current environment's package imports, model integrity, and detector initialization are separate checks and do not prove those live behaviors.
