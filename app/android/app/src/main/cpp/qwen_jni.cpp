#include <jni.h>
#include <android/log.h>

#include "llama.h"

#include <algorithm>
#include <atomic>
#include <cstdint>
#include <chrono>
#include <memory>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

// JNI implementation behind QwenGgufRuntime.kt. NeonBridge serializes access to
// one Runtime; this file owns llama.cpp model/context lifetime, prompt formatting,
// token decoding, generation cancellation, and translation of C++ errors to Java.
namespace {

constexpr const char *QWEN_LOG_TAG = "AndroidAgentQwen";

struct InferenceTrace {
    std::chrono::steady_clock::time_point started = std::chrono::steady_clock::now();
    std::chrono::steady_clock::time_point prefillFinished{};
    size_t promptTokens = 0;
    int requestedTokens = 0;
    int generatedTokens = 0;

    explicit InferenceTrace(int requested) : requestedTokens(requested) {}

    ~InferenceTrace() {
        // RAII reports successful and failed calls alike when a native stack unwinds.
        const auto ended = std::chrono::steady_clock::now();
        const auto totalMs = std::chrono::duration_cast<std::chrono::milliseconds>(ended - started).count();
        const auto prefillMs = prefillFinished.time_since_epoch().count() == 0
            ? -1LL
            : std::chrono::duration_cast<std::chrono::milliseconds>(prefillFinished - started).count();
        __android_log_print(ANDROID_LOG_INFO, QWEN_LOG_TAG,
            "inference total_ms=%lld prefill_ms=%lld prompt_tokens=%zu requested_tokens=%d generated_tokens=%d",
            static_cast<long long>(totalMs), static_cast<long long>(prefillMs), promptTokens,
            requestedTokens, generatedTokens);
    }
};

struct Runtime {
    llama_model *model = nullptr;
    llama_context *context = nullptr;
    const llama_vocab *vocab = nullptr;

    ~Runtime() {
        // Free context before model because the context refers to model metadata.
        if (context != nullptr) llama_free(context);
        if (model != nullptr) llama_model_free(model);
    }
};

// The interrupt belongs to the Java thread running runInterruptible. GGML may
// invoke this callback on a native worker, so obtain that worker's JNI env.
struct GenerationGuard {
    JavaVM *vm = nullptr;
    JNIEnv *ownerEnv;
    jobject thread;
    jmethodID interrupted;
    llama_context *context;
    std::chrono::steady_clock::time_point deadline;
    std::atomic<bool> timedOut{false};

