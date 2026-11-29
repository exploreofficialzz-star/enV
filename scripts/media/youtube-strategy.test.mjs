import test from "node:test";
import assert from "node:assert/strict";
import {
  parseYoutubeLadder, shouldAdvanceYoutubeAttempt, chooseYoutubeError, createYoutubeLadder, DEFAULT_YOUTUBE_LADDER,
} from "./youtube-strategy.mjs";

test("default ladder starts with yt-dlp's own defaults, then no-token client sets", () => {
  const ladder = parseYoutubeLadder(DEFAULT_YOUTUBE_LADDER);
  assert.deepEqual(ladder[0], { id: "default", args: [] });
  assert.deepEqual(ladder[1].args, ["--extractor-args", "youtube:player_client=android_vr,web_embedded,tv"]);
  assert.ok(ladder.length <= 3);
});

test("operators can retune the ladder without a code change", () => {
  const ladder = parseYoutubeLadder("mweb;tv,web_safari");
  assert.deepEqual(ladder.map((a) => a.id), ["mweb", "tv,web_safari"]);
  assert.deepEqual(ladder[0].args, ["--extractor-args", "youtube:player_client=mweb"]);
});

test("malformed or hostile ladder values fall back safely and cannot inject arguments", () => {
  assert.deepEqual(parseYoutubeLadder("").map((a) => a.id), parseYoutubeLadder(DEFAULT_YOUTUBE_LADDER).map((a) => a.id));
  const ladder = parseYoutubeLadder("tv;--exec rm;web;$(id);a,b;default;default;mweb;ios");
  for (const attempt of ladder) assert.doesNotMatch(attempt.args.join(" "), /--exec|\$\(|;/);
  assert.ok(ladder.length <= 3, "bounded number of attempts");
  assert.equal(new Set(ladder.map((a) => a.id)).size, ladder.length, "no duplicates");
});

test("bot checks, 403s and missing formats advance to the next client set", () => {
  for (const message of [
    "SOURCE_CHALLENGE: YouTube is challenging this request.",
    "NO_DOWNLOADABLE_FORMAT: No eligible format.",
    "DOWNLOAD_NOT_PERMITTED: YouTube refused this request. The content may require authorization.",
    "PROVIDER_ERROR: YouTube changed its player.",
    "AUTH_REQUIRED: sign-in.",
  ]) assert.equal(shouldAdvanceYoutubeAttempt(new Error(message)), true, message);
});

test("failures no other client can fix are never retried", () => {
  for (const message of [
    "RATE_LIMITED: slow down",
    "NETWORK_TIMEOUT: slow",
    "JOB_TIMEOUT: The extractor exceeded its processing deadline.",
    "FILE_TOO_LARGE: big",
    "DURATION_TOO_LONG: long",
    "SERVER_CAPACITY: busy",
    "PRIVATE_CONTENT: private",
    "INVALID_REQUEST_BODY: nope",
    "DOWNLOAD_NOT_PERMITTED: YouTube limits this content to paying members.",
    "DOWNLOAD_NOT_PERMITTED: YouTube says this content is not available in the region the media service runs in.",
    "SOURCE_UNAVAILABLE: YouTube reports a live or upcoming stream.",
  ]) assert.equal(shouldAdvanceYoutubeAttempt(new Error(message)), false, message);
});

test("when every attempt fails the most informative error is reported", () => {
  const errors = [
    new Error("NO_DOWNLOADABLE_FORMAT: a"),
    new Error("SOURCE_CHALLENGE: b"),
    new Error("PROVIDER_ERROR: c"),
  ];
  assert.match(chooseYoutubeError(errors).message, /^SOURCE_CHALLENGE/);
  assert.match(chooseYoutubeError([new Error("PROVIDER_ERROR: x"), new Error("PRIVATE_CONTENT: y")]).message, /^PRIVATE_CONTENT/, "latest specific error wins when nothing outranks it");
});

test("the client set that last worked goes first, until its preference expires", () => {
  let now = 1_000;
  const ladder = createYoutubeLadder({}, () => now);
  assert.equal(ladder.attempts()[0].id, "default");
  ladder.succeeded("android_vr,web_embedded,tv");
  assert.equal(ladder.attempts()[0].id, "android_vr,web_embedded,tv");
  assert.equal(ladder.attempts().length, parseYoutubeLadder().length, "still the full ladder, only reordered");
  assert.equal(ladder.preferred, "android_vr,web_embedded,tv");
  now += 31 * 60 * 1000;
  assert.equal(ladder.attempts()[0].id, "default");
  assert.equal(ladder.preferred, null);
});

test("URL_MEDIA_YOUTUBE_CLIENTS env var configures the ladder", () => {
  const ladder = createYoutubeLadder({ URL_MEDIA_YOUTUBE_CLIENTS: "tv;default" });
  assert.deepEqual(ladder.attempts().map((a) => a.id), ["tv", "default"]);
});