# Implementation Plan: Neon Form Coach Web App

Source spec: [the existing Android prototype](../app/README.md), [Svelte UI](../app/src/App.svelte), and [browser pose tracker](../app/src/lib/monitor.js).

## Direction

Build Neon Form Coach as a custom, browser-first Svelte web app instead of delivering an Android APK. Reuse the current Svelte 5 and Vite UI and the MediaPipe pose worker where practical. Replace Android-only storage, file picking, and `llama.cpp` JNI calls with browser services. The Android project remains a feature reference during migration; APK packaging is not a delivery target for this plan.

The web app keeps the existing local profile and PIN flow, exercise selection, live pose and rep tracking, form cues, session timer, locally saved workout records, and optional on-device GGUF coach. It adds a workout prescription for sets and reps, spoken rep counts, automatic set completion, a 30-second rest, and a user-started countdown before the next set. Camera frames, imported models, profile data, workout records, and coaching prompts stay in the browser and are not sent to an application server.

## User experience

- Keep profile creation, PIN sign-in, and sign-out.
- Keep the three supported movements: bicep curls, squats, and seated overhead tricep extensions.
- During a workout, show live video in a dedicated `LiveCameraFrame` widget, separate from the session metrics, form cue, timer, and controls. The widget owns the `<video>` element and pose canvas overlay.
- On wide screens, place the camera frame beside the session information. On phones, stack the frame and controls vertically with the count and finish action easy to reach.
- Ask for camera permission only after the user starts a session. Stop all camera tracks when the session ends or the user leaves it. Show clear permission, camera, and model errors.
- Store every workout session's exercise, rep count, completed sets, duration and finish time. Show the latest three on Home and add a View more action when additional sessions exist.
- Before a session, let the user enter positive whole-number targets for sets and reps per set. Use provisional defaults of 3 sets and 10 reps per set.
- During each active set, speak each newly confirmed rep count. At the target, say, “Set complete. Take a break for 30 seconds.” Show a 30-second rest countdown and enable **Ready for next set** when it reaches zero.
- When the user chooses **Ready for next set**, run a 3-second “3, 2, 1” countdown and speak the numbers when voice is enabled; start the next set at zero even if speech is unavailable. Use the same countdown for the first set for a consistent flow.
- After the final set, announce workout completion. Keep visible counters usable when speech is muted or unavailable.
- Let the user mute or re-enable spoken announcements during the session. Cancel pending speech when a session ends or the screen is left.
- Keep optional local model import, load, unload, and coaching-note actions. Show model size, import/load progress, device capability, storage, and memory errors.
- Respect keyboard navigation, visible focus, touch targets, and reduced-motion preferences. Motion should clarify state changes and remain short.

## Architecture decisions

1. **Static Svelte SPA.** Keep Svelte 5 and Vite. Serve built assets from a static HTTPS origin; do not add an application backend or account service. Configure the Vite base path for root and subpath deployments. PWA/offline installation is a later fit-and-finish item, not required by the current web milestone.
2. **Browser-owned local services.** Replace `nativeCall()` with small interfaces for profile/PIN storage, workout history, camera sessions, model files, and coaching inference. Use IndexedDB for profile, workout and imported model data. Derive a salted PIN verifier with Web Crypto; describe the PIN as a local profile gate, not a server identity or account.
3. **Keep pose work off the UI thread.** Reuse `@mediapipe/tasks-vision`, the existing `pose.worker.js`, and the existing exercise tracker. Load pose assets only when a session starts. Use frame back-pressure so inference skips stale frames instead of building a queue.
4. **Keep camera presentation separate from session controls.** A `LiveCameraFrame.svelte` component owns the local `MediaStream`, video element, and transparent skeleton canvas. It passes sampled frames to the pose worker and emits tracking state to the parent session screen. No WebRTC server is needed for the browser-to-widget path; the stream stays local in the page.
5. **Store large model files in browser-managed storage.** The first implementation keeps imported GGUF files as Blobs in IndexedDB, checks estimated free origin storage, requests persistent storage where available, handles quota failures, and lets the user replace or remove a model. Consider OPFS if target-browser testing shows that IndexedDB is too slow or memory intensive. Never assume the browser will retain data after the user clears site data.
6. **Run coaching inference locally in a worker.** Wllama 4 is wired as the provisional browser runtime, with WebAssembly and CPU fallback. Keep model loading and token generation off the UI thread. Verify the GGUF and performance on the user's target browsers before choosing a default. This implementation is a live trial path, not a verified runtime decision.
7. **Require a secure origin for camera and storage APIs.** Production and device testing use HTTPS. Local development uses `localhost`. Browser camera access requires a secure context and user permission: [MDN `getUserMedia()`](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).
8. **Keep workout progression deterministic.** A session state machine owns preparation countdown, active set, rest, ready-to-start, and finished states. It reacts only to confirmed rep-count changes from the pose tracker, caps each set at its configured target, and gates counting and speech while resting or between sets. It does not ask the language model to count reps or control timers.
9. **Use a higher-quality local speech model for fixed workout phrases.** The web implementation uses Kokoro-82M with FP16 ONNX weights (~163 MB) on WebGPU when FP16 is supported. If GPU initialization fails, prefer a local Android/browser TTS voice for responsive announcements; q8 weights (~92.4 MB) on WASM are the final fallback. The browser selects its graphics API (Vulkan on Linux/Android). Keep warm, lightly upbeat delivery, short counts/prompts, and smooth audio clip edges. The set state machine owns all timing; expose mute and continue-without-voice controls, and keep the optional GGUF coach separate. First use downloads only the selected Kokoro model/voice/runtime assets; verify actual backend, latency, and speech quality on target devices before release.
10. **Extend workout records additively.** New records include planned sets, reps per set, completed sets, total reps, and per-set results. Existing local history records without the new fields remain readable.