    GenerationGuard(JNIEnv *env, llama_context *ctx, int timeoutSeconds)
        : ownerEnv(env), context(ctx), deadline(std::chrono::steady_clock::now() + std::chrono::seconds(timeoutSeconds)) {
        env->GetJavaVM(&vm);
        jclass cls = env->FindClass("java/lang/Thread");
        jmethodID current = env->GetStaticMethodID(cls, "currentThread", "()Ljava/lang/Thread;");
        thread = env->NewGlobalRef(env->CallStaticObjectMethod(cls, current));
        interrupted = env->GetMethodID(cls, "isInterrupted", "()Z");
        llama_set_abort_callback(context, abort, this);
    }
    ~GenerationGuard() {
        llama_set_abort_callback(context, nullptr, nullptr);
        ownerEnv->DeleteGlobalRef(thread);
    }
    static bool abort(void *data) {
        auto *guard = static_cast<GenerationGuard *>(data);
        if (std::chrono::steady_clock::now() >= guard->deadline) {
            guard->timedOut.store(true, std::memory_order_relaxed);
            return true;
        }
        // JNI environments are thread-local; attach native inference workers only
        // for the duration of checking the Java caller's interrupted flag.
        JNIEnv *env = nullptr;
        const bool attach = guard->vm->GetEnv(reinterpret_cast<void **>(&env), JNI_VERSION_1_6) == JNI_EDETACHED;
        if (attach && guard->vm->AttachCurrentThread(&env, nullptr) != JNI_OK) return true;
        const bool cancelled = env->CallBooleanMethod(guard->thread, guard->interrupted);
        if (attach) guard->vm->DetachCurrentThread();
        return cancelled;
    }
    void check() {
        if (abort(this)) throw std::runtime_error(timedOut.load(std::memory_order_relaxed) ? "Qwen generation timed out." : "Qwen generation cancelled.");
    }
};

void throwJava(JNIEnv *env, const char *message) {
    // Keep all native failure paths visible to Kotlin as IllegalStateException.
    jclass exception = env->FindClass("java/lang/IllegalStateException");
    if (exception != nullptr) env->ThrowNew(exception, message);
}

std::vector<llama_token> tokenize(const llama_vocab *vocab, const std::string &text) {
    // llama_tokenize first reports required capacity as a negative count, then
    // fills a correctly sized vector on the second call.
    int32_t count = llama_tokenize(vocab, text.c_str(), static_cast<int32_t>(text.size()), nullptr, 0, true, true);
    if (count >= 0 || count == INT32_MIN) throw std::runtime_error("Qwen prompt tokenization failed.");
    std::vector<llama_token> tokens(static_cast<size_t>(-count));
    count = llama_tokenize(vocab, text.c_str(), static_cast<int32_t>(text.size()), tokens.data(),
                           static_cast<int32_t>(tokens.size()), true, true);
    if (count < 0) throw std::runtime_error("Qwen prompt tokenization failed.");
    tokens.resize(static_cast<size_t>(count));
    return tokens;
}

void decodeTokens(llama_context *context, const std::vector<llama_token> &tokens, int32_t firstPosition) {
    constexpr int32_t BATCH_SIZE = 256;
    // Split long prompts into bounded llama batches to respect context settings.
    for (size_t offset = 0; offset < tokens.size(); offset += BATCH_SIZE) {
        const int32_t count = static_cast<int32_t>(std::min<size_t>(BATCH_SIZE, tokens.size() - offset));
        llama_batch batch = llama_batch_init(count, 0, 1);
        if (batch.token == nullptr) throw std::runtime_error("Qwen inference batch allocation failed.");
        batch.n_tokens = count;
        // Preserve absolute token positions and request logits only for the last
        // prompt token, which is the first point used by the sampler.
        for (int32_t i = 0; i < count; ++i) {
            batch.token[i] = tokens[offset + static_cast<size_t>(i)];
            batch.pos[i] = static_cast<llama_pos>(firstPosition + static_cast<int32_t>(offset) + i);
            batch.n_seq_id[i] = 1;
            batch.seq_id[i][0] = 0;
            batch.logits[i] = offset + static_cast<size_t>(i) == tokens.size() - 1;
        }
        const int32_t result = llama_decode(context, batch);
        llama_batch_free(batch);
        if (result != 0) throw std::runtime_error("Qwen could not evaluate the prompt on this device.");
    }
}

std::string applyChatTemplate(const llama_model *model, const std::string &system, const std::string &user) {
    // Use the template embedded in the selected GGUF rather than assuming one
    // chat-token format for all imported models.
    const char *chatTemplate = llama_model_chat_template(model, nullptr);
    if (chatTemplate == nullptr) throw std::runtime_error("The downloaded GGUF has no supported chat template.");
    llama_chat_message messages[] = {
        {"system", system.c_str()},
        {"user", user.c_str()},
    };
    const int32_t size = llama_chat_apply_template(chatTemplate, messages, 2, true, nullptr, 0);
    if (size <= 0) throw std::runtime_error("The downloaded GGUF chat template is not supported by this runtime.");
    std::vector<char> output(static_cast<size_t>(size) + 1);
    const int32_t written = llama_chat_apply_template(chatTemplate, messages, 2, true, output.data(),
                                                       static_cast<int32_t>(output.size()));
    if (written < 0 || written > size) throw std::runtime_error("Qwen prompt formatting failed.");
    return std::string(output.data(), static_cast<size_t>(written));
}

} // namespace

