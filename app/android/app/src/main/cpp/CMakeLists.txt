# Build the Android llama.cpp JNI library called by QwenGgufRuntime.kt.
# rebuild-llama-native.sh selects ABI/toolchain; qwen_jni.cpp implements JNI.
cmake_minimum_required(VERSION 3.22.1)
project(neon_llama_jni LANGUAGES C CXX)

include(FetchContent)

set(LLAMA_BUILD_APP OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_OPENSSL OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE OFF CACHE BOOL "" FORCE)
set(GGML_OPENCL OFF CACHE BOOL "" FORCE)
set(GGML_VULKAN OFF CACHE BOOL "" FORCE)

FetchContent_Declare(
    llama_cpp
    URL https://github.com/ggml-org/llama.cpp/archive/5851a8e505f4d5fbb183f2847698eb6155d176b7.tar.gz
    URL_HASH SHA256=af59ff814bcd73c2856f975593ab4b3be67882f47e41e37645544b367c4d923b
)
FetchContent_MakeAvailable(llama_cpp)

add_library(android_agent_qwen SHARED qwen_jni.cpp)
target_compile_features(android_agent_qwen PRIVATE cxx_std_17)
target_compile_options(android_agent_qwen PRIVATE -O2 -fvisibility=hidden)
target_link_libraries(android_agent_qwen PRIVATE llama android log)

install(TARGETS android_agent_qwen LIBRARY DESTINATION lib)