## Feature parity checklist

| Existing capability | Web target |
| --- | --- |
| Local name and PIN profile | Browser-local profile and PIN gate, including create, sign in, and sign out |
| Exercise selection | Same three exercises and guidance |
| Live workout session | Camera preview, pose skeleton, reps, movement phase, form cue, angle when available, elapsed timer, and finish action |
| Local camera handling | Permission on session start; live preview; tracks stopped on finish; frames never recorded or uploaded |
| Prescribed sets and reps | User-selected set count and reps per set; per-set rep counter and set progress |
| Voice-guided progression | Speak confirmed rep counts; announce set completion and a 30-second rest; enable the next-set action after rest; speak a 3-2-1 start countdown |
| Workout persistence | Save exercise, planned and completed sets, target and actual reps, per-set results, duration, and timestamp locally without trimming history; show the latest three on Home and expose the full log with View more |
| Optional on-device coach | Import a compatible GGUF, show progress and status, load/unload, and request a short coaching note from local session state |
| Privacy behavior | No service account, synchronization, camera upload, workout upload, model upload, or prompt upload |

Parity means the current Svelte/Android prototype's user-visible features and local privacy behavior. It does not add the separate root Streamlit app's calibration controls or claim medical assessment.

## Task list

### Phase 1: Prove the web platform path

- [ ] Task 1: Verify browser camera, pose worker, storage, and local GGUF inference feasibility.
- [ ] Task 2: Prepare the Svelte project for standalone static web delivery.

### Checkpoint: Platform gate

Implementation is proceeding on the user's request. Wllama 4 is installed and connected, but Task 1 remains open until the user checks the model and camera on target devices.

- [ ] A representative desktop and mobile browser can run the pose worker in a secure context.
- [ ] The current coaching model (or a user-selected compatible GGUF of comparable capability) imports, persists, loads, and returns a local note on the declared target device set.
- [ ] Model memory, inference latency, storage quota behavior, and browser support are recorded. If the local coach cannot meet the feature and performance requirements, stop before deleting the Android implementation and resolve the runtime choice.

### Phase 2: Browser product foundations

- [ ] Task 3: Add browser-local profile and PIN storage.
- [ ] Task 4: Add browser-local workout history storage.
- [ ] Task 5: Build the responsive auth and home screens.
- [ ] Task 6: Build the active-session layout with a dedicated camera-frame component.

### Checkpoint: Core web flow

- [ ] Users can create a local profile, sign in, choose each existing exercise, and see their latest saved workout.
- [ ] The app shell works at phone and desktop widths without horizontal overflow.

### Phase 3: Exercise session and local coach

- [ ] Task 7: Connect the camera-frame component to browser capture and the pose worker.
- [ ] Task 8: Add browser GGUF import and persistent model management.
- [ ] Task 9: Build the local model runtime worker and browser client.
- [ ] Task 10: Connect worker-based coaching to the session UI.

### Checkpoint: Feature parity

- [ ] All existing profile, exercise, live session, persistence, and optional local coach flows work in the browser.
- [ ] Finishing or leaving a session stops camera tracks; the video and model never leave the browser.

### Phase 4: Voice-guided set workouts

- [ ] Task 11: Integrate Kokoro-82M GPU inference with a WASM fallback and verify on target browsers/devices.
- [ ] Task 12: Add set and rep targets to the pre-session flow.
- [ ] Task 13: Implement the active-set, rest, and next-set countdown lifecycle.
- [ ] Task 14: Add ordered spoken rep and set announcements.
- [ ] Task 15: Save workout prescriptions and per-set results in local history.

### Checkpoint: Voice-guided workout flow

