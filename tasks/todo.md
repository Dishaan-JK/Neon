# Web App Implementation Checklist

Status: Voice-guided sets and local Kokoro integration are implemented in source. Kokoro now prefers FP16 WebGPU, uses local system TTS when GPU setup fails, and keeps q8 WASM as a last fallback. Web build and Android debug APK pass; real GPU/device latency checks remain pending.

## Current implementation snapshot

- `npm run build` creates the standalone static web bundle at `app/dist/`; Android asset synchronization is a separate script.
- Browser profile and salted PIN verification, local workout history, and GGUF import/storage are implemented with IndexedDB and Web Crypto.
- Finished sessions retain exercise, planned/completed sets, target reps, actual reps by set, completion state, duration, and finish time without a record cap; Home previews three and View more opens the full history.
- Home lets the user set 1–20 sets and 1–100 reps per set, with defaults of 3 and 10.
- The live session counts only confirmed pose-tracker rep increases, automatically completes each target, speaks rep counts and set prompts, runs a 30-second rest, and exposes **Ready for next set** after the rest.
- The next set begins with a timed, spoken 3-2-1. Voice can be muted or skipped when initialization fails; visual tracking and timing remain usable.
- Kokoro-82M FP16 ONNX (`model_fp16.onnx`, about 163 MB) is preferred on WebGPU devices with FP16 support. Otherwise, a local system voice handles announcements to avoid per-count inference lag; q8 WASM is the last fallback. Kokoro uses `af_heart` and light edge fades. First-use downloads and GPU performance are not yet target-device verified.
- The delivery style is set to a warm, lightly upbeat voice at 1.02× speed, with count emphasis and short encouragement after sets.
- New workout records add planned sets, target reps, per-set actual reps, and completion state; records without these fields remain readable.
- The existing MediaPipe pose worker is connected to a dedicated `LiveCameraFrame` component with a desktop side-by-side layout and a stacked phone layout.
- MediaPipe's pose worker is bundled as a classic IIFE script because its WASM loader uses `importScripts`; it is no longer launched as a module worker.
- Wllama 4 is connected as the provisional local GGUF runtime in a worker, with an accelerated load attempt and CPU fallback. The Fit Bot model and model runtime have not been tested together in a browser.
- No browser, camera, persistence, model, accessibility or device tests were run in this implementation pass. User review is the next evidence gate.

## Phase 1: Prove the web platform path

### Task 1: Verify browser camera, pose worker, storage, and local GGUF inference feasibility

**Description:** Run a focused technical spike against the existing MediaPipe worker and browser builds of `llama.cpp`. Verify camera permissions and live frames, import and persistence of the documented Qwen3.5-0.8B Q4_K_M GGUF (about 517 MB) or another compatible test model, WebGPU and CPU fallback behavior, memory use, inference latency, and browser storage behavior on representative desktop and mobile devices. Compare the Android project's pinned native revision with a browser-capable revision. Use a secure test origin and record the resulting support matrix.

**Acceptance criteria:**
- [ ] A fresh camera frame reaches the existing MediaPipe worker and returns pose output without sending video to a server.
- [ ] A representative GGUF can be selected, validated, persisted, reopened, and loaded locally on each proposed supported target.
- [ ] WebGPU and CPU fallback performance, memory requirements, storage quota/persistence behavior, and failure states are recorded.
- [ ] The supported browser/device matrix and exact local inference runtime are documented. If no option preserves the local coach feature at an acceptable speed, record the blocker and resolve the runtime choice before implementation continues.

**Verification:** Manual browser/device spike with timing, memory, storage and camera-freshness evidence; inspect network traffic to confirm no frame/model/prompt upload.

**Dependencies:** None.

**Files likely touched:** `tasks/plan.md`, `tasks/todo.md`, an isolated spike under `experiments/web-runtime/` if code is needed.

**Estimated scope:** Medium.

### Task 2: Prepare the Svelte project for standalone static web delivery

