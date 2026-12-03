package com.chastech.env

import java.util.Locale

/**
 * Rules for enV's own-device route, which runs automatically before the enV server for link downloads.
 *
 * Some sites judge a request by the address it comes from; enV's server runs in a datacenter, which they often
 * challenge, while the phone's own connection is what they expect. So a download first tries the phone itself and
 * only then the server, with nothing for the person to choose.
 *
 * The phone route is used only when it can deliver exactly what was asked for, exactly as the site publishes it. It
 * cannot convert formats, cap quality, embed cover art or merge separate audio and video, and it cannot tell which of
 * several videos on a page is "the" video. In every such case, and on any failure, the server does the job as before.
 * These are the same rules as the web version (src/lib/media/device-first.ts). Plain JVM code, unit-tested.
 */
object DeviceFirstPlan {
    sealed class Want {
        abstract val url: String

        /** A link to an audio or video file itself, saved exactly as published. */
        data class MediaFile(override val url: String) : Want()
        data class Video(override val url: String, val format: String, val quality: String) : Want()
        data class Audio(override val url: String, val format: String, val embedCover: Boolean) : Want()
    }

    /** One thing the page loaded that the phone could save, with what saving it would produce. */
    data class Observed(
        val candidate: DeviceCaptureCore.Candidate,
        /** The saved file's type ("mp4", "mp3", "ts"…), or null when it could not be read. */
        val output: String?,
        val separateAudio: Boolean,
        /** Set when the item is listed but cannot be saved (live or protected). */
        val disabled: String?,
    )

    sealed class Choice {
        data class Use(val observed: Observed) : Choice()
        data class Skip(val reason: String) : Choice()
    }

    /**
     * Reduces the tool's request (as the server would get it) to what decides this route. [format] and [quality] are
     * the request's own fields; a missing value means the tool's default (MP4 / best for video, MP3 for audio).
     */
    fun wantFor(url: String, audioOnly: Boolean, format: String?, quality: String?, embedCover: Boolean): Want {
        val direct = DeviceCaptureCore.classify(url, status = null)
        if (direct != null && direct.kind == DeviceCaptureCore.Kind.DIRECT) return Want.MediaFile(url)
        return if (audioOnly) Want.Audio(url, (format ?: "mp3").lowercase(Locale.ROOT), embedCover)
        else Want.Video(url, (format ?: "mp4").lowercase(Locale.ROOT), (quality ?: "best").lowercase(Locale.ROOT))
    }

    /** Why this request never uses the phone route (so nothing is opened), or null when it is worth trying. */
    fun skipReason(want: Want): String? {
        // The excluded-site check comes first: isSafeCaptureTarget also refuses those hosts, but for a different reason.
        if (DeviceCaptureCore.isExcludedHost(DeviceCaptureCore.hostOf(want.url))) return "excluded-site"
        if (!DeviceCaptureCore.isSafeCaptureTarget(want.url).ok) return "not-capturable"
        return when (want) {
            is Want.Video -> if (want.quality != "best") "needs-server" else null
            is Want.Audio -> if (want.embedCover) "needs-server" else null
            is Want.MediaFile -> null
        }
    }

    /**
     * Picks the one item that is exactly what was asked for. The page must have shown exactly one item the phone can
     * save; with two or more it cannot know which is the right one (a preview, an ad, a related clip), so the server,
     * which reads the page properly, takes over.
     */
    fun choose(observed: List<Observed>, want: Want): Choice {
        val usable = observed.filter { it.disabled == null && it.candidate.kind != DeviceCaptureCore.Kind.DASH }
        if (usable.isEmpty()) return Choice.Skip("nothing-found")
        if (usable.size > 1) return Choice.Skip("ambiguous")
        val only = usable.first()
        val output = only.output
        if (output == null || only.separateAudio) return Choice.Skip("not-as-asked")
        val matches = when (want) {
            is Want.MediaFile -> true
            is Want.Video -> only.candidate.mediaType != "audio" && want.quality == "best" && output.equals(want.format, ignoreCase = true)
            is Want.Audio -> only.candidate.mediaType == "audio" && only.candidate.kind == DeviceCaptureCore.Kind.DIRECT &&
                !want.embedCover && output.equals(want.format, ignoreCase = true)
        }
        return if (matches) Choice.Use(only) else Choice.Skip("not-as-asked")
    }
}
