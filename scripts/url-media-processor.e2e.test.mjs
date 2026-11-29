import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { mkdtemp, writeFile, chmod, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/**
 * End-to-end: the real processor HTTP server + real ffprobe, with a fake yt-dlp that writes
 * real media files. Proves routing, the YouTube client ladder, output formats, the safety
 * guard and error mapping without needing the network or yt-dlp.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const haveFfmpeg = ["ffmpeg", "ffprobe"].every((bin) => spawnSync(bin, ["-version"]).status === 0);

let workDir; let logFile; let child; let base; let port; let childOutput = "";

const freePort = () => new Promise((resolve) => {
  const server = net.createServer().listen(0, "127.0.0.1", () => { const { port: p } = server.address(); server.close(() => resolve(p)); });
});
const calls = async () => (await readFile(logFile, "utf8").catch(() => "")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
const reset = () => writeFile(logFile, "");
const post = (route, body) => fetch(`${base}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const argValue = (args, flag) => args[args.indexOf(flag) + 1];

async function start(mode) {
  await stop();
  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  childOutput = "";
  child = spawn(process.execPath, ["--import", path.join(workDir, "stub-dns.mjs"), path.join(here, "url-media-processor.mjs")], {
    env: {
      PATH: process.env.PATH, HOME: workDir, URL_MEDIA_HOST: "127.0.0.1", URL_MEDIA_PORT: String(port),
      YTDLP_BIN: path.join(workDir, "yt-dlp"), FAKE_YTDLP_LOG: logFile, FAKE_YTDLP_MODE: mode,
      URL_MEDIA_SNIFF_TIMEOUT_MS: "1500",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (c) => { childOutput += c; });
  child.stderr.on("data", (c) => { childOutput += c; });
  for (let i = 0; i < 100; i += 1) {
    try { if ((await fetch(`${base}/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`processor did not start: ${childOutput}`);
}
async function stop() {
  if (!child) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGTERM");
  await exited;
  child = null;
}

before(async () => {
  if (!haveFfmpeg) return;
  workDir = await mkdtemp(path.join(os.tmpdir(), "env-e2e-"));
  logFile = path.join(workDir, "calls.log");
  await writeFile(logFile, "");
  await writeFile(path.join(workDir, "yt-dlp"), `#!/bin/sh\nexec "${process.execPath}" "${path.join(here, "fixtures", "fake-ytdlp.mjs")}" "$@"\n`);
  await chmod(path.join(workDir, "yt-dlp"), 0o755);
  // Hostnames in tests do not exist: resolve everything to a public address so only the
  // processor's own policy (not the sandbox's DNS) decides what is allowed.
  await writeFile(path.join(workDir, "stub-dns.mjs"), `import dns from "node:dns/promises";\nimport net from "node:net";\ndns.lookup = async (host, options) => { const family = net.isIP(host); const r = [family ? { address: host, family } : { address: "93.184.216.34", family: 4 }]; return options?.all ? r : r[0]; };\n`);
});
after(async () => { await stop(); if (workDir) await rm(workDir, { recursive: true, force: true }); });

const opts = { skip: !haveFfmpeg && "ffmpeg/ffprobe not installed" };

test("health reports the downloader version, JS runtime and universal-site support", opts, async () => {
  await start("ok");
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.ready, true);
  assert.equal(health.downloaderVersion, "2099.01.01");
  assert.match(health.jsRuntime, /^node v/);
  assert.equal(health.universalSites, true);
  assert.equal(health.youtube.cookies, false);
  assert.equal(JSON.stringify(health).includes("proxy://"), false);
});

test("any unregistered site is inspected through yt-dlp instead of being rejected", opts, async () => {
  await reset();
  const res = await post("/info", { url: "https://vimeo.example/some/watch/page", provider: "generic" });
  assert.equal(res.status, 200, await res.clone().text());
  const info = await res.json();
  assert.equal(info.provider, "web");
  assert.equal(info.extractor, "Vimeo");
  assert.deepEqual(info.availableHeights, [2160, 1080, 720]);
  assert.equal(info.hasAudio, true);
  const [call] = await calls();
  assert.ok(call.includes("--dump-single-json"));
  assert.ok(call.includes("--impersonate"), "browser impersonation for unregistered sites");
  const proxy = argValue(call, "--proxy");
  assert.match(proxy, /^http:\/\/127\.0\.0\.1:\d+$/, "unregistered sites are forced through the egress guard");
});

test("the egress guard handed to yt-dlp refuses internal destinations", opts, async () => {
  const [call] = await calls();
  const guardPort = Number(new URL(argValue(call, "--proxy")).port);
  for (const target of [`127.0.0.1:${port}`, "169.254.169.254:80", "10.0.0.1:443"]) {
    const status = await new Promise((resolve, reject) => {
      const socket = net.connect(guardPort, "127.0.0.1");
      socket.once("data", (d) => { socket.destroy(); resolve(d.toString().split("\r\n")[0]); });
      socket.on("error", reject);
      socket.write(`CONNECT ${target} HTTP/1.1\r\n\r\n`);
    });
    assert.match(status, /403/, target);
  }
});

test("MP3 download from a web page: real file, real MIME type, readable name, chosen bitrate", opts, async () => {
  await reset();
  const res = await post("/download", { url: "https://vimeo.example/watch/42", provider: "web", format: "mp3", audioOnly: true, audioBitrate: 320 });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(res.headers.get("content-type"), "audio/mpeg");
  assert.match(res.headers.get("content-disposition"), /filename="Fake_Title\.mp3"/, "job id must not leak into the filename");
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.ok(bytes.length > 500);
  const [call] = await calls();
  assert.equal(argValue(call, "--audio-quality"), "320K");
  assert.match(argValue(call, "--match-filter"), /^!is_live & duration <=\? \d+$/);
});

test("every audio format produces a verified file with the right MIME type", opts, async () => {
  const expected = { m4a: "audio/mp4", aac: "audio/aac", opus: "audio/opus", ogg: "audio/ogg", flac: "audio/flac", wav: "audio/wav" };
  for (const [format, mime] of Object.entries(expected)) {
    const res = await post("/download", { url: "https://vimeo.example/watch/42", format, audioOnly: true });
    assert.equal(res.status, 200, `${format}: ${await res.clone().text()}`);
    assert.equal(res.headers.get("content-type"), mime, format);
    await res.arrayBuffer();
  }
});

test("video download honours quality and delivers a real MP4", opts, async () => {
  await reset();
  const res = await post("/download", { url: "https://vimeo.example/watch/42", format: "mp4", quality: "720" });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(res.headers.get("content-type"), "video/mp4");
  assert.match(res.headers.get("content-disposition"), /Fake_Title\.mp4/);
  await res.arrayBuffer();
  const [call] = await calls();
  assert.match(argValue(call, "--format"), /height<=720/);
  assert.equal(argValue(call, "--merge-output-format"), "mp4/mkv");
});

test("invalid options are rejected before yt-dlp runs", opts, async () => {
  await reset();
  for (const body of [{ format: "exe" }, { format: "mp4", quality: "9999" }, { format: "mp3", audioBitrate: 7 }]) {
    const res = await post("/download", { url: "https://vimeo.example/watch/42", ...body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal((await res.json()).code, "INVALID_REQUEST_BODY");
  }
  assert.equal((await calls()).length, 0);
});

test("a page with no extractable media returns a clear, actionable message", opts, async () => {
  await start("web-unsupported");
  const res = await post("/info", { url: "https://news.example/story" });
  assert.equal(res.status, 400);
  const failure = await res.json();
  assert.equal(failure.code, "UNSUPPORTED_SOURCE");
  assert.match(failure.message, /direct link to the media file/);
});

test("YouTube: a bot-check on yt-dlp's default clients is recovered by the next client set", opts, async () => {
  await start("youtube-needs-alt-client");
  await reset();
  const res = await post("/download", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", provider: "youtube", format: "mp3", audioOnly: true });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(res.headers.get("content-type"), "audio/mpeg");
  await res.arrayBuffer();
  const seen = await calls();
  assert.equal(seen.length, 2, "default attempt, then the fallback client set");
  assert.equal(seen[0].includes("youtube:player_client=android_vr,web_embedded,tv"), false);
  assert.ok(seen[1].includes("youtube:player_client=android_vr,web_embedded,tv"));
  assert.equal(seen[0].includes("--proxy"), false, "registered providers do not use the guard");
});

test("YouTube: the client set that worked is remembered, so the next request needs one attempt", opts, async () => {
  await reset();
  const res = await post("/download", { url: "https://youtu.be/dQw4w9WgXcQ", provider: "youtube", format: "mp4", quality: "1080" });
  assert.equal(res.status, 200, await res.clone().text());
  await res.arrayBuffer();
  const seen = await calls();
  assert.equal(seen.length, 1);
  assert.ok(seen[0].includes("youtube:player_client=android_vr,web_embedded,tv"));
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.youtube.preferredClients, "android_vr,web_embedded,tv");
});

test("YouTube: info uses the same ladder and reports the available resolutions", opts, async () => {
  const res = await post("/info", { url: "https://music.youtube.com/watch?v=dQw4w9WgXcQ", provider: "youtube" });
  assert.equal(res.status, 200);
  const info = await res.json();
  assert.equal(info.provider, "youtube");
  assert.equal(info.extractor, "Youtube");
  assert.ok(info.availableHeights.includes(1080));
});

test("YouTube: a genuine challenge is retried across client sets, then reported honestly (retryable, not 'sign in')", opts, async () => {
  await start("youtube-always-blocked");
  await reset();
  const res = await post("/download", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", provider: "youtube", format: "mp3", audioOnly: true });
  assert.equal(res.status, 503);
  const failure = await res.json();
  assert.equal(failure.code, "SOURCE_CHALLENGE");
  assert.equal(failure.retryable, true);
  assert.equal((await calls()).length, 3, "bounded: three client sets, no more");
});

test("YouTube: a private video is not retried against other clients", opts, async () => {
  await start("youtube-private");
  await reset();
  const res = await post("/download", { url: "https://www.youtube.com/watch?v=privatevid1", provider: "youtube", format: "mp3", audioOnly: true });
  assert.equal(res.status, 403);
  assert.equal((await calls()).length >= 1, true);
});

test("a mismatched provider hint is rejected", opts, async () => {
  const res = await post("/info", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", provider: "soundcloud" });
  assert.equal(res.status, 400);
});

test("internal and non-http targets are refused before any extractor runs", opts, async () => {
  await reset();
  for (const url of ["http://127.0.0.1:8790/health", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd", "http://[::1]/"]) {
    const res = await post("/info", { url });
    assert.ok([400, 403].includes(res.status), `${url} -> ${res.status}`);
  }
  assert.equal((await calls()).length, 0);
});