**Description:** Make the existing Svelte/Vite project produce a standalone web build with deployment-safe base paths and remove Android-only asset-copy assumptions from the web build path without deleting the Android prototype. Add only the service-worker/PWA tooling needed for an installable static web app.

**Acceptance criteria:**
- [ ] `npm run build` emits a deployable static web bundle at the intended output directory.
- [ ] Asset paths work for root and configured subpath deployment.
- [ ] MediaPipe WASM and pose-model worker paths use the configured Vite base path instead of Android's `/assets/www/` path.
- [ ] Android APK packaging remains separate and is not required by the web build.
- [ ] App shell can be served over HTTPS from a static host; no application backend is introduced.

**Verification:** Production build plus static-server smoke check at root and subpath.

**Dependencies:** Task 1.

**Files likely touched:** `app/package.json`, `app/package-lock.json`, `app/vite.config.js`, `app/index.html`, `app/README.md`.

**Estimated scope:** Medium.

## Phase 2: Browser product foundations

### Task 3: Add browser-local profile and PIN storage

**Description:** Replace registration, login, session restore, and logout calls to `NeonNative` with a browser-local profile service. Store a salted PIN verifier and session state in IndexedDB, and handle missing, reset, or corrupt site data clearly.

**Acceptance criteria:**
- [ ] Profile creation, sign-in, session restore, and sign-out match the existing UI flow.
- [ ] PIN verification uses Web Crypto with a per-profile salt; the raw PIN is not stored.
- [ ] The interface clearly describes a browser-local profile rather than a server account.
- [ ] Browser storage errors and cleared data return the user to a recoverable setup state.

**Verification:** Focused unit checks for create/login/wrong-PIN/logout/reset paths and a browser persistence check across reloads.

**Dependencies:** Task 2.

**Files likely touched:** `app/src/lib/native.js`, new `app/src/lib/profile-store.js`, new `app/src/lib/local-db.js`, `app/src/App.svelte`.

**Estimated scope:** Medium.

### Task 4: Add browser-local workout history storage

**Description:** Replace workout read/save bridge calls with a browser-local repository that stores each exercise, reps, completed sets, duration, and timestamp without trimming older sessions. Show the latest three on Home and open the complete list with View more.

**Acceptance criteria:**
- [ ] Finishing a session stores the same fields as the existing Android flow.
- [ ] The most recent session appears after reload and remains scoped to the local profile.
- [ ] Every saved session remains available in browser history.
- [ ] Home shows the newest three sessions and exposes View more when history contains additional sessions.
- [ ] Storage failures are surfaced without losing the visible completed-session result.

**Verification:** Focused repository checks for append, ordering, cap, reload, and storage failure behavior.

**Dependencies:** Task 3.

**Files likely touched:** `app/src/lib/local-db.js`, new `app/src/lib/workout-store.js`, `app/src/App.svelte`, `app/src/lib/native.js`.

**Estimated scope:** Small.

### Task 5: Build the responsive auth and home screens

**Description:** Extract the auth and home views from the large Svelte screen into focused components. Establish a polished responsive dashboard while preserving the current visual identity, profile flow, movement cards, model setup entry, and latest-session summary.

**Acceptance criteria:**
- [ ] Auth and home have explicit component boundaries and keep profile actions, all three exercise choices, model setup entry, and latest-session summary.
- [ ] Phone and desktop layouts have no horizontal overflow and provide clear loading, empty, sign-in, and storage error states.
- [ ] The active-session screen remains reachable through an explicit component seam for Task 6.

**Verification:** Responsive browser review at 320 px, common phone sizes, tablet, and desktop; keyboard-only review of the auth and home flows.

**Dependencies:** Tasks 2 and 3.

**Files likely touched:** `app/src/App.svelte`, new `app/src/lib/components/AuthView.svelte`, new `app/src/lib/components/HomeView.svelte`, `app/src/styles.css`.

**Estimated scope:** Medium.

### Task 6: Build the active-session layout with a dedicated camera-frame component

