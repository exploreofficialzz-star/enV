/* global chrome */
/**
 * End-to-end test of the enV device helper in a real Chromium with the extension loaded.
 *
 * A local fixture site stands in for "any website": a plain video file, a file that is only served with the page's
 * Referer, an AES-128 encrypted HLS stream (including one whose sound is a separate rendition), a page that only
 * loads its media after a click, and a page on a host the helper must stay out of. The test drives the helper the way
 * enV does (through the page bridge) and the way a person does (through the popup), and checks the saved bytes.
 *
 * Skipped when Playwright or Chromium is not installed (it is not a dependency of the app).
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION_SOURCE = path.resolve(here, "../apps/browser-extension");

async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, "playwright", "/opt/node22/lib/node_modules/playwright/index.mjs"].filter(Boolean);
  for (const candidate of candidates) {
    try { return await import(candidate); } catch { /* try the next one */ }
  }
  return null;
}

const playwright = await loadPlaywright();
const chromiumInstalled = (() => { try { return Boolean(playwright?.chromium.executablePath()) && fs.existsSync(playwright.chromium.executablePath()); } catch { return false; } })();
const skip = !playwright ? "Playwright is not installed" : !chromiumInstalled ? "Chromium is not installed for Playwright" : false;

const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const rand = (n) => crypto.randomBytes(n);

// ---- fixture data ---------------------------------------------------------------------------------------------
const files = {
  clip: rand(220_000),
  ref: rand(180_000),
  clicked: rand(150_000),
};
const key = rand(16);
const iv = rand(16);
const seg720 = [rand(70_000), rand(70_000), rand(70_000)];
const seg360 = [rand(65_000), rand(65_000)];
const encrypt = (plain) => { const c = crypto.createCipheriv("aes-128-cbc", key, iv); return Buffer.concat([c.update(plain), c.final()]); };
const seg720Encrypted = seg720.map(encrypt);
const audioSegs = [rand(62_000), rand(62_000)];
const videoOnlySegs = [rand(64_000), rand(64_000)];

let server; let port; let origin; let mediaOrigin;
const requestLog = [];

function playlist(lines) { return `${lines.join("\n")}\n`; }

