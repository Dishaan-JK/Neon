# Neon Form Coach Web App: Technical and Feature Report

**Prepared:** 2026-12-02
**Scope:** The browser-first Svelte application in `app/`. The root Streamlit application and Android prototype are described only where needed to separate their responsibilities from the web app.

## 1. Executive summary

Neon Form Coach is a browser-run workout tracker with a local profile, webcam pose tracking, workout history, local voice prompts, and an optional on-device text coach. MediaPipe Pose estimates body landmarks, the exercise tracker counts curls, squats, and overhead tricep extensions, and a separate session state machine manages sets, countdowns, rests, and completion. Users may import a compatible GGUF model into the browser and ask it to review workout statistics without sending camera frames to the coach.

The active web application has no remote application server, API service, cloud database, or synchronization service. Camera inference, profile verification, workout logic, voice playback, and optional language-model inference run in the browser. Profile, imported GGUF model, and workout records use IndexedDB; the color-theme preference uses `localStorage`. The app can be hosted as static files, with HTTPS required for camera access on a deployed origin. The Windows launcher instead serves the same embedded site from a loopback address.

## 2. Product boundary

This report treats `app/src/` and the browser assets under `app/public/` as the active web product.

- `app/` is the standalone Svelte web app and its packaging/build code.
- The root `app.py` and `pose_coach/` files implement a separate Python/Streamlit coach. They are not the back end of the Svelte app.
- `app/android/` contains a retained Android WebView/native prototype. Its Kotlin and JNI services are not called by the current browser app flow.
- `app/packaging/` contains the Windows desktop launcher and release artifacts. The launcher hosts the static web bundle locally; it does not turn the app into a cloud service.

## 3. Architecture and data flow

```mermaid
flowchart LR
    User[User] --> UI[Svelte UI<br/>App.svelte and components]
    UI --> Auth[profile-store.js<br/>PIN verification]
    Auth --> DB[(IndexedDB<br/>profile, models, workouts)]
    UI --> Camera[Browser camera API<br/>getUserMedia]
    Camera --> Monitor[monitor.js<br/>frame scheduling and overlay]
    Monitor --> Worker[pose.worker.js<br/>Web Worker]
    Worker --> MP[MediaPipe Tasks Vision<br/>WASM and pose model]
    MP --> Tracker[exercise-tracker.js<br/>landmarks to reps and cues]
    Tracker -->|pose state| Monitor
    Monitor -->|state and landmarks| UI
    UI --> Session[workout-session.js<br/>sets, countdown, rest, totals]
    Session --> Voice[voice-client.js<br/>local PCM clips]
    Session --> Store[workout-store.js]
    Store --> DB
    UI --> Model[model-store.js<br/>GGUF import and storage]
    Model --> DB
    UI --> Coach[coach-client.js]
    Coach --> CoachWorker[coach.worker.js<br/>Wllama WASM inference]
    CoachWorker -->|session statistics and chat| Coach
    UI --> Theme[theme-store.js]
    Theme --> Local[(localStorage<br/>theme preference)]
```

### Frame-processing sequence

1. The user selects an exercise and starts a session. `App.svelte` validates the prescription and changes to the live-session screen.
2. `LiveCameraFrame.svelte` calls `startPoseMonitor` in `monitor.js`. The monitor requests a user-facing camera stream with audio disabled and creates a worker.
3. The monitor sends the worker the MediaPipe WASM path, bundled pose-model path, exercise ID, and then transferable `ImageBitmap` frames.
4. `pose.worker.js` initializes a one-person MediaPipe video landmarker. It tries the GPU delegate first and falls back to CPU if initialization fails. If inference later fails, it makes one CPU rebuild attempt.
5. `exercise-tracker.js` converts image/world landmarks into joint angles, repetition state, phase, and a short cue. The worker posts the pose result to the monitor.
6. `monitor.js` draws a mirrored skeleton on a canvas over the video and passes exercise state to `App.svelte`.
7. `App.svelte` forwards cumulative repetition changes and timer ticks to `workout-session.js`. Returned events drive progress updates and optional spoken prompts.
8. When the user finishes, `workout-store.js` writes the session record to IndexedDB. The home screen reloads its recent list from the same store.

