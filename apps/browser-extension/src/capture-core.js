/**
 * Pure detection and naming logic for the enV device helper. No browser APIs, so it is unit-tested in Node
 * (scripts/browser-extension.test.mjs) and shared by the background worker, popup and bridge.
 *
 * Everything here runs on the user's own device. Nothing is sent to an enV server.
 */

const VIDEO_EXT = new Set(["mp4", "m4v", "mov", "webm", "mkv", "ogv", "3gp", "mpg", "mpeg", "avi", "flv"]);
const AUDIO_EXT = new Set(["mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "weba", "wma", "aif", "aiff"]);
/** Pieces of a stream, not a file a person wants. They are fetched through their playlist instead. */
const SEGMENT_EXT = new Set(["ts", "m4s", "cmfv", "cmfa", "cmft", "vtt", "webvtt", "srt", "key", "m4f"]);
const SEGMENT_MIME = new Set(["video/mp2t", "audio/mp2t", "video/iso.segment", "audio/iso.segment", "text/vtt"]);
const HLS_MIME = new Set(["application/vnd.apple.mpegurl", "application/x-mpegurl"]);
const GENERIC_BINARY_MIME = new Set(["application/octet-stream", "binary/octet-stream", "application/force-download", ""]);

/** Sites whose terms or store policies rule out device capture; the helper stays out of them entirely. */
const EXCLUDED_HOSTS = ["youtube.com", "youtu.be", "youtube-nocookie.com", "googlevideo.com", "ytimg.com", "music.youtube.com"];
const AD_HOSTS = ["doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com", "imasdk.googleapis.com", "adsystem.com", "adnxs.com", "moatads.com", "scorecardresearch.com", "taboola.com", "outbrain.com", "adform.net", "criteo.com"];
export const MIN_DIRECT_BYTES = 60_000;

const hostMatches = (host, list) => list.some((name) => host === name || host.endsWith(`.${name}`));

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, ""); } catch { return ""; }
}

export function isExcludedHost(host) { return hostMatches(String(host || "").toLowerCase(), EXCLUDED_HOSTS); }

export function extensionOf(url) {
  try {
    const name = new URL(url).pathname.split("/").pop() || "";
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  } catch { return ""; }
}

function parseSize({ status, contentLength, contentRange }) {
  if (status === 206 && contentRange) {
    const total = /\/(\d+)\s*$/.exec(contentRange);
    return total ? Number(total[1]) : undefined;
  }
  const n = Number(contentLength);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Decide whether one network response is something a person could save.
 * @returns {null | { kind: "direct" | "hls" | "dash", mediaType: "video" | "audio" | "unknown", mime: string, ext: string, size?: number }}
 */
export function classifyResponse({ url, status, contentType = "", contentLength, contentRange }) {
  if (status && status !== 200 && status !== 206) return null;
  const host = hostOf(url);
  if (!host || hostMatches(host, AD_HOSTS) || isExcludedHost(host)) return null;
  const mime = String(contentType).split(";")[0].trim().toLowerCase();
  const ext = extensionOf(url);
  const size = parseSize({ status, contentLength, contentRange });

  if (ext === "m3u8" || HLS_MIME.has(mime)) return { kind: "hls", mediaType: "unknown", mime, ext: "m3u8" };
  if (ext === "mpd" || mime === "application/dash+xml") return { kind: "dash", mediaType: "unknown", mime, ext: "mpd" };
  if (SEGMENT_EXT.has(ext) || SEGMENT_MIME.has(mime)) return null;
  try {
    const query = new URL(url).searchParams;
    if (query.has("bytestart") || query.has("byteend") || query.has("sq")) return null;
  } catch { return null; }

  const isMediaMime = mime.startsWith("video/") || mime.startsWith("audio/") || mime === "application/ogg";
  const isMediaExt = VIDEO_EXT.has(ext) || AUDIO_EXT.has(ext);
  if (!(isMediaMime || (GENERIC_BINARY_MIME.has(mime) && isMediaExt))) return null;
  if (size !== undefined && size < MIN_DIRECT_BYTES) return null;
  const mediaType = mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : VIDEO_EXT.has(ext) ? "video" : AUDIO_EXT.has(ext) ? "audio" : "unknown";
  return { kind: "direct", mediaType, mime, ext: ext || (mime.split("/")[1] || "bin").replace(/[^a-z0-9]/g, ""), size };
}

/** Same file served with a rotating signature in the query string must show up once. */
export function candidateKey(candidate) {
  try {
    const u = new URL(candidate.url);
    return `${candidate.kind}|${u.origin}${u.pathname}`;
  } catch { return `${candidate.kind}|${candidate.url}`; }
}

export function scoreCandidate(candidate) {
  const base = candidate.kind === "hls" ? 90 : candidate.kind === "direct" ? (candidate.mediaType === "audio" ? 70 : 80) : 10;
  return base + (candidate.size ? Math.log10(candidate.size) : 0);
}

export function rankCandidates(list) {
  return [...list].sort((a, b) => scoreCandidate(b) - scoreCandidate(a) || (b.seenAt || 0) - (a.seenAt || 0));
}

export function humanSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function candidateLabel(candidate) {
  if (candidate.kind === "hls") return "Stream (HLS)";
  if (candidate.kind === "dash") return "Stream (DASH, not supported yet)";
  const type = candidate.mediaType === "audio" ? "Audio" : candidate.mediaType === "video" ? "Video" : "Media";
  return `${type} ${String(candidate.ext || "").toUpperCase()}`.trim();
}

/** A file name that is safe on every platform and never reveals more than the page title. */
export function suggestFilename(title, ext, fallback = "enV-media") {
  // eslint-disable-next-line no-control-regex
  const clean = String(title || "").replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 110).trim();
  const safeExt = String(ext || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
  return `${clean || fallback}${safeExt ? `.${safeExt}` : ""}`;
}

function isPrivateIPv4(parts) {
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/**
 * Pages that enV asks the helper to open must be public web pages. The helper runs inside the person's
 * network, so it must never be steerable at their router, a LAN device or a local service.
 * (A public name that resolves to a private address cannot be detected from here; the helper only opens
 * the page like a normal tab and returns media links, never page content.)
 */
export function isSafeCaptureTarget(raw, { allowLocal = false } = {}) {
  let u;
  try { u = new URL(raw); } catch { return { ok: false, reason: "That is not a valid link." }; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, reason: "Only http and https links can be captured." };
  if (u.username || u.password) return { ok: false, reason: "Links with a username or password are not supported." };
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isExcludedHost(host)) return { ok: false, reason: "The device helper does not capture from this site." };
  if (allowLocal) return { ok: true };
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home.arpa")) return { ok: false, reason: "Local addresses cannot be captured." };
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) return isPrivateIPv4(v4.slice(1).map(Number)) ? { ok: false, reason: "Local addresses cannot be captured." } : { ok: true };
  if (host.includes(":")) {
    const mapped = /^::ffff:(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
    if (mapped) return isPrivateIPv4(mapped.slice(1).map(Number)) ? { ok: false, reason: "Local addresses cannot be captured." } : { ok: true };
    return /^(::1?|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i.test(host) ? { ok: false, reason: "Local addresses cannot be captured." } : { ok: true };
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return { ok: false, reason: "Local addresses cannot be captured." };
  if (!host.includes(".")) return { ok: false, reason: "Local addresses cannot be captured." };
  return { ok: true };
}
