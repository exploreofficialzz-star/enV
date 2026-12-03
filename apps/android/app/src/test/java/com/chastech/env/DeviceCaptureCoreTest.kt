package com.chastech.env

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.OutputStream
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.random.Random

class DeviceCaptureCoreTest {
    @Test
    fun plainMediaFilesAreCandidatesAndSmallOrSegmentFilesAreNot() {
        val video = DeviceCaptureCore.classify("https://cdn.example/v/clip.mp4?sig=abc", 200, "video/mp4", "5000000")
        assertNotNull(video)
        assertEquals(DeviceCaptureCore.Kind.DIRECT, video!!.kind)
        assertEquals("video", video.mediaType)
        assertEquals("Video MP4", video.label)
        assertNull(DeviceCaptureCore.classify("https://cdn.example/tiny.mp4", 200, "video/mp4", "900"))
        assertNull(DeviceCaptureCore.classify("https://cdn.example/seg-1.ts", 200, "video/mp2t", "900000"))
        assertNull(DeviceCaptureCore.classify("https://cdn.example/a.mp4", 404, "video/mp4", "900000"))
        assertNull(DeviceCaptureCore.classify("https://cdn.example/page.html", 200, "text/html", "900000"))
    }

    @Test
    fun theSameFileWithAnotherSignatureIsOneItem() {
        val a = DeviceCaptureCore.classify("https://cdn.example/v/clip.mp4?sig=1", 200, "video/mp4", "5000000")!!
        val b = DeviceCaptureCore.classify("https://cdn.example/v/clip.mp4?sig=2", 200, "video/mp4", "5000000")!!
        assertEquals(a.key, b.key)
    }

    @Test
    fun playlistsAreRecognizedByAddressOrType() {
        assertEquals(DeviceCaptureCore.Kind.HLS, DeviceCaptureCore.classify("https://x.example/live/master.m3u8", null)!!.kind)
        assertEquals(DeviceCaptureCore.Kind.HLS, DeviceCaptureCore.classify("https://x.example/play", 200, "application/vnd.apple.mpegurl")!!.kind)
        assertEquals(DeviceCaptureCore.Kind.DASH, DeviceCaptureCore.classify("https://x.example/stream.mpd", null)!!.kind)
    }

    @Test
    fun youtubeAndAdHostsAreNeverCandidates() {
        assertNull(DeviceCaptureCore.classify("https://rr1.googlevideo.com/videoplayback?x=1", 200, "video/mp4", "9000000"))
        assertNull(DeviceCaptureCore.classify("https://www.youtube.com/clip.mp4", 200, "video/mp4", "9000000"))
        assertNull(DeviceCaptureCore.classify("https://ad.doubleclick.net/x.mp4", 200, "video/mp4", "9000000"))
    }

    @Test
    fun captureTargetsMustBePublicWebPages() {
        assertTrue(DeviceCaptureCore.isSafeCaptureTarget("https://www.tiktok.com/@a/video/1").ok)
        for (bad in listOf(
            "ftp://x.example/a", "file:///etc/passwd", "http://localhost/a", "http://127.0.0.1/a", "http://10.0.0.5/a", "http://192.168.1.1/a",
            "http://169.254.169.254/latest", "http://[::1]/a", "http://printer.local/a", "http://intranet/a", "https://user:pw@example.com/a",
            "https://www.youtube.com/watch?v=1", "https://youtu.be/abc",
        )) assertFalse(bad, DeviceCaptureCore.isSafeCaptureTarget(bad).ok)
    }

    @Test
    fun filenamesAreSafe() {
        assertEquals("My clip.mp4", DeviceCaptureCore.suggestFilename("My: clip?", "mp4"))
        assertEquals("enV-media.ts", DeviceCaptureCore.suggestFilename("   ", "ts"))
        assertEquals("a b.mp3", DeviceCaptureCore.suggestFilename("a/b", "MP3"))
    }

    @Test
    fun masterPlaylistListsVariantsAndAudioRenditions() {
        val text = """
            #EXTM3U
            #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",DEFAULT=YES,URI="audio.m3u8"
            #EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720,AUDIO="aud"
            v720.m3u8
            #EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=640x360,AUDIO="aud"
            v360.m3u8
        """.trimIndent()
        val master = DeviceCaptureCore.parseHls(text, "https://h.example/hls/master.m3u8") as DeviceCaptureCore.HlsPlaylist.Master
        assertEquals(listOf("https://h.example/hls/v720.m3u8", "https://h.example/hls/v360.m3u8"), master.variants.map { it.url })
        assertEquals(720, master.variants[0].height)
        assertEquals("https://h.example/hls/audio.m3u8", master.audio.single().url)
        assertEquals(720, DeviceCaptureCore.chooseVariant(master.variants)!!.height)
        assertEquals(360, DeviceCaptureCore.chooseVariant(master.variants, 480)!!.height)
        assertEquals(360, DeviceCaptureCore.chooseVariant(master.variants, 144)!!.height)
        assertTrue(DeviceCaptureCore.variantNeedsSeparateAudio(master.variants[0], master.audio))
    }

