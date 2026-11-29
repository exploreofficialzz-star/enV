import test from "node:test";
import assert from "node:assert/strict";
import {
  URL_MEDIA_AUDIO_BITRATES,
  URL_MEDIA_AUDIO_FORMATS,
  URL_MEDIA_VIDEO_FORMATS,
  URL_MEDIA_VIDEO_QUALITIES,
  audioFormatUsesBitrate,
  downloadUrlMedia,
  downloadUrlMediaFile,
  filenameFromContentDisposition,
  isDirectMediaFileUrl,
} from "./url-media.ts";

test("file names come from Content-Disposition and are never trusted as paths", () => {
  assert.equal(filenameFromContentDisposition('attachment; filename="Fake_Title.mp3"'), "Fake_Title.mp3");
  assert.equal(filenameFromContentDisposition("attachment; filename=song.flac"), "song.flac");
  assert.equal(filenameFromContentDisposition("attachment; filename*=UTF-8''Caf%C3%A9%20Del%20Mar.m4a"), "Café Del Mar.m4a");
  assert.equal(filenameFromContentDisposition('attachment; filename="a.mp3"; filename*=UTF-8\'\'b.mp3'), "b.mp3", "RFC 5987 form wins");
  assert.equal(filenameFromContentDisposition('attachment; filename="../../etc/passwd"'), "passwd");
  assert.equal(filenameFromContentDisposition('attachment; filename="C:\\\\Windows\\\\evil.exe"'), "evil.exe");
  assert.equal(filenameFromContentDisposition('attachment; filename=".hidden<>.mp3"'), "hidden__.mp3");
  assert.equal(filenameFromContentDisposition("attachment"), undefined);
  assert.equal(filenameFromContentDisposition(null), undefined);
  assert.ok((filenameFromContentDisposition(`attachment; filename="${"x".repeat(400)}.mp3"`) || "").length <= 150);
});

test("the option lists match what the processor accepts", async () => {
  const plan = await import("../../../scripts/media/download-plan.mjs");
  assert.deepEqual([...URL_MEDIA_AUDIO_FORMATS], plan.AUDIO_FORMATS);
  assert.deepEqual([...URL_MEDIA_VIDEO_FORMATS], plan.VIDEO_FORMATS);
  assert.deepEqual([...URL_MEDIA_AUDIO_BITRATES], plan.AUDIO_BITRATES);
  assert.deepEqual(URL_MEDIA_VIDEO_QUALITIES.filter((q) => q !== "best").map(Number), plan.VIDEO_HEIGHTS);
  // Every client-side choice must survive the server's own validation.
  for (const format of [...URL_MEDIA_AUDIO_FORMATS, ...URL_MEDIA_VIDEO_FORMATS]) {
    for (const quality of URL_MEDIA_VIDEO_QUALITIES) {
      for (const audioBitrate of URL_MEDIA_AUDIO_BITRATES) {
        assert.doesNotThrow(() => plan.parseDownloadOptions({ format, quality, audioBitrate }), `${format}/${quality}/${audioBitrate}`);
      }
    }
  }
});

test("only lossy audio formats take a bitrate", () => {
  for (const format of ["mp3", "m4a", "aac", "opus", "ogg"]) assert.equal(audioFormatUsesBitrate(format), true, format);
  for (const format of ["flac", "wav"]) assert.equal(audioFormatUsesBitrate(format), false, format);
});

test("direct media links are recognised, pages are not", () => {
  assert.equal(isDirectMediaFileUrl("https://cdn.example.org/a/track.MP3?token=1"), true);
  assert.equal(isDirectMediaFileUrl("https://cdn.example.org/clip.mp4"), true);
  assert.equal(isDirectMediaFileUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), false);
  assert.equal(isDirectMediaFileUrl("https://vimeo.com/12345"), false);
  assert.equal(isDirectMediaFileUrl("not a url"), false);
});

test("downloadUrlMediaFile returns the server's file name and MIME type and forwards every option", async () => {
  const previous = globalThis.fetch;
  let sent: Record<string, unknown> = {};
  globalThis.fetch = async (_input, init) => {
    sent = JSON.parse(String(init?.body));
    return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "content-type": "audio/flac", "content-disposition": 'attachment; filename="Song.flac"', "content-length": "4" } });
  };
  try {
    const seen: number[] = [];
    const result = await downloadUrlMediaFile({ url: "https://vimeo.com/1", provider: "web", format: "flac", audioOnly: true, embedThumbnail: true }, undefined, (value) => seen.push(value));
    assert.equal(result.filename, "Song.flac");
    assert.equal(result.mime, "audio/flac");
    assert.equal(result.blob.size, 4);
    assert.equal(seen.at(-1), 100);
    assert.deepEqual(sent, { url: "https://vimeo.com/1", provider: "web", format: "flac", audioOnly: true, embedThumbnail: true });
    const video = await downloadUrlMediaFile({ url: "https://youtu.be/x", provider: "youtube", format: "mp4", quality: "720" });
    assert.equal(Reflect.get(sent, "quality"), "720");
    assert.equal(video.blob.size, 4);
    assert.equal((await downloadUrlMedia({ url: "https://youtu.be/x" })).size, 4, "the Blob-only wrapper still works");
  } finally { globalThis.fetch = previous; }
});

test("error pages are never saved as media, and the server's error code is preserved", async () => {
  const previous = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("<html>nope</html>", { status: 200, headers: { "content-type": "text/html" } });
    await assert.rejects(downloadUrlMediaFile({ url: "https://example.org/x" }), /not a downloadable media file/);
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, code: "SOURCE_CHALLENGE", message: "YouTube is challenging the processor request.", retryable: true }), { status: 503, headers: { "content-type": "application/json" } });
    await assert.rejects(downloadUrlMediaFile({ url: "https://youtu.be/x" }), (error: Error & { code?: string; retryable?: boolean }) => error.code === "SOURCE_CHALLENGE" && error.retryable === true);
  } finally { globalThis.fetch = previous; }
});