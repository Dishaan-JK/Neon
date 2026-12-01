# Third-party notices

## llama.cpp

The Android inference libraries are built from [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp), pinned to commit `5851a8e505f4d5fbb183f2847698eb6155d176b7` for this build. The project is distributed under the MIT License. A copy of that license is in [`licenses/LLAMA_CPP_LICENSE`](licenses/LLAMA_CPP_LICENSE).

## MediaPipe Tasks Vision

Pose detection uses Google's MediaPipe Tasks Vision JavaScript runtime, distributed under Apache License 2.0. The app bundles its WebAssembly runtime and the `pose_landmarker_lite.task` model from the existing project. The model asset's source and integrity hash are documented in the root [`pose_coach/model_asset.py`](../pose_coach/model_asset.py) and [`docs/TECHNICAL_REPORT.md`](../docs/TECHNICAL_REPORT.md).

The MediaPipe license notice is copied into the APK at `www/licenses/mediapipe-tasks-vision.txt` during the frontend build. The full Apache License 2.0 text is linked there.

The model weights imported by the user are not included in this project. The model owner is responsible for the terms that apply to the selected GGUF file.