Before the home screen, `App.svelte` checks the local profile state. `profile-store.js` creates and verifies a numeric PIN using Web Crypto PBKDF2 and stores the profile in IndexedDB. Coach setup is optional: `model-store.js` validates and stores an imported GGUF file; `coach-client.js` sends the file to `coach.worker.js`, which runs Wllama/WebAssembly inference. The worker receives selected session statistics and a bounded recent conversation, but it does not receive camera frames.

Only one inference frame is kept in flight. The monitor also spaces frame submissions by at least 75 ms, which caps its requested processing cadence near 13 frames per second and avoids building a queue of stale frames.

## 4. Technology stack

| Area | Technology | Role in the current product |
|---|---|---|
| UI framework | Svelte 5 | Composes the home, live-session, camera, and history views. |
| Front-end language | JavaScript ES modules | Session orchestration, camera management, pose tracking, persistence, and audio playback. |
| UI markup | Svelte component markup | Binds application state and user actions to the views. |
| Styling | CSS | Responsive layout, visual themes, camera/session panels, and progress presentation in `app/src/styles.css`. |
| Build and development server | Vite 7 | Compiles the Svelte application and serves it during local development. |
| Worker bundling | esbuild | Bundles `pose.worker.js` and its imports into a browser worker asset. |
| Pose estimation | MediaPipe Tasks Vision 0.10.14 | Produces image and world pose landmarks in the browser. |
| Pose runtime | WebAssembly (WASM) | Runs the MediaPipe vision runtime using the copied assets in `app/public/mediapipe/wasm/`. |
| Pose model | MediaPipe Pose Landmarker Lite task asset | Supplies the local model used by the worker. |
| Local workout persistence | IndexedDB | Stores workout history in the `workouts` object store. |
| Local profile and model persistence | IndexedDB and Web Crypto | Stores the profile verifier and optional GGUF file; derives PIN verifiers with PBKDF2-HMAC-SHA-256. |
| Local text coach | Wllama 4 and WebAssembly | Runs an optional user-imported GGUF model in a worker for session-statistics review and chat. |
| Theme preference | `localStorage` | Stores the selected `dark` or `light` theme. |
| Workout audio | Web Audio API and bundled PCM16 | Decodes and serially plays known count and set-completion clips. |
| Voice asset generation | Node.js JavaScript, Kokoro JS, Transformers.js | Build-time script generates the fixed audio phrase bank; it is not speech inference at workout runtime. |
| Static delivery | HTTPS static hosting | Serves the compiled site, WASM files, pose model, and voice assets. |
| Windows package | Rust launcher and PowerShell build script | Embeds and serves the static site on loopback, then opens the default browser. |
| Retained Android prototype | Kotlin, C++, JNI, llama.cpp | Separate WebView/native code; not part of the current Svelte browser flow. |

The app source does not use TypeScript, Python, SQL, or a server-side framework for its active web path. The Node.js tooling uses JavaScript modules. Kotlin/C++ and Rust/PowerShell belong to the adjacent Android and Windows packaging paths, respectively.

### Primary package versions

The declarations in `app/package.json` specify Svelte `^5.0.0`, Vite `^7.0.0`, MediaPipe Tasks Vision `0.10.14`, Wllama `^4.0.0`, esbuild `^0.28.2`, Transformers.js `3.8.1`, and Kokoro JS `1.2.1`. `sharp` is overridden to `0.35.6`. The package lock file records the resolved dependency tree.

## 5. Browser services and back-end services

### Back end

There is no active application back end for the web app. The source contains no web API client for user accounts or workout records, no remote workout database, and no server-side pose inference path. Deployment can use a static host; that host serves files but does not process the workout.

### Browser APIs

