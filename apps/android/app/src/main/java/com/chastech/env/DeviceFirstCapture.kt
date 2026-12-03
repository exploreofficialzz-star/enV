package com.chastech.env

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStream
import java.net.URL
import kotlin.coroutines.coroutineContext

/**
 * enV's native Android route for direct media-file links, attempted before the enV server.
 *
 * Direct media URLs are downloaded with native HTTP networking and saved through MediaStore. Page URLs that need
 * browser execution, session extraction, or stream discovery stay on the server route. This preserves the server's
 * broader page-extraction support without embedding a browser runtime in the Android app. Direct-file failures also
 * fall back to the server.
 *
 * Detection and download logic live in DeviceCaptureCore / DeviceCaptureDownloader (plain JVM, unit-tested).
 * This file is the Android storage and lifecycle glue.
 */
object DeviceFirstCapture {
    sealed class Outcome {
        data class Saved(val names: List<String>, val where: String) : Outcome()
        /** The phone route was not used (the reason is for diagnostics only); the server takes over. */
        data class Skipped(val reason: String) : Outcome()
    }

    /** How long a page may take to show its media. A server download follows, so this stays short. */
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
            val plan = when (want) {
                is DeviceFirstPlan.Want.MediaFile -> planFile(want)
                is DeviceFirstPlan.Want.Video, is DeviceFirstPlan.Want.Audio -> Plan.Skip("needs-server")
            }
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
    private fun planFile(want: DeviceFirstPlan.Want.MediaFile): Plan {
        val candidate = DeviceCaptureCore.classify(want.url, status = null)
        if (candidate == null || candidate.kind != DeviceCaptureCore.Kind.DIRECT) {
            return Plan.Skip("not-capturable")
        }
        // Browser cookies and page execution are deliberately not borrowed. Authenticated or protected URLs fall
        // back to the enV server when native HTTP cannot access them.
        val userAgent = System.getProperty("http.agent")?.takeIf { it.isNotBlank() } ?: "enV-Android"
        val headers = requestHeaders(userAgent, want.url, null)
        val name = runCatching { URL(want.url).path.substringAfterLast('/').substringBeforeLast('.') }.getOrDefault("")
        return Plan.Go(candidate, headers, name)
    }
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
        else -> java.net.URLConnection.guessContentTypeFromName("file.$ext") ?: "application/octet-stream"
    }
}

internal class ClosingStream(private val delegate: OutputStream, private val onClose: () -> Unit) : OutputStream() {
    override fun write(b: Int) = delegate.write(b)
    override fun write(b: ByteArray, off: Int, len: Int) = delegate.write(b, off, len)
    override fun flush() = delegate.flush()
    override fun close() { try { delegate.close() } finally { onClose() } }
}
