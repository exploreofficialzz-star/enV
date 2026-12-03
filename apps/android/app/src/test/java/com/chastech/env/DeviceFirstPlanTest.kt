package com.chastech.env

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The rules for when the phone's own connection is used before enV's server. Plain JVM, no device needed. */
class DeviceFirstPlanTest {
    private val page = "https://www.tiktok.com/@a/video/1"
    private val video = DeviceFirstPlan.Want.Video(page, "mp4", "best")
    private val audio = DeviceFirstPlan.Want.Audio("https://audiomack.com/a/song", "mp3", false)

    private fun candidate(kind: DeviceCaptureCore.Kind = DeviceCaptureCore.Kind.DIRECT, mediaType: String = "video", ext: String = "mp4") =
        DeviceCaptureCore.Candidate("https://cdn.example/${ext}file.$ext", kind, mediaType, "", ext)

    private fun observed(
        c: DeviceCaptureCore.Candidate = candidate(),
        output: String? = c.ext,
        separateAudio: Boolean = false,
        disabled: String? = null,
    ) = DeviceFirstPlan.Observed(c, output, separateAudio, disabled)

    private fun skipped(choice: DeviceFirstPlan.Choice) = (choice as DeviceFirstPlan.Choice.Skip).reason

    @Test
    fun theRequestIsReducedToWhatDecidesTheRoute() {
        assertEquals(DeviceFirstPlan.Want.MediaFile("https://cdn.example/clip.mp4"), DeviceFirstPlan.wantFor("https://cdn.example/clip.mp4", false, null, null, false))
        assertEquals(video, DeviceFirstPlan.wantFor(page, false, null, null, false))
        assertEquals(DeviceFirstPlan.Want.Video(page, "webm", "720"), DeviceFirstPlan.wantFor(page, false, "WEBM", "720", false))
        assertEquals(audio, DeviceFirstPlan.wantFor("https://audiomack.com/a/song", true, null, null, false))
        assertEquals(DeviceFirstPlan.Want.Audio("https://audiomack.com/a/song", "m4a", true), DeviceFirstPlan.wantFor("https://audiomack.com/a/song", true, "m4a", null, true))
    }

    @Test
    fun requestsThePhoneCannotDeliverExactlyNeverOpenAnything() {
        assertEquals("needs-server", DeviceFirstPlan.skipReason(video))
        assertEquals("needs-server", DeviceFirstPlan.skipReason(audio))
        assertNull(DeviceFirstPlan.skipReason(DeviceFirstPlan.Want.MediaFile("https://cdn.example/clip.mp4")))
        assertEquals("needs-server", DeviceFirstPlan.skipReason(DeviceFirstPlan.Want.Video(page, "mp4", "720")))
        assertEquals("needs-server", DeviceFirstPlan.skipReason(DeviceFirstPlan.Want.Audio(audio.url, "mp3", true)))
        assertEquals("not-capturable", DeviceFirstPlan.skipReason(DeviceFirstPlan.Want.Video("ftp://x/y", "mp4", "best")))
        assertEquals("not-capturable", DeviceFirstPlan.skipReason(DeviceFirstPlan.Want.Video("http://192.168.1.5/v", "mp4", "best")))
    }

    @Test
    fun youtubeIsNeverTriedOnThePhone() {
        for (url in listOf("https://www.youtube.com/watch?v=x", "https://youtu.be/x", "https://music.youtube.com/watch?v=x", "https://m.youtube.com/watch?v=x")) {
            assertEquals(url, "excluded-site", DeviceFirstPlan.skipReason(DeviceFirstPlan.Want.Video(url, "mp4", "best")))
        }
    }

    @Test
    fun exactlyOneSaveableItemThatIsTheFileAskedForIsUsed() {
        val only = observed()
        assertEquals(DeviceFirstPlan.Choice.Use(only), DeviceFirstPlan.choose(listOf(only), video))
        val song = observed(candidate(mediaType = "audio", ext = "mp3"))
        assertEquals(DeviceFirstPlan.Choice.Use(song), DeviceFirstPlan.choose(listOf(song), audio))
        val stream = observed(candidate(DeviceCaptureCore.Kind.HLS, "unknown", "m3u8"), output = "mp4")
        assertEquals(DeviceFirstPlan.Choice.Use(stream), DeviceFirstPlan.choose(listOf(stream), video))
        assertEquals(DeviceFirstPlan.Choice.Use(only), DeviceFirstPlan.choose(listOf(only), DeviceFirstPlan.Want.MediaFile("https://cdn.example/clip.mp4")))
    }

    @Test
    fun nothingSeveralOrTheWrongThingGoesToTheServer() {
        assertEquals("nothing-found", skipped(DeviceFirstPlan.choose(emptyList(), video)))
        assertEquals("nothing-found", skipped(DeviceFirstPlan.choose(listOf(observed(disabled = "This is a live stream.")), video)))
        assertEquals("nothing-found", skipped(DeviceFirstPlan.choose(listOf(observed(candidate(DeviceCaptureCore.Kind.DASH, "unknown", "mpd"))), video)))
        // Two videos, or a video and an unrelated audio file: which one is "the" video is unknown.
        assertEquals("ambiguous", skipped(DeviceFirstPlan.choose(listOf(observed(), observed(candidate(ext = "mp4").copy(url = "https://cdn.example/other.mp4"))), video)))
        assertEquals("ambiguous", skipped(DeviceFirstPlan.choose(listOf(observed(), observed(candidate(mediaType = "audio", ext = "mp3"))), video)))
        // A disabled extra item does not make it ambiguous.
        assertTrue(DeviceFirstPlan.choose(listOf(observed(), observed(candidate(ext = "mp4").copy(url = "https://cdn.example/p.mp4"), disabled = "protected")), video) is DeviceFirstPlan.Choice.Use)
    }

    @Test
    fun theFileMustBeWhatWasRequestedNotMerelyAVideo() {
        assertEquals("not-as-asked", skipped(DeviceFirstPlan.choose(listOf(observed(candidate(ext = "webm"))), video)))
        assertEquals("not-as-asked", skipped(DeviceFirstPlan.choose(listOf(observed(candidate(DeviceCaptureCore.Kind.HLS, "unknown", "m3u8"), output = "ts")), video)))
        assertEquals("not-as-asked", skipped(DeviceFirstPlan.choose(listOf(observed(candidate(DeviceCaptureCore.Kind.HLS, "unknown", "m3u8"), output = "mp4", separateAudio = true)), video)))
        assertEquals("not-as-asked", skipped(DeviceFirstPlan.choose(listOf(observed(output = null)), video)))
        assertEquals("not-as-asked", skipped(DeviceFirstPlan.choose(listOf(observed(candidate(mediaType = "audio", ext = "mp3"))), video)))
        assertEquals("not-as-asked", skipped(DeviceFirstPlan.choose(listOf(observed()), audio)))
        assertEquals("not-as-asked", skipped(DeviceFirstPlan.choose(listOf(observed(candidate(mediaType = "audio", ext = "m4a"))), audio)))
    }
}
