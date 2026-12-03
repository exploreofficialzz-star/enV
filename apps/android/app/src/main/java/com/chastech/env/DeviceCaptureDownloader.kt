package com.chastech.env

import java.io.Closeable
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Fetches media with the phone's own connection and the sign-in the in-app browser holds (cookies, user agent,
 * the page's Referer). Plain JVM code with no Android imports so it is unit-tested without a device. Call it from a
 * background thread: every method blocks.
 */
class DeviceCaptureDownloader(
    private val headers: Map<String, String>,
    private val fetcher: Fetcher = HttpFetcher(),
) {
    class Response(val status: Int, val contentType: String, val contentLength: Long, val body: InputStream) : Closeable {
        override fun close() { runCatching { body.close() } }
    }

    fun interface Fetcher {
        fun get(url: String, headers: Map<String, String>): Response
    }

    /** Where assembled files go; the Android layer creates the file (MediaStore) when the extension is known. */
    fun interface Sink {
        fun open(role: String, ext: String): OutputStream
    }

    class CaptureException(message: String) : Exception(message)
    class CaptureCancelled : RuntimeException("Cancelled.")

    data class Result(val files: List<SavedPart>, val note: String?)
    data class SavedPart(val role: String, val ext: String, val bytes: Long)

    /** Progress is reported as done/total units plus bytes written so far; total is 0 when unknown. */
    fun interface Progress {
        fun report(done: Long, total: Long, bytes: Long)
    }

    private fun get(url: String, extra: Map<String, String> = emptyMap()): Response = fetcher.get(url, headers + extra)

    private fun getWithRetry(url: String, range: DeviceCaptureCore.ByteRange? = null, isCancelled: () -> Boolean): ByteArray {
        var last: Exception? = null
        for (attempt in 0..3) {
            if (isCancelled()) throw CaptureCancelled()
            try {
                val extra = if (range != null) mapOf("Range" to "bytes=${range.start}-${range.start + range.length - 1}") else emptyMap()
                val bytes: ByteArray = get(url, extra).use { response ->
                    if (response.status != 200 && response.status != 206) throw CaptureException("HTTP ${response.status}")
                    var body = response.body.readBytes()
                    // A server that ignores Range returns the whole file; cut the wanted slice out of it.
                    if (range != null && response.status == 200) {
                        val from = range.start.toInt().coerceAtMost(body.size)
                        body = body.copyOfRange(from, (from + range.length.toInt()).coerceAtMost(body.size))
                    }
                    body
                }
                return bytes
            } catch (cancelled: CaptureCancelled) {
                throw cancelled
            } catch (error: Exception) {
                last = error
                if (attempt < 3) Thread.sleep(300L shl attempt)
            }
        }
        throw CaptureException("A part of the stream could not be fetched (${last?.message ?: "network error"}).")
    }

    /** A plain media file, streamed to [out]. */
    fun downloadDirect(url: String, out: OutputStream, progress: Progress, isCancelled: () -> Boolean): Long {
        return get(url).use { response ->
            if (response.status != 200 && response.status != 206) {
                throw CaptureException(if (response.status == 401 || response.status == 403) "The site refused the download. The link may have expired or may need you to be signed in. Open the video, press play, and try again." else "The site returned HTTP ${response.status}.")
            }
            if (response.contentType.lowercase().startsWith("text/html")) throw CaptureException("The site returned a web page instead of the file.")
            val buffer = ByteArray(64 * 1024)
            var written = 0L
            while (true) {
                if (isCancelled()) throw CaptureCancelled()
                val read = response.body.read(buffer)
                if (read < 0) break
                out.write(buffer, 0, read)
                written += read
                progress.report(written, response.contentLength.coerceAtLeast(0), written)
            }
            out.flush()
            written
        }
    }

    /** An HLS stream: picks the quality, decrypts AES-128, and writes the pieces in order. */
    fun downloadHls(playlistUrl: String, audioOnly: Boolean, maxHeight: Int?, sink: Sink, progress: Progress, isCancelled: () -> Boolean): Result {
        val first = loadPlaylist(playlistUrl, isCancelled)
        val targets = ArrayList<Pair<String, DeviceCaptureCore.HlsPlaylist.Media>>()
        var note: String? = null
        when (first) {
            is DeviceCaptureCore.HlsPlaylist.Media -> targets.add((if (audioOnly) "audio" else "video") to first)
            is DeviceCaptureCore.HlsPlaylist.Master -> {
                if (first.variants.isEmpty()) throw CaptureException("The playlist lists no streams.")
                val defaultAudio = first.audio.firstOrNull { it.isDefault } ?: first.audio.firstOrNull()
                if (audioOnly && defaultAudio != null) {
                    targets.add("audio" to loadMedia(defaultAudio.url, isCancelled))
                } else {
                    val variant = DeviceCaptureCore.chooseVariant(first.variants, maxHeight) ?: throw CaptureException("The playlist lists no streams.")
                    targets.add("video" to loadMedia(variant.url, isCancelled))
                    if (DeviceCaptureCore.variantNeedsSeparateAudio(variant, first.audio)) {
                        val rendition = first.audio.firstOrNull { it.groupId == variant.audioGroup && it.isDefault && it.url.isNotEmpty() }
                            ?: first.audio.firstOrNull { it.groupId == variant.audioGroup && it.url.isNotEmpty() }
                        if (rendition != null) {
                            targets.add("audio" to loadMedia(rendition.url, isCancelled))
                            note = "This stream keeps its sound in a separate file, so the video and the audio were saved as two files."
                        }
                    }
                }
            }
        }

        val parts = ArrayList<SavedPart>()
        var finished = 0L
        for ((role, media) in targets) {
            if (media.live) throw CaptureException("This is a live stream. Live streams can only be saved after they end.")
            if (media.drm.isNotEmpty()) throw CaptureException("This stream is protected (${media.drm}), so it cannot be saved.")
            if (media.segments.isEmpty()) throw CaptureException("The stream has no segments to download.")
            val ext = DeviceCaptureCore.containerFor(media, audioOnly = role == "audio")
            var bytes = 0L
            sink.open(role, ext).use { out ->
                val keys = HashMap<String, ByteArray>()
                val initSeen = HashSet<String>()
                media.segments.forEachIndexed { index, segment ->
                    if (isCancelled()) throw CaptureCancelled()
                    val map = segment.map
                    if (map != null && initSeen.add(map.url + map.range.toString())) {
                        val init = getWithRetry(map.url, map.range, isCancelled)
                        out.write(init); bytes += init.size
                    }
                    var data = getWithRetry(segment.url, segment.range, isCancelled)
                    val key = segment.key
                    if (key != null) {
                        val keyBytes = keys.getOrPut(key.url) { getWithRetry(key.url, null, isCancelled) }
                        val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
                        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), IvParameterSpec(DeviceCaptureCore.ivFor(segment)))
                        data = cipher.doFinal(data)
                    }
                    out.write(data); bytes += data.size
                    progress.report(finished * 1000 + (index + 1) * 1000L / media.segments.size, targets.size * 1000L, bytes)
                }
                out.flush()
            }
            finished += 1
            parts.add(SavedPart(role, ext, bytes))
        }
        return Result(parts, note)
    }

    /**
     * What a caller needs to know about a playlist: whether it only lists other playlists, whether it can be saved, and
     * what saving it would produce ([output] is the assembled file's type, null when it could not be read;
     * [separateAudio] is true when the best quality keeps its sound in a separate file, which would be saved as two).
     */
    data class HlsInfo(
        val isMaster: Boolean,
        val childKeys: List<String>,
        val maxHeight: Int?,
        val durationSeconds: Long,
        val disabled: String?,
        val output: String? = null,
        val separateAudio: Boolean = false,
    )

    private fun disabledReason(media: DeviceCaptureCore.HlsPlaylist.Media): String? = when {
        media.live -> "This is a live stream. Live streams can only be saved after they end."
        media.drm.isNotEmpty() -> "This stream is protected, so it cannot be saved."
        else -> null
    }

    /** Reads a playlist once, so the list can fold per-quality playlists into their master and flag live or protected streams. */
    fun describeHls(url: String): HlsInfo? = try {
        when (val playlist = loadPlaylist(url) { false }) {
            is DeviceCaptureCore.HlsPlaylist.Master -> {
                // Read the best quality too: it decides the file type and whether the sound is separate.
                val best = DeviceCaptureCore.chooseVariant(playlist.variants)
                val media = if (best != null) {
                    try { loadPlaylist(best.url) { false } as? DeviceCaptureCore.HlsPlaylist.Media } catch (ignored: Exception) { null }
                } else null
                HlsInfo(
                    true,
                    (playlist.variants.map { it.url } + playlist.audio.map { it.url }).filter { it.isNotEmpty() }
                        .map { DeviceCaptureCore.Candidate(it, DeviceCaptureCore.Kind.HLS, "unknown", "", "m3u8").key },
                    playlist.variants.mapNotNull { it.height }.maxOrNull(), 0L,
                    media?.let { disabledReason(it) },
                    media?.let { DeviceCaptureCore.containerFor(it) },
                    best != null && DeviceCaptureCore.variantNeedsSeparateAudio(best, playlist.audio),
                )
            }
            is DeviceCaptureCore.HlsPlaylist.Media -> HlsInfo(
                false, emptyList(), null, playlist.duration.toLong(), disabledReason(playlist), DeviceCaptureCore.containerFor(playlist), false,
            )
        }
    } catch (ignored: Exception) { null }

    private fun loadPlaylist(url: String, isCancelled: () -> Boolean): DeviceCaptureCore.HlsPlaylist {
        if (isCancelled()) throw CaptureCancelled()
        val text = get(url).use { response ->
            if (response.status != 200) throw CaptureException("The playlist could not be loaded (HTTP ${response.status}).")
            response.body.readBytes().toString(Charsets.UTF_8)
        }
        return try { DeviceCaptureCore.parseHls(text, url) } catch (error: IllegalArgumentException) { throw CaptureException(error.message ?: "This is not an HLS playlist.") }
    }

    private fun loadMedia(url: String, isCancelled: () -> Boolean): DeviceCaptureCore.HlsPlaylist.Media =
        loadPlaylist(url, isCancelled) as? DeviceCaptureCore.HlsPlaylist.Media ?: throw CaptureException("The stream playlist is nested more deeply than expected.")
}

/** The real network: HttpURLConnection over the phone's own connection, following redirects (including http to https). */
class HttpFetcher : DeviceCaptureDownloader.Fetcher {
    override fun get(url: String, headers: Map<String, String>): DeviceCaptureDownloader.Response {
        var target = url
        for (hop in 0..5) {
            val connection = URL(target).openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            for ((name, value) in headers) connection.setRequestProperty(name, value)
            val status = connection.responseCode
            if (status in 300..399) {
                val location = connection.getHeaderField("Location")
                connection.disconnect()
                if (location.isNullOrBlank()) throw DeviceCaptureDownloader.CaptureException("The site redirected without a destination.")
                target = URL(URL(target), location).toString()
                continue
            }
            val stream = if (status >= 400) (connection.errorStream ?: java.io.ByteArrayInputStream(ByteArray(0))) else connection.inputStream
            return DeviceCaptureDownloader.Response(status, connection.contentType ?: "", connection.contentLengthLong, stream)
        }
        throw DeviceCaptureDownloader.CaptureException("The site redirected too many times.")
    }
}
