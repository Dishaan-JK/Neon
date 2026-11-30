# Codebase File Roles and Method Guide

This guide describes the files and callable methods in the current Form Coach source. It follows the runtime from the Streamlit page, through WebRTC frame processing and pose estimation, into exercise counting, and back to the browser. The interactive method and file flow map is in [`docs/code_graph/code_flow_graph.html`](docs/code_graph/code_flow_graph.html); it loads its diagram data from the adjacent JavaScript file.

## Runtime progression

1. **`app.py` runs as a Streamlit script.** It renders the exercise and camera setup controls, builds validated `ExerciseThresholds`, verifies the model asset with `ensure_model()`, creates or reuses a `PoseDetector` and per-exercise `WorkoutProcessor`, builds ICE configuration, then gives the processor to `webrtc_streamer` as its video callback.
2. **`WorkoutProcessor.__call__()` handles each incoming frame.** It converts and resizes the frame, makes an RGB copy for inference, and under a per-session lock calls `PoseDetector.detect()`. A detected pose is smoothed for the overlay while the current raw measurements are retained for angle checks.
3. **`update_exercise()` dispatches the pose to one exercise.** Curls use independent arm states and hip-anchored torso stability; tricep extensions use one arm and head/shoulder-only posture and stability; squats use one locked side, joint angles, and a relative-height profile.
4. **Geometry and state logic determine progress.** `angles.py` computes aspect-corrected 2D measurements. `CurlArmState` stores arm-cycle endpoints and torso validity; `ExerciseState` stores session totals, feedback, selected sides, and squat readiness.
5. **The callback draws and returns the result.** `draw_pose()` paints the visible skeleton (upper body only for the tricep exercise), `draw_status()` paints the phase, count, cues, and angles, and the annotated PyAV frame is sent back through WebRTC.

The callback registration and browser/WebRTC framework calls are external entry points; the app does not define its own `main()` function. The graph marks those top-level app stages as script steps rather than Python methods.

## Repository files

### Root and configuration

| File | Role |
| --- | --- |
| `.gitignore` | Excludes Python bytecode, virtual environments, optional GPU runtime files, and local OpenVINO model assets from Git. |
| `.streamlit/config.toml` | Sets Streamlit server defaults (headless mode and upload size) and disables browser usage-stat collection. |
| `README.md` | Gives installation and launch commands, camera guidance, a short processing overview, and project layout. |
| `app.py` | Streamlit UI and application composition: exercise selection, movement calibration, model/detector lifecycle, WebRTC configuration, callback registration, and reset/count guidance. It has no user-defined functions or classes; its top-level script blocks form the app flow. |
| `requirements.txt` | Declares runtime package ranges for Streamlit, WebRTC, MediaPipe, OpenCV, PyAV, NumPy, and PyArrow. |
| `models/pose_landmarker_lite.task` | Bundled MediaPipe Pose Landmarker Lite model binary used by the active inference path. Its expected digest and minimum size are defined in `pose_coach/model_asset.py`. |

### `pose_coach/`

| File | Role |
| --- | --- |
| `pose_coach/__init__.py` | Marks `pose_coach` as the Python package and supplies its package docstring. |
| `pose_coach/angles.py` | Pure geometry helpers for normalized image coordinates, including aspect-ratio correction and safe handling of invalid or degenerate inputs. |
| `pose_coach/exercises.py` | Domain logic: exercise thresholds, per-session and per-arm state, visibility selection, posture checks, angle/height calculations, feedback, and repetition counting for curls, tricep extensions, and squats. |
| `pose_coach/model_asset.py` | Canonical model path, pinned SHA-256, minimum model size, and model-integrity checks. |
| `pose_coach/pose.py` | MediaPipe import/model lifecycle, pose inference, landmark smoothing, and OpenCV skeleton/status overlays. |
| `pose_coach/rtc.py` | Validates environment-provided TURN settings and builds the browser ICE server list with a STUN default. |
| `pose_coach/stream.py` | Per-session WebRTC video callback; owns exercise state, detector reference, smoothing, frame conversion/resizing, synchronized updates, and annotated-frame return. |

#### `pose_coach/angles.py` callables

