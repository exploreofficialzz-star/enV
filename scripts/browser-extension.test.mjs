import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import {
  classifyResponse, candidateKey, rankCandidates, suggestFilename, isSafeCaptureTarget, isExcludedHost, humanSize, candidateLabel, MIN_DIRECT_BYTES,
} from "../apps/browser-extension/src/capture-core.js";
import { parseHls, parseAttributes, chooseVariant, ivFor, containerFor, downloadMediaPlaylist, resolvePlaylist, variantNeedsSeparateAudio } from "../apps/browser-extension/src/hls.js";

const BIG = String(MIN_DIRECT_BYTES * 10);

test("video and audio files are detected from their content type or extension", () => {
  assert.deepEqual(classifyResponse({ url: "https://cdn.example/v/clip.mp4?sig=1", status: 200, contentType: "video/mp4", contentLength: BIG }), { kind: "direct", mediaType: "video", mime: "video/mp4", ext: "mp4", size: Number(BIG) });
  assert.equal(classifyResponse({ url: "https://cdn.example/a/song", status: 200, contentType: "audio/mpeg", contentLength: BIG }).mediaType, "audio");
  assert.equal(classifyResponse({ url: "https://cdn.example/a/song.mp3", status: 200, contentType: "application/octet-stream", contentLength: BIG }).mediaType, "audio", "generic binary type, media extension");
  assert.equal(classifyResponse({ url: "https://cdn.example/blob", status: 200, contentType: "application/octet-stream", contentLength: BIG }), null, "unknown binary is not guessed at");
});

test("streams are recognised as playlists, and their pieces are ignored", () => {
  assert.equal(classifyResponse({ url: "https://cdn.example/live/master.m3u8?t=1", status: 200, contentType: "application/vnd.apple.mpegurl" }).kind, "hls");
  assert.equal(classifyResponse({ url: "https://cdn.example/p", status: 200, contentType: "application/x-mpegURL; charset=utf-8" }).kind, "hls");
  assert.equal(classifyResponse({ url: "https://cdn.example/manifest.mpd", status: 200, contentType: "application/dash+xml" }).kind, "dash");
  for (const url of ["https://cdn.example/seg-1.ts", "https://cdn.example/a/chunk.m4s", "https://cdn.example/s.vtt", "https://cdn.example/clip.mp4?bytestart=0&byteend=900000"]) {
    assert.equal(classifyResponse({ url, status: 200, contentType: "video/mp4", contentLength: BIG }), null, url);
  }
  assert.equal(classifyResponse({ url: "https://cdn.example/x", status: 200, contentType: "video/mp2t" }), null);
});

test("tiny files, errors, ads and excluded sites are not offered", () => {
  assert.equal(classifyResponse({ url: "https://cdn.example/beep.mp3", status: 200, contentType: "audio/mpeg", contentLength: "12000" }), null);
  assert.equal(classifyResponse({ url: "https://cdn.example/v.mp4", status: 403, contentType: "video/mp4", contentLength: BIG }), null);
  assert.equal(classifyResponse({ url: "https://securepubads.g.doubleclick.net/v.mp4", status: 200, contentType: "video/mp4", contentLength: BIG }), null);
  assert.equal(classifyResponse({ url: "https://rr1---sn.googlevideo.com/videoplayback?x=1", status: 200, contentType: "video/mp4", contentLength: BIG }), null);
  assert.equal(isExcludedHost("www.youtube.com"), true);
  assert.equal(isExcludedHost("notyoutube.com"), false);
});

test("a ranged response reports the size of the whole file", () => {
  const c = classifyResponse({ url: "https://cdn.example/v.mp4", status: 206, contentType: "video/mp4", contentLength: "1024", contentRange: "bytes 0-1023/5000000" });
  assert.equal(c.size, 5000000);
});

test("the same file with a rotating signature appears once, largest video first", () => {
  const a = { kind: "direct", url: "https://c.example/v.mp4?sig=1", size: 5e6, mediaType: "video", ext: "mp4" };
  const b = { ...a, url: "https://c.example/v.mp4?sig=2" };
  assert.equal(candidateKey(a), candidateKey(b));
  const ranked = rankCandidates([
    { kind: "direct", mediaType: "audio", size: 4e6, seenAt: 1 }, { kind: "dash", seenAt: 2 }, { kind: "direct", mediaType: "video", size: 9e6, seenAt: 3 }, { kind: "hls", seenAt: 4 },
  ]);
  assert.deepEqual(ranked.map((c) => c.kind + (c.mediaType || "")), ["hls", "directvideo", "directaudio", "dash"]);
});

test("file names are safe and never empty", () => {
  assert.equal(suggestFilename('My: "cool" video / part 2?', "mp4"), "My cool video part 2.mp4");
  assert.equal(suggestFilename("", "ts"), "enV-media.ts");
  assert.equal(suggestFilename("..\\..\\evil", "mp4"), "evil.mp4");
  assert.equal(suggestFilename("x".repeat(400), "mp4").length, 110 + 4);
  assert.equal(suggestFilename("clip", "mp4;rm"), "clip.mp4rm");
  assert.equal(humanSize(5 * 1024 * 1024), "5.0 MB");
  assert.equal(candidateLabel({ kind: "direct", mediaType: "video", ext: "mp4" }), "Video MP4");
});

