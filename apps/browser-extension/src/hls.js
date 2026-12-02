/**
 * HLS (.m3u8) parsing and a segment downloader. Pure JavaScript with injected fetch/crypto so it is
 * unit-tested in Node and runs unchanged in the extension's offscreen document.
 *
 * Supported: master and media playlists, VOD playlists, AES-128 encryption, fMP4 init sections (EXT-X-MAP),
 * byte ranges. Not supported (reported, never silently skipped): live streams and DRM (SAMPLE-AES, FairPlay,
 * Widevine/PlayReady key formats). The helper does not break DRM.
 */

export function parseAttributes(line) {
  const attrs = {};
  const re = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/g;
  let match;
  while ((match = re.exec(line))) attrs[match[1]] = match[3] !== undefined ? match[3] : match[2];
  return attrs;
}

const resolve = (ref, base) => { try { return new URL(ref, base).toString(); } catch { return ""; } };

export function parseHls(text, baseUrl) {
  const lines = String(text || "").replace(/^﻿/, "").split(/\r?\n/).map((l) => l.trim());
  if (lines[0] !== "#EXTM3U") throw new Error("This is not an HLS playlist.");

  if (lines.some((l) => l.startsWith("#EXT-X-STREAM-INF"))) {
    const variants = []; const audio = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.startsWith("#EXT-X-STREAM-INF:")) {
        const a = parseAttributes(line.slice(18));
        let j = i + 1;
        while (j < lines.length && (!lines[j] || lines[j].startsWith("#"))) j += 1;
        const url = resolve(lines[j] || "", baseUrl);
        if (!url) continue;
        const res = /^(\d+)x(\d+)$/.exec(a.RESOLUTION || "");
        variants.push({
          url, bandwidth: Number(a.BANDWIDTH) || 0, codecs: a.CODECS || "", audioGroup: a.AUDIO || "",
          width: res ? Number(res[1]) : undefined, height: res ? Number(res[2]) : undefined,
        });
        i = j;
      } else if (line.startsWith("#EXT-X-MEDIA:")) {
        const a = parseAttributes(line.slice(13));
        if (a.TYPE === "AUDIO" && a.URI) audio.push({ groupId: a["GROUP-ID"] || "", name: a.NAME || "", language: a.LANGUAGE || "", isDefault: a.DEFAULT === "YES", url: resolve(a.URI, baseUrl) });
      }
    }
    return { type: "master", variants, audio };
  }

  const segments = [];
  let seq = 0; let key = null; let map = null; let endList = false; let playlistType = ""; let pendingRange = null; let drm = "";
  let lastRangeEnd = new Map(); let duration = 0; let nextDuration = 0;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) seq = Number(line.slice(22)) || 0;
    else if (line.startsWith("#EXT-X-PLAYLIST-TYPE:")) playlistType = line.slice(21).trim();
    else if (line === "#EXT-X-ENDLIST") endList = true;
    else if (line.startsWith("#EXT-X-KEY:")) {
      const a = parseAttributes(line.slice(11));
      const method = (a.METHOD || "NONE").toUpperCase();
      const format = (a.KEYFORMAT || "identity").toLowerCase();
      if (method === "NONE") key = null;
      else if (method === "AES-128" && format === "identity") key = { method, url: resolve(a.URI || "", baseUrl), iv: a.IV || "" };
      else { drm = method === "AES-128" ? `key format ${format}` : method; key = null; }
    } else if (line.startsWith("#EXT-X-MAP:")) {
      const a = parseAttributes(line.slice(11));
      map = { url: resolve(a.URI || "", baseUrl), byteRange: parseRange(a.BYTERANGE, null) };
    } else if (line.startsWith("#EXT-X-BYTERANGE:")) pendingRange = line.slice(17).trim();
    else if (line.startsWith("#EXTINF:")) nextDuration = Number.parseFloat(line.slice(8)) || 0;
    else if (!line.startsWith("#")) {
      const url = resolve(line, baseUrl);
      if (!url) continue;
      const byteRange = parseRange(pendingRange, lastRangeEnd.get(url));
      if (byteRange) lastRangeEnd.set(url, byteRange.start + byteRange.length);
      pendingRange = null;
      segments.push({ url, seq, duration: nextDuration, key, map, byteRange });
      duration += nextDuration; nextDuration = 0; seq += 1;
    }
  }
  const live = !endList && playlistType !== "VOD";
  return { type: "media", segments, endList, live, drm, duration };
}

function parseRange(value, previousEnd) {
  if (!value) return null;
  const m = /^(\d+)(?:@(\d+))?$/.exec(String(value).trim());
  if (!m) return null;
  const length = Number(m[1]);
  const start = m[2] !== undefined ? Number(m[2]) : previousEnd ?? 0;
  return { start, length };
}

/** Picks the playlist variant to download: the best bandwidth, or the best one not above `maxHeight`. */
export function chooseVariant(variants, { maxHeight } = {}) {
  if (!variants.length) return null;
  const within = maxHeight ? variants.filter((v) => !v.height || v.height <= maxHeight) : variants;
  // Nothing fits under the cap: take the smallest stream, the closest to what was asked for.
  if (!within.length) return [...variants].sort((a, b) => a.bandwidth - b.bandwidth)[0];
  return [...within].sort((a, b) => b.bandwidth - a.bandwidth)[0];
}