| Callable | Brief role |
| --- | --- |
| `normalized_distance(a, b, aspect_ratio)` | Measures distance between normalized points in corrected image-space units; returns infinity for invalid dimensions or coordinates. |
| `angle_degrees(a, b, c, aspect_ratio)` | Convenience wrapper for the angle at point `b`. |
| `angle_degrees_with_aspect(a, b, c, aspect_ratio)` | Computes a 2D joint angle after scaling normalized x coordinates into pixel-equivalent units. |
| `angle_from_vertical(a, b, aspect_ratio)` | Convenience wrapper for the absolute orientation of a segment relative to image vertical. |
| `angle_from_vertical_with_aspect(a, b, aspect_ratio)` | Computes an aspect-corrected, unsigned segment tilt from vertical. |
| `signed_angle_from_vertical_with_aspect(a, b, aspect_ratio)` | Computes signed horizontal lean from vertical for torso/upper-body movement comparisons. |

#### `pose_coach/model_asset.py` callables

| Callable | Brief role |
| --- | --- |
| `sha256_file(path)` | Streams a file through SHA-256 and returns its hexadecimal digest. |
| `is_valid_model(path)` | Requires the model file to exist, meet the minimum size, and match the pinned digest. |

#### `pose_coach/rtc.py` callable

| Callable | Brief role |
| --- | --- |
| `build_ice_servers(turn_urls, turn_username, turn_credential)` | Returns the default STUN server plus optional TURN servers; rejects partial credentials and non-TURN URLs. |

#### `pose_coach/pose.py` classes and callables

| Callable or type | Brief role |
| --- | --- |
| `_import_video_mediapipe()` | Imports MediaPipe while making its unused optional audio backend unavailable during package initialization, then restores normal module lookup. |
| `ensure_model()` | Reuses a valid bundled model or downloads to a temporary file, validates size and digest, and atomically installs it; removes the temporary download on failure. |
| `PoseDetector.__init__(model_path)` | Creates a one-person MediaPipe video landmarker, a lock, monotonic-timestamp state, and a close finalizer. |
| `PoseDetector.detect(rgb_frame)` | Wraps an RGB array as a MediaPipe image, serializes video inference with increasing timestamps, and returns the first pose or an empty list. |
| `PoseDetector.close()` | Closes the landmarker exactly once while holding the detector lock. |
| `SmoothedLandmark` | Data record for x/y/z, current visibility, and overlay visibility of one landmark. |
| `LandmarkSmoother.__init__(alpha, max_jump, hold_frames)` | Sets EMA strength, low-confidence jump threshold, and brief missing-point hold duration. |
| `LandmarkSmoother.reset()` | Clears remembered landmark positions and missing-frame counters. |
| `LandmarkSmoother.apply(landmarks, aspect_ratio)` | Applies EMA smoothing, suppresses large low-confidence jumps, briefly retains missing landmarks for drawing, and returns the frame's smoothed records. |
| `draw_pose(frame, landmarks, upper_body_only)` | Draws visible landmark dots and configured skeleton connections, optionally omitting hip and lower-body points. |
| `draw_status(frame, phase, reps, feedback, angles, arm_reps)` | Draws the count, phase, feedback, optional left/right curl totals, and finite angle values over the video. |

#### `pose_coach/stream.py` — `WorkoutProcessor`

| Method | Brief role |
| --- | --- |
| `WorkoutProcessor.__init__(exercise, detector, thresholds)` | Creates exercise state, stores the shared detector and thresholds, and initializes the frame lock and smoother. |
| `WorkoutProcessor.reset()` | Atomically clears exercise counts/state and the smoother for a user reset. |
| `WorkoutProcessor.update_thresholds(thresholds)` | Atomically replaces calibration; when values change, interrupts a partial rep and clears smoothing history. |
| `WorkoutProcessor.__call__(frame)` | Main frame pipeline: converts/resizes, detects and smooths, updates exercise state, draws pose/status, then returns the annotated video frame. If no pose is found, it clears smoothing and interrupts partial state. |

#### `pose_coach/exercises.py` state types and methods

