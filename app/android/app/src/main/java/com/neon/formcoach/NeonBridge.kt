/**
 * Native RPC endpoint used by the browser app through MainActivity's
 * ``NeonNative`` JavaScript interface. It implements local profile/PIN handling,
 * model import and Qwen calls, native speech, and workout history. Long file and
 * model work is serialized on one executor; replies are posted back by
 * MainActivity.dispatchToUi as neon:native-response events.
 */
package com.neon.formcoach

import android.app.ActivityManager
import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.StatFs
import android.provider.OpenableColumns
import android.speech.tts.TextToSpeech
import android.util.Base64
import android.webkit.JavascriptInterface
import com.example.androidagent.agent.QwenGgufRuntime
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.ArrayDeque
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

class NeonBridge(private val activity: MainActivity) {
    private val preferences = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val executor: ExecutorService = Executors.newSingleThreadExecutor()
    private val modelFile = File(activity.filesDir, "models/coach.gguf")
    @Volatile private var runtime: QwenGgufRuntime? = null
    @Volatile private var closed = false
    private lateinit var speechEngine: TextToSpeech
    @Volatile private var speechReady = false
    @Volatile private var localSpeechAvailable = false
    private val speechLock = Any()
    private val pendingSpeech = ArrayDeque<String>()

    init {
        // Android TTS initializes asynchronously; queue short requests until its
        // offline English voice capability has been detected.
        speechEngine = TextToSpeech(activity.applicationContext) { status ->
            val available = status == TextToSpeech.SUCCESS && configureLocalSpeech()
            val queued = synchronized(speechLock) {
                speechReady = true
                localSpeechAvailable = available
                val waiting = if (available) pendingSpeech.toList() else emptyList()
                pendingSpeech.clear()
                waiting
            }
            activity.runOnUiThread {
                if (available && !closed) queued.forEach(::speakQueued)
            }
        }
    }

    @JavascriptInterface
    fun localSpeechAvailable(): Boolean = speechReady && localSpeechAvailable

    @JavascriptInterface
    fun speakLocal(rawText: String): Boolean {
        /** Bound input and queue it until native TTS initialization completes. */
        if (closed) return false
        val text = rawText.trim().take(240).takeIf { it.isNotEmpty() } ?: return false
        synchronized(speechLock) {
            if (!speechReady) {
                if (pendingSpeech.size >= MAX_PENDING_SPEECH) pendingSpeech.removeFirst()
                pendingSpeech.addLast(text)
                return true
            }
            if (!localSpeechAvailable) return false
        }
        activity.runOnUiThread { if (!closed && localSpeechAvailable) speakQueued(text) }
        return true
    }

    @JavascriptInterface
    fun stopLocalSpeech() {
        /** Drop queued phrases and stop the currently speaking native utterance. */
        synchronized(speechLock) { pendingSpeech.clear() }
        if (::speechEngine.isInitialized) activity.runOnUiThread { runCatching { speechEngine.stop() } }
    }

    private fun configureLocalSpeech(): Boolean {
        /** Prefer a locally installed English voice and reject network-only TTS. */
        runCatching { speechEngine.setSpeechRate(1.03f); speechEngine.setPitch(1.08f) }
        val voices = runCatching { speechEngine.voices.orEmpty() }.getOrDefault(emptySet())
        val localEnglishVoice = voices
            .filter { it.locale.language == "en" && !it.isNetworkConnectionRequired }
            .maxByOrNull { it.quality }
        if (localEnglishVoice != null) {
            speechEngine.voice = localEnglishVoice
            speechEngine.setLanguage(localEnglishVoice.locale)
            return true
        }
        val languageStatus = runCatching { speechEngine.setLanguage(Locale.US) }.getOrDefault(TextToSpeech.LANG_NOT_SUPPORTED)
        return languageStatus >= TextToSpeech.LANG_AVAILABLE && speechEngine.voice?.isNetworkConnectionRequired == false
    }

    private fun speakQueued(text: String) {
        /** Add a phrase to Android TTS's queue with a unique request marker. */
        speechEngine.speak(text, TextToSpeech.QUEUE_ADD, null, "neon-${UUID.randomUUID()}")
    }