function serve(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  requestLog.push({ path: p, host: req.headers.host, referer: req.headers.referer || "", origin: req.headers.origin || "" });
  const pageOrigin = `http://127.0.0.1:${port}`;
  const refererOk = (req.headers.referer || "") === `${pageOrigin}/`;
  const originOk = !req.headers.origin || req.headers.origin === pageOrigin;
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "range" };
  const send = (status, headers, body) => { res.writeHead(status, { ...cors, ...headers }); res.end(body); };
  const file = (bytes, type = "video/mp4") => {
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    if (range) {
      const start = Number(range[1]); const end = range[2] ? Number(range[2]) : bytes.length - 1;
      return send(206, { "content-type": type, "content-range": `bytes ${start}-${end}/${bytes.length}`, "content-length": end - start + 1, "accept-ranges": "bytes" }, bytes.subarray(start, end + 1));
    }
    return send(200, { "content-type": type, "content-length": bytes.length, "accept-ranges": "bytes" }, bytes);
  };

  if (p === "/env") return send(200, { "content-type": "text/html" }, `<!doctype html><title>enV</title><script>
    window.events = [];
    addEventListener("message", (e) => { if (e.source === window && e.data && e.data.source === "env-helper") window.events.push(e.data); });
    window.call = (type, payload) => new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const on = (e) => { const d = e.data; if (e.source === window && d && d.source === "env-helper" && d.id === id && d.type === type + ".result") { removeEventListener("message", on); resolve(d.payload); } };
      addEventListener("message", on); postMessage({ source: "env-web", id, type, payload }, location.origin);
      window.lastId = id;
    });
  </script>`);
  if (p === "/client.mjs") {
    // The real web client, with its type annotations removed, served to the page the way a bundler would.
    const source = fs.readFileSync(path.resolve(here, "../src/lib/media/device-helper.ts"), "utf8");
    return send(200, { "content-type": "text/javascript" }, stripTypeScriptTypes(source));
  }
  if (p === "/env-client") return send(200, { "content-type": "text/html" }, `<!doctype html><title>enV client</title><script type="module">
    import { createDeviceHelperClient } from "/client.mjs";
    window.client = createDeviceHelperClient();
    window.ready = true;
  </script>`);
  if (p === "/page-direct") return send(200, { "content-type": "text/html" }, `<!doctype html><title>Direct clip</title><video src="${mediaOrigin}/media/clip.mp4" autoplay muted></video>`);
  if (p === "/page-ref") return send(200, { "content-type": "text/html" }, `<!doctype html><title>Locked clip</title><video src="${mediaOrigin}/media/ref.mp4" autoplay muted></video>`);
  if (p === "/page-click") return send(200, { "content-type": "text/html" }, `<!doctype html><title>Click clip</title><button id="go">Start</button><script>
    document.getElementById("go").onclick = () => { const v = document.createElement("video"); v.src = "${mediaOrigin}/media/clicked.mp4"; v.muted = true; document.body.append(v); v.play().catch(() => {}); };</script>`);
  if (p === "/page-hls" || p === "/page-hls-audio") {
    const base = `${mediaOrigin}/${p === "/page-hls" ? "hls" : "hlsa"}`;
    return send(200, { "content-type": "text/html" }, `<!doctype html><title>Stream page</title><script>
      (async () => {
        const text = async (u) => (await fetch(u)).text();
        await text("${base}/master.m3u8");
        const media = await text("${base}/${p === "/page-hls" ? "v720.m3u8" : "video.m3u8"}");
        const first = media.split("\\n").find((l) => l && !l.startsWith("#"));
        await fetch(new URL(first, "${base}/").href).then((r) => r.arrayBuffer());
      })();</script>`);
  }
  if (p === "/page-live") return send(200, { "content-type": "text/html" }, `<!doctype html><title>Live</title><script>
    fetch("${mediaOrigin}/live/media.m3u8").then((r) => r.text());</script>`);
  if (p === "/live/media.m3u8") return send(200, { "content-type": "application/vnd.apple.mpegurl" }, playlist(["#EXTM3U", "#EXT-X-TARGETDURATION:4", "#EXT-X-MEDIA-SEQUENCE:100", "#EXTINF:4.0,", "live-100.ts", "#EXTINF:4.0,", "live-101.ts"]));
  if (p === "/media/clip.mp4") return file(files.clip);
  if (p === "/media/clicked.mp4") return file(files.clicked);
  if (p === "/media/ref.mp4") return refererOk ? file(files.ref) : send(403, { "content-type": "text/plain" }, "referer required");

  if (p.startsWith("/hls/")) {
    if (!originOk) return send(403, {}, "origin");
    const name = p.slice(5);
    const type = "application/vnd.apple.mpegurl";
    if (name === "master.m3u8") return send(200, { "content-type": type }, playlist(["#EXTM3U", "#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720", "v720.m3u8", "#EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=640x360", "v360.m3u8"]));
    if (name === "v720.m3u8") return send(200, { "content-type": type }, playlist(["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-TARGETDURATION:4", "#EXT-X-MEDIA-SEQUENCE:0", `#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x${iv.toString("hex")}`, ...seg720.flatMap((_, i) => ["#EXTINF:4.0,", `s720-${i}.ts`]), "#EXT-X-ENDLIST"]));
    if (name === "v360.m3u8") return send(200, { "content-type": type }, playlist(["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-TARGETDURATION:4", ...seg360.flatMap((_, i) => ["#EXTINF:4.0,", `s360-${i}.ts`]), "#EXT-X-ENDLIST"]));
    if (name === "key.bin") return refererOk ? send(200, { "content-type": "application/octet-stream" }, key) : send(403, {}, "referer");
    const m = /^s(720|360)-(\d+)\.ts$/.exec(name);
    if (m) {
      if (!refererOk) return send(403, {}, "referer");
      return send(200, { "content-type": "video/mp2t" }, m[1] === "720" ? seg720Encrypted[Number(m[2])] : seg360[Number(m[2])]);
    }
  }
  if (p.startsWith("/hlsa/")) {
    if (!originOk) return send(403, {}, "origin");
    const name = p.slice(6);
    const type = "application/vnd.apple.mpegurl";
    if (name === "master.m3u8") return send(200, { "content-type": type }, playlist(["#EXTM3U", '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",DEFAULT=YES,URI="audio.m3u8"', '#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720,AUDIO="aud"', "video.m3u8"]));
    if (name === "video.m3u8") return send(200, { "content-type": type }, playlist(["#EXTM3U", "#EXT-X-TARGETDURATION:4", ...videoOnlySegs.flatMap((_, i) => ["#EXTINF:4.0,", `v-${i}.ts`]), "#EXT-X-ENDLIST"]));
    if (name === "audio.m3u8") return send(200, { "content-type": type }, playlist(["#EXTM3U", "#EXT-X-TARGETDURATION:4", ...audioSegs.flatMap((_, i) => ["#EXTINF:4.0,", `a-${i}.aac`]), "#EXT-X-ENDLIST"]));
    const v = /^v-(\d+)\.ts$/.exec(name); if (v) return send(200, { "content-type": "video/mp2t" }, videoOnlySegs[Number(v[1])]);
    const a = /^a-(\d+)\.aac$/.exec(name); if (a) return send(200, { "content-type": "audio/aac" }, audioSegs[Number(a[1])]);
  }
  return send(404, { "content-type": "text/plain" }, "not found");
}