- **Camera:** `navigator.mediaDevices.getUserMedia` captures video with audio disabled. The app requests the user-facing camera and ideal video dimensions of 640×480.
- **Web Worker:** Pose inference runs away from the Svelte UI thread so camera-frame processing does not own the main rendering loop.
- **MediaPipe GPU/CPU delegates:** The worker attempts GPU inference and falls back to CPU when needed. Hardware support and speed depend on the browser and device.
- **Canvas 2D:** `monitor.js` mirrors and draws visible landmarks and skeletal connections over the camera video.
- **IndexedDB:** The `workouts` store is the current persistent record store. Records are local to the browser profile and origin.
- **Local profile:** A local name and PIN control entry to the app. A random 16-byte salt and PBKDF2-HMAC-SHA-256 verifier (210,000 iterations, 256-bit output) are stored; the PIN itself is not stored. This is local profile gating, not a remote account or multi-user service.
- **Optional GGUF model:** The user imports a `.gguf` file. The app checks the file extension, minimum size, `GGUF` header, and estimated browser quota before storing it in IndexedDB. The model is loaded into Wllama in a worker and can be unloaded or deleted.
- **Local coach:** The coach receives workout counts, plan, timing, current phase, tracker cue, and bounded chat history. The system prompt says the cue is not proof of form, the model receives no camera frames, and the coach should not diagnose injuries. Inference is on-device and can be resource intensive; users supply the model file.
- **`localStorage`:** Stores the theme selection. A storage failure does not prevent the current page from applying the selected theme.
- **Web Audio:** `AudioContext` decodes the PCM phrase bank into audio buffers and serializes playback. Browser audio policy requires activation from a user gesture.
- **Static asset fetches:** The app fetches the voice manifest and PCM file from its own configured asset base path. The worker also loads the same-origin worker script, WASM runtime, and pose model.

The active web flow has no cloud account, analytics service, synchronization, or remote inference endpoint. Camera frames go to the local pose worker, not to the language model or an app server. The voice generator does need internet access when a developer regenerates the voice bank; normal app use plays the generated clips shipped with the site. Local profile PIN verification is not server authentication and does not protect browser data from someone with access to that browser profile or developer tools.

## 6. Current user-facing features

### Home and prescription

- Create a local profile with a display name and 4–12 digit PIN, sign in, and sign out. Profile verification is performed locally.
- Select from **Bicep curls**, **Squats**, and **Seated overhead tricep extension**.
- Set the number of sets and target repetitions per set. `validatePrescription` accepts 1–20 sets and 1–100 reps per set.
- Start a live session only after a prescription is valid. The default is three sets of ten repetitions.
- See up to three recent workout summaries on the home screen and open the full history when more records exist.
- Switch between dark and light themes. The preference persists in the current browser.

### Live camera and movement feedback

- Request camera access only after the user starts a session.
- Show live video with a mirrored pose overlay, processing status, movement phase, current form cue, and joint-angle readout when one is available.
- Report common camera startup failures, including denied permissions, no camera, a camera in use, insecure origin, and unsupported browser capability.
- Keep the video in a separate camera frame from the workout summary and controls.

### Bicep curl tracking

- Track left and right arms independently and show their counts for the current set.
- Use aspect-corrected 2D elbow angles for front views and prefer MediaPipe world-space 3D angles for detected side views when available.
- Detect front/side orientation from shoulder width relative to torso length, requiring repeated observations before switching the measurement mode.
- Check arm landmark confidence and visibility. The shoulder, elbow, and wrist chain must meet the stricter curl confidence threshold.
- Require the wrist to start below the elbow when the arm is extended. A valid repetition moves from extension to 70 degrees or less and returns to at least 145 degrees.
- Confirm endpoints across three observations and reject a cycle when the hip-anchored torso moves beyond its configured internal drift/tilt limits.
- Detect likely left/right landmark crossing in side views and debounce arm reassignment before changing the pairing.

### Squat tracking