    @Test
    fun mediaPlaylistReportsLiveAndProtectedStreams() {
        val live = DeviceCaptureCore.parseHls("#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:5\n#EXTINF:4,\na.ts\n", "https://h.example/m.m3u8") as DeviceCaptureCore.HlsPlaylist.Media
        assertTrue(live.live)
        assertEquals(5L, live.segments[0].seq)
        val drm = DeviceCaptureCore.parseHls("#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"k\"\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST\n", "https://h.example/m.m3u8") as DeviceCaptureCore.HlsPlaylist.Media
        assertEquals("SAMPLE-AES", drm.drm)
        assertFalse(drm.live)
    }

    @Test
    fun ivIsTheSequenceNumberUnlessThePlaylistGivesOne() {
        val seq = DeviceCaptureCore.HlsSegment("https://h/a.ts", 258L, 4.0, DeviceCaptureCore.HlsKey("https://h/k", ""), null, null)
        val expected = ByteArray(16).also { it[14] = 1; it[15] = 2 }
        assertArrayEquals(expected, DeviceCaptureCore.ivFor(seq))
        val explicit = seq.copy(key = DeviceCaptureCore.HlsKey("https://h/k", "0x000102030405060708090a0b0c0d0e0f"))
        assertArrayEquals(ByteArray(16) { it.toByte() }, DeviceCaptureCore.ivFor(explicit))
    }

    // ---- downloader, with a fake network --------------------------------------------------------------------

    private class MemorySink : DeviceCaptureDownloader.Sink {
        val outputs = LinkedHashMap<String, ByteArrayOutputStream>()
        override fun open(role: String, ext: String): OutputStream = ByteArrayOutputStream().also { outputs["$role.$ext"] = it }
    }

    private fun fakeNetwork(files: Map<String, ByteArray>, seen: MutableList<Map<String, String>> = ArrayList()) = DeviceCaptureDownloader.Fetcher { url, headers ->
        seen.add(headers)
        val body = files[url]
        if (body == null) DeviceCaptureDownloader.Response(404, "text/plain", 0, ByteArrayInputStream(ByteArray(0)))
        else DeviceCaptureDownloader.Response(200, "application/octet-stream", body.size.toLong(), ByteArrayInputStream(body))
    }

    @Test
    fun encryptedStreamIsDecryptedAndJoinedInOrder() {
        val key = Random.nextBytes(16)
        val iv = Random.nextBytes(16)
        val plain = listOf(Random.nextBytes(5000), Random.nextBytes(5000), Random.nextBytes(3000))
        val encrypted = plain.map {
            Cipher.getInstance("AES/CBC/PKCS5Padding").also { c -> c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(iv)) }.doFinal(it)
        }
        val ivHex = iv.joinToString("") { "%02x".format(it) }
        val master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\nv720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=640x360\nv360.m3u8\n"
        val media = "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\",IV=0x$ivHex\n" +
            (0..2).joinToString("") { "#EXTINF:4.0,\ns$it.ts\n" } + "#EXT-X-ENDLIST\n"
        val files = HashMap<String, ByteArray>()
        files["https://h.example/hls/master.m3u8"] = master.toByteArray()
        files["https://h.example/hls/v720.m3u8"] = media.toByteArray()
        files["https://h.example/hls/key.bin"] = key
        for (i in 0..2) files["https://h.example/hls/s$i.ts"] = encrypted[i]