// ---- browser --------------------------------------------------------------------------------------------------
let context; let sw; let extensionId; let downloadsDir; let tempRoot;

async function waitFor(fn, { timeout = 20_000, step = 150, label = "condition" } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, step));
  }
}

function savedFiles() {
  return fs.readdirSync(downloadsDir).map((name) => ({ name, bytes: fs.readFileSync(path.join(downloadsDir, name)) }));
}
const savedHashes = () => new Set(savedFiles().map((f) => sha(f.bytes)));
const snapshot = () => new Set(savedFiles().map((f) => f.name));
/** Hashes of files saved since `before`, so one test cannot pass on another test's file. */
const freshHashes = (before) => new Set(savedFiles().filter((f) => !before.has(f.name)).map((f) => sha(f.bytes)));
const downloadItems = () => sw.evaluate(async () => (await chrome.downloads.search({})).map((d) => ({ url: d.url, state: d.state })));

async function openEnv() {
  const page = await context.newPage();
  await page.goto(`${origin}/env`);
  return page;
}

test.before(async () => {
  if (skip) return;
  server = http.createServer(serve);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
  origin = `http://127.0.0.1:${port}`;
  mediaOrigin = `http://localhost:${port}`;

  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "env-ext-e2e-"));
  const extDir = path.join(tempRoot, "ext");
  fs.cpSync(EXTENSION_SOURCE, extDir, { recursive: true });
  // The production manifest only lets enV's own origin use the bridge. The test copy adds the local fixture origin.
  const manifestPath = path.join(extDir, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.content_scripts[0].matches.push("http://127.0.0.1/*");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  downloadsDir = path.join(tempRoot, "downloads");
  fs.mkdirSync(downloadsDir);
  context = await playwright.chromium.launchPersistentContext(path.join(tempRoot, "profile"), {
    channel: "chromium", headless: true, downloadsPath: downloadsDir,
    args: ["--headless=new", `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, "--host-resolver-rules=MAP www.youtube.com 127.0.0.1", "--autoplay-policy=no-user-gesture-required"],
  });
  sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 15_000 });
  extensionId = new URL(sw.url()).host;
});

test.after(async () => {
  if (skip) return;
  await context?.close().catch(() => undefined);
  await new Promise((resolve) => server?.close(resolve));
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

const setDev = (value, timings) => sw.evaluate(async ({ value, timings }) => { await chrome.storage.local.set({ devMode: value, devTimings: timings || { waitMs: 7000, quietMs: 800, minMs: 300, interactiveMs: 30000 } }); }, { value, timings });

test("the helper stays out of pages that are not enV, unless the development switch is on", { skip }, async () => {
  await setDev(false);
  const page = await openEnv();
  const refused = await page.evaluate(() => window.call("hello", {}));
  assert.equal(refused.ok, false);
  assert.match(refused.error, /not allowed/i);
  await setDev(true);
  const allowed = await page.evaluate(() => window.call("hello", {}));
  assert.equal(allowed.ok, true);
  assert.equal(allowed.features.hls, true);
  assert.deepEqual(allowed.excludes, ["youtube"]);
  await page.close();
});

test("enV can capture a page's video and save it on this device", { skip }, async () => {
  await setDev(true);
  const page = await openEnv();
  const started = await page.evaluate((url) => window.call("capture.start", { url, title: "My clip" }), `${origin}/page-direct`);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(started.status, "ready");
  assert.equal(started.candidates.length, 1);
  assert.equal(started.candidates[0].kind, "direct");
  assert.equal(JSON.stringify(started).includes("/media/clip.mp4"), false, "media links must not be handed to the web page");

  const before = snapshot();
  const done = await page.evaluate(([sessionId, candidateId]) => window.call("capture.download", { sessionId, candidateId, title: "My clip" }), [started.sessionId, started.candidates[0].id]);
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.ok(freshHashes(before).has(sha(files.clip)), "the saved file must match the source bytes");
  assert.ok((await downloadItems()).some((d) => d.url.endsWith("/media/clip.mp4")), "a plain file is streamed straight to disk by the browser");
  await page.close();
});

test("a file that is only served with the page's Referer is fetched with it", { skip }, async () => {
  await setDev(true);
  const page = await openEnv();
  const started = await page.evaluate((url) => window.call("capture.start", { url, title: "Locked clip" }), `${origin}/page-ref`);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(started.candidates.length, 1);
  const before = snapshot();
  const logStart = requestLog.length;
  const done = await page.evaluate(([sessionId, candidateId]) => window.call("capture.download", { sessionId, candidateId, title: "Locked clip" }), [started.sessionId, started.candidates[0].id]);
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.ok(freshHashes(before).has(sha(files.ref)), "the locked file must be saved intact");
  const during = requestLog.slice(logStart).filter((r) => r.path === "/media/ref.mp4");
  assert.ok(during.some((r) => r.referer === ""), "the helper first tries the plain request");
  assert.ok(during.some((r) => r.referer === `${origin}/`), "and then repeats it with the page's Referer");
  assert.ok((await downloadItems()).some((d) => d.url.startsWith("blob:")), "the locked file is joined in the helper and saved from there");
  await page.close();
});

test("an encrypted HLS stream is decrypted and joined on this device, picking the best quality", { skip }, async () => {
  await setDev(true);
  const page = await openEnv();
  const started = await page.evaluate((url) => window.call("capture.start", { url, title: "Stream" }), `${origin}/page-hls`);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(started.status, "ready");
  const streams = started.candidates.filter((c) => c.kind === "hls");
  assert.equal(streams.length, 1, `per-quality playlists must be folded into the master playlist: ${JSON.stringify(started.candidates)}`);
  assert.equal(streams[0].detail.includes("720p"), true, streams[0].detail);
  assert.equal(streams[0].output, "ts", "the result reports the file a save would produce");
  assert.equal(streams[0].separateAudio, false);

  const before = snapshot();
  const done = await page.evaluate(([sessionId, candidateId]) => window.call("capture.download", { sessionId, candidateId, title: "Stream" }), [started.sessionId, streams[0].id]);
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.ok(freshHashes(before).has(sha(Buffer.concat(seg720))), "decrypted stream must equal the original segments in order");
  const segmentLoads = requestLog.filter((r) => r.path.startsWith("/hls/s720-") && r.referer === `${origin}/`);
  assert.ok(segmentLoads.length >= 3, "segments must have been requested with the page's Referer");
  assert.equal(requestLog.some((r) => r.origin.startsWith("chrome-extension://")), false, "the helper must present the page's Origin, never its own");
  await page.close();
});

test("a stream whose sound is a separate rendition is saved as a video file and an audio file", { skip }, async () => {
  await setDev(true);
  const page = await openEnv();
  const started = await page.evaluate((url) => window.call("capture.start", { url, title: "Split stream" }), `${origin}/page-hls-audio`);
  assert.equal(started.ok, true, JSON.stringify(started));
  const stream = started.candidates.find((c) => c.kind === "hls");
  assert.ok(stream, JSON.stringify(started.candidates));
  assert.equal(stream.separateAudio, true, "a stream with its sound in a separate rendition says so before anything is saved");
  const before = snapshot();
  const done = await page.evaluate(([sessionId, candidateId]) => window.call("capture.download", { sessionId, candidateId, title: "Split stream" }), [started.sessionId, stream.id]);
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.equal(done.files.length, 2);
  assert.match(done.note || "", /separate file/i);
  const fresh = freshHashes(before);
  assert.ok(fresh.has(sha(Buffer.concat(videoOnlySegs))), "video part saved");
  assert.ok(fresh.has(sha(Buffer.concat(audioSegs))), "audio part saved");
  await page.close();
});

test("a page that only loads its media after a click keeps its window open and reports the result when it appears", { skip }, async () => {
  await setDev(true, { waitMs: 2500, quietMs: 600, minMs: 200, interactiveMs: 30000 });
  const page = await openEnv();
  const started = await page.evaluate((url) => window.call("capture.start", { url, title: "Click clip" }), `${origin}/page-click`);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(started.status, "needs-interaction");
  assert.equal(started.candidates.length, 0);

  const popup = await waitFor(() => context.pages().find((p) => p.url().endsWith("/page-click")), { label: "the capture window" });
  await popup.click("#go");
  const update = await waitFor(async () => (await page.evaluate(() => window.events.find((e) => e.type === "capture.update"))) || null, { label: "capture.update" });
  assert.equal(update.payload.status, "ready");
  assert.equal(update.payload.candidates.length, 1);
  assert.equal(update.payload.candidates[0].kind, "direct");

  const before = snapshot();
  const done = await page.evaluate(([sessionId, candidateId]) => window.call("capture.download", { sessionId, candidateId, title: "Click clip" }), [update.payload.sessionId, update.payload.candidates[0].id]);
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.ok(freshHashes(before).has(sha(files.clicked)));
  await waitFor(() => !context.pages().some((p) => p.url().endsWith("/page-click")), { label: "capture window closed" });
  await page.close();
});

test("an automatic capture never waits for a person: a page that needs a click ends quickly with nothing, and its window closes", { skip }, async () => {
  await setDev(true, { waitMs: 2500, quietMs: 600, minMs: 200, interactiveMs: 30000 });
  const page = await openEnv();
  const startedAt = Date.now();
  const started = await page.evaluate((url) => window.call("capture.start", { url, title: "Click clip", interactive: false, maxWaitMs: 3000 }), `${origin}/page-click`);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(started.status, "none");
  assert.equal(started.candidates.length, 0);
  assert.ok(Date.now() - startedAt < 15_000, "it must not keep waiting");
  await waitFor(() => !context.pages().some((p) => p.url().endsWith("/page-click")), { label: "capture window closed" });
  // The wait is capped no matter what the page asks for.
  const capped = await page.evaluate((url) => window.call("capture.start", { url, interactive: false, maxWaitMs: 10 * 60 * 1000 }), `${origin}/page-click`);
  assert.equal(capped.status, "none");
  await page.close();
});

test("a link to a media file is saved straight from this device, without opening a page", { skip }, async () => {
  await setDev(true);
  const page = await openEnv();
  const windowsBefore = context.pages().length;
  const before = snapshot();
  const done = await page.evaluate((url) => window.call("direct.download", { url, title: "Direct link" }), `${mediaOrigin}/media/clip.mp4`);
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.equal(done.files.length, 1);
  assert.ok(freshHashes(before).has(sha(files.clip)), "the saved file must match the source bytes");
  assert.equal(context.pages().length, windowsBefore, "no capture window is opened for a direct link");
  assert.equal(JSON.stringify(done).includes("/media/clip.mp4"), false, "the media link is not handed back to the page");

  // A link the device cannot fetch fails cleanly and saves nothing, so enV's server can take over.
  const beforeLocked = snapshot();
  const locked = await page.evaluate((url) => window.call("direct.download", { url }), `${mediaOrigin}/media/ref.mp4`);
  assert.equal(locked.ok, false);
  assert.equal(freshHashes(beforeLocked).size, 0, "a failed save leaves no file behind");

  // Not a media file, not public, or a site the helper stays out of.
  const page404 = await page.evaluate((url) => window.call("direct.download", { url }), `${mediaOrigin}/not-a-video.html`);
  assert.equal(page404.ok, false);
  const youtube = await page.evaluate(() => window.call("direct.download", { url: "https://www.youtube.com/watch?v=abc" }));
  assert.equal(youtube.ok, false);
  const local = await page.evaluate(() => window.call("direct.download", { url: "file:///etc/passwd" }));
  assert.equal(local.ok, false);
  await page.close();
});

test("a live stream is listed but cannot be saved, and the reason is shown", { skip }, async () => {
  await setDev(true, { waitMs: 3500, quietMs: 600, minMs: 200, interactiveMs: 10000 });
  const page = await openEnv();
  const started = await page.evaluate((url) => window.call("capture.start", { url, title: "Live" }), `${origin}/page-live`);
  assert.equal(started.ok, true, JSON.stringify(started));
  const live = started.candidates.find((c) => c.kind === "hls");
  assert.ok(live, JSON.stringify(started));
  assert.match(live.disabled || "", /live stream/i);
  const refused = await page.evaluate(([sessionId, candidateId]) => window.call("capture.download", { sessionId, candidateId }), [started.sessionId, live.id]);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /live stream/i);
  await page.close();
});

test("enV cannot point the helper at YouTube or at a page that is not public", { skip }, async () => {
  await setDev(false);
  await setDev(true);
  const page = await openEnv();
  const youtube = await page.evaluate(() => window.call("capture.start", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }));
  assert.equal(youtube.ok, false);
  assert.match(youtube.error, /does not capture from this site/i);
  const bad = await page.evaluate(() => window.call("capture.start", { url: "file:///etc/passwd" }));
  assert.equal(bad.ok, false);
  const unknown = await page.evaluate(() => window.call("capture.download", { sessionId: "nope", candidateId: "nope" }));
  assert.equal(unknown.ok, false);
  await page.close();
});

test("the popup lists media on the current tab and saves it; excluded sites list nothing", { skip }, async () => {
  await setDev(true);
  const tab = await context.newPage();
  await tab.goto(`${origin}/page-direct`);
  const tabId = await waitFor(async () => (await sw.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id, `${origin}/page-direct`)) || null, { label: "tab id" });
  await waitFor(async () => (await sw.evaluate((id) => (self.__envHelper.tabs.get(id)?.candidates.length || 0), tabId)) > 0, { label: "sniffed media" });

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html?tab=${tabId}`);
  await popup.waitForSelector(".item button");
  assert.match(await popup.textContent("#content"), /Video MP4/);
  const before = snapshot();
  await popup.click(".item button");
  await waitFor(() => freshHashes(before).size > 0, { label: "saved file" });
  assert.ok(freshHashes(before).has(sha(files.clip)));
  await waitFor(async () => /Saved/.test(await popup.textContent("#content")), { label: "popup shows saved" });

  const excluded = await context.newPage();
  const mediaRequestsBefore = requestLog.filter((r) => r.path === "/media/clip.mp4").length;
  await excluded.goto(`http://www.youtube.com:${port}/page-direct`);
  await waitFor(() => requestLog.filter((r) => r.path === "/media/clip.mp4").length > mediaRequestsBefore, { label: "the excluded page to request media" });
  const excludedTabId = await sw.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id, `http://www.youtube.com/*`);
  const state = await popup.evaluate((id) => chrome.runtime.sendMessage({ type: "popup.state", tabId: id }), excludedTabId);
  assert.equal(state.excluded, true);
  assert.deepEqual(state.candidates, []);
  await Promise.all([tab.close(), popup.close(), excluded.close()]);
});