| Callable or type | Brief role |
| --- | --- |
| `ExerciseThresholds` | Immutable configuration record for curl, tricep, and squat angle limits plus movement margins. |
| `ExerciseThresholds.__post_init__()` | Rejects non-finite/out-of-range angles, overlapping movement endpoints, and invalid torso margins. |
| `CurlArmState` | Stores one elbow-cycle phase, count, endpoint, torso reference/validity, visibility misses, and optional stable-endpoint frame counters. It is reused by the tricep state with exercise-specific settings. |
| `CurlArmState.interrupt()` | Cancels the partial arm cycle and endpoint candidates while preserving completed reps. |
| `CurlArmState._clear_cycle()` | Clears cycle-only torso reference and validation state. |
| `CurlArmState._begin_cycle(torso_center, torso_length, torso_tilt)` | Captures the stability baseline and marks it valid only when all reference values are finite and usable. |
| `CurlArmState._observe_torso(...)` | Invalidates the active cycle if the torso anchor moves beyond the configured distance or tilt margin, or a measurement is missing. |
| `CurlArmState.update(...)` | Advances the high/flex/high elbow state machine, honors caller-selected thresholds and endpoint confirmations, tracks torso stability, and increments only after a valid flexion-and-return cycle. |
| `ExerciseState` | Holds exercise-wide output (count, phase, cues, angles), independent curl arm states, tricep state/side, torso side, and squat-side/readiness state. |
| `ExerciseState.reset()` | Resets all counts, exercise phases, arm/side locks, partial reps, and feedback to startup values. |
| `ExerciseState.interrupt()` | Clears incomplete arm/squat progress and the tricep side lock while preserving completed totals; the squat side lock is released by squat visibility handling or a full reset. |

#### `pose_coach/exercises.py` helpers and exercise handlers

| Callable | Brief role |
| --- | --- |
| `_point(landmarks, index)` | Reads one landmark's normalized x/y coordinates. |
| `_visibility(landmarks, indexes)` | Returns the lowest visibility in a required landmark chain. |
| `_best_side(landmarks, chains)` | Selects the side with the strongest minimum visibility for its chain. |
| `_torso_measure(state, landmarks, min_visibility, aspect_ratio)` | Maintains/reacquires a visible shoulder/hip side, averages both sides when available, and returns hip-centered displacement anchor, torso length, and torso tilt. |
| `update_exercise(state, landmarks, aspect_ratio, thresholds, measurement_landmarks)` | Normalizes defaults and dispatches to curl, tricep-extension, or squat tracking. It returns an unsupported-exercise cue for unknown names. |
| `_update_curl(...)` | Measures each visible elbow from current landmarks, supplies torso context to its independent arm state, updates left/right counts and phases, and selects concise form feedback. |
| `_visible_landmark_point(landmarks, index)` | Returns a finite x/y point only when the requested landmark meets the visibility threshold. |
| `_visible_landmark_y(landmarks, index)` | Extracts the validated y coordinate for vertical ordering. |
| `_visible_head_points(landmarks)` | Collects visible face landmarks used as the image-space head reference. |
| `_top_visible_head_y(landmarks)` | Returns the topmost visible face-landmark y coordinate, or `None`. |
| `_tricep_upper_torso_measure(landmarks, aspect_ratio)` | Computes a head-anchored position reference, head-to-shoulder span, and upper-body tilt without hip or leg landmarks. |
| `_tricep_posture_feedback(head_top_y, shoulder_y, head_to_shoulders, torso_tilt)` | Checks head-over-shoulder ordering and upright upper-body alignment. |
| `_update_tricep_extension(...)` | Selects one visible arm; enforces head/shoulder posture and elbow-above-face-height at the extended angle; measures the elbow; advances the confirmed high/flex/high cycle; updates rep count and cues. |
| `_squat_height_profile(landmarks, side, torso_length)` | Computes head-relative vertical heights for body, arms/hands/fingers, and paired thigh/calf points; reports missing required visibility. It contains a local `height(y)` normalizer that converts image y to torso-relative height. |
| `_squat_height_feedback(profile, trunk_tilt)` | Checks upright trunk, head/shoulder/hip/body height ordering, leg-chain ordering, and hand/elbow/finger height range. |
| `_update_squat(...)` | Locks the most visible side, computes knee/hip angles and height profile, requires a valid standing start and bottom-to-standing return, then updates phase, count, and cues. |

### `tests/`

Tests are small `unittest` regression checks for geometry, model integrity, WebRTC ICE validation, and exercise-state behavior. They do not provide live browser-camera or deployed TURN-server evidence.

The current tests cover curl and squat tracking but do not directly exercise the seated tricep-extension posture, above-head elbow gate, or three-frame endpoint confirmation.