        val seen = ArrayList<Map<String, String>>()
        val sink = MemorySink()
        val result = DeviceCaptureDownloader(mapOf("Referer" to "https://page.example/"), fakeNetwork(files, seen))
            .downloadHls("https://h.example/hls/master.m3u8", false, null, sink, { _, _, _ -> }, { false })
        assertEquals(1, result.files.size)
        assertEquals("ts", result.files[0].ext)
        assertArrayEquals(plain.reduce { a, b -> a + b }, sink.outputs["video.ts"]!!.toByteArray())
        assertTrue("every request carries the page's headers", seen.all { it["Referer"] == "https://page.example/" })
    }

    @Test
    fun separateAudioRenditionIsSavedAsASecondFile() {
        val video = listOf(Random.nextBytes(2000), Random.nextBytes(2000))
        val audio = listOf(Random.nextBytes(1500), Random.nextBytes(1500))
        val files = mapOf(
            "https://h.example/m.m3u8" to "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"en\",DEFAULT=YES,URI=\"audio.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720,AUDIO=\"a\"\nvideo.m3u8\n".toByteArray(),
            "https://h.example/video.m3u8" to "#EXTM3U\n#EXTINF:4,\nv0.ts\n#EXTINF:4,\nv1.ts\n#EXT-X-ENDLIST\n".toByteArray(),
            "https://h.example/audio.m3u8" to "#EXTM3U\n#EXTINF:4,\na0.aac\n#EXTINF:4,\na1.aac\n#EXT-X-ENDLIST\n".toByteArray(),
            "https://h.example/v0.ts" to video[0], "https://h.example/v1.ts" to video[1],
            "https://h.example/a0.aac" to audio[0], "https://h.example/a1.aac" to audio[1],
        )
        val sink = MemorySink()
        val result = DeviceCaptureDownloader(emptyMap(), fakeNetwork(files)).downloadHls("https://h.example/m.m3u8", false, null, sink, { _, _, _ -> }, { false })
        assertEquals(2, result.files.size)
        assertArrayEquals(video[0] + video[1], sink.outputs["video.ts"]!!.toByteArray())
        assertArrayEquals(audio[0] + audio[1], sink.outputs["audio.aac"]!!.toByteArray())
        assertTrue(result.note!!.contains("separate file"))
    }

    @Test
    fun liveAndProtectedStreamsAreRefusedWithAReason() {
        val live = mapOf("https://h.example/l.m3u8" to "#EXTM3U\n#EXTINF:4,\na.ts\n".toByteArray())
        val error = runCatching { DeviceCaptureDownloader(emptyMap(), fakeNetwork(live)).downloadHls("https://h.example/l.m3u8", false, null, MemorySink(), { _, _, _ -> }, { false }) }.exceptionOrNull()
        assertTrue(error is DeviceCaptureDownloader.CaptureException)
        assertTrue(error!!.message!!.contains("live stream"))
    }

    @Test
    fun aRefusedDirectDownloadExplainsWhat() {
        val refused = DeviceCaptureDownloader.Fetcher { _, _ -> DeviceCaptureDownloader.Response(403, "text/plain", 0, ByteArrayInputStream(ByteArray(0))) }
        val error = runCatching { DeviceCaptureDownloader(emptyMap(), refused).downloadDirect("https://h.example/a.mp4", ByteArrayOutputStream(), { _, _, _ -> }, { false }) }.exceptionOrNull()
        assertTrue(error!!.message!!.contains("refused the download"))
    }

    @Test
    fun cancellingStopsBetweenSegments() {
        val files = mapOf(
            "https://h.example/m.m3u8" to "#EXTM3U\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST\n".toByteArray(),
            "https://h.example/a.ts" to Random.nextBytes(100),
        )
        val error = runCatching { DeviceCaptureDownloader(emptyMap(), fakeNetwork(files)).downloadHls("https://h.example/m.m3u8", false, null, MemorySink(), { _, _, _ -> }, { true }) }.exceptionOrNull()
        assertTrue(error is DeviceCaptureDownloader.CaptureCancelled)
    }
    @Test
    fun describingAMasterPlaylistReportsTheFileAQualitySaveWouldProduce() {
        val files = mapOf(
            "https://h.example/m.m3u8" to "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\nv720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=640x360\nv360.m3u8\n".toByteArray(),
            "https://h.example/v720.m3u8" to "#EXTM3U\n#EXTINF:4,\ns0.ts\n#EXT-X-ENDLIST\n".toByteArray(),
        )
        val info = DeviceCaptureDownloader(emptyMap(), fakeNetwork(files)).describeHls("https://h.example/m.m3u8")!!
        assertTrue(info.isMaster)
        assertEquals(720, info.maxHeight)
        assertEquals("ts", info.output)
        assertFalse(info.separateAudio)
        assertNull(info.disabled)
    }

    @Test
    fun describingAStreamWithItsSoundInASeparateRenditionSaysSo() {
        val files = mapOf(
            "https://h.example/m.m3u8" to "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"en\",DEFAULT=YES,URI=\"audio.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720,AUDIO=\"a\"\nvideo.m3u8\n".toByteArray(),
            "https://h.example/video.m3u8" to "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:4,\nv0.m4s\n#EXT-X-ENDLIST\n".toByteArray(),
        )
        val info = DeviceCaptureDownloader(emptyMap(), fakeNetwork(files)).describeHls("https://h.example/m.m3u8")!!
        assertTrue(info.separateAudio)
        assertEquals("mp4", info.output)
    }

    @Test
    fun describingALiveStreamFlagsItAndAnUnreadableOneHasNoOutput() {
        val live = mapOf("https://h.example/l.m3u8" to "#EXTM3U\n#EXTINF:4,\na.ts\n".toByteArray())
        val info = DeviceCaptureDownloader(emptyMap(), fakeNetwork(live)).describeHls("https://h.example/l.m3u8")!!
        assertTrue(info.disabled!!.contains("live stream"))
        assertNull(DeviceCaptureDownloader(emptyMap(), fakeNetwork(emptyMap())).describeHls("https://h.example/missing.m3u8"))
    }
}