**Description:** Extract the active-session screen into a focused layout. Add a distinct `LiveCameraFrame.svelte` region for video and pose overlay, separate from independently reusable stats, cue, timer, coach note, and session actions. This task establishes UI/component boundaries; browser capture is connected in Task 7.

**Acceptance criteria:**
- [ ] The session layout reserves a visible, dedicated video frame distinct from metrics, cues, timer, and controls.
- [ ] Desktop presents camera and session information in separate regions; mobile stacks the frame and controls with the rep count and finish action easy to reach.
- [ ] Camera placeholder, loading, unavailable, and permission-error visual states are defined without starting the camera from component mount.
- [ ] The session component contract can receive pose state and finish/back events without depending on Android APIs.

**Verification:** Responsive browser review of the session layout and component state placeholders; keyboard and reduced-motion review of session actions.

**Dependencies:** Tasks 2 and 5.

**Files likely touched:** `app/src/App.svelte`, new `app/src/lib/components/LiveSession.svelte`, new `app/src/lib/components/LiveCameraFrame.svelte`, new `app/src/lib/components/SessionMetrics.svelte`, `app/src/styles.css`.

**Estimated scope:** Medium.

## Phase 3: Exercise session and local coach

### Task 7: Connect the camera-frame component to browser capture and the pose worker

**Description:** Give `LiveCameraFrame.svelte` ownership of the local `MediaStream`, video element, and pose canvas, then connect it to the existing pose worker. Keep video rendering independent from session controls and apply back-pressure to frame processing.

**Acceptance criteria:**
- [ ] The active session visibly renders live video in its dedicated frame and overlays the pose skeleton.
- [ ] The worker returns current reps, phase, cue, and optional angle to the separate session metrics.
- [ ] Camera permission is requested only after Start; finish, back navigation, sign-out, and teardown stop every camera track and clear the video source.
- [ ] Camera preview remains live while inference runs; no stale-frame queue grows when inference is slower than camera capture.
- [ ] No audio is requested and no frame is recorded or uploaded.

**Verification:** Browser camera session on target mobile and desktop devices; observe live preview freshness and test permission denial, missing camera, finish, and repeated start/stop.

**Dependencies:** Tasks 1, 2, and 6.

**Files likely touched:** `app/src/lib/components/LiveCameraFrame.svelte`, `app/src/lib/monitor.js`, `app/src/lib/pose.worker.js`, `app/src/App.svelte`.

**Estimated scope:** Medium.

### Task 8: Add browser GGUF import and persistent model management

**Description:** Replace Android's file picker and private model file with browser file selection and browser-managed persistent storage. Validate the GGUF header, show filename/size/progress, preflight space, and support replace/remove and installed status.

**Acceptance criteria:**
- [ ] A user can import a `.gguf` file, see meaningful progress, and receive a clear invalid-file or insufficient-storage error.
- [ ] The selected model remains available after a reload on supported browsers; quota and persistence limitations are explained.
- [ ] A user can replace or remove the model and see installed/size state.
- [ ] The model bytes remain local and are never uploaded or included in the deployment bundle.

**Verification:** Import a small test GGUF and a representative production-size GGUF; reload, replace, remove, and exercise quota/error paths on supported browsers.

**Dependencies:** Tasks 1 and 2.

**Files likely touched:** new `app/src/lib/model-store.js`, new `app/src/lib/model-worker-client.js`, `app/src/App.svelte`, `app/src/lib/local-db.js`.

**Estimated scope:** Medium.

### Task 9: Build the local model runtime worker and browser client

**Description:** Package the Task 1 validated browser inference runtime behind a worker/client interface. Support model load, unload, cancellation, streamed or progress updates, and typed errors without connecting it to the session UI yet.

**Acceptance criteria:**
- [ ] The worker loads the imported compatible GGUF and unloads it on request and teardown.
- [ ] The client receives load/generation progress and streamed output without blocking the main thread.
- [ ] Unsupported hardware, memory pressure, incompatible model, cancellation, and empty output return typed recoverable errors.
- [ ] Model bytes, prompts, and generated output remain in the browser.