    @JavascriptInterface
    fun call(id: String, method: String, payloadJson: String) {
        /** Dispatch the browser's named RPC and correlate its result with ``id``. */
        if (closed) return
        val payload = runCatching { JSONObject(payloadJson) }.getOrDefault(JSONObject())
        when (method) {
            "getSession" -> respond(id, sessionJson())
            "register" -> respondSafely(id) { register(payload) }
            "login" -> respondSafely(id) { login(payload) }
            "logout" -> {
                preferences.edit().putBoolean(KEY_AUTHENTICATED, false).apply()
                executor.execute { unloadRuntime() }
                respond(id, sessionJson())
            }
            "getModelStatus" -> respond(id, modelStatus())
            "selectModel" -> activity.launchModelPicker(id)
            "loadModel" -> executor.execute { loadModel(id) }
            "unloadModel" -> executor.execute { unloadModel(id) }
            "coach" -> executor.execute { generateCoachNote(id, payload) }
            "saveWorkout" -> respondSafely(id) { saveWorkout(payload) }
            "getWorkouts" -> respond(id, JSONObject().put("items", workoutHistory()))
            else -> reject(id, "Unknown local operation.")
        }
    }

    /** Reject the outstanding browser request when the Android picker is dismissed. */
    fun cancelModelPicker(id: String) = reject(id, "Model import cancelled.")

    fun importModel(id: String, uri: Uri) {
        /** Copy a picker URI to private storage after checking GGUF header and space. */
        executor.execute {
            var partial: File? = null
            try {
                val directory = modelFile.parentFile ?: throw IllegalStateException("Local model folder is unavailable.")
                val partialFile = File(directory, "coach.gguf.partial")
                partial = partialFile
                var sourceName = "model.gguf"
                directory.mkdirs()
                sourceName = queryDisplayName(activity.contentResolver, uri) ?: sourceName
                val expectedSize = querySize(activity.contentResolver, uri)
                if (expectedSize > 0 && StatFs(activity.filesDir.absolutePath).availableBytes < expectedSize + 64L * 1024 * 1024) {
                    throw IllegalStateException("Free at least ${(expectedSize + 64L * 1024 * 1024) / (1024 * 1024)} MB of phone storage before importing this model.")
                }
                val input = activity.contentResolver.openInputStream(uri)
                    ?: throw IllegalStateException("The selected file could not be opened.")
                input.buffered().use { source ->
                    FileOutputStream(partialFile).buffered().use { output ->
                        val header = ByteArray(4)
                        var headerRead = 0
                        // ContentResolver streams may return fewer than four bytes;
                        // keep reading until the complete magic header is available.
                        while (headerRead < header.size) {
                            val count = source.read(header, headerRead, header.size - headerRead)
                            if (count < 0) break
                            headerRead += count
                        }
                        if (headerRead != 4 || String(header, Charsets.US_ASCII) != "GGUF") {
                            throw IllegalArgumentException("Choose a GGUF model file.")
                        }
                        output.write(header)
                        var copied = 4L
                        val buffer = ByteArray(1024 * 1024)
                        var lastProgress = 0L
                        // Copy in bounded chunks so large models do not occupy RAM;
                        // progress updates are throttled to avoid flooding the UI.
                        while (true) {
                            if (Thread.currentThread().isInterrupted) throw InterruptedException("Model import cancelled.")
                            val count = source.read(buffer)
                            if (count < 0) break
                            output.write(buffer, 0, count)
                            copied += count
                            val now = System.currentTimeMillis()
                            if (now - lastProgress > 400 || (expectedSize > 0 && copied >= expectedSize)) {
                                val percent = if (expectedSize > 0) (100 * copied / expectedSize).toInt() else 0
                                progress(id, percent, "Importing ${formatSize(copied)}")
                                lastProgress = now
                            }
                        }
                        output.flush()
                    }
                }
                if (partialFile.length() < 1024 * 1024) throw IllegalArgumentException("This GGUF file is too small to load as a language model.")
                unloadRuntime()
                // Install by rename so the active model path is never a partial file.
                val previous = File(directory, "coach.gguf.old")
                previous.delete()
                if (modelFile.exists() && !modelFile.renameTo(previous)) throw IllegalStateException("The previous model could not be replaced.")
                if (!partialFile.renameTo(modelFile)) {
                    previous.renameTo(modelFile)
                    throw IllegalStateException("The imported model could not be installed.")
                }
                previous.delete()
                preferences.edit().putString(KEY_MODEL_NAME, sourceName).apply()
                respond(id, modelStatus())
            } catch (error: Throwable) {
                partial?.delete()
                reject(id, error.message ?: "Model import failed.")
            }
        }
    }

    /** Serialize local profile state for the web app's getSession RPC. */
    private fun sessionJson(): JSONObject = JSONObject()
        .put("hasAccount", preferences.contains(KEY_PIN_HASH))
        .put("authenticated", preferences.getBoolean(KEY_AUTHENTICATED, false))
        .put("displayName", preferences.getString(KEY_DISPLAY_NAME, "") ?: "")

