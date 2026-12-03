package com.chastech.env

import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.Environment
import android.os.SystemClock
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONTokener
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStream
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import kotlin.coroutines.coroutineContext
import kotlin.coroutines.resume

/**
 * enV's own-device route on Android, run automatically before the enV server for link downloads.
 *
 * Some sites block enV's server (a datacenter address) but allow the phone's own connection and sign-in. The page is
 * opened in a hidden WebView (the same sign-in the in-app browser holds), the media it loads is observed, and when it
 * shows exactly the file that was asked for, that file is downloaded straight from the site to Downloads/enV. Nothing
 * is uploaded to enV, and nothing is shown to the person: any problem simply means the server is used instead.
 *
 * What is decided, and why, lives in DeviceFirstPlan (plain JVM, unit-tested). Detection and download logic live in
 * DeviceCaptureCore / DeviceCaptureDownloader (plain JVM, unit-tested). This file is the Android glue.
 */
object DeviceFirstCapture {
    sealed class Outcome {
        data class Saved(val names: List<String>, val where: String) : Outcome()
        /** The phone route was not used (the reason is for diagnostics only); the server takes over. */
        data class Skipped(val reason: String) : Outcome()
    }

    /** How long a page may take to show its media. A server download follows, so this stays short. */
    private const val MAX_WAIT_MS = 10_000L
    private const val QUIET_MS = 2_500L
    private const val MIN_MS = 1_500L

    private const val POLL_JS =
        "(function(){var u=[];try{document.querySelectorAll('video,audio').forEach(function(m){try{m.muted=true;if(m.paused){var p=m.play();if(p&&p.catch)p.catch(function(){})}}catch(e){}});" +
            "document.querySelectorAll('video,audio,source').forEach(function(e){var s=e.currentSrc||e.src;if(s&&/^https?:/.test(s))u.push(s)})}catch(e){}return JSON.stringify(u)})()"

    private sealed class Plan {
        data class Skip(val reason: String) : Plan()
        data class Go(val candidate: DeviceCaptureCore.Candidate, val headers: Map<String, String>, val name: String) : Plan()
    }

    /**
     * Tries to save [want] with this phone's own connection. Returns [Outcome.Saved] when it did, or [Outcome.Skipped]
     * when the server should take over (including after any failure). Only cancelling the coroutine throws.
     */
    suspend fun tryDownload(context: Context, want: DeviceFirstPlan.Want, title: String?, onProgress: (Float) -> Unit): Outcome {
        DeviceFirstPlan.skipReason(want)?.let { return Outcome.Skipped(it) }
        val app = context.applicationContext
        val job = coroutineContext[Job]
        val isCancelled: () -> Boolean = { job?.isActive == false }
        var sink: MediaStoreSink? = null
        return try {
            val plan = if (want is DeviceFirstPlan.Want.MediaFile) planFile(app, want) else planPage(app, want, isCancelled)
            when (plan) {
                is Plan.Skip -> Outcome.Skipped(plan.reason)
                is Plan.Go -> {
                    val created = MediaStoreSink(app, title?.takeIf { it.isNotBlank() } ?: plan.name)
                    sink = created
                    withContext(Dispatchers.IO) { saveCandidate(plan.headers, plan.candidate, false, created, isCancelled, onProgress) }
                    Outcome.Saved(created.names(), created.whereSaved())
                }
            }
        } catch (cancelled: CancellationException) {
            sink?.discard(); throw cancelled
        } catch (cancelled: DeviceCaptureDownloader.CaptureCancelled) {
            sink?.discard(); throw cancelled
        } catch (error: Exception) {
            sink?.discard(); Outcome.Skipped("failed")
        }
    }

    /** A link to a media file: no page to open. The file's own site is the Referer, as a browser would send it. */
    private suspend fun planFile(context: Context, want: DeviceFirstPlan.Want.MediaFile): Plan = withContext(Dispatchers.Main) {
        val candidate = DeviceCaptureCore.classify(want.url, status = null)
        if (candidate == null || candidate.kind != DeviceCaptureCore.Kind.DIRECT) {
            Plan.Skip("not-capturable")
        } else {
            val headers = requestHeaders(WebSettings.getDefaultUserAgent(context), want.url, CookieManager.getInstance().getCookie(want.url))
            val name = runCatching { URL(want.url).path.substringAfterLast('/').substringBeforeLast('.') }.getOrDefault("")
            Plan.Go(candidate, headers, name)
        }
    }

    private class Snapshot(val candidates: List<DeviceCaptureCore.Candidate>, val pageUrl: String, val title: String, val userAgent: String)

