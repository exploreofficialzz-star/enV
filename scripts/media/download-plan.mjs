/**
 * Turns a download request (format, quality, audio bitrate) into the yt-dlp format
 * selector, sort order, post-processing and merge container. Kept pure so it can be
 * unit-tested without yt-dlp.
 */
/**
 * @typedef {Object} DownloadOptionsInput
 * @property {unknown} [format]
 * @property {unknown} [audioOnly]
 * @property {unknown} [quality]
 * @property {unknown} [audioBitrate]
 * @property {unknown} [embedThumbnail]
 *
 * @typedef {Object} ParsedDownloadOptions
 * @property {string} format
 * @property {boolean} audioOnly
 * @property {"best" | number} quality
 * @property {number} audioBitrate
 * @property {boolean} embedThumbnail
 *
 * @typedef {Object} DownloadPlan
 * @property {string} kind
 * @property {string} format
 * @property {string} formatArg
 * @property {string[]} sort
 * @property {string[]} post
 * @property {string | null} mergeFormat
 * @property {boolean} thumbnailEmbedded
 */
export const VIDEO_FORMATS = ["mp4", "webm", "mkv"];
export const AUDIO_FORMATS = ["mp3", "m4a", "aac", "opus", "ogg", "flac", "wav"];
export const ALL_FORMATS = new Set([...VIDEO_FORMATS, ...AUDIO_FORMATS, "best"]);
export const VIDEO_HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 240, 144];
export const AUDIO_BITRATES = [64, 96, 128, 160, 192, 256, 320];
export const DEFAULT_AUDIO_BITRATE = 192;

// Lossless/PCM targets have no bitrate; every other audio target is lossy.
const BITRATE_FORMATS = new Set(["mp3", "aac", "opus", "ogg", "m4a"]);

/** @param {string} message */
function requestError(message) {
  return new Error(`INVALID_REQUEST_BODY: ${message}`);
}

/** @param {unknown} value @returns {"best" | number} */
function parseQuality(value) {
  if (value == null || value === "" || String(value).toLowerCase() === "best") return "best";
  const height = Number(String(value).toLowerCase().replace(/p$/, ""));
  if (!VIDEO_HEIGHTS.includes(height)) throw requestError(`Unsupported video quality. Choose best or one of ${VIDEO_HEIGHTS.join(", ")}.`);
  return height;
}

/** @param {unknown} value @returns {number} */
function parseBitrate(value) {
  if (value == null || value === "") return DEFAULT_AUDIO_BITRATE;
  const bitrate = Number(String(value).toLowerCase().replace(/k(?:bps)?$/, ""));
  if (!AUDIO_BITRATES.includes(bitrate)) throw requestError(`Unsupported audio bitrate. Choose one of ${AUDIO_BITRATES.join(", ")} kbps.`);
  return bitrate;
}

/**
 * Validate untrusted request fields. Throws INVALID_REQUEST_BODY-prefixed errors.
 * @param {DownloadOptionsInput} [body]
 * @returns {ParsedDownloadOptions}
 */
export function parseDownloadOptions(body = {}) {
  const format = String(body.format ?? "mp4").toLowerCase();
  if (!ALL_FORMATS.has(format)) throw requestError("Unsupported output format.");
  const audioFormat = AUDIO_FORMATS.includes(format);
  const audioOnly = Boolean(body.audioOnly) || audioFormat;
  if (audioOnly && !audioFormat && format !== "best") throw requestError("Audio-only mode requires an audio format.");
  return {
    format,
    audioOnly,
    quality: audioOnly ? "best" : parseQuality(body.quality),
    audioBitrate: parseBitrate(body.audioBitrate),
    embedThumbnail: body.embedThumbnail === true,
  };
}

/** @param {"best" | number} quality */
function heightFilter(quality) {
  return quality === "best" ? "" : `[height<=${quality}]`;
}

/** @param {string} format @param {"best" | number} quality */
function videoSelector(format, quality) {
  const h = heightFilter(quality);
  if (format === "mp4") {
    // Prefer H.264 + AAC (plays everywhere), but never fail only because a source lacks them.
    return `bv*${h}[ext=mp4]+ba[ext=m4a]/bv*${h}+ba/b${h}[ext=mp4]/b${h}/b`;
  }
  if (format === "webm") return `bv*${h}[ext=webm]+ba[ext=webm]/bv*${h}+ba/b${h}[ext=webm]/b${h}/b`;
  return `bv*${h}+ba/b${h}/b`;
}