    private fun register(payload: JSONObject): JSONObject {
        /** Create one local profile and store a salted, iterated PIN hash. */
        if (preferences.contains(KEY_PIN_HASH)) throw IllegalStateException("A local profile already exists. Sign in instead.")
        val name = payload.optString("name").trim()
        val pin = payload.optString("pin")
        if (name.length !in 1..32) throw IllegalArgumentException("Enter a name between 1 and 32 characters.")
        if (!pin.matches(Regex("[0-9]{4,12}"))) throw IllegalArgumentException("Choose a PIN with 4 to 12 digits.")
        val salt = ByteArray(16).also(SecureRandom()::nextBytes)
        val hash = derivePin(pin, salt)
        preferences.edit()
            .putString(KEY_DISPLAY_NAME, name)
            .putString(KEY_PIN_SALT, Base64.encodeToString(salt, Base64.NO_WRAP))
            .putString(KEY_PIN_HASH, Base64.encodeToString(hash, Base64.NO_WRAP))
            .putBoolean(KEY_AUTHENTICATED, true)
            .apply()
        return sessionJson()
    }

    private fun login(payload: JSONObject): JSONObject {
        /** Verify a supplied PIN with constant-time hash comparison. */
        val expected = preferences.getString(KEY_PIN_HASH, null) ?: throw IllegalStateException("Create a local profile first.")
        val saltText = preferences.getString(KEY_PIN_SALT, null) ?: throw IllegalStateException("The local profile needs to be set up again.")
        val supplied = derivePin(payload.optString("pin"), Base64.decode(saltText, Base64.NO_WRAP))
        val saved = Base64.decode(expected, Base64.NO_WRAP)
        if (!MessageDigest.isEqual(supplied, saved)) throw IllegalArgumentException("That PIN does not match this profile.")
        preferences.edit().putBoolean(KEY_AUTHENTICATED, true).apply()
        return sessionJson()
    }

    private fun derivePin(pin: String, salt: ByteArray): ByteArray {
        /** Use PBKDF2 and clear the mutable password buffer after deriving. */
        val spec = PBEKeySpec(pin.toCharArray(), salt, PIN_ITERATIONS, 256)
        return try { SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded }
        finally { spec.clearPassword() }
    }

    private fun modelStatus(): JSONObject {
        /** Report installed/loaded model metadata and recover a prior safe backup. */
        val backup = File(modelFile.parentFile, "coach.gguf.old")
        if (!modelFile.exists() && backup.exists()) backup.renameTo(modelFile)
        val installed = modelFile.isFile && modelFile.length() > 4L
        return JSONObject()
            .put("installed", installed)
            .put("loaded", runtime != null)
            .put("fileName", preferences.getString(KEY_MODEL_NAME, if (installed) "coach.gguf" else "") ?: "")
            .put("sizeBytes", if (installed) modelFile.length() else 0L)
    }

    private fun loadModel(id: String) {
        /** Check storage/RAM preconditions, then open llama.cpp and return status. */
        try {
            if (!modelFile.isFile) throw IllegalStateException("Import a GGUF file before loading the local coach.")
            val manager = activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val memory = ActivityManager.MemoryInfo().also(manager::getMemoryInfo)
            if (memory.availMem < 1024L * 1024 * 1024) throw IllegalStateException("Close a few apps to free about 1 GB of memory before loading this model.")
            unloadRuntime()
            runtime = QwenGgufRuntime(modelFile.absolutePath)
            respond(id, modelStatus())
        } catch (error: Throwable) {
            unloadRuntime()
            reject(id, error.message ?: "The local model could not be loaded.")
        }
    }

    private fun unloadModel(id: String) {
        /** Close native inference state and report the resulting model status. */
        unloadRuntime()
        respond(id, modelStatus())
    }

    private fun unloadRuntime() {
        /** Release the native handle before clearing the volatile reference. */
        runCatching { runtime?.close() }
        runtime = null
    }