    /** Opens the page in a hidden WebView, watches what it loads for a few seconds, and decides what (if anything) to save. */
    private suspend fun planPage(context: Context, want: DeviceFirstPlan.Want, isCancelled: () -> Boolean): Plan {
        val snapshot = watchPage(context, want.url, isCancelled)
        if (snapshot.candidates.isEmpty()) return Plan.Skip("nothing-found")
        val cookies = withContext(Dispatchers.Main) {
            snapshot.candidates.associate { it.url to CookieManager.getInstance().getCookie(it.url) }
        }
        fun headersFor(url: String) = requestHeaders(snapshot.userAgent, snapshot.pageUrl, cookies[url])

        val infos = withContext(Dispatchers.IO) {
            snapshot.candidates.filter { it.kind == DeviceCaptureCore.Kind.HLS }
                .associate { it.key to DeviceCaptureDownloader(headersFor(it.url)).describeHls(it.url) }
        }
        // A master playlist stands for all of its per-quality playlists.
        val hidden = infos.values.filterNotNull().flatMap { it.childKeys }.toSet()
        val observed = snapshot.candidates
            .filter { it.key !in hidden && it.kind != DeviceCaptureCore.Kind.DASH }
            .map { candidate ->
                when (candidate.kind) {
                    DeviceCaptureCore.Kind.HLS -> {
                        val info = infos[candidate.key]
                        DeviceFirstPlan.Observed(candidate, info?.output, info?.separateAudio ?: false, info?.disabled)
                    }
                    else -> DeviceFirstPlan.Observed(candidate, candidate.ext, false, null)
                }
            }
        return when (val choice = DeviceFirstPlan.choose(observed, want)) {
            is DeviceFirstPlan.Choice.Skip -> Plan.Skip(choice.reason)
            is DeviceFirstPlan.Choice.Use -> Plan.Go(choice.observed.candidate, headersFor(choice.observed.candidate.url), snapshot.title)
        }
    }

    private suspend fun watchPage(context: Context, url: String, isCancelled: () -> Boolean): Snapshot {
        val seen = ConcurrentHashMap<String, DeviceCaptureCore.Candidate>()
        val lastAddedAt = AtomicLong(0L)
        val pageUrl = AtomicReference(url)
        val pageTitle = AtomicReference("")
        val add: (DeviceCaptureCore.Candidate) -> Unit = { candidate ->
            if (seen.putIfAbsent(candidate.key, candidate) == null) lastAddedAt.set(SystemClock.elapsedRealtime())
        }
        var view: WebView? = null
        var userAgent = ""
        try {
            withContext(Dispatchers.Main) {
                val created = newWebView(context, url, add, { pageUrl.set(it) }, { pageTitle.set(it) })
                view = created
                userAgent = created.settings.userAgentString.orEmpty()
            }
            val webView = view ?: return Snapshot(emptyList(), url, "", userAgent)
            val probed = HashSet<String>()
            val started = SystemClock.elapsedRealtime()
            while (true) {
                delay(500)
                if (isCancelled()) throw DeviceCaptureDownloader.CaptureCancelled()
                val elapsed = SystemClock.elapsedRealtime() - started
                // Players often use sources whose address says nothing about the type; ask the page and look at the response.
                for (found in sourcesFrom(evaluate(webView, POLL_JS))) {
                    if (!probed.add(found)) continue
                    val known = DeviceCaptureCore.classify(found, status = null)
                    if (known != null) { add(known); continue }
                    val cookie = withContext(Dispatchers.Main) { CookieManager.getInstance().getCookie(found) }
                    withContext(Dispatchers.IO) { probe(found, requestHeaders(userAgent, pageUrl.get(), cookie)) }?.let(add)
                }
                val quiet = SystemClock.elapsedRealtime() - lastAddedAt.get() >= QUIET_MS
                if (seen.isNotEmpty() && elapsed >= MIN_MS && quiet) break
                if (elapsed >= MAX_WAIT_MS) break
            }
        } finally {
            withContext(NonCancellable + Dispatchers.Main) { view?.let { it.stopLoading(); it.destroy() } }
        }
        return Snapshot(seen.values.toList(), pageUrl.get(), pageTitle.get(), userAgent)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun newWebView(
        context: Context,
        url: String,
        onCandidate: (DeviceCaptureCore.Candidate) -> Unit,
        onPageUrl: (String) -> Unit,
        onTitle: (String) -> Unit,
    ): WebView {
        val view = WebView(context)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.mediaPlaybackRequiresUserGesture = false
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true)
        // Never shown, but pages lay themselves out and start players only when they have a real size.
        view.layout(0, 0, 1080, 1920)
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val address = request?.url?.toString()
                if (address != null && request?.method == "GET") DeviceCaptureCore.classify(address, status = null)?.let(onCandidate)
                return null
            }

            override fun onPageStarted(view: WebView?, address: String?, favicon: Bitmap?) {
                if (!address.isNullOrBlank()) onPageUrl(address)
            }