/** Whether a variant carries audio inside its own segments (no separate rendition to fetch). */
export function variantNeedsSeparateAudio(variant, audio) {
  if (!variant.audioGroup) return false;
  return audio.some((r) => r.groupId === variant.audioGroup && r.url && r.url !== variant.url);
}

export function ivFor(segment) {
  const hex = segment.key?.iv;
  const out = new Uint8Array(16);
  if (hex) {
    const clean = hex.replace(/^0x/i, "").padStart(32, "0");
    for (let i = 0; i < 16; i += 1) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  let n = BigInt(segment.seq);
  for (let i = 15; i >= 0; i -= 1) { out[i] = Number(n & 0xffn); n >>= 8n; }
  return out;
}

/** File extension for the assembled stream, by what the segments are. */
export function containerFor(media, { audioOnly = false } = {}) {
  const first = media.segments[0];
  const ext = (() => { try { return new URL(first?.url || "").pathname.split(".").pop().toLowerCase(); } catch { return ""; } })();
  if (first?.map || ["m4s", "mp4", "cmfv", "cmfa", "m4a", "m4v"].includes(ext)) return audioOnly ? "m4a" : "mp4";
  if (ext === "aac") return "aac";
  if (ext === "mp3") return "mp3";
  return "ts";
}

async function fetchBytes(fetchImpl, url, { range, signal, retries = 3, headers } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal?.aborted) throw new Error("Cancelled.");
    try {
      const init = { signal, credentials: "include", headers: { ...(headers || {}), ...(range ? { Range: `bytes=${range.start}-${range.start + range.length - 1}` } : {}) } };
      const response = await fetchImpl(url, init);
      if (!(response.status === 200 || response.status === 206)) throw new Error(`HTTP ${response.status}`);
      let bytes = new Uint8Array(await response.arrayBuffer());
      // A server that ignores Range returns the whole file; cut the wanted slice out of it.
      if (range && response.status === 200) bytes = bytes.slice(range.start, range.start + range.length);
      return bytes;
    } catch (error) {
      lastError = error;
      if (signal?.aborted) throw new Error("Cancelled.");
      if (attempt < retries) await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
    }
  }
  throw new Error(`A part of the stream could not be fetched (${lastError?.message || "network error"}).`);
}

/**
 * Downloads every segment of a media playlist, decrypts AES-128 and returns the pieces in order.
 * @returns {Promise<{ parts: Uint8Array[], bytes: number, ext: string }>}
 */
export async function downloadMediaPlaylist(media, { fetchImpl = fetch, subtle = globalThis.crypto?.subtle, concurrency = 4, onProgress, signal, headers, audioOnly = false } = {}) {
  if (media.live) throw new Error("This is a live stream. Live streams can only be saved after they end.");
  if (media.drm) throw new Error(`This stream is protected (${media.drm}). enV cannot save protected streams.`);
  if (!media.segments.length) throw new Error("The stream has no segments to download.");

  const keyCache = new Map();
  const getKey = async (url) => {
    if (!keyCache.has(url)) keyCache.set(url, fetchBytes(fetchImpl, url, { signal, headers }).then((raw) => subtle.importKey("raw", raw, "AES-CBC", false, ["decrypt"])));
    return keyCache.get(url);
  };

  const jobs = [];
  const initSeen = new Set();
  media.segments.forEach((segment, index) => {
    if (segment.map && !initSeen.has(segment.map.url + JSON.stringify(segment.map.byteRange))) {
      initSeen.add(segment.map.url + JSON.stringify(segment.map.byteRange));
      jobs.push({ order: jobs.length, init: segment.map, segment: null });
    }
    jobs.push({ order: jobs.length, init: null, segment, index });
  });

  const results = new Array(jobs.length);
  let next = 0; let done = 0; let bytes = 0;
  const worker = async () => {
    while (true) {
      const job = jobs[next]; next += 1;
      if (!job) return;
      let data;
      if (job.init) data = await fetchBytes(fetchImpl, job.init.url, { range: job.init.byteRange, signal, headers });
      else {
        data = await fetchBytes(fetchImpl, job.segment.url, { range: job.segment.byteRange, signal, headers });
        if (job.segment.key) {
          const key = await getKey(job.segment.key.url);
          data = new Uint8Array(await subtle.decrypt({ name: "AES-CBC", iv: ivFor(job.segment) }, key, data));
        }
      }
      results[job.order] = data; bytes += data.byteLength; done += 1;
      onProgress?.({ done, total: jobs.length, bytes });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  return { parts: results, bytes, ext: containerFor(media, { audioOnly }) };
}

/** Fetches and parses a playlist URL, following a master playlist to the chosen variant. */
export async function resolvePlaylist(url, { fetchImpl = fetch, signal, headers, maxHeight, audioOnly = false } = {}) {
  const load = async (target) => {
    const res = await fetchImpl(target, { signal, credentials: "include", headers: headers || {} });
    if (!res.ok) throw new Error(`The playlist could not be loaded (HTTP ${res.status}).`);
    return parseHls(await res.text(), res.url || target);
  };
  const first = await load(url);
  if (first.type === "media") return { media: first, variant: null, audio: [] };
  if (!first.variants.length) throw new Error("The playlist lists no streams.");
  const variant = audioOnly && first.audio.length ? { url: (first.audio.find((r) => r.isDefault) || first.audio[0]).url, bandwidth: 0, codecs: "", audioGroup: "" } : chooseVariant(first.variants, { maxHeight });
  const media = await load(variant.url);
  return { media, variant, audio: first.audio, master: first };
}