**Verification:** Use a small deterministic prompt harness on the Task 1 device matrix; record load time, generation time, memory use, progress, cancellation, and worker teardown.

**Dependencies:** Tasks 1 and 8.

**Files likely touched:** new `app/src/lib/coach.worker.js`, new `app/src/lib/coach-runtime.js`, new `app/src/lib/coach-worker-client.js`, `app/package.json`.

**Estimated scope:** Medium.

### Task 10: Connect worker-based coaching to the session UI

**Description:** Connect the browser model repository and runtime client to the existing local-coach panel. Preserve the current concise coaching prompt policy, progress/status states, load/unload/replace actions, and graceful behavior while pose tracking is active.

**Acceptance criteria:**
- [ ] Ask Coach uses only exercise, rep count, and the current form cue, then returns a concise note.
- [ ] Model status, load/unload, import progress, errors, and Ask Coach busy state appear in the Svelte UI.
- [ ] Model operations do not block UI input or camera presentation; the minimum supported device behavior follows Task 1 findings.
- [ ] The app can unload the model on sign-out and teardown and recover from memory pressure.
- [ ] Prompt text and generated coaching output remain in the browser.

**Verification:** Run the same prompt cases as the native prototype on the Task 1 device matrix while checking camera freshness and UI responsiveness.

**Dependencies:** Tasks 5, 7, 8, and 9.

**Files likely touched:** `app/src/lib/coach-worker-client.js`, new `app/src/lib/coach-service.js`, `app/src/App.svelte`, new `app/src/lib/components/LocalCoachPanel.svelte`.

**Estimated scope:** Medium.

## Phase 4: Voice-guided set workouts

### Task 11: Integrate Kokoro-82M GPU inference with WASM fallback

**Description:** Prefer Kokoro-82M FP16 ONNX weights with WebGPU on compatible devices; if GPU setup fails, use local Android/browser TTS for responsive prompts, with q8 ONNX WASM as a final fallback. Keep the `af_heart` English voice in a dedicated worker. Verify actual provider selection, Vulkan-backed WebGPU on Linux/Android, first-use downloads, cache behavior, runtime assets, English intelligibility, short announcement latency, interruption, and cancellation on supported devices. Keep the optional GGUF coach out of the rep-count path.

**Acceptance criteria:**
- [ ] Each supported runtime selects WebGPU FP16, local system speech, or q8 WASM fallback as expected and speaks rep numbers and fixed session phrases with acceptable latency, or a text-only fallback is documented.
- [ ] Voice download/cache behavior, voice selection, online/offline behavior, ordering, overlap, and stop behavior are recorded on target devices.
- [ ] Speech capability or initialization failure does not block a session or affect visual rep counting.

**Verification:** Manual voice spike on the declared browser/device matrix, including first-use network loading, a cached run, and rapid speak/cancel sequences. Source integration is present; runtime verification is pending.

**Dependencies:** None.

**Files likely touched:** `app/src/lib/voice.worker.js`, `app/src/lib/voice-client.js`, `app/package.json`, `app/src/App.svelte`, `tasks/plan.md`, `tasks/todo.md`.

**Estimated scope:** Medium.

### Task 12: Add set and rep targets to the pre-session flow

**Description:** Let the user choose a positive whole-number set count and reps per set before starting. Start with proposed defaults of 3 sets and 10 reps, allow edits, validate both fields, and pass an immutable prescription snapshot into the active session. Document and enforce the chosen upper bounds.

**Acceptance criteria:**
- [ ] The user can enter and review the set target and reps per set before starting any supported exercise.
- [ ] Empty, fractional, zero, negative, and out-of-range values are rejected with clear inline guidance.
- [ ] Starting a session passes an immutable prescription snapshot so later UI edits cannot change the active workout.
- [ ] The setup works at phone and desktop widths and is keyboard accessible.

**Verification:** Focused input validation plus responsive/keyboard review of the setup-to-session flow.

