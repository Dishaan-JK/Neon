# Third-party notices

## llama.cpp

The Android inference libraries are built from [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp), pinned to commit `5851a8e505f4d5fbb183f2847698eb6155d176b7` for this build. The project is distributed under the MIT License. A copy of that license is in [`licenses/LLAMA_CPP_LICENSE`](licenses/LLAMA_CPP_LICENSE).

## MediaPipe Tasks Vision

Pose detection uses Google's MediaPipe Tasks Vision JavaScript runtime, distributed under Apache License 2.0. The app bundles its WebAssembly runtime and the `pose_landmarker_lite.task` model from the existing project. The model asset's source and integrity hash are documented in the root [`pose_coach/model_asset.py`](../pose_coach/model_asset.py) and [`docs/TECHNICAL_REPORT.md`](../docs/TECHNICAL_REPORT.md).

The MediaPipe license notice is copied into the APK at `www/licenses/mediapipe-tasks-vision.txt` during the frontend build. The full Apache License 2.0 text is linked there.

The model weights imported by the user are not included in this project. The model owner is responsible for the terms that apply to the selected GGUF file.

## Kokoro TTS

Spoken rep counts and workout prompts use [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) with its community ONNX export, `kokoro-js` 1.2.1, Hugging Face Transformers.js 3.8.1, and ONNX Runtime Web. Kokoro model weights are Apache License 2.0; `kokoro-js` and Transformers.js are also Apache License 2.0. Copies of the SDK notices are in [`licenses/KOKORO_JS_LICENSE`](licenses/KOKORO_JS_LICENSE) and [`licenses/TRANSFORMERS_JS_LICENSE`](licenses/TRANSFORMERS_JS_LICENSE). ONNX Runtime Web is MIT licensed; see the [ONNX Runtime repository](https://github.com/microsoft/onnxruntime/blob/main/LICENSE).

At runtime, the app downloads either the FP16 `model_fp16.onnx` weights (about 163 MB) for WebGPU or, only when no local system TTS voice is available, the 8-bit `model_quantized.onnx` weights (about 92.4 MB) for the WASM fallback. Both model paths use the selected `af_heart` voice embedding; model and voice files are not included in this repository. The ONNX model card lists both variants and identifies Apache-2.0 licensing: [Kokoro ONNX model files](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/main/onnx). Voice assets are provided by the [ONNX Community model repository](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/main/voices).
