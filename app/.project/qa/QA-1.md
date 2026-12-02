# QA-1: Windows executable and web app

- Date: 2026-12-02
- Scope: Svelte app, Windows launcher, bundled static assets, browser-local profile/history, workout state logic, and pose worker startup.
- Artifact reviewed: `app/packaging/release/NeonFormCoach.exe`
- SHA-256: `0d5bd56320bcba6fcfcdd9aaa251dc248a9e11696a19b1d07fbc5655d9476cd7`

## Verdict

The packaged executable and browser app pass build, launcher, local HTTP, basic browser-flow, deterministic workout-logic, and pose-worker initialization checks. The artifact is suitable for early user testing. This is not a Windows hardware release sign-off: the executable was launched under Wine, and live camera sessions, actual Windows browser handoff, voice-model use, GGUF inference, and target-device performance remain unverified.

One low-severity browser polish issue was reproduced: Chromium requests `/favicon.ico`, which returns 404.

## Passed checks

- `npm run build:web` completed successfully. The build emitted the app bundle, classic pose worker, MediaPipe runtime files, and bundled pose model. The browser entry JavaScript was about 115 KB before compression; pose/WASM assets are separate.
- `cargo fmt --check` and `git diff --cached --check` passed.
- The artifact is a 64-bit Windows PE executable. Its import table contains Windows system APIs and the Universal CRT; no extra application DLL was observed.
- The actual executable started in an isolated Wine prefix and reported its embedded-app checks passed. A second launch recognized the already-running local server. The isolated server was stopped after QA.
- HTTP smoke checks against the executable verified gzip HTML and entry assets, pose worker/model/WASM resources, SPA fallback, and rejection of encoded traversal, an invalid Host header, and unsupported request methods.
- Headless Chromium completed a fresh local profile registration with a five-digit PIN, sign-out, sign-in with that PIN, and reload restoration. The selected light theme persisted across reload.
- At 320 px and 1365 px viewports, the auth and home screens had no horizontal overflow. The home view showed all three exercises.
- Isolated IndexedDB fixtures verified the three-session home preview, View more with five sessions, per-set and left/right arm statistics, duration, and legacy-record rendering.
- Temporary deterministic checks passed prescription bounds; countdown/rest gating; exclusion of countdown counts; set rep caps; final-set completion; partial-result retention; and a synthetic front-view curl cycle counting left and right arms separately.
- The bundled MediaPipe worker loaded the bundled pose model and initialized in headless Chromium. It reported the GPU delegate. This does not establish hardware acceleration on a supported Windows GPU.

## Confirmed issue

### P3 — Missing favicon request returns 404

- Reproduction: open the packaged app in Chromium at `http://127.0.0.1:49731/` and inspect failed network requests.
- Expected: the app serves a favicon or declares an inline/data favicon so the browser does not request a missing resource.
- Actual: Chromium requests `http://127.0.0.1:49731/favicon.ico`; the launcher returns HTTP 404 and the browser logs a failed resource.
- Evidence: captured from the packaged app in headless Chromium; `app/index.html` has no icon link.
- Recommendation: add a small local favicon and rebuild the embedded package.

## Remaining release gates and suggestions

- Run the executable on a clean Windows 10/11 system. Confirm it opens the configured default browser, stays available while the launcher runs, stops when the launcher closes, and handles port conflicts clearly. Wine covered launcher startup and HTTP serving only.
- Exercise the real camera path on Windows: permission grant/denial, live preview and fresh pose frames, rep counting for each movement, repeated start/stop, and cleanup. No camera was requested during this QA run.
- Force and verify both MediaPipe GPU and CPU fallback on supported hardware. The headless worker's reported GPU delegate is only initialization evidence.
- Verify first-use speech download, offline/error behavior, voice selection, announcement timing, and CPU/device-speech fallbacks. The Windows README states the speech model downloads on the first voice-enabled exercise session; this download and inference were not exercised.
- Import and reload the representative GGUF, then test Wllama load, generation, unload, quota failures, and CPU fallback. GGUF inference and the model's memory use were not tested.
- Measure sustained camera freshness, speech responsiveness, memory, and storage on the minimum supported Windows device. No five-minute device session or network privacy capture was performed.
- Add repeatable browser and workout-logic checks to the project when implementation work resumes; `app/package.json` currently has no test script.

## Test boundaries

Browser checks used temporary profiles and local synthetic data. The ad-hoc workout checks were not committed as a test suite. User model/task data was left untouched. No implementation source was changed during this QA pass.