test("the enV web client (src/lib/media/device-helper.ts) works against the real helper", { skip }, async () => {
  await setDev(true);
  const page = await context.newPage();
  await page.goto(`${origin}/env-client`);
  await page.waitForFunction(() => window.ready === true);

  const hello = await page.evaluate(() => window.client.detect(2000));
  assert.ok(hello, "the client finds the helper");
  assert.equal(hello.features.hls, true);

  const result = await page.evaluate((url) => window.client.capture(url, { title: "Client clip" }), `${origin}/page-direct`);
  assert.equal(result.status, "ready");
  assert.equal(result.candidates.length, 1);

  const before = snapshot();
  const progress = [];
  await page.exposeFunction("recordProgress", (p) => progress.push(p));
  const saved = await page.evaluate(([sessionId, candidateId]) => window.client.download(sessionId, candidateId, { title: "Client clip", onProgress: (p) => window.recordProgress(p) }), [result.sessionId, result.candidates[0].id]);
  assert.equal(saved.files.length, 1);
  assert.ok(freshHashes(before).has(sha(files.clip)));

  // And a stream, through the same client.
  const stream = await page.evaluate((url) => window.client.capture(url, { title: "Client stream" }), `${origin}/page-hls`);
  const hls = stream.candidates.find((c) => c.kind === "hls");
  const beforeStream = snapshot();
  await page.evaluate(([sessionId, candidateId]) => window.client.download(sessionId, candidateId, { title: "Client stream" }), [stream.sessionId, hls.id]);
  assert.ok(freshHashes(beforeStream).has(sha(Buffer.concat(seg720))));

  // A site the helper stays out of is refused through the client too.
  const refused = await page.evaluate(() => window.client.capture("https://www.youtube.com/watch?v=abc").then(() => "no error", (e) => e.name + ": " + e.message));
  assert.match(refused, /DeviceHelperError: .*does not capture/i);
  await page.close();
});

test("a page cannot make the helper do more than the fixed list of requests", { skip }, async () => {
  await setDev(true);
  const page = await openEnv();
  const result = await page.evaluate(() => new Promise((resolve) => {
    const id = "probe-1";
    const timer = setTimeout(() => resolve("ignored"), 800);
    addEventListener("message", (e) => { if (e.data && e.data.source === "env-helper" && e.data.id === id) { clearTimeout(timer); resolve(e.data); } });
    postMessage({ source: "env-web", id, type: "popup.state", payload: {} }, location.origin);
  }));
  assert.equal(result, "ignored");
  await page.close();
});