/**
 * @param {{ format: string, audioOnly: boolean, quality?: "best" | number, audioBitrate?: number, embedThumbnail?: boolean }} options
 * @returns {DownloadPlan}
 */
export function buildDownloadPlan({ format, audioOnly, quality = "best", audioBitrate = DEFAULT_AUDIO_BITRATE, embedThumbnail = false }) {
  if (audioOnly) {
    const post = [];
    let formatArg = "bestaudio/best";
    if (format === "m4a") formatArg = "bestaudio[ext=m4a]/bestaudio/best";
    else if (format === "opus") formatArg = "bestaudio[acodec=opus]/bestaudio/best";
    if (format !== "best") {
      post.push("--extract-audio", "--audio-format", format === "ogg" ? "vorbis" : format);
      if (BITRATE_FORMATS.has(format)) post.push("--audio-quality", `${audioBitrate}K`);
    }
    post.push("--embed-metadata");
    if (embedThumbnail && format !== "best") post.push("--embed-thumbnail", "--convert-thumbnails", "jpg");
    return {
      kind: "audio", format, formatArg, sort: [], post,
      mergeFormat: null, thumbnailEmbedded: Boolean(embedThumbnail && format !== "best"),
    };
  }
  const mergeFormat = format === "mp4" ? "mp4/mkv" : format === "webm" ? "webm/mkv" : format === "mkv" ? "mkv" : null;
  return {
    kind: "video", format, formatArg: videoSelector(format, quality),
    // Resolution first, then H.264/AAC so default MP4 output stays widely playable.
    sort: format === "mp4" ? ["--format-sort", "res,vcodec:h264,acodec:m4a"] : [],
    post: [], mergeFormat, thumbnailEmbedded: false,
  };
}

/**
 * Same plan without thumbnail embedding; used for the single automatic retry.
 * @param {DownloadPlan} plan
 * @returns {DownloadPlan}
 */
export function withoutThumbnail(plan) {
  const post = [];
  for (let i = 0; i < plan.post.length; i += 1) {
    if (plan.post[i] === "--embed-thumbnail") continue;
    if (plan.post[i] === "--convert-thumbnails") { i += 1; continue; }
    post.push(plan.post[i]);
  }
  return { ...plan, post, thumbnailEmbedded: false };
}

/** @param {DownloadPlan} plan @returns {string[]} */
export function planToYtdlpArgs(plan) {
  return [
    "--format", plan.formatArg,
    ...plan.sort,
    ...(plan.mergeFormat ? ["--merge-output-format", plan.mergeFormat] : []),
    ...plan.post,
  ];
}

/** @type {Record<string, string>} */
const MIME_BY_EXTENSION = {
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mkv: "video/x-matroska", mov: "video/quicktime",
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", opus: "audio/opus", ogg: "audio/ogg", oga: "audio/ogg",
  flac: "audio/flac", wav: "audio/wav", aiff: "audio/aiff", aif: "audio/aiff", wma: "audio/x-ms-wma",
};

/**
 * webm is audio when the user asked for audio only.
 * @param {unknown} extension
 * @param {string} [kind]
 * @returns {string}
 */
export function mimeForOutput(extension, kind = "video") {
  const ext = String(extension || "").toLowerCase().replace(/^\./, "");
  if (ext === "webm" && kind === "audio") return "audio/webm";
  return MIME_BY_EXTENSION[ext] || "application/octet-stream";
}

export const AUDIO_OUTPUT_EXTENSIONS = new Set(["mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "webm", "wma", "aiff", "aif"]);
export const VIDEO_OUTPUT_EXTENSIONS = new Set(["mp4", "webm", "mkv", "mov", "m4v", "avi", "flv", "ts"]);

/**
 * Strip the per-job UUID prefix so users receive a readable filename.
 * @param {unknown} fileName
 * @returns {string}
 */
export function publicFileName(fileName) {
  return String(fileName || "download")
    .replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_") || "download";
}