- [ ] A user can prescribe sets and reps, hear each confirmed count, complete each set at its target, rest for 30 seconds, and start the next set with a spoken 3-2-1 countdown.
- [ ] The final set ends the workout without a next-set prompt; muting or unavailable speech does not stop visual tracking.
- [ ] Workout history records the prescription and actual per-set results while older records remain readable.

### Phase 5: Fit and release readiness

- [ ] Task 16: Add PWA behavior, responsive polish, accessibility, and performance safeguards.
- [ ] Task 17: Run browser/device parity verification and update setup documentation.

### Checkpoint: Ready for review

- [ ] Required browser and device matrix is documented with evidence for camera, pose freshness, session persistence, and local model behavior.
- [ ] Production build works from a static HTTPS host and the app shell opens offline after first load.
- [ ] No unapproved network path sends camera frames, models, workout data, or coaching prompts.

## Performance and quality targets

- Keep the initial UI bundle at or below 250 KiB compressed, excluding MediaPipe WASM, pose model assets, and optional language-model files. Load the pose and LLM runtimes only when needed.
- Keep pose inference and local LLM generation in workers. While either is running, taps, navigation, the video element, and session controls remain responsive.
- Keep speech event-driven and short. A confirmed rep triggers one count; speak the final rep before the set-complete message; cancel stale queued speech when a session ends.
- Process no more than one pose frame at a time; target at least 12 fresh pose updates per second on the minimum supported workout device during a five-minute session, without accumulating stale frames. Record the tested device, browser, resolution, and measured rate.
- Keep the camera frame live independently of pose inference. Update count/cue state as soon as a worker result arrives.
- Fit a 320 px-wide viewport and common phone portrait/landscape and desktop layouts without clipped controls or horizontal scrolling.
- Honor `prefers-reduced-motion`; avoid blocking transitions or decorative animation during exercise.

## Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Browser WebGPU support and `llama.cpp` WebAssembly integration vary | The optional local coach could be slow or unavailable on some target browsers | Make the runtime spike Task 1; test WebGPU and CPU fallback on declared hardware before UI migration depends on them. The upstream browser WebGPU build path has an experimental integration boundary. |
| A GGUF model is large and browser storage is quota-managed | Import may fail or an origin's data may be evicted | Estimate storage, request persistence where available, stream file writes, handle quota errors, and provide replace/remove controls. See [MDN storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria). |
| Pose inference and language-model inference compete for memory and compute | Video freshness and response time can degrade | Use separate workers, lazy model loading, frame back-pressure, model unload controls, and a measured minimum device profile. |
| Speech synthesis availability and voice quality differ across browsers and devices | Announcements may be silent, delayed, or use an unexpected voice | Verify target runtimes early, select an available voice/locale, provide mute and visual feedback, and keep set progression independent of speech success. |
| Pose tracking continues to emit cumulative counts during rest | Movement during rest or countdown could be assigned to the wrong set | Process rep deltas only in the active-set state and reset the set baseline when the spoken start countdown completes. |
| Browser profile data is local to an origin/browser and is not cloud-backed | Data is not shared across devices and can disappear when site data is cleared | Explain local-only storage in the UI and handle empty or reset browser storage cleanly. Do not present the PIN as web account security. |
| Camera APIs require HTTPS and explicit permission | A deployed HTTP or embedded origin cannot start a session | Require HTTPS in deployment configuration and show actionable permission errors. |

## Assumptions and open decisions

- The parity baseline is the existing Svelte Android prototype in `app/`, not the separate Streamlit interface at the repository root.
- The app remains browser-local. Cloud accounts, workout synchronization, server inference, video recording, and social features are out of scope.
- Task 1 will name the launch browser/device matrix and the GGUF runtime. Browser model support and performance must be proven before this plan is considered fully implementation-ready.
- For the web implementation, prefer Kokoro-82M FP16 (~163 MB weights) through WebGPU when GPU FP16 is available, with q8 (~92.4 MB) WASM fallback and the warm `af_heart` voice for fixed spoken counts and lines. First-use downloads, browser caching, GPU provider selection, and target-device audio remain verification gates. The Android wrapper uses the same WebView code and must be checked on a device that exposes WebGPU.
- Proposed initial prescription is 3 sets of 10 reps, editable before starting. Both fields accept positive whole numbers; final upper bounds should match the supported workout range.
- A set completes exactly when its configured number of confirmed reps is reached. The 30-second rest runs before **Ready for next set** becomes enabled. The final set announces workout completion and does not start another rest/countdown.
- The repository's existing Android sources stay available as a behavior reference during migration; whether to archive or remove them is a later cleanup decision after browser parity is demonstrated.

## External technical references

- [MediaDevices `getUserMedia()`](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- [Storage quotas, persistence, and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [StorageManager estimate, persist, and OPFS APIs](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager)
- [llama.cpp WebGPU build notes](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md#webgpu)
