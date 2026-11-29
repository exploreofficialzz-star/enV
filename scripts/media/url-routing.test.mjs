import test from "node:test";
import assert from "node:assert/strict";
import { classifyMediaUrl, providerRequestMatches, hasDirectMediaExtension, mediaKindForExtension } from "./url-routing.mjs";

test("registered providers keep their dedicated route", () => {
  for (const [url, provider] of [
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
    ["https://soundcloud.com/artist/track", "soundcloud"],
  ]) {
    const routed = classifyMediaUrl(url);
    assert.equal(routed.provider, provider, url);
    assert.equal(routed.route, "known");
  }
});

test("any unregistered page goes to the universal extractor instead of being rejected", () => {
  for (const url of [
    "https://vimeo.com/76979871",
    "https://www.dailymotion.com/video/x8abcde",
    "https://news.example.org/story/watch-this",
    "https://cdn.example.com/stream/playlist.m3u8",
    "https://example.com/manifest.mpd",
  ]) {
    const routed = classifyMediaUrl(url);
    assert.equal(routed.provider, "web", url);
    assert.equal(routed.route, "web");
    assert.equal(routed.directAudio, false);
  }
});

test("URLs whose path names a media file are fetched directly, never by yt-dlp", () => {
  for (const url of [
    "https://cdn.example.com/a/song.mp3",
    "https://cdn.example.com/a/clip.MP4",
    "https://cdn.example.com/a/photo.jpeg",
    "https://cdn.example.com/a/loop.webm",
    "https://archive.org/download/item/track.flac",
  ]) {
    const routed = classifyMediaUrl(url);
    assert.equal(routed.provider, "generic", url);
    assert.equal(routed.route, "direct");
    assert.equal(routed.directAudio, true);
  }
});

test("manifests and active-content images are not treated as plain files", () => {
  assert.equal(hasDirectMediaExtension("/live/index.m3u8"), false);
  assert.equal(hasDirectMediaExtension("/pic.svg"), false);
  assert.equal(mediaKindForExtension("jpg"), "image");
  assert.equal(mediaKindForExtension("mp3"), "audio");
  assert.equal(mediaKindForExtension("mkv"), "video");
  assert.equal(mediaKindForExtension("svg"), "other");
});

test("the universal route can be switched off, restoring direct-only behaviour", () => {
  const routed = classifyMediaUrl("https://vimeo.com/76979871", { universal: false });
  assert.equal(routed.provider, "generic");
});

test("rejects non-http schemes and embedded credentials", () => {
  assert.throws(() => classifyMediaUrl("file:///etc/passwd"), /INVALID_URL/);
  assert.throws(() => classifyMediaUrl("ftp://example.com/a.mp3"), /INVALID_URL/);
  assert.throws(() => classifyMediaUrl("https://user:pass@example.com/a"), /INVALID_URL/);
  assert.throws(() => classifyMediaUrl("not a url"), /INVALID_URL/);
});

test("older clients that send provider generic still match the universal route", () => {
  assert.equal(providerRequestMatches("generic", "web"), true);
  assert.equal(providerRequestMatches("web", "generic"), true);
  assert.equal(providerRequestMatches(undefined, "youtube"), true);
  assert.equal(providerRequestMatches("youtube", "youtube"), true);
  assert.equal(providerRequestMatches("youtube", "soundcloud"), false);
  assert.equal(providerRequestMatches("youtube", "web"), false);
});