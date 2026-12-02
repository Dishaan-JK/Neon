#!/usr/bin/env bash
# Rebuild Android llama.cpp JNI libraries for both configured ABIs.
# qwen_jni.cpp is called by QwenGgufRuntime.kt; resulting shared libraries are
# staged into app/src/main/jniLibs for Gradle packaging.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ANDROID_HOME_PATH="${ANDROID_HOME:-/run/media/dishaanjk/DevTools/Android}"
NDK_ROOT="${ANDROID_NDK_ROOT:-$ANDROID_HOME_PATH/ndk/28.2.13676358}"
CMAKE_BIN="${ANDROID_CMAKE:-$ANDROID_HOME_PATH/cmake/3.22.1/bin/cmake}"
BUILD_ROOT="$APP_ROOT/android/.native-build"

if [[ ! -x "$CMAKE_BIN" || ! -f "$NDK_ROOT/build/cmake/android.toolchain.cmake" ]]; then
  echo "Set ANDROID_HOME or ANDROID_NDK_ROOT to an installed Android SDK/NDK." >&2
  exit 1
fi

for ABI in arm64-v8a x86_64; do
  # Map the Gradle ABI to the NDK target triple used to locate libc++.
  case "$ABI" in
    arm64-v8a) NDK_TARGET="aarch64-linux-android" ;;
    x86_64) NDK_TARGET="x86_64-linux-android" ;;
  esac
  BUILD_DIR="$BUILD_ROOT/$ABI"
  STAGE_DIR="$BUILD_ROOT/stage/$ABI"
  "$CMAKE_BIN" -S "$APP_ROOT/android/app/src/main/cpp" -B "$BUILD_DIR" \
    -DCMAKE_TOOLCHAIN_FILE="$NDK_ROOT/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI="$ABI" -DANDROID_PLATFORM=android-26 -DANDROID_STL=c++_shared \
    -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
    -DGGML_LLAMAFILE=OFF -DLLAMA_OPENSSL=OFF
  "$CMAKE_BIN" --build "$BUILD_DIR" --config Release --parallel 2
  "$CMAKE_BIN" --install "$BUILD_DIR" --prefix "$STAGE_DIR" --config Release
  mkdir -p "$APP_ROOT/android/app/src/main/jniLibs/$ABI"
  find "$STAGE_DIR/lib" -maxdepth 1 -type f -name 'lib*.so' -exec cp {} "$APP_ROOT/android/app/src/main/jniLibs/$ABI/" \;
  CXX_RUNTIME="$(find "$NDK_ROOT/toolchains/llvm/prebuilt" -path "*/sysroot/usr/lib/$NDK_TARGET/libc++_shared.so" -print -quit)"
  if [[ -z "$CXX_RUNTIME" ]]; then
    echo "The NDK libc++ runtime for $ABI was not found." >&2
    exit 1
  fi
  cp "$CXX_RUNTIME" "$APP_ROOT/android/app/src/main/jniLibs/$ABI/libc++_shared.so"
done
