import test from "node:test";
import assert from "node:assert/strict";
import {
  browserCanRunDeviceHelper,
  chooseDeviceCandidate,
  createDeviceFirst,
  deviceFirstPlan,
  isDeviceExcludedUrl,
  type DeviceWant,
} from "./device-first.ts";
import { DeviceHelperError, type DeviceHelperCandidate, type DeviceHelperClient } from "./device-helper.ts";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const IPAD_AS_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";

const video: DeviceWant = { kind: "video", url: "https://www.tiktok.com/@a/video/1", format: "mp4", quality: "best" };
const audio: DeviceWant = { kind: "audio", url: "https://audiomack.com/a/song", format: "mp3", embedCover: false };
const file: DeviceWant = { kind: "file", url: "https://cdn.example/clip.mp4" };

const clip = (over: Partial<DeviceHelperCandidate> = {}): DeviceHelperCandidate => ({
  id: "c1", kind: "direct", mediaType: "video", ext: "mp4", output: "mp4", separateAudio: false, host: "cdn.example", label: "Video MP4", detail: "12 MB", size: 12_000_000, ...over,
});

test("browsers: only desktop Chromium can run the helper", () => {
  assert.equal(browserCanRunDeviceHelper(CHROME, 0), true);
  assert.equal(browserCanRunDeviceHelper(`${CHROME} Edg/126.0.0.0`, 0), true);
  assert.equal(browserCanRunDeviceHelper(FIREFOX, 0), false);
  assert.equal(browserCanRunDeviceHelper(ANDROID_CHROME, 5), false);
  assert.equal(browserCanRunDeviceHelper(IPAD_AS_MAC, 5), false);
  assert.equal(browserCanRunDeviceHelper("", 0), false);
});

test("YouTube stays out of the device route, in every spelling", () => {
  for (const url of ["https://www.youtube.com/watch?v=x", "https://youtu.be/x", "https://music.youtube.com/watch?v=x", "https://m.youtube.com/watch?v=x", "https://www.youtube-nocookie.com/embed/x"]) {
    assert.equal(isDeviceExcludedUrl(url), true, url);
  }
  assert.equal(isDeviceExcludedUrl("https://www.tiktok.com/@a/video/1"), false);
  assert.equal(isDeviceExcludedUrl("https://notyoutube.com/x"), false);
});

test("plan: a request the device cannot deliver exactly never opens anything", () => {
  const env = { userAgent: CHROME, maxTouchPoints: 0, helperState: "ready" as const };
  assert.deepEqual(deviceFirstPlan(video, env), { go: true });
  assert.deepEqual(deviceFirstPlan(file, env), { go: true });
  assert.deepEqual(deviceFirstPlan(audio, env), { go: true });
  assert.deepEqual(deviceFirstPlan({ ...video, quality: "720" }, env), { go: false, reason: "needs-server" });
  assert.deepEqual(deviceFirstPlan({ ...audio, embedCover: true }, env), { go: false, reason: "needs-server" });
  assert.deepEqual(deviceFirstPlan({ ...video, url: "https://youtu.be/x" }, env), { go: false, reason: "excluded-site" });
  assert.deepEqual(deviceFirstPlan({ ...video, url: "ftp://x/y" }, env), { go: false, reason: "invalid-url" });
  assert.deepEqual(deviceFirstPlan(video, { ...env, userAgent: FIREFOX }), { go: false, reason: "unsupported-browser" });
  assert.deepEqual(deviceFirstPlan(video, { ...env, helperState: "missing" }), { go: false, reason: "helper-missing" });
  assert.deepEqual(deviceFirstPlan(video, { ...env, helperState: "outdated" }), { go: false, reason: "helper-missing" });
});

test("choose: exactly one saveable item that is the file asked for", () => {
  assert.deepEqual(chooseDeviceCandidate([clip()], video), { candidate: clip() });
  assert.deepEqual(chooseDeviceCandidate([clip({ mediaType: "audio", ext: "mp3", output: "mp3" })], audio), { candidate: clip({ mediaType: "audio", ext: "mp3", output: "mp3" }) });
  // A stream that assembles into an mp4.
  const stream = clip({ kind: "hls", mediaType: "unknown", ext: "m3u8", output: "mp4" });
  assert.deepEqual(chooseDeviceCandidate([stream], video), { candidate: stream });
});

test("choose: nothing, several, or the wrong thing all go to the server", () => {
  assert.deepEqual(chooseDeviceCandidate([], video), { reason: "nothing-found" });
  assert.deepEqual(chooseDeviceCandidate([clip({ disabled: "This is a live stream." })], video), { reason: "nothing-found" });
  assert.deepEqual(chooseDeviceCandidate([clip({ kind: "dash", ext: "mpd" })], video), { reason: "nothing-found" });
  // Two videos: which one is "the" video is unknown. An ad, a preview or a related clip must never be picked by accident.
  assert.deepEqual(chooseDeviceCandidate([clip(), clip({ id: "c2" })], video), { reason: "ambiguous" });
  // A video with a second, unrelated audio file is just as ambiguous.
  assert.deepEqual(chooseDeviceCandidate([clip(), clip({ id: "c2", mediaType: "audio", ext: "mp3", output: "mp3" })], video), { reason: "ambiguous" });
  // A disabled extra item does not make it ambiguous.
  assert.deepEqual(chooseDeviceCandidate([clip(), clip({ id: "c2", disabled: "protected" })], video), { candidate: clip() });
});

