# Neon Form Coach Web App

Neon Form Coach is a standalone Svelte web app in this separate `app/` subproject. The Streamlit project at the repository root is unchanged. The existing Android wrapper remains available as a prototype, while the default delivery is a static website.

## Run locally

```sh
cd app
npm install
npm run dev
```

Open the Vite URL in a modern browser. Camera capture requires HTTPS in deployment; `localhost` is treated as a secure development origin. You can create a browser-local profile, choose bicep curls, squats, or seated overhead tricep extensions, set the number of sets and reps per set, and start a live pose session. Biceps reps are tracked separately for each arm, using image-plane angles for front views and 3D angles for side views. The app speaks confirmed rep counts, announces each set, runs a 30-second rest, and starts the next set with a spoken 3-2-1 after you tap **Ready for next set**. Every finished session stores the prescription and actual reps by set in that browser. Home shows the latest three sessions and opens the full history from View more, with larger cards and set, rep, duration, and biceps arm statistics. The profile menu provides sign-out and a persistent light/dark theme switch.

## Spoken workout voice

Rep and set announcements use a compact local PCM16 phrase bank generated from Kokoro-82M q8 on CPU with the `af_heart` English voice at 1.02× speed. It contains the spoken counts 1–100 and the two set-completion prompts. Count-in uses the same number clips for 3-2-1. The runtime plays these clips directly: it does not download or run a speech model, and audio quality matches Kokoro q8 output apart from transparent 16-bit PCM storage. The optional GGUF coach remains separate and does not count reps or control workout timing.

To regenerate the voice bank, run `npm run generate:voice-bank` from `app/`. The script needs internet access to download the q8 source model once, then synthesizes the fixed phrases on CPU. Set `KOKORO_CACHE_DIR` to choose where the source model is cached. The generated files are written to `app/public/voice-bank/` and bundled with the app; users need no model download or network access for workout speech. See [Kokoro JS](https://github.com/hexgrad/kokoro/blob/main/kokoro.js/README.md) and the [ONNX model card](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX).

## Build and deploy

```sh
cd app
npm run build
```

The static site is emitted to `app/dist/`. It can be hosted on a static HTTPS service. For a path such as `https://example.com/neon/`, set `VITE_BASE_PATH=/neon/` before building. The optional GGUF coach model is selected by the user at runtime and is not included in the website bundle; the compact generated phrase bank is bundled locally.

### Windows executable

`packaging/build-windows.ps1` builds a self-contained Windows 10+ x64 executable that embeds the web app, pose model, and runtime files. It does not need Node.js or Rust on the user's PC. To build a new package on Windows, install Node.js LTS, Rust for the MSVC target, and Visual Studio Build Tools with the C++ workload. Run the script from an x64 Native Tools PowerShell:

```powershell
cd app
.\packaging\build-windows.ps1
```

The output is `app/packaging/release/NeonFormCoach.exe`. It checks its bundled app/model assets, serves the UI from a private loopback address, and opens the default browser. The stable local address keeps browser profile and workout storage available across launches. Leave the launcher window open while using the app. Workout voice clips are bundled and play locally; the optional GGUF coach model is still imported by the user. See [Windows package notes](packaging/WINDOWS-README.txt).

The bundled assets include the MediaPipe pose runtime/model, the Wllama WebAssembly runtime, and the compact Kokoro-derived voice phrase bank. Kokoro model weights and user GGUF weights are not bundled. The browser stores local profile data, workout history, and imported GGUF files in IndexedDB. Browser storage can be cleared by the user or evicted by the browser; there is no cloud account or synchronization.

## Local coach model

The coach accepts a chat-compatible `.gguf` model. Ask Coach opens a local chat and automatically requests a review of total reps, completed and planned sets, reps by set, elapsed time, overall rep pace, and separate left/right biceps counts. Follow-up messages keep the same workout context. The prompt also includes the current pose-tracker cue, but camera frames are never passed to the language model. It runs through the local Wllama/llama.cpp WebAssembly runtime inside a worker. The app attempts the browser's accelerated runtime and falls back to CPU inference. Load time and response quality vary by browser and device, and still need user-device validation.

Suggested small fitness-chat model for an exploratory trial: [Fit Bot Qwen2.5-0.5B Q4_K_M (about 380 MB)](https://huggingface.co/spaces/ahmadabdullah414/HybridFitAssistant/resolve/c25cd60ad5df72f1fb37095fdfdcc60b18e83ef6/flutter/llm/fitbot-q4_k_m.gguf?download=true). It is fitness-chat fine-tuned, but has not been validated for reliable live exercise form guidance. Import it from **On-device coach** and compare the quality with the larger Qwen model before choosing a default.

## Web build and prototype APK

`npm run build` builds the web app. Android packaging is kept separate:

```sh
npm run apk:debug
```

The Android wrapper and Kotlin/native sources are retained as reference material. The current browser UI and browser model runtime have not been validated inside that wrapper; the APK scripts are not part of the web delivery path.

## Stack

- Svelte 5 and Vite for the responsive app UI and static build.
- MediaPipe Tasks Vision in a Web Worker for pose estimation and exercise tracking.
- Kokoro-82M q8 CPU asset generator that creates the bundled PCM16 phrase bank for immediate local spoken counts and set prompts.
- IndexedDB and Web Crypto for browser-local profile, workouts, and imported GGUF files.
- Wllama WebAssembly and llama.cpp for optional local GGUF inference in a worker.

See [third-party notices](THIRD_PARTY_NOTICES.md) for attribution and license details.
