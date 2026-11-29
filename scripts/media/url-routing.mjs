import { detectProvider } from "./provider-registry.mjs";

/**
 * Routing for the shared URL-media processor.
 *
 *  - direct: the URL path itself names a media file (audio, video or image). It is fetched
 *            by the hardened HTTP downloader, never by yt-dlp.
 *  - known:  a registered provider host (YouTube, SoundCloud, ...). Provider-specific
 *            cookies, proxies and client strategy apply.
 *  - web:    any other public http(s) page. yt-dlp's 1,700+ extractors and its generic
 *            HTML5/HLS/DASH extractor are tried, with all network egress forced through
 *            the public-address guard.
 */
export const UNIVERSAL_PROVIDER = "web";

export const DIRECT_AUDIO_EXTENSIONS = ["mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "aiff", "aif", "wma", "webm"];
export const DIRECT_VIDEO_EXTENSIONS = ["mp4", "m4v", "mov", "mkv", "ogv", "avi", "mpg", "mpeg", "3gp"];
// SVG is deliberately excluded: it is active content, not a safe passive image.
export const DIRECT_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "tif", "tiff"];

const EXTENSION_PATTERN = new RegExp(
  `\\.(?:${[...DIRECT_AUDIO_EXTENSIONS, ...DIRECT_VIDEO_EXTENSIONS, ...DIRECT_IMAGE_EXTENSIONS].join("|")})$`,
  "i",
);

export function hasDirectMediaExtension(pathname) {
  return EXTENSION_PATTERN.test(String(pathname || ""));
}

export function mediaKindForExtension(extension) {
  const ext = String(extension || "").toLowerCase().replace(/^\./, "");
  if (DIRECT_AUDIO_EXTENSIONS.includes(ext)) return ext === "webm" ? "video" : "audio";
  if (DIRECT_VIDEO_EXTENSIONS.includes(ext)) return "video";
  if (DIRECT_IMAGE_EXTENSIONS.includes(ext)) return "image";
  return "other";
}

export function parseHttpUrl(raw) {
  let url;
  try { url = new URL(String(raw || "").trim()); } catch { throw new Error("INVALID_URL: Enter a valid http(s) URL."); }
  if (!/^https?:$/.test(url.protocol)) throw new Error("INVALID_URL: Only http and https URLs are supported.");
  if (url.username || url.password) throw new Error("INVALID_URL: URLs that contain a username or password are not supported.");
  return url;
}

/**
 * @returns {{ url: URL, provider: string, route: "direct"|"known"|"web", directAudio: boolean }}
 *   `provider` is "generic" for direct files (historic name, kept for existing clients),
 *   a registered provider id, or "web" for the universal extractor path.
 */
export function classifyMediaUrl(raw, { universal = true } = {}) {
  const url = parseHttpUrl(raw);
  if (hasDirectMediaExtension(url.pathname)) {
    return { url, provider: "generic", route: "direct", directAudio: true };
  }
  const detected = detectProvider(url);
  if (detected !== "generic") return { url, provider: detected, route: "known", directAudio: false };
  if (!universal) return { url, provider: "generic", route: "direct", directAudio: false };
  return { url, provider: UNIVERSAL_PROVIDER, route: "web", directAudio: false };
}

/**
 * Older clients send provider "generic" for every unknown host; newer ones may send
 * "web". Both mean "whatever the server decides for an unregistered site".
 */
export function providerRequestMatches(requested, actual) {
  if (!requested) return true;
  const open = new Set(["generic", UNIVERSAL_PROVIDER]);
  if (open.has(requested) && open.has(actual)) return true;
  return requested === actual;
}