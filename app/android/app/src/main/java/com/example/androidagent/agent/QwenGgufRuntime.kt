package com.example.androidagent.agent

/** Owns one llama.cpp CPU session. Calls are serialized by [LocalQwenAgentProvider]. */
class QwenGgufRuntime(modelPath: String) : AutoCloseable {
    private var handle: Long

    init {
        handle = nativeCreate(modelPath)
        check(handle != 0L) { "The Qwen GGUF runtime could not be initialized." }
    }

    fun generate(systemPrompt: String, userPrompt: String, maxTokens: Int, timeoutSeconds: Int = 60): String {
        check(handle != 0L) { "The Qwen GGUF runtime is closed." }
        require(maxTokens in 1..MAX_OUTPUT_TOKENS)
        require(timeoutSeconds in 1..MAX_TIMEOUT_SECONDS)
        return nativeGenerate(handle, systemPrompt, userPrompt, maxTokens, timeoutSeconds)
    }

    fun promptFits(systemPrompt: String, userPrompt: String, outputTokens: Int): Boolean {
        check(handle != 0L) { "The Qwen GGUF runtime is closed." }
        return nativePromptTokens(handle, systemPrompt, userPrompt) + outputTokens < 4096
    }

    override fun close() {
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
