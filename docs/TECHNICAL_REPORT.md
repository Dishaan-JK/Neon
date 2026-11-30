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

MediaPipe is the positioning software: there is no separate tracker or external positioning service. The exercise logic uses shoulder, elbow, wrist, hip, knee, and ankle landmarks. It checks landmark visibility before measuring a joint chain. Joint angles are calculated from aspect-corrected 2D image coordinates; the app does not calibrate camera intrinsics or reconstruct a 3D scene.

Use a clear front or side view for curls and a side-on view for squats. Keep the working shoulder, elbow, and wrist visible for curls; keep the shoulder, hip, knee, and ankle visible for squats. The interface recommends a camera around hip-to-chest height and good lighting. Curl tracking no longer rejects a view based on projected shoulder width. It averages visible shoulder/hip pairs for torso angle, anchors torso drift at the hip center, and retains a visible torso side where possible. If one side is occluded, the other visible side can be used. Squat tracking locks one visible side for the full repetition and cancels the partial rep if that side is lost.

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
- A visible arm must first reach the extended threshold (default elbow angle `>= 145°`) to arm the counter.
- One measured flexed frame at or below the flexed threshold (default `<= 75°`) marks the flexed endpoint. The first later measured extended frame completes the cycle and increments that arm immediately; there is no endpoint dwell timer.
- The displayed elbow angle and endpoint detection both use the current MediaPipe pose measurement, so the readout matches the value that drives each threshold crossing.
- Both front and side views are accepted when one arm and a shoulder/hip chain remain visible. Torso tilt outside 30° of upright produces a posture cue but does not block counting; this avoids rejecting a curl solely because of camera orientation or a fixed lean.
- During the cycle, hip-center displacement must stay within the configured margin (default 25% of torso length), and torso tilt may change by up to 20°. Both movement margins are adjustable in the calibration panel. A failed torso check rejects that repetition and displays a steady-torso cue.
- If the arm landmarks are lost, the partial cycle is cleared and the arm must re-establish extension before another count.

### Squat

- The app selects one visible side using shoulder, hip, knee, and ankle visibility.
- A knee angle at or below the configured bottom value (default `105°`) records entry into the squat. Returning to or above the standing value (default `155°`) increments the count once.
- Losing the selected landmark chain cancels the partial squat and releases the side lock so tracking can reacquire.

Angle thresholds, torso displacement, and torso tilt tolerance are adjustable in the session's **Movement calibration** panel. Changing a calibration value clears partial movement but preserves completed reps. The app reports individual repetitions; it does not implement set targets, workout-completion events, workout history, or session persistence. Rep feedback is a movement aid, not medical assessment.

### Clip-based tuning note

The supplied `bicep_exercise.webm` was inspected locally and was not uploaded. It shows a front-facing curl view. Sampled raw elbow angles reached both configured endpoint ranges, while the strict view-orientation and upright gates rejected many frames; those gates have been removed. A 10 fps replay of the cropped screen recording counted five reps in the 1.5–7.0 second window (three left, two right). Because the input is a rendered screen recording rather than the raw camera stream, this is a diagnostic result, not live-camera or counting-accuracy proof. Elbow geometry remains a projected 2D estimate, so arm overlap can still cause landmark swaps or apparent angle changes.

## Dependency setup and known limits

The reported `ModuleNotFoundError: No module named 'streamlit_webrtc'` came from launching the app with Streamlit installed in a separate pipx environment. The package is declared in `requirements.txt`; install requirements into the project virtual environment and launch Streamlit through that same interpreter:

```bash
python3 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python -m streamlit run app.py
```

This repository cannot establish browser camera permission, fresh live video, actual user pose quality, or remote ICE connectivity without exercising a browser and network deployment. The current environment's package imports, model integrity, and detector initialization are separate checks and do not prove those live behaviors.
