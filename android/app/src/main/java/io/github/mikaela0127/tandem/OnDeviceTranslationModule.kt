package io.github.mikaela0127.tandem

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKitException
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.Translator
import com.google.mlkit.nl.translate.TranslatorOptions
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * On-device EN -> ZH translation with Google ML Kit, for the "On this phone" provider.
 *
 * ML Kit has a single Chinese model (Simplified output), so both 'zh-Hans' and 'zh-Hant'
 * map to it; the JS adapter converts to Traditional itself.
 *
 * Privacy rule: source and translated text never go into a log line, an exception or a
 * reject message. Reject messages here are fixed phrases.
 */
class OnDeviceTranslationModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName() = "OnDeviceTranslation"

    private val modelManager: RemoteModelManager = RemoteModelManager.getInstance()
    private val englishModel = TranslateRemoteModel.Builder(TranslateLanguage.ENGLISH).build()
    private val chineseModel = TranslateRemoteModel.Builder(TranslateLanguage.CHINESE).build()

    // One worker thread serialises translate and deleteModel, so a model is never deleted
    // (and its Translator closed) while a translation is using it. The Translator is only
    // touched on this thread; downloads go through the model manager instead.
    private val worker: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "OnDeviceTranslation").apply { isDaemon = true }
    }

    // Closes the Translator (and frees the loaded model) after a quiet spell. Worker only.
    private var idleClose: ScheduledFuture<*>? = null

    private val cancelFlags = ConcurrentHashMap<String, AtomicBoolean>()

    private val mainHandler = Handler(Looper.getMainLooper())

    // prepare() downloads in flight, so invalidate() can stop watching the network for them.
    private val activeDownloads: MutableSet<DownloadWatch> = ConcurrentHashMap.newKeySet()

    private val translatorLock = Any()
    private var translator: Translator? = null

    @Volatile
    private var invalidated = false

    // --- Methods -----------------------------------------------------------------------

    @ReactMethod
    fun getInfo(promise: Promise) {
        val info = Arguments.createMap()
        info.putString("engine", "mlkit")
        info.putBoolean("highFidelity", false)
        promise.resolve(info)
    }

    @ReactMethod
    fun getStatus(target: String?, model: String?, promise: Promise) {
        if (!isValidTarget(target)) return rejectBadArgs(promise, "Unknown target language.")
        when (model) {
            MODEL_DEFAULT -> Unit
            MODEL_HIGH_FIDELITY -> return promise.resolve(STATUS_UNSUPPORTED)
            else -> return rejectBadArgs(promise, "Unknown model.")
        }
        modelsInstalled()
            .addOnSuccessListener { installed ->
                promise.resolve(if (installed) STATUS_INSTALLED else STATUS_DOWNLOADABLE)
            }
            .addOnFailureListener {
                promise.reject(E_INTERNAL, "Could not read the on-device model status.")
            }
    }

    @ReactMethod
    fun prepare(target: String?, model: String?, options: ReadableMap?, promise: Promise) {
        if (!isValidTarget(target)) return rejectBadArgs(promise, "Unknown target language.")
        when (model) {
            MODEL_DEFAULT -> Unit
            MODEL_HIGH_FIDELITY -> return rejectUnsupported(promise)
            else -> return rejectBadArgs(promise, "Unknown model.")
        }
        val allowCellular = options != null &&
            options.hasKey("allowCellular") &&
            options.getType("allowCellular") == ReadableType.Boolean &&
            options.getBoolean("allowCellular")

        modelsInstalled()
            .addOnSuccessListener { installed ->
                if (installed) {
                    promise.resolve(null)
                    return@addOnSuccessListener
                }
                // A model download waits for its conditions instead of failing, which
                // would leave the reader with a spinner that never ends. Check the network
                // here and fail at once instead.
                when (networkState()) {
                    NetworkState.NONE -> {
                        promise.reject(E_DOWNLOAD_FAILED, "No network connection.")
                        return@addOnSuccessListener
                    }
                    NetworkState.METERED -> if (!allowCellular) {
                        promise.reject(E_WIFI_REQUIRED, "A Wi-Fi connection is required to download the language.")
                        return@addOnSuccessListener
                    }
                    NetworkState.UNMETERED -> Unit
                }
                download(allowCellular, promise)
            }
            .addOnFailureListener {
                promise.reject(E_INTERNAL, "Could not read the on-device model status.")
            }
    }

    /**
     * Downloads the Chinese model. The network is watched for the whole download: ML Kit pauses
     * rather than fails when the allowed network goes away, so without this the promise
     * could stay pending until the network came back. The system download itself may
     * still finish later; the next prepare or getStatus then finds the model installed.
     */
    private fun download(allowCellular: Boolean, promise: Promise) {
        val conditions = DownloadConditions.Builder().apply {
            if (!allowCellular) requireWifi()
        }.build()
        val watch = DownloadWatch(allowCellular, promise)
        activeDownloads.add(watch)
        watch.start()
        // Only the Chinese model: English is always present (isModelDownloaded reports it
        // installed on a fresh emulator) and asking to download it fails.
        modelManager.download(chineseModel, conditions)
            .addOnSuccessListener { watch.settle { promise.resolve(null) } }
            .addOnFailureListener { e ->
                // An ML Kit error code or an exception class says nothing about the text.
                val reason = (e as? MlKitException)?.errorCode?.toString() ?: e.javaClass.simpleName
                watch.settle { promise.reject(E_DOWNLOAD_FAILED, "The language download failed ($reason).") }
            }
    }

    /**
     * Settles one prepare() download exactly once, on the main thread like every other
     * promise here (the network callback runs on ConnectivityManager's own thread), and
     * bounds it in time: ML Kit pauses rather than fails when the network goes away or
     * never gets through (a captive portal), and its Task would then stay pending.
     */
    private inner class DownloadWatch(private val allowCellular: Boolean, private val promise: Promise) {
        private val settled = AtomicBoolean(false)
        private val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE)
            as? ConnectivityManager
        @Volatile
        private var watcher: ConnectivityManager.NetworkCallback? = null

        private val deadline = Runnable {
            // The system download keeps going; the next getStatus or prepare finds the
            // model once it lands.
            settle { promise.reject(E_DOWNLOAD_PENDING, "The language download has not finished yet.") }
        }

        // After the default network was lost: the next one may not be up yet.
        private val recheck = Runnable {
            when (networkState()) {
                NetworkState.UNMETERED -> Unit
                NetworkState.METERED -> if (!allowCellular) settle {
                    promise.reject(E_WIFI_REQUIRED, "A Wi-Fi connection is required to download the language.")
                }
                NetworkState.NONE -> settle {
                    promise.reject(E_DOWNLOAD_FAILED, "The network connection was lost during the download.")
                }
            }
        }

        fun start() {
            mainHandler.postDelayed(deadline, DOWNLOAD_WAIT_MS)
            val cm = cm ?: return
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onLost(network: Network) {
                    mainHandler.removeCallbacks(recheck)
                    mainHandler.postDelayed(recheck, NETWORK_GRACE_MS)
                }

                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    if (!allowCellular &&
                        !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
                    ) settle {
                        promise.reject(E_WIFI_REQUIRED, "A Wi-Fi connection is required to download the language.")
                    }
                }
            }
            try {
                cm.registerDefaultNetworkCallback(callback)
                watcher = callback
            } catch (e: RuntimeException) {
                // Too many callbacks registered app-wide: the deadline still applies.
            }
        }

        fun settle(block: () -> Unit) {
            mainHandler.post {
                if (finish()) block()
            }
        }

        /** Stops watching. True only the first time, for the caller that gets to settle. */
        fun finish(): Boolean {
            if (!settled.compareAndSet(false, true)) return false
            mainHandler.removeCallbacks(deadline)
            mainHandler.removeCallbacks(recheck)
            watcher?.let { w -> runCatching { cm?.unregisterNetworkCallback(w) } }
            watcher = null
            activeDownloads.remove(this)
            return true
        }
    }

    @ReactMethod
    fun translate(
        requestId: String?,
        texts: ReadableArray?,
        target: String?,
        model: String?,
        promise: Promise,
    ) {
        if (requestId.isNullOrEmpty()) return rejectBadArgs(promise, "Missing request id.")
        if (!isValidTarget(target)) return rejectBadArgs(promise, "Unknown target language.")
        when (model) {
            MODEL_DEFAULT -> Unit
            MODEL_HIGH_FIDELITY -> return rejectUnsupported(promise)
            else -> return rejectBadArgs(promise, "Unknown model.")
        }
        if (texts == null) return rejectBadArgs(promise, "Missing texts.")
        // Copy out of the bridge array now; it must not be read from the worker thread.
        val items = ArrayList<String>(texts.size())
        for (i in 0 until texts.size()) {
            if (texts.getType(i) != ReadableType.String) {
                return rejectBadArgs(promise, "Every text must be a string.")
            }
            items.add(texts.getString(i) ?: "")
        }

        // Registered before queueing so a cancel() that arrives while this call waits
        // behind another translation still finds it.
        val flag = AtomicBoolean(false)
        cancelFlags[requestId] = flag
        try {
            worker.execute {
                try {
                    runTranslation(items, flag, promise)
                } finally {
                    cancelFlags.remove(requestId, flag)
                }
            }
        } catch (e: RejectedExecutionException) {
            cancelFlags.remove(requestId, flag)
            promise.reject(E_INTERNAL, "The translation module was shut down.")
        }
    }

    @ReactMethod
    fun cancel(requestId: String?, promise: Promise) {
        if (requestId != null) cancelFlags[requestId]?.set(true)
        promise.resolve(null)
    }

    @ReactMethod
    fun deleteModel(target: String?, promise: Promise) {
        if (!isValidTarget(target)) return rejectBadArgs(promise, "Unknown target language.")
        try {
            worker.execute {
                // The Translator holds the loaded model; release it before deleting the files.
                idleClose?.cancel(false)
                closeTranslator()
                try {
                    // Only the Chinese model: English is shared by every pair and may be
                    // needed by other ML Kit features.
                    Tasks.await(modelManager.deleteDownloadedModel(chineseModel), STATUS_TIMEOUT_S, TimeUnit.SECONDS)
                    promise.resolve(null)
                } catch (e: InterruptedException) {
                    Thread.currentThread().interrupt()
                    promise.reject(E_CANCELLED, "Cancelled.")
                } catch (e: Exception) {
                    promise.reject(E_INTERNAL, "Could not delete the language.")
                }
            }
        } catch (e: RejectedExecutionException) {
            promise.reject(E_INTERNAL, "The translation module was shut down.")
        }
    }

    override fun invalidate() {
        invalidated = true
        // Their promises belong to the instance being torn down; just stop watching.
        for (watch in activeDownloads.toList()) watch.finish()
        for (flag in cancelFlags.values) flag.set(true)
        worker.shutdownNow()
        closeTranslator()
        super.invalidate()
    }

    // --- Translation on the worker thread ----------------------------------------------

    private fun runTranslation(items: List<String>, flag: AtomicBoolean, promise: Promise) {
        idleClose?.cancel(false)
        try {
            if (flag.get()) return promise.reject(E_CANCELLED, "Cancelled.")
            if (items.isEmpty()) return promise.resolve(Arguments.createArray())

            // translate() fails with NOT_FOUND rather than downloading, but checking first
            // gives a clean E_NOT_INSTALLED before any work starts.
            val installed = Tasks.await(modelsInstalled(), STATUS_TIMEOUT_S, TimeUnit.SECONDS)
            if (!installed) return promise.reject(E_NOT_INSTALLED, "The language is not downloaded.")

            var client = sharedTranslator()
            val results = arrayOfNulls<String>(items.size)
            for ((index, text) in items.withIndex()) {
                if (flag.get()) return promise.reject(E_CANCELLED, "Cancelled.")
                if (text.isBlank()) {
                    results[index] = text
                    continue
                }
                when (val outcome = translateOne(client, text, flag)) {
                    is ItemOutcome.Done -> results[index] = outcome.text
                    ItemOutcome.Failed -> results[index] = null
                    ItemOutcome.TimedOut -> {
                        // The item keeps running inside ML Kit, and the next one would
                        // queue behind it; drop this client and go on with a fresh one.
                        results[index] = null
                        closeTranslator()
                        client = sharedTranslator()
                    }
                    ItemOutcome.Cancelled -> {
                        closeTranslator()
                        return promise.reject(E_CANCELLED, "Cancelled.")
                    }
                    ItemOutcome.NotInstalled ->
                        return promise.reject(E_NOT_INSTALLED, "The language is not downloaded.")
                }
            }
            val out = Arguments.createArray()
            for (r in results) if (r == null) out.pushNull() else out.pushString(r)
            promise.resolve(out)
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            promise.reject(E_CANCELLED, "Cancelled.")
        } catch (e: IllegalStateException) {
            promise.reject(E_INTERNAL, "The translation module was shut down.")
        } catch (e: Exception) {
            // Deliberately no cause or message: keep anything text-derived out of the error.
            promise.reject(E_INTERNAL, "On-device translation failed.")
        } finally {
            scheduleIdleClose()
        }
    }

    private fun scheduleIdleClose() {
        if (invalidated) return
        idleClose = try {
            worker.schedule({ closeTranslator() }, IDLE_CLOSE_S, TimeUnit.SECONDS)
        } catch (e: RejectedExecutionException) {
            null
        }
    }

    private sealed class ItemOutcome {
        class Done(val text: String) : ItemOutcome()
        object Failed : ItemOutcome()
        object TimedOut : ItemOutcome()
        object Cancelled : ItemOutcome()
        object NotInstalled : ItemOutcome()
    }

    /** Waits in short slices so cancel() takes effect even inside one long paragraph. */
    private fun translateOne(client: Translator, text: String, flag: AtomicBoolean): ItemOutcome {
        val task = client.translate(text)
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(ITEM_TIMEOUT_S)
        while (true) {
            if (flag.get()) return ItemOutcome.Cancelled
            try {
                return ItemOutcome.Done(Tasks.await(task, POLL_MS, TimeUnit.MILLISECONDS))
            } catch (e: TimeoutException) {
                if (System.nanoTime() >= deadline) return ItemOutcome.TimedOut
            } catch (e: ExecutionException) {
                val cause = e.cause
                if (cause is MlKitException && cause.errorCode == MlKitException.NOT_FOUND) {
                    return ItemOutcome.NotInstalled
                }
                return ItemOutcome.Failed
            }
        }
    }

    // --- Helpers -----------------------------------------------------------------------

    private fun modelsInstalled(): Task<Boolean> {
        val en = modelManager.isModelDownloaded(englishModel)
        val zh = modelManager.isModelDownloaded(chineseModel)
        return Tasks.whenAllSuccess<Boolean>(en, zh).continueWith { t ->
            t.result.all { it }
        }
    }

    /**
     * One EN -> ZH Translator is reused across calls; created lazily, closed after a quiet
     * spell, on deleteModel and on teardown.
     */
    private fun sharedTranslator(): Translator = synchronized(translatorLock) {
        check(!invalidated) { "invalidated" }
        translator ?: Translation.getClient(
            TranslatorOptions.Builder()
                .setSourceLanguage(TranslateLanguage.ENGLISH)
                .setTargetLanguage(TranslateLanguage.CHINESE)
                .build()
        ).also { translator = it }
    }

    private fun closeTranslator() = synchronized(translatorLock) {
        translator?.close()
        translator = null
    }

    private enum class NetworkState { NONE, METERED, UNMETERED }

    private fun networkState(): NetworkState {
        val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE)
            as? ConnectivityManager ?: return NetworkState.NONE
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return NetworkState.NONE
        if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return NetworkState.NONE
        return if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) {
            NetworkState.UNMETERED
        } else {
            NetworkState.METERED
        }
    }

    private fun isValidTarget(target: String?) = target == TARGET_HANS || target == TARGET_HANT

    private fun rejectBadArgs(promise: Promise, message: String) = promise.reject(E_BAD_ARGS, message)

    private fun rejectUnsupported(promise: Promise) =
        promise.reject(E_UNSUPPORTED, "This model is not available on this device.")

    private companion object {
        const val TARGET_HANS = "zh-Hans"
        const val TARGET_HANT = "zh-Hant"
        const val MODEL_DEFAULT = "default"
        const val MODEL_HIGH_FIDELITY = "high-fidelity"

        const val STATUS_INSTALLED = "installed"
        const val STATUS_DOWNLOADABLE = "downloadable"
        const val STATUS_UNSUPPORTED = "unsupported"

        const val E_UNSUPPORTED = "E_UNSUPPORTED"
        const val E_NOT_INSTALLED = "E_NOT_INSTALLED"
        const val E_WIFI_REQUIRED = "E_WIFI_REQUIRED"
        const val E_DOWNLOAD_FAILED = "E_DOWNLOAD_FAILED"
        const val E_DOWNLOAD_PENDING = "E_DOWNLOAD_PENDING"
        const val E_CANCELLED = "E_CANCELLED"
        const val E_BAD_ARGS = "E_BAD_ARGS"
        const val E_INTERNAL = "E_INTERNAL"

        const val STATUS_TIMEOUT_S = 15L
        const val ITEM_TIMEOUT_S = 30L
        const val POLL_MS = 200L
        const val IDLE_CLOSE_S = 120L
        const val NETWORK_GRACE_MS = 10_000L
        const val DOWNLOAD_WAIT_MS = 120_000L
    }
}