**Dependencies:** Tasks 5 and 11.

**Files likely touched:** `app/src/App.svelte`, `app/src/lib/components/HomeView.svelte`, `app/src/styles.css`.

**Estimated scope:** Medium.

### Task 13: Implement the active-set, rest, and next-set countdown lifecycle

**Description:** Replace manual set completion with a deterministic workout session state machine. Use confirmed cumulative rep changes from the pose tracker, assign rep deltas only while a set is active, complete a set at its configured target, run a 30-second rest, then wait for the user's **Ready for next set** action. That action starts a timed 3-second 3-2-1 countdown before reps resume; use the same countdown for the first set. Speech may announce the numbers, but the timer controls the transition. Finish after the final set without another rest. Preserve partial results if the user ends early.

**Acceptance criteria:**
- [ ] The flow moves through preparation countdown, active set, rest, ready, next-set countdown, and finished states without double transitions.
- [ ] The current set counter starts at zero and reaches its target exactly; extra pose counts cannot inflate a completed set.
- [ ] The 30-second rest is visible, and **Ready for next set** becomes available only after the full rest interval.
- [ ] Counts during rest and countdown are excluded; the set baseline resets when the countdown completes.
- [ ] The next set starts when the timed countdown reaches zero, even if speech is muted or unavailable.
- [ ] The final completed set announces workout completion and does not offer another rest or next-set action; ending early retains partial progress.

**Verification:** Deterministic state-transition checks for target boundaries, delayed timers/backgrounding, repeated UI events, partial exit, and final-set behavior; manual camera flow for each exercise.

**Dependencies:** Tasks 7 and 12.

**Files likely touched:** new `app/src/lib/workout-session.js`, `app/src/App.svelte`, `app/src/lib/components/LiveSession.svelte`, `app/src/styles.css`.

**Estimated scope:** Medium.

### Task 14: Add ordered spoken rep and set announcements

**Description:** Add a small voice announcer adapter over the speech engine selected in Task 11. Speak each newly confirmed rep count while a set is active; speak the final rep before “Set complete. Take a break for 30 seconds.”; speak the 3, 2, 1 countdown during its timed interval. Provide an in-session mute control. Speech is presentation only and never decides whether a rep or set completed.

**Acceptance criteria:**
- [ ] One confirmed rep increase produces one spoken number; unconfirmed pose changes and repeated state renders produce no speech.
- [ ] The last rep and set-complete phrase play in order, followed by the 30-second rest instruction.
- [ ] Pressing **Ready for next set** starts the timed 3-second countdown; its numbers are spoken when voice is enabled, and reps resume when the timer expires.
- [ ] The final set speaks a workout-complete announcement and does not play a rest or next-set prompt.
- [ ] Muting cancels queued speech while timers and tracking continue; session end and navigation cancel all outstanding utterances.
- [ ] Speech errors remain visible or recoverable without blocking the set state machine, and no camera frames or prompts are sent to the voice engine.

**Verification:** Mock the selected voice adapter for exact event ordering, then manually verify timing, intelligibility, mute, interruption, and cleanup on each target runtime.

**Dependencies:** Tasks 11 and 13.

**Files likely touched:** `app/public/workers/voice.worker.js`, `app/src/lib/voice-client.js`, `app/src/App.svelte`, `app/src/lib/components/LiveSession.svelte`.

**Estimated scope:** Medium.

### Task 15: Save workout prescriptions and per-set results in local history

**Description:** Connect the session result to browser-local history with the requested set target, reps-per-set target, actual count per set, completed-set count, total reps, duration, and completion status. Preserve partially completed results when a user ends early. Keep old IndexedDB entries readable and show useful summary data in Home and workout history.

**Acceptance criteria:**
- [ ] A completed workout record contains planned sets, target reps per set, actual reps per set, completed sets, total reps, duration, and end time.
- [ ] An early-finished workout stores its partial current set and is identified as incomplete.
- [ ] Home and history show planned and completed progress without mislabeling legacy records that lack the new fields.
- [ ] Storage errors leave the current workout result visible and report that it was not saved.