extern "C" JNIEXPORT jlong JNICALL
Java_com_example_androidagent_agent_QwenGgufRuntime_nativeCreate(JNIEnv *env, jobject, jstring modelPath) {
    // Create a CPU-only model/context; the Java owner stores this pointer as Long.
    const char *path = env->GetStringUTFChars(modelPath, nullptr);
    if (path == nullptr) return 0;
    std::unique_ptr<Runtime> runtime = std::make_unique<Runtime>();
    try {
        llama_backend_init();
        llama_model_params modelParams = llama_model_default_params();
        modelParams.n_gpu_layers = 0;
        runtime->model = llama_model_load_from_file(path, modelParams);
        env->ReleaseStringUTFChars(modelPath, path);
        path = nullptr;
        if (runtime->model == nullptr) throw std::runtime_error("The downloaded GGUF could not be loaded by llama.cpp.");

        llama_context_params contextParams = llama_context_default_params();
        contextParams.n_ctx = 4096;
        contextParams.n_batch = 256;
        const auto threads = static_cast<uint32_t>(std::max(2U, std::min(4U, std::thread::hardware_concurrency())));
        contextParams.n_threads = static_cast<int32_t>(threads);
        contextParams.n_threads_batch = static_cast<int32_t>(threads);
        runtime->context = llama_init_from_model(runtime->model, contextParams);
        if (runtime->context == nullptr) throw std::runtime_error("Qwen could not initialize on this device.");
        runtime->vocab = llama_model_get_vocab(runtime->model);
        if (runtime->vocab == nullptr) throw std::runtime_error("The downloaded GGUF has no tokenizer metadata.");
        return reinterpret_cast<jlong>(runtime.release());
    } catch (const std::exception &error) {
        if (path != nullptr) env->ReleaseStringUTFChars(modelPath, path);
        throwJava(env, error.what());
        return 0;
    }
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_example_androidagent_agent_QwenGgufRuntime_nativeGenerate(JNIEnv *env, jobject, jlong handle,
                                                                    jstring systemPrompt, jstring userPrompt,
                                                                    jint maxTokens, jint timeoutSeconds) {
    // Convert Java prompts, clear prior KV memory, prefill, then sample tokens
    // until EOS, the requested limit, context capacity, cancellation, or timeout.
    auto *runtime = reinterpret_cast<Runtime *>(handle);
    if (runtime == nullptr || runtime->context == nullptr) {
        throwJava(env, "Qwen runtime is not initialized.");
        return nullptr;
    }
    if (timeoutSeconds < 1 || timeoutSeconds > 300) {
        throwJava(env, "Qwen generation timeout must be between 1 and 300 seconds.");
        return nullptr;
    }
    const char *systemChars = env->GetStringUTFChars(systemPrompt, nullptr);
    const char *userChars = env->GetStringUTFChars(userPrompt, nullptr);
    if (systemChars == nullptr || userChars == nullptr) {
        if (systemChars != nullptr) env->ReleaseStringUTFChars(systemPrompt, systemChars);
        if (userChars != nullptr) env->ReleaseStringUTFChars(userPrompt, userChars);
        return nullptr;
    }
    const std::string systemText(systemChars);
    const std::string userText(userChars);
    env->ReleaseStringUTFChars(systemPrompt, systemChars);
    env->ReleaseStringUTFChars(userPrompt, userChars);
    InferenceTrace trace(maxTokens);
    try {
        GenerationGuard guard(env, runtime->context, timeoutSeconds);
        const std::string formatted = applyChatTemplate(runtime->model, systemText, userText);
        llama_memory_clear(llama_get_memory(runtime->context), true);
        const auto promptTokens = tokenize(runtime->vocab, formatted);
        trace.promptTokens = promptTokens.size();
        const auto contextSize = llama_n_ctx(runtime->context);
        if (promptTokens.empty() || promptTokens.size() + static_cast<size_t>(maxTokens) >= contextSize) {
            throw std::runtime_error("The task and current screen are too large for Qwen's context window.");
        }
        guard.check();
        try {
            decodeTokens(runtime->context, promptTokens, 0);
        } catch (...) {
            guard.check();
            throw;
        }
        trace.prefillFinished = std::chrono::steady_clock::now();
        std::unique_ptr<llama_sampler, decltype(&llama_sampler_free)> sampler(llama_sampler_init_greedy(), llama_sampler_free);
        if (sampler == nullptr) throw std::runtime_error("Qwen sampler initialization failed.");
        std::string output;
        int32_t position = static_cast<int32_t>(promptTokens.size());
        // Greedy sampling makes local coaching deterministic for a fixed model/prompt.
        for (int32_t i = 0; i < maxTokens; ++i) {
            guard.check();
            const llama_token token = llama_sampler_sample(sampler.get(), runtime->context, -1);
            if (llama_vocab_is_eog(runtime->vocab, token)) break;
            char piece[512];
            const int32_t bytes = llama_token_to_piece(runtime->vocab, token, piece, sizeof(piece), 0, false);
            if (bytes < 0) throw std::runtime_error("Qwen generated a token that could not be decoded.");
            output.append(piece, static_cast<size_t>(bytes));
            ++trace.generatedTokens;
            std::vector<llama_token> oneToken{token};
            try {
                decodeTokens(runtime->context, oneToken, position);
            } catch (...) {
                guard.check();
                throw;
            }
            ++position;
            if (position >= static_cast<int32_t>(contextSize)) break;
        }
        guard.check();
        return env->NewStringUTF(output.c_str());
    } catch (const std::exception &error) {
        throwJava(env, error.what());
        return nullptr;
    }
}

extern "C" JNIEXPORT jint JNICALL
Java_com_example_androidagent_agent_QwenGgufRuntime_nativePromptTokens(JNIEnv *env, jobject, jlong handle,
                                                                        jstring systemPrompt, jstring userPrompt) {
    // Match the exact chat-template/tokenizer path used by generation so Kotlin
    // can avoid prompts that would exceed the fixed context window.
    auto *runtime = reinterpret_cast<Runtime *>(handle);
    if (runtime == nullptr) { throwJava(env, "Qwen runtime is closed."); return 0; }
    const char *system = env->GetStringUTFChars(systemPrompt, nullptr);
    if (system == nullptr) return 0;
    const std::string systemText(system);
    env->ReleaseStringUTFChars(systemPrompt, system);
    const char *user = env->GetStringUTFChars(userPrompt, nullptr);
    if (user == nullptr) return 0;
    const std::string userText(user);
    env->ReleaseStringUTFChars(userPrompt, user);
    try {
        return static_cast<jint>(tokenize(runtime->vocab, applyChatTemplate(runtime->model, systemText, userText)).size());
    } catch (const std::exception &error) {
        throwJava(env, error.what());
        return 0;
    }
}

extern "C" JNIEXPORT void JNICALL
Java_com_example_androidagent_agent_QwenGgufRuntime_nativeDestroy(JNIEnv *, jobject, jlong handle) {
    // Delete the RAII runtime before releasing llama.cpp's global backend state.
    delete reinterpret_cast<Runtime *>(handle);
    llama_backend_free();
}