- Require a visible shoulder–hip–knee–ankle chain and hold the selected body side through the movement cycle.
- Measure the knee angle with aspect correction and show a torso-tilt cue when the torso is too inclined.
- Use an internal bottom threshold of 105 degrees and standing threshold of 155 degrees. A count requires reaching the standing endpoint, descending to the bottom endpoint, and returning to standing.
- Reset the partial movement state if the selected chain is lost, so a repetition cannot bridge a tracking gap.

### Overhead tricep-extension tracking

- Find and hold one visible raised arm while the head remains in view; the tracker keeps the selected side through the movement.
- Require the elbow to stay above the head and the elbow/wrist landmarks to remain measurable.
- Count a repetition through the configured bent and extended elbow-angle endpoints, with repeated-frame confirmation. If the tracked arm is lost or the cycle becomes invalid, the partial repetition is not counted.

### Set timing and progress

- Start each set with a three-second countdown once pose monitoring and voice initialization have resolved.
- Count only increases in the tracker’s cumulative rep total while the session phase is active.
- When the target for a set is reached, record that set and start a 30-second rest before showing **Ready for next set**.
- Require the user to acknowledge readiness before the next set countdown begins.
- Show the current set, target and completed reps, completed-set count, countdown/rest time, and elapsed session time.
- Allow the user to finish early. The session result can preserve an incomplete workout and the current partial set when one is active.

### Spoken prompts

- Play bundled local audio for confirmed repetition counts, the 3-2-1 count-in, set completion, rest, and workout completion.
- Offer a mute/unmute control during the live workout.
- Use a bank of at least 102 fixed phrases: spoken counts 1–100 plus two set-completion prompts. Playback accepts known phrases from the bank; it does not synthesize arbitrary text.
- The bank is stored as a manifest plus concatenated little-endian PCM16 audio. `voice-client.js` validates descriptors and rejects invalid or silent clips before playback.

### Optional on-device coach

- Import a user-selected GGUF model, inspect whether it is stored or loaded, load it for a session, unload it to release runtime memory, replace it, or remove it from browser storage.
- Ask for a workout review and continue a chat while the session screen is open. The context includes the exercise, elapsed time, total reps, planned and completed sets, reps by set, current-set progress, average rep pace, current phase, tracker cue, and arm totals for curls.
- The app does not bundle a language model. The model file can be large and must fit browser storage quota and device memory. Acceleration is attempted first, followed by CPU inference with a small thread count.

## 7. Workout records and history

`workout-store.js` writes normalized records to IndexedDB and orders them newest first when listing. The web app record can include:

- Exercise ID and display name.
- Total repetitions, completed sets, planned sets, and target reps per set.
- Repetitions per set, including partial active-set progress where applicable.
- Completion state and elapsed duration.
- Left/right curl totals.
- End timestamp and IndexedDB-generated record ID.

The home screen summarizes the latest three sessions. The history dialog shows all currently stored sessions, date/time, sets completed versus planned when available, total reps, target reps, per-set reps, completion state, left/right curl reps, and duration.

This history belongs to the browser profile and site origin. The source provides no cloud backup, cross-device sync, or history export feature. Browser data clearing or eviction can remove these records. Profile and model records are local to the same browser profile and origin; signing out marks the profile unauthenticated but does not encrypt or erase IndexedDB data.

## 8. Common use cases

1. **Count a home curl workout:** Select Bicep curls, enter a set/repetition target, start the session, allow the camera, keep the arm visible, and follow the bend/extension cue. Watch left and right counts separately.
2. **Track a squat session:** Select Squats, position the camera side-on with the body visible, start the session, and follow the descend/stand cues while the tracker validates the knee cycle.
3. **Follow timed sets:** Use the countdown to begin, follow the rest timer after each target is met, and tap **Ready for next set** to continue.
4. **Exercise with audio prompts:** Enable the browser audio context during session start, leave voice enabled for spoken count/set prompts, or mute it in the live session.
5. **Review local history:** Return home to see recent sessions or open the full history for set, rep, duration, and arm totals.
6. **Ask the local coach:** Import a compatible GGUF model, load it, and request a review of workout statistics or ask follow-up questions. The model runs on the current device and does not receive camera frames.
7. **Use a local profile:** Create a profile on the browser origin and sign in later with the PIN. This provides a local user gate, not centralized identity or cross-device accounts.
8. **Host the browser app:** Run the Vite development server locally or build the static site for HTTPS hosting. Use a path-specific `VITE_BASE_PATH` when deploying under a subdirectory.
9. **Use the Windows package:** Run the packaged x64 launcher, which serves the embedded site from loopback and opens it in the browser. Camera, profile, history, model storage, and inference remain local browser features.