| File / callable | Role |
| --- | --- |
| `tests/test_pose_asset.py` — `PoseAssetTests.test_bundled_model_matches_pinned_digest()` | Checks that the tracked model matches the expected file integrity data. |
| `tests/test_pose_asset.py` — `PoseAssetTests.test_large_but_modified_file_is_rejected()` | Checks that size alone cannot make a modified model valid. |
| `tests/test_rtc.py` — `RtcConfigurationTests.test_defaults_to_stun_without_turn_credentials()` | Confirms the STUN-only default configuration. |
| `tests/test_rtc.py` — `RtcConfigurationTests.test_adds_configured_turn_servers()` | Confirms a valid TURN configuration is appended. |
| `tests/test_rtc.py` — `RtcConfigurationTests.test_requires_credentials_for_turn_urls()` | Confirms TURN URLs require both credentials. |
| `tests/test_rtc.py` — `RtcConfigurationTests.test_rejects_credentials_without_turn_urls()` | Confirms credentials without a TURN URL are rejected. |
| `tests/test_rtc.py` — `RtcConfigurationTests.test_rejects_non_turn_url()` | Confirms non-TURN schemes are rejected in TURN settings. |
| `tests/test_tracking.py` — `GeometryTests.test_angle_corrects_normalized_coordinates_for_wide_frame()` | Checks aspect-ratio correction for a known right angle. |
| `tests/test_tracking.py` — `GeometryTests.test_landmark_jump_gate_uses_aspect_corrected_distance()` | Checks distance scaling on wide frames. |
| `tests/test_tracking.py` — `CurlTrackingTests.setUp()` | Creates default thresholds for each curl-state test. |
| `tests/test_tracking.py` — `CurlTrackingTests._start_extended(arm)` | Places an arm state at its initial extended endpoint. |
| `tests/test_tracking.py` — `CurlTrackingTests.test_counts_on_first_extension_after_one_flexed_frame()` | Checks a flex followed by extension increments once. |
| `tests/test_tracking.py` — `CurlTrackingTests.test_rejects_cycle_when_torso_moves_beyond_margin()` | Checks that excess torso movement rejects the rep. |
| `tests/test_tracking.py` — `CurlTrackingTests.test_torso_guard_starts_at_the_extended_position()` | Checks the torso baseline is captured at the initial extended position. |
| `tests/test_tracking.py` — `CurlTrackingTests.test_interruption_requires_extension_before_another_rep()` | Checks interruption clears the partial cycle and requires reacquisition. |
| `tests/test_tracking.py` — `SquatTrackingTests._landmarks()` | Builds a synthetic 33-point pose with all points initially hidden. |
| `tests/test_tracking.py` — `SquatTrackingTests.test_selected_squat_side_does_not_switch_mid_session()` | Checks that squat tracking keeps its selected side despite changing visibility. |
| `tests/test_tracking.py` — `SquatTrackingTests.test_reset_releases_selected_side()` | Checks reset clears the side lock and count. |
| `tests/test_tracking.py` — `TorsoTrackingTests._landmarks()` | Builds the synthetic pose used by torso/squat reacquisition checks. |
| `tests/test_tracking.py` — `TorsoTrackingTests.test_reacquires_visible_torso_side_when_no_curl_is_in_motion()` | Checks the curl torso reference can switch to the available shoulder/hip pair. |
| `tests/test_tracking.py` — `TorsoTrackingTests.test_lost_squat_side_cancels_partial_rep_before_reselection()` | Checks a lost selected squat chain cancels the partial rep and releases the side. |
| `tests/test_tracking.py` — `ThresholdTests.test_rejects_overlapping_flexed_and_extended_thresholds()` | Checks invalid curl endpoint configuration raises `ValueError`. |

## Documentation and generated map

| File | Role |
| --- | --- |
| `docs/TECHNICAL_REPORT.md` | Deeper explanation of the tech stack, pose model, WebRTC pipeline, count rules, setup, and known evidence limits. |
| `role.md` | This file: module and callable responsibilities, repository inventory, and runtime progression. |
| `docs/code_graph/code_flow_graph.html` | Standalone interactive viewer for the runtime progression, exercise internals, and source-method map. |
| `docs/code_graph/code_flow_graph_data.js` | Diagram node, method, grouping, and call/data-flow connection definitions loaded by the viewer. |