test("capture targets must be public web pages", () => {
  for (const bad of ["file:///etc/passwd", "ftp://example.com/x", "javascript:alert(1)", "http://localhost:3000/", "http://127.0.0.1/", "http://192.168.1.1/admin", "http://10.0.0.5/", "http://172.20.0.1/", "http://169.254.169.254/latest", "http://[::1]/", "http://[fd00::1]/", "http://[::ffff:127.0.0.1]/", "http://router/", "http://printer.local/", "http://2130706433/", "http://0x7f000001/", "https://user:pw@example.com/", "https://www.youtube.com/watch?v=x", "not a url"]) {
    assert.equal(isSafeCaptureTarget(bad).ok, false, bad);
  }
  for (const good of ["https://example.com/watch/1", "http://203.0.113.9/v", "https://vimeo.com/123", "https://sub.site.co.uk/a?b=c"]) {
    assert.equal(isSafeCaptureTarget(good).ok, true, good);
  }
  assert.equal(isSafeCaptureTarget("http://127.0.0.1:8080/", { allowLocal: true }).ok, true, "tests and development only");
  assert.equal(isSafeCaptureTarget("https://youtu.be/x", { allowLocal: true }).ok, false, "excluded sites stay excluded");
});

const MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"
low/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2",AUDIO="aud"
hi/index.m3u8
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",DEFAULT=YES,URI="audio/en.m3u8"
`;

test("attributes with quoted commas are parsed", () => {
  assert.deepEqual(parseAttributes('BANDWIDTH=1,CODECS="a,b",NAME="x y"'), { BANDWIDTH: "1", CODECS: "a,b", NAME: "x y" });
});

test("a master playlist lists variants and separate audio, and the best one is chosen", () => {
  const master = parseHls(MASTER, "https://cdn.example/v/master.m3u8");
  assert.equal(master.type, "master");
  assert.deepEqual(master.variants.map((v) => [v.url, v.height]), [["https://cdn.example/v/low/index.m3u8", 360], ["https://cdn.example/v/hi/index.m3u8", 720]]);
  assert.equal(chooseVariant(master.variants).height, 720);
  assert.equal(chooseVariant(master.variants, { maxHeight: 480 }).height, 360);
  assert.equal(chooseVariant(master.variants, { maxHeight: 144 }).height, 360, "falls back rather than returning nothing");
  assert.equal(master.audio[0].url, "https://cdn.example/v/audio/en.m3u8");
  assert.equal(variantNeedsSeparateAudio(master.variants[1], master.audio), true);
  assert.equal(variantNeedsSeparateAudio(master.variants[0], master.audio), false);
});

test("a media playlist keeps order, init sections, byte ranges and encryption", () => {
  const media = parseHls(`#EXTM3U
#EXT-X-VERSION:6
#EXT-X-MEDIA-SEQUENCE:7
#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x000102030405060708090a0b0c0d0e0f
#EXT-X-MAP:URI="init.mp4",BYTERANGE="720@0"
#EXTINF:4.0,
#EXT-X-BYTERANGE:1000@720
file.mp4
#EXTINF:4.0,
#EXT-X-BYTERANGE:500
file.mp4
#EXT-X-ENDLIST`, "https://cdn.example/m/index.m3u8");
  assert.equal(media.type, "media");
  assert.equal(media.live, false);
  assert.equal(media.duration, 8);
  assert.deepEqual(media.segments.map((s) => [s.seq, s.byteRange]), [[7, { start: 720, length: 1000 }], [8, { start: 1720, length: 500 }]]);
  assert.equal(media.segments[0].key.url, "https://cdn.example/m/key.bin");
  assert.equal(media.segments[0].map.url, "https://cdn.example/m/init.mp4");
  assert.deepEqual([...ivFor(media.segments[0])], Array.from({ length: 16 }, (_, i) => i));
  assert.deepEqual([...ivFor({ seq: 258, key: {} })], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2], "IV defaults to the sequence number");
  assert.equal(containerFor(media), "mp4");
  assert.equal(containerFor(media, { audioOnly: true }), "m4a");
  assert.equal(containerFor({ segments: [{ url: "https://x/1.ts" }] }), "ts");
  assert.equal(containerFor({ segments: [{ url: "https://x/1.aac" }] }), "aac");
});