## 9. Build and deployment

From `app/`:

```sh
npm install
npm run dev
```

The development command copies MediaPipe WASM assets, bundles the pose worker, and starts Vite. For a static production build:

```sh
npm run build
```

The build output is `app/dist/`. Static deployment must use HTTPS for camera access outside localhost. Vite’s `base` setting is read from `VITE_BASE_PATH` to support subdirectory hosting.

`npm run generate:voice-bank` is a separate developer/package task. `app/scripts/generate-voice-bank.mjs` downloads/loads the Kokoro q8 source model through Transformers.js, synthesizes the fixed phrase set on CPU, converts the samples to PCM16, and writes the manifest and audio into `app/public/voice-bank/`. The runtime web app consumes those generated files; it does not run Kokoro.

The Windows build is orchestrated by `app/packaging/build-windows.ps1`: it builds the site, compresses static files into Rust include assets, builds the Windows launcher, then copies the executable and release notices. The Rust launcher serves those files on a private loopback address.

On Windows, run the PowerShell build script from a terminal with Node.js and the Rust MSVC target installed, using an x64 Visual Studio Build Tools environment so `link.exe` is available:

```powershell
cd app
.\packaging\build-windows.ps1
```

The script places `NeonFormCoach.exe`, the usage and third-party notices, and `SHA256SUMS.txt` under `app/packaging/release/`.

The repository also retains `npm run build:android` and APK scripts. They copy the web build into an Android WebView asset folder and build a wrapper, but the README says the current browser UI/runtime has not been validated in that wrapper. Treat this as a separate prototype path, not the default web deployment.

## 10. Important program logic and boundaries

- **Frame loop:** `monitor.js` serializes frame work and limits submission cadence, keeping pose inference from accumulating stale frames and protecting UI responsiveness.
- **Worker boundary:** `pose.worker.js` owns MediaPipe initialization and GPU-to-CPU recovery; `coach.worker.js` owns Wllama model loading and generation. Both keep expensive computation off the UI thread.
- **Rep state machines:** `exercise-tracker.js` requires valid start/end movement cycles and repeated endpoint observations before incrementing. Missing or low-confidence landmarks invalidate partial movement state to avoid counting across tracking gaps.
- **Session state machine:** `workout-session.js` keeps countdown, active set, rest, next-set readiness, and finish transitions separate from pose geometry. Rep updates are accepted only during active phases.
- **Persistent state:** `local-db.js` owns database opening and request/transaction error handling. Feature-specific stores normalize profile, model, and workout records rather than exposing IndexedDB transaction details to UI components.
- **Windows host boundary:** The Rust launcher embeds the generated static site, binds only to IPv4 loopback, validates request method/host/path, serves compressed assets, and opens the browser. It is a desktop packaging host, not an application backend or native workout UI.
- **Android boundary:** `app/android/` retains a separate WebView/native prototype. Its Kotlin/JNI code is not called by the browser flow described in this report.

## 11. Limits and operational considerations

