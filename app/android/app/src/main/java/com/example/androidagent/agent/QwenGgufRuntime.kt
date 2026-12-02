/**
 * Kotlin owner for the llama.cpp native handle implemented by qwen_jni.cpp.
 * NeonBridge creates and serializes calls to this runtime; prompt sizing and
 * token generation cross JNI, while close guarantees native resources are freed.
 */
package com.example.androidagent.agent

/** Owns one llama.cpp CPU session. Calls are serialized by [LocalQwenAgentProvider]. */
class QwenGgufRuntime(modelPath: String) : AutoCloseable {
    private var handle: Long

    init {
        /** Load model/context in native code and reject an unusable handle. */
        handle = nativeCreate(modelPath)
        check(handle != 0L) { "The Qwen GGUF runtime could not be initialized." }
    }

    fun generate(systemPrompt: String, userPrompt: String, maxTokens: Int, timeoutSeconds: Int = 60): String {
        /** Run bounded greedy generation; native code enforces cancellation and timeout. */
        check(handle != 0L) { "The Qwen GGUF runtime is closed." }
        require(maxTokens in 1..MAX_OUTPUT_TOKENS)
        require(timeoutSeconds in 1..MAX_TIMEOUT_SECONDS)
        return nativeGenerate(handle, systemPrompt, userPrompt, maxTokens, timeoutSeconds)
    }

    fun promptFits(systemPrompt: String, userPrompt: String, outputTokens: Int): Boolean {
        /** Check prompt plus requested output against the native 4096-token context. */
        check(handle != 0L) { "The Qwen GGUF runtime is closed." }
        return nativePromptTokens(handle, systemPrompt, userPrompt) + outputTokens < 4096
    }

    override fun close() {
        /** Make close idempotent before asking JNI to destroy the handle. */
        val current = handle
        if (current != 0L) {
            handle = 0L
            nativeDestroy(current)
        }
    }

    private external fun nativeCreate(modelPath: String): Long
    private external fun nativeGenerate(handle: Long, systemPrompt: String, userPrompt: String, maxTokens: Int, timeoutSeconds: Int): String
    private external fun nativePromptTokens(handle: Long, systemPrompt: String, userPrompt: String): Int
    private external fun nativeDestroy(handle: Long)

    companion object {
        private const val MAX_OUTPUT_TOKENS = 512
        private const val MAX_TIMEOUT_SECONDS = 300

        init {
            System.loadLibrary("android_agent_qwen")
        }
    }
}
