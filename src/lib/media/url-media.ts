// @ts-nocheck
import { mediaErrorMessage } from "@/lib/media/shared-media";
export type UrlMediaProvider = "generic" | "web" | "youtube" | "tiktok" | "facebook" | "instagram" | "x" | "audiomack" | "soundcloud" | "bandcamp" | "mixcloud" | "audius" | "jamendo" | "hearthis" | "bandlab" | "boomplay" | "zingmp3" | "netease" | "yandex-music" | "archive" | "audioboom" | "reverbnation" | "soundclick" | "spreaker" | "podomatic" | "freesound";

// Keep these option lists identical to scripts/media/download-plan.mjs: the processor rejects anything else.
export const URL_MEDIA_AUDIO_FORMATS = ["mp3", "m4a", "aac", "opus", "ogg", "flac", "wav"] as const;
export const URL_MEDIA_VIDEO_FORMATS = ["mp4", "webm", "mkv"] as const;
export const URL_MEDIA_VIDEO_QUALITIES = ["best", "2160", "1440", "1080", "720", "480", "360", "240", "144"] as const;
export const URL_MEDIA_AUDIO_BITRATES = [64, 96, 128, 160, 192, 256, 320] as const;
export type UrlMediaAudioFormat = (typeof URL_MEDIA_AUDIO_FORMATS)[number];
export type UrlMediaVideoFormat = (typeof URL_MEDIA_VIDEO_FORMATS)[number];
export type UrlMediaVideoQuality = (typeof URL_MEDIA_VIDEO_QUALITIES)[number];
export type UrlMediaAudioBitrate = (typeof URL_MEDIA_AUDIO_BITRATES)[number];

export const URL_MEDIA_AUDIO_FORMAT_LABELS: Record<UrlMediaAudioFormat, string> = {
  mp3: "MP3 (works everywhere)",
  m4a: "M4A / AAC (Apple, small files)",
  aac: "AAC",
  opus: "Opus (best quality per size)",
  ogg: "OGG Vorbis",
  flac: "FLAC (lossless)",
  wav: "WAV (uncompressed)",
};

/** FLAC and WAV are lossless, so a bitrate does not apply to them. */
export function audioFormatUsesBitrate(format: string): boolean {
  return format !== "flac" && format !== "wav";
}

export interface UrlMediaRequest {
  url: string;
  provider?: UrlMediaProvider;
  format?: UrlMediaAudioFormat | UrlMediaVideoFormat | "best";
  audioOnly?: boolean;
  /** Video height cap ("best" keeps the highest available). Ignored for audio. */
  quality?: UrlMediaVideoQuality;
  /** kbps for lossy audio formats. */
  audioBitrate?: UrlMediaAudioBitrate;
  /** Embed the cover art into the audio file when the source offers it. */
  embedThumbnail?: boolean;
  maxBytes?: number;
}

export interface UrlMediaDownload {
  blob: Blob;
  /** File name chosen by the media service (already sanitised), when it sent one. */
  filename?: string;
  mime: string;
}

const AUDIO_FILE_EXTENSIONS = /\.(?:mp3|m4a|aac|wav|flac|ogg|oga|opus|aiff?|wma)$/i;
const VIDEO_FILE_EXTENSIONS = /\.(?:mp4|m4v|mov|mkv|webm|ogv|avi|mpe?g|3gp)$/i;

/** True when the link itself names an audio/video file; such files are saved as they are, not converted. */
export function isDirectMediaFileUrl(raw: string): boolean {
  try {
    const { pathname } = new URL(raw);
    return AUDIO_FILE_EXTENSIONS.test(pathname) || VIDEO_FILE_EXTENSIONS.test(pathname);
  } catch { return false; }
}

/** Reads the file name from a Content-Disposition header (RFC 6266 / 5987), without trusting it. */
export function filenameFromContentDisposition(header: string | null | undefined): string | undefined {
  if (!header) return undefined;
  let name: string | undefined;
  const encoded = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (encoded) {
    try { name = decodeURIComponent(encoded[1].trim()); } catch { name = undefined; }
  }
  if (!name) {
    const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(header);
    if (plain) name = (plain[1] ?? plain[2] ?? "").replace(/\\(.)/g, "$1").trim();
  }
  if (!name) return undefined;
  const clean = name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").replace(/^\.+/, "").trim().slice(0, 150);
  return clean || undefined;
}

/**
 * Preview deployments have different origins from envtools.store. Always
 * connect browser media requests through the active deployment's own API
 * instead of trying to fetch Render from the browser.
 */
export function getUrlMediaConfig() {
  return { endpoint: "/api/backend/url-media", configured: true };
}