- The pose model estimates 2D/3D landmarks; it is not a calibrated 3D motion-capture system. Camera angle, framing, lighting, clothing, body occlusion, and device performance affect estimates.
- The browser app supplies heuristic exercise cues and counts. It is not a medical service and does not diagnose injuries or guarantee exercise form.
- A secure browser context is required for camera capture on hosted sites. Local development on `localhost` is treated as secure by modern browsers.
- GPU inference availability varies. CPU fallback increases compatibility but can reduce frame throughput on slower hardware.
- The audio phrase bank is fixed. Browser audio may require a user gesture, and playback can fail if the browser or device blocks audio.
- Data is local to a browser origin. There is no server-side recovery if the local browser profile is cleared or unavailable.
- The PIN gate is local application state, not encryption or operating-system account security. Users should not treat it as a security boundary for sensitive data.
- GGUF model compatibility and inference speed vary by model, browser WebAssembly support, available memory, and device CPU/GPU. Very large models can fail to load even if storage succeeds.
- Voice-asset regeneration needs internet access and a compatible build environment. Normal workout playback uses the bundled clips.

## 12. Source map

| Source | Responsibility |
|---|---|
| `app/src/App.svelte` | App state, screen routing, session lifecycle, event handling, save flow, and top-level component wiring. |
| `app/src/lib/components/HomeView.svelte` | Exercise and prescription selection, recent-session summary, start action, and theme control. |
| `app/src/lib/components/AuthView.svelte` | Local profile registration and PIN sign-in forms. |
| `app/src/lib/components/LiveSession.svelte` | Live metrics, session progress, arm totals, voice control, and finish/next-set actions. |
| `app/src/lib/components/LiveCameraFrame.svelte` | Video/canvas elements and camera-monitor lifecycle. |
| `app/src/lib/components/HistoryModal.svelte` | Full local workout-history presentation. |
| `app/src/lib/monitor.js` | Camera access, worker lifecycle, frame scheduling, overlay rendering, and status propagation. |
| `app/src/lib/pose.worker.js` | MediaPipe initialization, GPU/CPU selection/recovery, and worker message handling. |
| `app/src/lib/exercise-tracker.js` | Landmark geometry, curl/squat (and retained tricep) state machines, cues, and rep counters. |
| `app/src/lib/workout-session.js` | Prescription validation, set/countdown/rest state, events, snapshots, and result assembly. |
| `app/src/lib/voice-client.js` | Local phrase-bank validation, queueing, mute, playback, and audio cleanup. |
| `app/src/lib/profile-store.js` | Local profile state, PIN validation, Web Crypto verifier derivation, sign-in, and sign-out. |
| `app/src/lib/model-store.js` | GGUF header and quota validation, IndexedDB import, status, retrieval, and removal. |
| `app/src/lib/coach-client.js` | Worker request/response coordination for model load, unload, and chat. |
| `app/src/lib/coach.worker.js` | Wllama model lifecycle, CPU fallback, session-context prompt construction, and local generation. |
| `app/src/lib/local-db.js` | IndexedDB opening, request/transaction promises, and storage error messages. |
| `app/src/lib/workout-store.js` | Workout record normalization, save, and newest-first listing. |
| `app/src/lib/theme-store.js` | Theme preference read/write and document-root theme application. |
| `app/src/lib/asset-path.js` | Resolves static asset URLs relative to Vite's configured base path. |
| `app/scripts/copy-mediapipe.mjs` | Copies the installed MediaPipe WASM runtime and notice into public assets. |
| `app/scripts/build-pose-worker.mjs` | Bundles the source worker for browser use. |
| `app/scripts/generate-voice-bank.mjs` | Generates the fixed PCM16 speech assets at build time. |
| `app/scripts/prepare-windows-package.mjs` | Compresses static files and generates the Rust embedded-asset table. |
| `app/packaging/windows-launcher/src/main.rs` | Windows loopback HTTP server and browser launcher. |
| `app/packaging/build-windows.ps1` | Windows build, packaging, release artifact, and checksum orchestration. |

## 13. Evidence and validation note

This report was written from the `main` branch `app/src/` implementation, `app/package.json`, packaging scripts, public assets, and `app/README.md`. A packaged executable is generated separately for this branch; this report describes source behavior and does not imply a Windows runtime or device check unless it is explicitly recorded with the release artifact.
