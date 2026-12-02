Neon Form Coach for Windows 10 or later (x64)

Run NeonFormCoach.exe. It checks that the bundled app and pose model are present, starts a private local web server on this PC, and opens the default browser. Keep the launcher window open while using the app; close it to stop the local server. The local address stays the same between launches, so browser profile data and history persist. Starting the executable again reopens the existing app.

The executable includes the browser app, pose model, runtime files, and pre-generated workout voice clips. Rep and set announcements play locally in the browser; no speech model download is needed. Pose tracking tries the browser's GPU delegate and falls back to CPU when unavailable. Camera access works because the app is served from loopback (127.0.0.1).

The optional coach chat uses a GGUF model that you import in the app. It is stored in this browser on this PC. The coach model is not required for exercise tracking.

Workout history, profile, and imported coach model stay in the browser's local storage. Workout voice clips are bundled with the app and play locally. Video is processed in the browser and is not sent to the launcher.

For offline use, pose tracking and bundled workout voice clips work from the packaged files. Optional coach chat requires importing a GGUF model. The Windows package does not install GPU drivers; it uses the graphics and runtime capabilities already exposed by the browser.

If Windows asks for camera permission, allow it for the local app address. To stop the app, close the black launcher window.