function urlMediaFailure(payload: unknown, status: number): Error {
  const error = new Error(mediaErrorMessage(payload, status)) as Error & { code?: string; retryable?: boolean };
  if (payload && typeof payload === "object") {
    const body = payload as { code?: unknown; retryable?: unknown };
    if (typeof body.code === "string") error.code = body.code;
    if (typeof body.retryable === "boolean") error.retryable = body.retryable;
  }
  return error;
}

async function mediaRequest(endpoint: string, action: "info" | "download", payload: unknown, signal?: AbortSignal) {
  try {
    return await fetch(endpoint + "/" + action, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
      signal,
    });
  } catch (cause) {
    if (signal?.aborted || (cause instanceof Error && cause.name === "AbortError")) throw cause;
    throw new Error("The enV media API could not be reached from this deployment. Check its API connection and try again.");
  }
}

export async function downloadUrlMediaFile(
  request: UrlMediaRequest,
  signal?: AbortSignal,
  onProgress?: (value: number, detail?: { bytes: number; total?: number }) => void,
): Promise<UrlMediaDownload> {
  const { endpoint } = getUrlMediaConfig();
  if (!endpoint) throw new Error("No URL media service is configured.");
  const response = await mediaRequest(endpoint, "download", request, signal);
  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    let payload: unknown = raw;
    try { payload = JSON.parse(raw); } catch {}
    throw urlMediaFailure(payload, response.status);
  }
  const totalHeader = response.headers.get("content-length");
  const total = totalHeader ? Number(totalHeader) : undefined;
  const requestedLimit = Number(request.maxBytes);
  const maxBytes = Number.isFinite(requestedLimit) && requestedLimit > 0 ? requestedLimit : Infinity;
  const type = response.headers.get("content-type") || "application/octet-stream";
  const filename = filenameFromContentDisposition(response.headers.get("content-disposition"));
  if (/^(?:text\/html|application\/json|text\/plain)(?:;|$)/i.test(type)) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("The media service returned a page or an error response, not a downloadable media file.");
  }
  if (total != null && Number.isFinite(total) && total > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("The media exceeds the allowed download size.");
  }
  if (!response.body) {
    const blob = await response.blob();
    if (blob.size > maxBytes) throw new Error("The media exceeds the allowed download size.");
    onProgress?.(100, { bytes: blob.size, total });
    return { blob, filename, mime: type };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("The media exceeds the allowed download size.");
    }
    chunks.push(value);
    onProgress?.(total ? Math.min(100, (bytes / total) * 100) : 0, { bytes, total });
  }
  onProgress?.(100, { bytes, total: total ?? bytes });
  return { blob: new Blob(chunks, { type }), filename, mime: type };
}

/** Same download, for callers that only need the bytes (Music Studio keeps using this). */
export async function downloadUrlMedia(
  request: UrlMediaRequest,
  signal?: AbortSignal,
  onProgress?: (value: number, detail?: { bytes: number; total?: number }) => void,
) {
  return (await downloadUrlMediaFile(request, signal, onProgress)).blob;
}


export interface UrlMediaFormatInfo {
  formatId: string;
  ext: string;
  resolution?: string;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  filesize?: number;
  note?: string;
}

export interface UrlMediaPlaylistEntry {
  id?: string;
  title: string;
  uploader?: string;
  album?: string;
  releaseYear?: string;
  duration?: number;
  thumbnail?: string;
  webpageUrl: string;
}

export interface UrlMediaInfo {
  provider: UrlMediaProvider;
  id?: string;
  title: string;
  uploader?: string;
  album?: string;
  releaseYear?: string;
  duration?: number;
  thumbnail?: string;
  webpageUrl?: string;
  isPlaylist?: boolean;
  entries?: UrlMediaPlaylistEntry[];
  truncated?: boolean;
  live?: boolean;
  /** Site/extractor that resolved the link, e.g. "Youtube" or "Vimeo". */
  extractor?: string;
  /** Video heights the source offers, highest first. */
  availableHeights?: number[];
  hasAudio?: boolean;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  formats: UrlMediaFormatInfo[];
}

export async function inspectUrlMedia(url: string, provider?: UrlMediaProvider, signal?: AbortSignal, options: { includePlaylist?: boolean } = {}): Promise<UrlMediaInfo> {
  const { endpoint } = getUrlMediaConfig();
  if (!endpoint) throw new Error("No URL media service is configured.");
  const response = await mediaRequest(endpoint, "info", { url, provider, includePlaylist: options.includePlaylist ?? false }, signal);
  const raw = await response.text().catch(() => "");
  let payload: unknown = raw;
  try { payload = JSON.parse(raw); } catch {}
  if (!response.ok) throw urlMediaFailure(payload, response.status);
  if (!payload || typeof payload !== "object") throw new Error("URL media service returned an invalid metadata response.");
  return payload as UrlMediaInfo;
}