    private fun generateCoachNote(id: String, payload: JSONObject) {
        /** Build a short workout-only prompt and run it on the serialized executor. */
        try {
            val activeRuntime = runtime ?: throw IllegalStateException("Load a local GGUF model to ask the coach.")
            val exercise = payload.optString("exercise", "workout")
            val reps = payload.optInt("reps", 0).coerceAtLeast(0)
            val cue = payload.optString("cue", "Keep your movement controlled").take(140)
            val system = "You are Neon, a concise exercise form coach. Use only the provided exercise, rep count, and live form cue. Give one encouraging sentence and one practical adjustment in at most 45 words. Do not diagnose injuries or make medical claims."
            val prompt = "Exercise: $exercise\nCompleted reps: $reps\nCurrent form cue: $cue\nGive a short coaching note."
            val text = activeRuntime.generate(system, prompt, 96, 90).trim()
            if (text.isBlank()) throw IllegalStateException("The model returned an empty coaching note. Try again.")
            respond(id, JSONObject().put("text", text))
        } catch (error: Throwable) {
            reject(id, error.message ?: "The local coach could not finish this request.")
        }
    }

    private fun saveWorkout(payload: JSONObject): JSONObject {
        /** Prepend a bounded local history row and retain only the newest entries. */
        val record = JSONObject()
            .put("exerciseId", payload.optString("exerciseId"))
            .put("exerciseName", payload.optString("exerciseName"))
            .put("reps", payload.optInt("reps", 0).coerceAtLeast(0))
            .put("durationSeconds", payload.optInt("durationSeconds", 0).coerceAtLeast(0))
            .put("createdAt", System.currentTimeMillis())
        val previous = workoutHistory()
        val next = JSONArray().put(record)
        // Preserve newest-first ordering while reserving one slot for this workout.
        for (index in 0 until minOf(previous.length(), MAX_HISTORY - 1)) next.put(previous.getJSONObject(index))
        preferences.edit().putString(KEY_WORKOUTS, next.toString()).apply()
        return JSONObject().put("saved", true)
    }

    private fun workoutHistory(): JSONArray = runCatching {
        /** Parse stored JSON defensively; corrupt preferences degrade to empty history. */
        JSONArray(preferences.getString(KEY_WORKOUTS, "[]") ?: "[]")
    }.getOrDefault(JSONArray())

    private fun queryDisplayName(resolver: ContentResolver, uri: Uri): String? = runCatching {
        /** Read a user-facing filename only when the document provider supplies it. */
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0)?.takeIf { it.endsWith(".gguf", true) } else null
        }
    }.getOrNull()

    private fun querySize(resolver: ContentResolver, uri: Uri): Long = runCatching {
        /** Get expected model bytes for storage checks and import progress. */
        resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getLong(0).coerceAtLeast(0) else 0L
        } ?: 0L
    }.getOrDefault(0L)

    /** Format import progress using readable binary size units. */
    private fun formatSize(bytes: Long): String = if (bytes >= 1024L * 1024 * 1024) {
        String.format(Locale.US, "%.1f GB", bytes / (1024.0 * 1024 * 1024))
    } else String.format(Locale.US, "%.0f MB", bytes / (1024.0 * 1024))

    private fun respondSafely(id: String, action: () -> JSONObject) {
        /** Convert synchronous local validation errors into correlated JS rejections. */
        runCatching(action).onSuccess { respond(id, it) }.onFailure { reject(id, it.message ?: "Local operation failed.") }
    }

    /** Return success, error, and progress payloads through the Activity bridge. */
    private fun respond(id: String, value: JSONObject) = activity.dispatchToUi(JSONObject().put("id", id).put("value", value))
    private fun reject(id: String, message: String) = activity.dispatchToUi(JSONObject().put("id", id).put("error", message))
    private fun progress(id: String, percent: Int, label: String) = activity.dispatchToUi(
        JSONObject().put("id", id).put("progress", JSONObject().put("percent", percent).put("label", label)),
    )

    fun close() {
        /** Stop new requests, release speech resources, then close model work. */
        closed = true
        synchronized(speechLock) { pendingSpeech.clear() }
        if (::speechEngine.isInitialized) {
            activity.runOnUiThread {
                runCatching { speechEngine.stop() }
                runCatching { speechEngine.shutdown() }
            }
        }
        executor.execute { unloadRuntime() }
        executor.shutdown()
    }

    companion object {
        private const val PREFS = "neon-local-profile"
        private const val KEY_DISPLAY_NAME = "display_name"
        private const val KEY_PIN_SALT = "pin_salt"
        private const val KEY_PIN_HASH = "pin_hash"
        private const val KEY_AUTHENTICATED = "authenticated"
        private const val KEY_MODEL_NAME = "model_name"
        private const val KEY_WORKOUTS = "workouts"
        private const val PIN_ITERATIONS = 120_000
        private const val MAX_HISTORY = 20
        private const val MAX_PENDING_SPEECH = 16
    }
}
