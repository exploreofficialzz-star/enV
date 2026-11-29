import test from "node:test";
import assert from "node:assert/strict";
import {
  parseDownloadOptions, buildDownloadPlan, planToYtdlpArgs, withoutThumbnail,
  mimeForOutput, publicFileName, AUDIO_FORMATS, VIDEO_FORMATS,
} from "./download-plan.mjs";
import { createProviderAdapter } from "./provider-registry.mjs";

const plan = (body) => buildDownloadPlan(parseDownloadOptions(body));

test("default MP3 plan is unchanged from the legacy adapter (no regression for existing clients)", () => {
  const legacy = createProviderAdapter("audiomack", "mp3", true);
  const next = plan({ format: "mp3", audioOnly: true });
  assert.equal(next.formatArg, legacy.formatArg);
  assert.deepEqual(next.post, legacy.post);
});

test("MP3 bitrate is selectable and defaults to 192K", () => {
  assert.deepEqual(plan({ format: "mp3", audioOnly: true }).post.slice(0, 4), ["--extract-audio", "--audio-format", "mp3", "--audio-quality"]);
  assert.ok(planToYtdlpArgs(plan({ format: "mp3", audioOnly: true, audioBitrate: 320 })).includes("320K"));
  assert.ok(planToYtdlpArgs(plan({ format: "mp3", audioOnly: true })).includes("192K"));
  assert.ok(planToYtdlpArgs(plan({ format: "mp3", audioOnly: true, audioBitrate: "128kbps" })).includes("128K"));
});

test("an audio format implies audio-only even if the flag is missing", () => {
  for (const format of AUDIO_FORMATS) {
    const options = parseDownloadOptions({ format });
    assert.equal(options.audioOnly, true, format);
    assert.equal(buildDownloadPlan(options).kind, "audio", format);
  }
});

test("every audio format converts to the right yt-dlp target; lossless ones carry no bitrate", () => {
  const args = (format) => planToYtdlpArgs(plan({ format, audioBitrate: 256 }));
  assert.ok(args("ogg").includes("vorbis"));
  assert.ok(args("opus").join(" ").includes("--audio-format opus"));
  assert.ok(args("m4a").join(" ").includes("--audio-format m4a"));
  assert.ok(args("m4a").join(" ").includes("bestaudio[ext=m4a]"));
  for (const lossless of ["flac", "wav"]) assert.equal(args(lossless).includes("--audio-quality"), false, lossless);
  assert.equal(args("best").includes("--extract-audio"), false);
});

test("video quality caps the height and falls back rather than failing", () => {
  const selector = plan({ format: "mp4", quality: "720" }).formatArg;
  assert.match(selector, /bv\*\[height<=720\]\[ext=mp4\]\+ba\[ext=m4a\]/);
  assert.match(selector, /\/b$/, "must end with an unconditional fallback");
  assert.equal(parseDownloadOptions({ format: "mp4", quality: "1080p" }).quality, 1080);
  assert.equal(plan({ format: "mp4" }).formatArg.includes("height<="), false);
});

test("MP4 output merges into a real MP4 (or MKV when streams cannot), never a mislabelled file", () => {
  const args = planToYtdlpArgs(plan({ format: "mp4", quality: "1080" }));
  assert.deepEqual(args.slice(args.indexOf("--merge-output-format"), args.indexOf("--merge-output-format") + 2), ["--merge-output-format", "mp4/mkv"]);
  assert.ok(args.includes("--format-sort"));
  assert.equal(planToYtdlpArgs(plan({ format: "webm" })).includes("webm/mkv"), true);
  assert.equal(planToYtdlpArgs(plan({ format: "mkv" })).includes("mkv"), true);
});

test("invalid requests are rejected with INVALID_REQUEST_BODY", () => {
  assert.throws(() => parseDownloadOptions({ format: "exe" }), /^Error: INVALID_REQUEST_BODY/);
  assert.throws(() => parseDownloadOptions({ format: "mp4", quality: "999" }), /INVALID_REQUEST_BODY/);
  assert.throws(() => parseDownloadOptions({ format: "mp3", audioBitrate: 1 }), /INVALID_REQUEST_BODY/);
  assert.throws(() => parseDownloadOptions({ format: "mp4", audioOnly: true }), /Audio-only mode requires an audio format/);
  assert.throws(() => parseDownloadOptions({ format: "mp4; rm -rf /" }), /INVALID_REQUEST_BODY/);
});

test("quality is ignored for audio and user input never reaches the selector unvalidated", () => {
  assert.equal(parseDownloadOptions({ format: "mp3", quality: "720" }).quality, "best");
  const selector = plan({ format: "mp4", quality: 480 }).formatArg;
  assert.doesNotMatch(selector, /[;&|`$]/);
});

test("cover-art embedding is opt-in and can be stripped for the automatic retry", () => {
  assert.equal(plan({ format: "mp3" }).post.includes("--embed-thumbnail"), false);
  const withArt = plan({ format: "mp3", embedThumbnail: true });
  assert.ok(withArt.post.includes("--embed-thumbnail"));
  assert.equal(withArt.thumbnailEmbedded, true);
  const stripped = withoutThumbnail(withArt);
  assert.equal(stripped.post.includes("--embed-thumbnail"), false);
  assert.equal(stripped.post.includes("--convert-thumbnails"), false);
  assert.equal(stripped.post.includes("jpg"), false);
  assert.equal(stripped.thumbnailEmbedded, false);
  assert.ok(stripped.post.includes("--embed-metadata"));
});

test("MIME types match the file actually produced", () => {
  assert.equal(mimeForOutput("mp3", "audio"), "audio/mpeg");
  assert.equal(mimeForOutput("flac", "audio"), "audio/flac");
  assert.equal(mimeForOutput("mkv", "video"), "video/x-matroska");
  assert.equal(mimeForOutput("webm", "audio"), "audio/webm");
  assert.equal(mimeForOutput("webm", "video"), "video/webm");
  assert.equal(mimeForOutput("xyz"), "application/octet-stream");
});

test("download names lose the internal job id and stay filesystem-safe", () => {
  assert.equal(publicFileName("3f2a9c1e-8d4b-4c7a-9e21-0a1b2c3d4e5f-Artist_-_Song.mp3"), "Artist_-_Song.mp3");
  assert.equal(publicFileName("../../etc/passwd"), ".._.._etc_passwd");
  assert.equal(publicFileName(""), "download");
  assert.ok(VIDEO_FORMATS.includes("mp4"));
});