test("choose: the file must be what was requested, not merely a video", () => {
  assert.deepEqual(chooseDeviceCandidate([clip({ ext: "webm", output: "webm" })], video), { reason: "not-as-asked" }, "webm when mp4 was asked for");
  assert.deepEqual(chooseDeviceCandidate([clip({ kind: "hls", mediaType: "unknown", ext: "m3u8", output: "ts" })], video), { reason: "not-as-asked" }, "a .ts stream is not an mp4");
  assert.deepEqual(chooseDeviceCandidate([clip({ kind: "hls", mediaType: "unknown", ext: "m3u8", output: "mp4", separateAudio: true })], video), { reason: "not-as-asked" }, "silent video plus a separate audio file");
  assert.deepEqual(chooseDeviceCandidate([clip({ output: undefined })], video), { reason: "not-as-asked" }, "the helper could not read it");
  assert.deepEqual(chooseDeviceCandidate([clip({ mediaType: "audio", ext: "mp3", output: "mp3" })], video), { reason: "not-as-asked" }, "audio when video was asked for");
  assert.deepEqual(chooseDeviceCandidate([clip()], audio), { reason: "not-as-asked" }, "video when audio was asked for");
  assert.deepEqual(chooseDeviceCandidate([clip({ mediaType: "audio", ext: "m4a", output: "m4a" })], audio), { reason: "not-as-asked" }, "m4a when mp3 was asked for");
  assert.deepEqual(chooseDeviceCandidate([clip({ mediaType: "audio", ext: "mp3", output: "MP3" })], audio), { candidate: clip({ mediaType: "audio", ext: "mp3", output: "MP3" }) }, "type names compare without case");
});

// ---- the runner -----------------------------------------------------------------------------------------------

type Calls = string[];
function fakeClient(script: {
  hello?: object | null | "throw";
  capture?: (url: string, options: Record<string, unknown>) => Promise<unknown>;
  download?: (sessionId: string, candidateId: string, options: Record<string, unknown>) => Promise<unknown>;
  downloadLink?: (url: string, options: Record<string, unknown>) => Promise<unknown>;
}, calls: Calls = []) {
  const client = {
    async detect() {
      calls.push("detect");
      if (script.hello === "throw") throw new Error("boom");
      return script.hello === undefined ? { version: "1.1.0", features: { direct: true, hls: true, dash: false, auto: true }, excludes: [] } : script.hello;
    },
    async capture(url: string, options: Record<string, unknown>) { calls.push(`capture ${url}`); return (script.capture ?? (async () => ({ sessionId: "s1", status: "ready", title: "T", candidates: [clip()] })))(url, options); },
    async download(sessionId: string, candidateId: string, options: Record<string, unknown>) { calls.push(`download ${sessionId}/${candidateId}`); return (script.download ?? (async () => ({ files: [{ filename: "T.mp4", bytes: 12_000_000 }] })))(sessionId, candidateId, options); },
    async downloadLink(url: string, options: Record<string, unknown>) { calls.push(`link ${url}`); return (script.downloadLink ?? (async () => ({ files: [{ filename: "clip.mp4", bytes: 1000 }] })))(url, options); },
    async cancel() { calls.push("cancel"); },
  };
  return client as unknown as DeviceHelperClient;
}
const runner = (client: DeviceHelperClient, userAgent = CHROME) => createDeviceFirst({ client, userAgent, maxTouchPoints: 0 });

test("run: with the helper installed, a one-video page is saved on this device and the server is not needed", async () => {
  const calls: Calls = [];
  const seen: Record<string, unknown>[] = [];
  const device = runner(fakeClient({ capture: async (_u, o) => { seen.push(o); return { sessionId: "s1", status: "ready", title: "Page title", candidates: [clip()] }; } }, calls));
  const outcome = await device.tryDownload(video, { title: "My clip" });
  assert.deepEqual(outcome, { used: true, files: [{ filename: "T.mp4", bytes: 12_000_000 }], note: undefined });
  assert.deepEqual(calls, ["detect", "capture https://www.tiktok.com/@a/video/1", "download s1/c1"]);
  assert.equal(seen[0].interactive, false, "an automatic capture never waits for a person");
  assert.ok(Number(seen[0].maxWaitMs) > 0 && Number(seen[0].maxWaitMs) <= 20_000, "and never waits long");
});

test("run: a link to a media file is saved straight from this device", async () => {
  const calls: Calls = [];
  const outcome = await runner(fakeClient({}, calls)).tryDownload(file);
  assert.equal(outcome.used, true);
  assert.deepEqual(calls, ["detect", "link https://cdn.example/clip.mp4"]);
});

