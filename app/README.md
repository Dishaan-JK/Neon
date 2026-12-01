# Neon Form Coach for Android

This is a separate Android sub-project. It does not change the existing Streamlit app in the repository root.

## App flow

- Create a local profile with a name and PIN, then sign in on this device.
- Pick bicep curls, squats, or seated overhead tricep extensions.
- Start a live session. The camera runs only during the session; MediaPipe tracks the pose in a Web Worker and updates the rep counter and form cue.
- Finish a session to save its exercise, rep count, and duration locally.
- Optionally import a chat-compatible `.gguf` file and load it with the included Android `llama.cpp` runtime for a short coaching note.

The app does not send camera frames, workout data, PINs, or prompts to a server. The Android WebView serves only bundled files and rejects other requests. Video frames are not saved. The compact pose task is packaged with the app. Language-model weights are not included in the APK; import a GGUF file from the phone's Files app in **On-device coach**. The existing `Model_Training/Qwen3.5-0.8B.Q4_K_M.gguf` file is about 517 MB and can be copied to the phone and imported there.

## Build the APK

Install the Node.js dependencies once, then build the web assets and Android APK:

```sh
cd app
npm install
npm run apk:debug
```

The debug APK is written to:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Install it on a connected phone with:

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The Android project targets Android 8.0 (API 26) or newer, with arm64-v8a and x86_64 native libraries. The app can run workout tracking without a language model. A compatible model must be imported and loaded before **Ask coach** is available.

## Stack

- Svelte 5 and Vite for the screens and interaction.
- Android WebView with a local HTTPS asset handler and camera permission bridge.
- MediaPipe Tasks Vision and the bundled pose task for local pose detection.
- Kotlin for local account storage, workout history, model import, and the `llama.cpp` JNI runtime bridge.
- Local GGUF inference through the included CPU libraries; model files are stored in app-private storage.

## Native model runtime

The JNI wrapper source is in `android/app/src/main/cpp/qwen_jni.cpp`. The packaged arm64-v8a and x86_64 libraries are the local Android build of that wrapper with `llama.cpp` pinned to commit `5851a8e505f4d5fbb183f2847698eb6155d176b7`. The project has a rebuild script at `scripts/rebuild-llama-native.sh`; it fetches that pinned upstream source and requires the Android NDK and CMake. The APK build itself packages the checked-in native libraries and does not fetch model weights.

See [third-party notices](THIRD_PARTY_NOTICES.md) for model and runtime attribution.
