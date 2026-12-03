package com.chastech.env

import java.net.URL
import java.util.Locale

/**
 * Detection and playlist logic for saving media with the phone's own connection ("device capture").
 * Pure Kotlin with no Android imports, so it runs in plain JVM unit tests. It mirrors
 * apps/browser-extension/src/capture-core.js and hls.js, which are tested in a real browser; keep them in step.
 */
object DeviceCaptureCore {
    const val MIN_DIRECT_BYTES = 60_000L

    private val VIDEO_EXT = setOf("mp4", "m4v", "mov", "webm", "mkv", "ogv", "3gp", "mpg", "mpeg", "avi", "flv")
    private val AUDIO_EXT = setOf("mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "weba", "wma", "aif", "aiff")
    /** Pieces of a stream, not a file a person wants. They are fetched through their playlist instead. */
    private val SEGMENT_EXT = setOf("ts", "m4s", "cmfv", "cmfa", "cmft", "vtt", "webvtt", "srt", "key", "m4f")
    private val SEGMENT_MIME = setOf("video/mp2t", "audio/mp2t", "video/iso.segment", "audio/iso.segment", "text/vtt")
    private val HLS_MIME = setOf("application/vnd.apple.mpegurl", "application/x-mpegurl")
    private val GENERIC_BINARY_MIME = setOf("application/octet-stream", "binary/octet-stream", "application/force-download", "")

    /** Sites device capture stays out of (their terms and store policies). */
    private val EXCLUDED_HOSTS = listOf("youtube.com", "youtu.be", "youtube-nocookie.com", "googlevideo.com", "ytimg.com", "music.youtube.com")
    private val AD_HOSTS = listOf(
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com", "imasdk.googleapis.com",
        "adsystem.com", "adnxs.com", "moatads.com", "scorecardresearch.com", "taboola.com", "outbrain.com", "adform.net", "criteo.com",
    )

    enum class Kind { DIRECT, HLS, DASH }

    data class Candidate(
        val url: String,
        val kind: Kind,
        /** "video", "audio" or "unknown". */
        val mediaType: String,
        val mime: String,
        val ext: String,
        val size: Long? = null,
    ) {
        /** The same file served with a rotating signature in the query string is one item. */
        val key: String get() = "$kind|${DeviceCaptureCore.originAndPath(url)}"
        val label: String
            get() = when (kind) {
                Kind.HLS -> "Stream (HLS)"
                Kind.DASH -> "Stream (DASH, not supported yet)"
                Kind.DIRECT -> (when (mediaType) { "audio" -> "Audio"; "video" -> "Video"; else -> "Media" } + " " + ext.uppercase(Locale.ROOT)).trim()
            }
    }

    internal fun originAndPath(url: String): String = try {
        val u = URL(url)
        "${u.protocol}://${u.host}${if (u.port > 0) ":${u.port}" else ""}${u.path}"
    } catch (ignored: Exception) { url }

    fun hostOf(url: String): String = try { URL(url).host.lowercase(Locale.ROOT).trim('[', ']') } catch (ignored: Exception) { "" }

    private fun hostMatches(host: String, names: List<String>) = names.any { host == it || host.endsWith(".$it") }

    fun isExcludedHost(host: String): Boolean = hostMatches(host.lowercase(Locale.ROOT), EXCLUDED_HOSTS)

    fun extensionOf(url: String): String = try {
        val name = URL(url).path.substringAfterLast('/')
        val dot = name.lastIndexOf('.')
        if (dot > 0) name.substring(dot + 1).lowercase(Locale.ROOT) else ""
    } catch (ignored: Exception) { "" }

    private fun parseSize(status: Int?, contentLength: String?, contentRange: String?): Long? {
        if (status == 206 && !contentRange.isNullOrBlank()) {
            return Regex("/(\\d+)\\s*$").find(contentRange)?.groupValues?.get(1)?.toLongOrNull()
        }
        return contentLength?.trim()?.toLongOrNull()?.takeIf { it > 0 }
    }

    /**
     * Decides whether one response (or, when only the link is known, the link by itself) is something a person could save.
     * [status] and the header values may be null when they are not known yet; the link's extension then decides.
     */
    fun classify(url: String, status: Int? = 200, contentType: String? = "", contentLength: String? = null, contentRange: String? = null): Candidate? {
        if (status != null && status != 200 && status != 206) return null
        val host = hostOf(url)
        if (host.isEmpty() || hostMatches(host, AD_HOSTS) || isExcludedHost(host)) return null
        val mime = (contentType ?: "").substringBefore(';').trim().lowercase(Locale.ROOT)
        val ext = extensionOf(url)
        val size = parseSize(status, contentLength, contentRange)

        if (ext == "m3u8" || mime in HLS_MIME) return Candidate(url, Kind.HLS, "unknown", mime, "m3u8")
        if (ext == "mpd" || mime == "application/dash+xml") return Candidate(url, Kind.DASH, "unknown", mime, "mpd")
        if (ext in SEGMENT_EXT || mime in SEGMENT_MIME) return null
        val query = try { URL(url).query ?: "" } catch (ignored: Exception) { return null }
        if (Regex("(^|&)(bytestart|byteend|sq)=").containsMatchIn(query)) return null

        val isMediaMime = mime.startsWith("video/") || mime.startsWith("audio/") || mime == "application/ogg"
        val isMediaExt = ext in VIDEO_EXT || ext in AUDIO_EXT
        if (!(isMediaMime || (mime in GENERIC_BINARY_MIME && isMediaExt))) return null
        if (size != null && size < MIN_DIRECT_BYTES) return null
        val mediaType = when {
            mime.startsWith("video/") -> "video"
            mime.startsWith("audio/") -> "audio"
            ext in VIDEO_EXT -> "video"
            ext in AUDIO_EXT -> "audio"
            else -> "unknown"
        }
        val outExt = ext.ifEmpty { mime.substringAfter('/', "bin").replace(Regex("[^a-z0-9]"), "") }
        return Candidate(url, Kind.DIRECT, mediaType, mime, outExt, size)
    }

    /** A file name that is safe on every platform and never reveals more than the page title. */
    fun suggestFilename(title: String?, ext: String?, fallback: String = "enV-media"): String {
        val clean = (title ?: "")
            .replace(Regex("[\\u0000-\\u001f\\u007f\\\\/:*?\"<>|]+"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
            .trim('.', ' ')
            .take(110)
            .trim()
        val safeExt = (ext ?: "").lowercase(Locale.ROOT).replace(Regex("[^a-z0-9]"), "").take(5)
        return (clean.ifEmpty { fallback }) + if (safeExt.isNotEmpty()) ".$safeExt" else ""
    }

    private fun isPrivateIPv4(a: Int, b: Int): Boolean =
        a == 0 || a == 10 || a == 127 || (a == 169 && b == 254) || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 100 && b in 64..127) || a >= 224

    data class Safety(val ok: Boolean, val reason: String? = null)

    /** Pages the app opens for capture must be public web pages; never the phone's own network. */
    fun isSafeCaptureTarget(raw: String): Safety {
        val u = try { URL(raw) } catch (ignored: Exception) { return Safety(false, "That is not a valid link.") }
        if (u.protocol != "http" && u.protocol != "https") return Safety(false, "Only http and https links can be captured.")
        if (!u.userInfo.isNullOrEmpty()) return Safety(false, "Links with a username or password are not supported.")
        val host = u.host.lowercase(Locale.ROOT).trim('[', ']')
        if (isExcludedHost(host)) return Safety(false, "Device capture does not work with this site.")
        val local = Safety(false, "Local addresses cannot be captured.")
        if (host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home.arpa")) return local
        val v4 = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$").find(host)
        if (v4 != null) {
            val parts = v4.groupValues.drop(1).map { it.toInt() }
            return if (isPrivateIPv4(parts[0], parts[1])) local else Safety(true)
        }
        if (host.contains(':')) {
            val mapped = Regex("^::ffff:(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)$").find(host)
            if (mapped != null) {
                val parts = mapped.groupValues.drop(1).map { it.toInt() }
                return if (isPrivateIPv4(parts[0], parts[1])) local else Safety(true)
            }
            return if (Regex("^(::1?|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)", RegexOption.IGNORE_CASE).containsMatchIn(host)) local else Safety(true)
        }
        if (Regex("^\\d+$").matches(host) || Regex("^0x[0-9a-f]+$", RegexOption.IGNORE_CASE).matches(host)) return local
        if (!host.contains('.')) return local
        return Safety(true)
    }

    // ----- HLS -----------------------------------------------------------------------------------------------

    data class ByteRange(val start: Long, val length: Long)
    data class HlsVariant(val url: String, val bandwidth: Long, val codecs: String, val audioGroup: String, val width: Int?, val height: Int?)
    data class HlsAudio(val groupId: String, val name: String, val isDefault: Boolean, val url: String)
    data class HlsKey(val url: String, val iv: String)
    data class HlsMap(val url: String, val range: ByteRange?)
    data class HlsSegment(val url: String, val seq: Long, val duration: Double, val key: HlsKey?, val map: HlsMap?, val range: ByteRange?)

    sealed class HlsPlaylist {
        data class Master(val variants: List<HlsVariant>, val audio: List<HlsAudio>) : HlsPlaylist()
        /** [drm] is empty unless the stream is protected in a way this code does not support (never silently skipped). */
        data class Media(val segments: List<HlsSegment>, val endList: Boolean, val live: Boolean, val drm: String, val duration: Double) : HlsPlaylist()
    }

    fun parseAttributes(line: String): Map<String, String> {
        val out = HashMap<String, String>()
        val re = Regex("([A-Z0-9-]+)=(\"([^\"]*)\"|[^,]*)")
        for (m in re.findAll(line)) {
            val quoted = m.groups[3]?.value
            out[m.groupValues[1]] = quoted ?: m.groupValues[2]
        }
        return out
    }

    private fun resolve(ref: String, base: String): String = try { URL(URL(base), ref).toString() } catch (ignored: Exception) { "" }

    private fun parseRange(value: String?, previousEnd: Long?): ByteRange? {
        if (value.isNullOrBlank()) return null
        val m = Regex("^(\\d+)(?:@(\\d+))?$").find(value.trim()) ?: return null
        val length = m.groupValues[1].toLong()
        val start = m.groupValues[2].takeIf { it.isNotEmpty() }?.toLong() ?: previousEnd ?: 0L
        return ByteRange(start, length)
    }

    fun parseHls(text: String, baseUrl: String): HlsPlaylist {
        val lines = text.removePrefix("\uFEFF").split(Regex("\r?\n")).map { it.trim() }
        if (lines.firstOrNull() != "#EXTM3U") throw IllegalArgumentException("This is not an HLS playlist.")

        if (lines.any { it.startsWith("#EXT-X-STREAM-INF") }) {
            val variants = ArrayList<HlsVariant>()
            val audio = ArrayList<HlsAudio>()
            var i = 0
            while (i < lines.size) {
                val line = lines[i]
                if (line.startsWith("#EXT-X-STREAM-INF:")) {
                    val a = parseAttributes(line.substring(18))
                    var j = i + 1
                    while (j < lines.size && (lines[j].isEmpty() || lines[j].startsWith("#"))) j += 1
                    val url = resolve(lines.getOrElse(j) { "" }, baseUrl)
                    if (url.isNotEmpty()) {
                        val res = Regex("^(\\d+)x(\\d+)$").find(a["RESOLUTION"] ?: "")
                        variants.add(HlsVariant(url, a["BANDWIDTH"]?.toLongOrNull() ?: 0L, a["CODECS"] ?: "", a["AUDIO"] ?: "", res?.groupValues?.get(1)?.toInt(), res?.groupValues?.get(2)?.toInt()))
                    }
                    i = j
                } else if (line.startsWith("#EXT-X-MEDIA:")) {
                    val a = parseAttributes(line.substring(13))
                    val uri = a["URI"]
                    if (a["TYPE"] == "AUDIO" && !uri.isNullOrEmpty()) audio.add(HlsAudio(a["GROUP-ID"] ?: "", a["NAME"] ?: "", a["DEFAULT"] == "YES", resolve(uri, baseUrl)))
                }
                i += 1
            }
            return HlsPlaylist.Master(variants, audio)
        }

        val segments = ArrayList<HlsSegment>()
        var seq = 0L
        var key: HlsKey? = null
        var map: HlsMap? = null
        var endList = false
        var playlistType = ""
        var pendingRange: String? = null
        var drm = ""
        val lastRangeEnd = HashMap<String, Long>()
        var duration = 0.0
        var nextDuration = 0.0
        for (i in 1 until lines.size) {
            val line = lines[i]
            if (line.isEmpty()) continue
            when {
                line.startsWith("#EXT-X-MEDIA-SEQUENCE:") -> seq = line.substring(22).trim().toLongOrNull() ?: 0L
                line.startsWith("#EXT-X-PLAYLIST-TYPE:") -> playlistType = line.substring(21).trim()
                line == "#EXT-X-ENDLIST" -> endList = true
                line.startsWith("#EXT-X-KEY:") -> {
                    val a = parseAttributes(line.substring(11))
                    val method = (a["METHOD"] ?: "NONE").uppercase(Locale.ROOT)
                    val format = (a["KEYFORMAT"] ?: "identity").lowercase(Locale.ROOT)
                    key = when {
                        method == "NONE" -> null
                        method == "AES-128" && format == "identity" -> HlsKey(resolve(a["URI"] ?: "", baseUrl), a["IV"] ?: "")
                        else -> { drm = if (method == "AES-128") "key format $format" else method; null }
                    }
                }
                line.startsWith("#EXT-X-MAP:") -> {
                    val a = parseAttributes(line.substring(11))
                    map = HlsMap(resolve(a["URI"] ?: "", baseUrl), parseRange(a["BYTERANGE"], null))
                }
                line.startsWith("#EXT-X-BYTERANGE:") -> pendingRange = line.substring(17).trim()
                line.startsWith("#EXTINF:") -> nextDuration = line.substring(8).substringBefore(',').trim().toDoubleOrNull() ?: 0.0
                !line.startsWith("#") -> {
                    val url = resolve(line, baseUrl)
                    if (url.isNotEmpty()) {
                        val range = parseRange(pendingRange, lastRangeEnd[url])
                        if (range != null) lastRangeEnd[url] = range.start + range.length
                        pendingRange = null
                        segments.add(HlsSegment(url, seq, nextDuration, key, map, range))
                        duration += nextDuration
                        nextDuration = 0.0
                        seq += 1
                    }
                }
            }
        }
        val live = !endList && playlistType != "VOD"
        return HlsPlaylist.Media(segments, endList, live, drm, duration)
    }

    /** The best-bandwidth stream, or the best one not above [maxHeight]; when nothing fits the cap, the smallest one. */
    fun chooseVariant(variants: List<HlsVariant>, maxHeight: Int? = null): HlsVariant? {
        if (variants.isEmpty()) return null
        val within = if (maxHeight != null) variants.filter { it.height == null || it.height <= maxHeight } else variants
        if (within.isEmpty()) return variants.minByOrNull { it.bandwidth }
        return within.maxByOrNull { it.bandwidth }
    }

    /** True when the variant's sound lives in a separate rendition that must be fetched too. */
    fun variantNeedsSeparateAudio(variant: HlsVariant, audio: List<HlsAudio>): Boolean {
        if (variant.audioGroup.isEmpty()) return false
        return audio.any { it.groupId == variant.audioGroup && it.url.isNotEmpty() && it.url != variant.url }
    }

    /** AES-128 IV: the playlist's value (hex), or the segment's sequence number as a 16-byte big-endian value. */
    fun ivFor(segment: HlsSegment): ByteArray {
        val out = ByteArray(16)
        val hex = segment.key?.iv.orEmpty()
        if (hex.isNotEmpty()) {
            val clean = hex.removePrefix("0x").removePrefix("0X").padStart(32, '0').takeLast(32)
            for (i in 0 until 16) out[i] = clean.substring(i * 2, i * 2 + 2).toInt(16).toByte()
            return out
        }
        var n = segment.seq
        for (i in 15 downTo 8) { out[i] = (n and 0xff).toByte(); n = n shr 8 }
        return out
    }

    /** File extension for the assembled stream, by what the segments are. */
    fun containerFor(media: HlsPlaylist.Media, audioOnly: Boolean = false): String {
        val first = media.segments.firstOrNull()
        val ext = first?.let { extensionOf(it.url) }.orEmpty()
        if (first?.map != null || ext in setOf("m4s", "mp4", "cmfv", "cmfa", "m4a", "m4v")) return if (audioOnly) "m4a" else "mp4"
        if (ext == "aac") return "aac"
        if (ext == "mp3") return "mp3"
        return "ts"
    }
}