test("run: no helper means the server, and the helper is looked for once", async () => {
  const calls: Calls = [];
  const device = runner(fakeClient({ hello: null }, calls));
  assert.deepEqual(await device.tryDownload(video), { used: false, reason: "helper-missing" });
  assert.deepEqual(await device.tryDownload(video), { used: false, reason: "helper-missing" });
  assert.equal(calls.filter((c) => c === "detect").length, 1, "the answer is remembered");
  assert.equal(device.state(), "missing");
});

test("run: an older helper that cannot run unattended is not used", async () => {
  const calls: Calls = [];
  const device = runner(fakeClient({ hello: { version: "1.0.0", features: { direct: true, hls: true, dash: false }, excludes: [] } }, calls));
  assert.deepEqual(await device.tryDownload(video), { used: false, reason: "helper-missing" });
  assert.equal(device.state(), "outdated");
  assert.equal(calls.some((c) => c.startsWith("capture")), false, "an old helper would leave a window waiting for a click");
});

test("run: requests the device cannot deliver exactly never touch the helper", async () => {
  const calls: Calls = [];
  const device = runner(fakeClient({}, calls));
  for (const want of [{ ...video, quality: "720" }, { ...audio, embedCover: true }, { ...video, url: "https://youtu.be/x" }] as DeviceWant[]) {
    assert.equal((await device.tryDownload(want)).used, false);
  }
  assert.deepEqual(calls, [], "not even a look for the helper");
  assert.equal((await runner(fakeClient({}, calls), FIREFOX).tryDownload(video)).used, false);
  assert.deepEqual(calls, [], "unsupported browsers neither");
});

test("run: a page with nothing, several things, or the wrong thing falls back without saving", async () => {
  const cases: [string, unknown, string][] = [
    ["nothing", { sessionId: "s", status: "none", title: "", candidates: [] }, "nothing-found"],
    ["two videos", { sessionId: "s", status: "ready", title: "", candidates: [clip(), clip({ id: "c2" })] }, "ambiguous"],
    ["a webm", { sessionId: "s", status: "ready", title: "", candidates: [clip({ ext: "webm", output: "webm" })] }, "not-as-asked"],
  ];
  for (const [name, captured, reason] of cases) {
    const calls: Calls = [];
    const outcome = await runner(fakeClient({ capture: async () => captured }, calls)).tryDownload(video);
    assert.deepEqual(outcome, { used: false, reason }, name);
    assert.equal(calls.some((c) => c.startsWith("download")), false, `${name}: nothing is saved`);
  }
});

test("run: any helper failure falls back instead of reaching the person", async () => {
  const failures: [string, Partial<Parameters<typeof fakeClient>[0]>][] = [
    ["capture refused", { capture: async () => { throw new DeviceHelperError("The helper could not open that page."); } }],
    ["capture timed out", { capture: async () => { throw new DeviceHelperError("The enV device helper did not respond."); } }],
    ["download failed", { download: async () => { throw new DeviceHelperError("403"); } }],
    ["download saved nothing", { download: async () => ({ files: [] }) }],
    ["link failed", { downloadLink: async () => { throw new DeviceHelperError("403"); } }],
    ["detect threw", { hello: "throw" }],
  ];
  for (const [name, script] of failures) {
    const want = name.startsWith("link") ? file : video;
    const outcome = await runner(fakeClient(script)).tryDownload(want);
    assert.equal(outcome.used, false, name);
  }
});

test("run: cancelling stops everything instead of falling back", async () => {
  const abort = () => Object.assign(new Error("Cancelled."), { name: "AbortError" });
  await assert.rejects(runner(fakeClient({ capture: async () => { throw abort(); } })).tryDownload(video), { name: "AbortError" });
  await assert.rejects(runner(fakeClient({ download: async () => { throw abort(); } })).tryDownload(video), { name: "AbortError" });
  const controller = new AbortController();
  const calls: Calls = [];
  const device = runner(fakeClient({ capture: async () => { controller.abort(); return { sessionId: "s", status: "ready", title: "", candidates: [clip()] }; } }, calls));
  await assert.rejects(device.tryDownload(video, { signal: controller.signal }), { name: "AbortError" });
  assert.equal(calls.some((c) => c.startsWith("download")), false, "a cancelled download is not started");
});

test("run: progress from the helper reaches the caller", async () => {
  const seen: unknown[] = [];
  const device = runner(fakeClient({ download: async (_s, _c, o) => { (o.onProgress as (p: unknown) => void)({ status: "downloading", progress: 0.5, received: 6, total: 12 }); return { files: [{ filename: "a.mp4", bytes: 12 }] }; } }));
  await device.tryDownload(video, { onProgress: (p) => seen.push(p) });
  assert.deepEqual(seen, [{ status: "downloading", progress: 0.5, received: 6, total: 12 }]);
});