**Verification:** Repository checks for new and legacy records, complete and partial workouts, sort order, and storage failure behavior.

**Dependencies:** Tasks 12 and 13.

**Files likely touched:** `app/src/App.svelte`, `app/src/lib/workout-store.js`, `app/src/lib/components/HomeView.svelte`, `app/src/lib/components/HistoryModal.svelte`, `app/src/styles.css`.

**Estimated scope:** Medium.

### Checkpoint: Voice-guided workout flow

- [ ] A user can prescribe sets and reps, hear each confirmed count, complete each set at its target, rest for 30 seconds, and start the next set with a spoken 3-2-1 countdown.
- [ ] The last set ends without a next-set prompt; muted or unavailable speech leaves visual tracking usable.
- [ ] Workout history records the prescription and actual per-set results while older records remain readable.
- [ ] The selected TTS path is verified on the declared target runtime and does not depend on the optional GGUF coach.

## Phase 5: Fit and release readiness

### Task 16: Add PWA behavior, responsive polish, accessibility, and performance safeguards

**Description:** Add an app manifest and a narrowly scoped service worker for static app assets, finish responsive layout and reduced-motion behavior, and validate bundle/performance targets. Do not precache user models or workout data.

**Acceptance criteria:**
- [ ] The app is installable where supported and its app shell opens offline after first load.
- [ ] Dynamic pose and LLM assets load on demand and are versioned safely.
- [ ] The initial UI bundle is at or below 250 KiB compressed, excluding model/pose/WASM assets.
- [ ] Common phone and desktop layouts, keyboard navigation, focus visibility, contrast, and reduced-motion behavior meet the project's accessibility target.
- [ ] Set/rest/countdown states and the mute/ready controls remain clear and usable with keyboard and screen-reader labels.
- [ ] The worker holds at most one unprocessed pose frame and the UI remains responsive during model and speech operations.

**Verification:** Production bundle report, Lighthouse or equivalent browser profiling, keyboard/accessibility review, offline reload, and mobile layout review.

**Dependencies:** Tasks 2, 5, 6, 7, 9, 10, and 12 through 15.

**Files likely touched:** `app/package.json`, `app/package-lock.json`, `app/vite.config.js`, `app/index.html`, `app/src/styles.css`.

**Estimated scope:** Medium.

### Task 17: Run browser/device parity verification and update setup documentation

**Description:** Verify every parity item against the supported browser/device matrix and update setup instructions with set targets, voice behavior, supported speech runtimes, and limitations.

**Acceptance criteria:**
- [ ] Profile, all three exercises, live video/pose, reps/cues/timer, configured sets/reps, rest, ready countdown, speech, history, and local GGUF coach pass their supported-browser checks.
- [ ] A five-minute live session records at least 12 fresh pose updates per second on the minimum supported workout device with no stale-frame backlog; device, browser, resolution, and measured rate are captured.
- [ ] Network inspection confirms the app sends no camera frame, workout, model, PIN, or coach prompt to a server; spoken announcements use only the selected local/device TTS path.
- [ ] HTTPS camera permission, denial, stop/restart, offline shell, cleared storage, quota, model-load, save-failure, speech-unavailable, and early-finish paths are documented.
- [ ] New workout records show planned and completed sets and actual rep totals/per-set results; history records created before the new fields remain readable.
- [ ] Setup and deployment instructions describe static HTTPS hosting and the declared browser matrix; APK build instructions are labeled as prototype-only.

**Verification:** Browser automation for deterministic UI/data cases plus manual camera, speech, and model runs on the declared devices. Preserve a concise evidence report with each behavior marked as browser-tested or source-only.

**Dependencies:** Tasks 3 through 16.

**Files likely touched:** `app/README.md`, root `README.md`, `docs/TECHNICAL_REPORT.md`, new browser regression/evidence files.

**Estimated scope:** Medium.