            override fun onPageFinished(view: WebView?, address: String?) {
                view?.title?.let { if (it.isNotBlank()) onTitle(it) }
            }
        }
        view.loadUrl(url)
        return view
    }

    /** Runs a script in the page and returns its result, or null if the page does not answer in time. */
    private suspend fun evaluate(view: WebView, script: String): String? = withContext(Dispatchers.Main) {
        withTimeoutOrNull(3_000L) {
            suspendCancellableCoroutine<String?> { continuation ->
                view.evaluateJavascript(script) { raw -> if (continuation.isActive) continuation.resume(raw) }
            }
        }
    }

    private fun sourcesFrom(raw: String?): List<String> {
        if (raw.isNullOrBlank() || raw == "null") return emptyList()
        return runCatching {
            val text = JSONTokener(raw).nextValue() as? String ?: return emptyList()
            val array = JSONArray(text)
            (0 until array.length()).map { array.getString(it) }
        }.getOrDefault(emptyList())
    }

    /** Asks for the first byte of a source to learn what it is from the site's own response. */
    private fun probe(url: String, headers: Map<String, String>): DeviceCaptureCore.Candidate? = try {
        HttpFetcher().get(url, headers + mapOf("Range" to "bytes=0-0")).use { response ->
            DeviceCaptureCore.classify(url, status = response.status, contentType = response.contentType)
        }
    } catch (ignored: Exception) { null }
}

internal fun requestHeaders(userAgent: String?, pageUrl: String, cookie: String?): Map<String, String> {
    val headers = LinkedHashMap<String, String>()
    if (!userAgent.isNullOrBlank()) headers["User-Agent"] = userAgent
    runCatching { URL(pageUrl) }.getOrNull()?.let { page ->
        val origin = "${page.protocol}://${page.host}${if (page.port > 0) ":${page.port}" else ""}"
        headers["Referer"] = "$origin/"
        headers["Origin"] = origin
    }
    if (!cookie.isNullOrBlank()) headers["Cookie"] = cookie
    return headers
}

/** Downloads one candidate on the caller's (background) thread and returns the saved file names. */
internal fun saveCandidate(
    headers: Map<String, String>,
    candidate: DeviceCaptureCore.Candidate,
    audioOnly: Boolean,
    sink: MediaStoreSink,
    isCancelled: () -> Boolean,
    onProgress: (Float) -> Unit,
): List<String> {
    val downloader = DeviceCaptureDownloader(headers)
    val progress = DeviceCaptureDownloader.Progress { done, total, _ -> if (total > 0) onProgress((done.toFloat() / total.toFloat()).coerceIn(0f, 1f)) }
    when (candidate.kind) {
        DeviceCaptureCore.Kind.DIRECT -> {
            sink.open("video", candidate.ext).use { out -> downloader.downloadDirect(candidate.url, out, progress, isCancelled) }
        }
        DeviceCaptureCore.Kind.HLS -> downloader.downloadHls(candidate.url, audioOnly, null, sink, progress, isCancelled)
        DeviceCaptureCore.Kind.DASH -> throw DeviceCaptureDownloader.CaptureException("DASH streams are not supported yet.")
    }
    return sink.names()
}

/**
 * Creates the output file in Downloads/enV (Android 10+ through MediaStore, which needs no permission), or in the app's
 * own Downloads folder on older versions. A file that was not finished is removed.
 */
internal class MediaStoreSink(private val context: Context, private val baseName: String) : DeviceCaptureDownloader.Sink {
    private val created = ArrayList<Pair<String, Any>>()
    private val displayNames = ArrayList<String>()

    override fun open(role: String, ext: String): OutputStream {
        val suffix = if (role == "audio" && displayNames.isNotEmpty()) " (audio)" else ""
        val name = DeviceCaptureCore.suggestFilename(baseName + suffix, ext)
        displayNames.add(name)
        val mime = mimeFor(ext)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/enV")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IOException("Could not create the file in Downloads.")
            created.add("uri" to uri)
            val stream = resolver.openOutputStream(uri) ?: throw IOException("Could not open the file in Downloads.")
            return ClosingStream(stream) {
                val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
                runCatching { resolver.update(uri, done, null, null) }
            }
        }
        val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir
        val file = File(dir, name)
        created.add("file" to file)
        return FileOutputStream(file)
    }

    fun names(): List<String> = displayNames.toList()

    fun whereSaved(): String = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) "Downloads/enV" else "the app's Downloads folder"

    /** Removes anything that was started but not finished. */
    fun discard() {
        for ((kind, target) in created) {
            runCatching {
                if (kind == "uri") context.contentResolver.delete(target as android.net.Uri, null, null) else (target as File).delete()
            }
        }
        created.clear(); displayNames.clear()
    }

    private fun mimeFor(ext: String): String = when (ext) {
        "ts" -> "video/mp2t"
        "m4a" -> "audio/mp4"
        "aac" -> "audio/aac"
        else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }
}

internal class ClosingStream(private val delegate: OutputStream, private val onClose: () -> Unit) : OutputStream() {
    override fun write(b: Int) = delegate.write(b)
    override fun write(b: ByteArray, off: Int, len: Int) = delegate.write(b, off, len)
    override fun flush() = delegate.flush()
    override fun close() { try { delegate.close() } finally { onClose() } }
}