test("live streams and DRM are identified, not downloaded", async () => {
  const live = parseHls("#EXTM3U\n#EXTINF:4,\na.ts\n#EXTINF:4,\nb.ts", "https://x.example/l.m3u8");
  assert.equal(live.live, true);
  await assert.rejects(downloadMediaPlaylist(live, { fetchImpl: async () => { throw new Error("must not fetch"); } }), /live stream/);
  const drm = parseHls('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://k",KEYFORMAT="com.apple.streamingkeydelivery"\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST', "https://x.example/d.m3u8");
  assert.match(drm.drm, /SAMPLE-AES/);
  await assert.rejects(downloadMediaPlaylist(drm, { fetchImpl: async () => { throw new Error("must not fetch"); } }), /protected/);
  const keyformat = parseHls('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="x",KEYFORMAT="urn:uuid:edef8ba9"\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST', "https://x.example/d.m3u8");
  assert.match(keyformat.drm, /key format/);
  assert.throws(() => parseHls("<html>nope</html>", "https://x"), /not an HLS/);
});

async function withServer(handler, run) {
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((r) => server.on("listening", r));
  try { await run(`http://127.0.0.1:${server.address().port}`); } finally { server.close(); }
}

test("segments are fetched in parallel, decrypted and joined in playlist order", async () => {
  const plain = Array.from({ length: 6 }, (_, i) => crypto.randomBytes(1000 + i * 37));
  const key = crypto.randomBytes(16);
  const encrypted = plain.map((p, i) => { const iv = Buffer.alloc(16); iv.writeUInt32BE(i, 12); const c = crypto.createCipheriv("aes-128-cbc", key, iv); return Buffer.concat([c.update(p), c.final()]); });
  const hits = []; let active = 0; let peak = 0;
  await withServer(async (req, res) => {
    hits.push(req.url);
    if (req.url === "/key.bin") { res.writeHead(200); return res.end(key); }
    const m = /^\/s(\d+)\.ts$/.exec(req.url);
    if (!m) { res.writeHead(404); return res.end(); }
    active += 1; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 25));
    active -= 1;
    res.writeHead(200); res.end(encrypted[Number(m[1])]);
  }, async (base) => {
    const media = parseHls(`#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n${plain.map((_, i) => `#EXTINF:4,\ns${i}.ts`).join("\n")}\n#EXT-X-ENDLIST`, `${base}/index.m3u8`);
    const progress = [];
    const out = await downloadMediaPlaylist(media, { onProgress: (p) => progress.push(p.done) });
    assert.equal(out.ext, "ts");
    assert.deepEqual(Buffer.concat(out.parts), Buffer.concat(plain));
    assert.equal(hits.filter((u) => u === "/key.bin").length, 1, "the key is fetched once");
    assert.ok(peak > 1 && peak <= 4, `bounded parallelism, peak=${peak}`);
    assert.equal(progress.at(-1), 6);
  });
});

test("a flaky segment is retried, and a permanent failure is reported", async () => {
  let attempts = 0;
  await withServer((req, res) => {
    if (req.url === "/a.ts") { attempts += 1; if (attempts < 3) { res.writeHead(503); return res.end(); } res.writeHead(200); return res.end("AAAA"); }
    res.writeHead(404); res.end();
  }, async (base) => {
    const ok = parseHls(`#EXTM3U\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST`, `${base}/i.m3u8`);
    assert.equal(Buffer.concat((await downloadMediaPlaylist(ok)).parts).toString(), "AAAA");
    assert.equal(attempts, 3);
    const bad = parseHls(`#EXTM3U\n#EXTINF:4,\nmissing.ts\n#EXT-X-ENDLIST`, `${base}/i.m3u8`);
    await assert.rejects(downloadMediaPlaylist(bad, { signal: undefined }), /could not be fetched \(HTTP 404\)/);
  });
});

test("byte-range fMP4 segments and the init section are assembled", async () => {
  const file = crypto.randomBytes(3000);
  await withServer((req, res) => {
    const range = /bytes=(\d+)-(\d+)/.exec(req.headers.range || "");
    if (!range) { res.writeHead(200); return res.end(file); }
    res.writeHead(206); res.end(file.subarray(Number(range[1]), Number(range[2]) + 1));
  }, async (base) => {
    const media = parseHls(`#EXTM3U\n#EXT-X-MAP:URI="f.mp4",BYTERANGE="100@0"\n#EXTINF:4,\n#EXT-X-BYTERANGE:1000@100\nf.mp4\n#EXTINF:4,\n#EXT-X-BYTERANGE:1000\nf.mp4\n#EXT-X-ENDLIST`, `${base}/i.m3u8`);
    const out = await downloadMediaPlaylist(media);
    assert.equal(out.ext, "mp4");
    assert.deepEqual(Buffer.concat(out.parts), file.subarray(0, 2100));
  });
});

test("a master playlist is followed to its best variant", async () => {
  await withServer((req, res) => {
    if (req.url === "/master.m3u8") { res.writeHead(200, { "content-type": "application/vnd.apple.mpegurl" }); return res.end(MASTER); }
    if (req.url === "/hi/index.m3u8") { res.writeHead(200); return res.end("#EXTM3U\n#EXTINF:4,\ns.ts\n#EXT-X-ENDLIST"); }
    res.writeHead(404); res.end();
  }, async (base) => {
    const { media, variant } = await resolvePlaylist(`${base}/master.m3u8`);
    assert.equal(variant.height, 720);
    assert.equal(media.segments.length, 1);
  });
});
