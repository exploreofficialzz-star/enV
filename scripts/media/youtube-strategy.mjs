/**
 * YouTube extraction strategy for the shared processor.
 *
 * YouTube changes its player and its anti-abuse checks often, and a datacenter IP is
 * challenged far more than a home connection. Instead of hard-coding one yt-dlp client,
 * the processor walks an operator-tunable ladder of yt-dlp's own supported player-client
 * sets and remembers which one last worked:
 *
 *   URL_MEDIA_YOUTUBE_CLIENTS="default;android_vr,web_embedded,tv;mweb"
 *
 * Groups are separated by ";". "default" lets yt-dlp choose its current default clients.
 * Other groups become `--extractor-args youtube:player_client=<group>`.
 *
 * This does not bypass DRM, sign-in, age or membership gates: those failures are never
 * retried, and a genuine challenge is reported honestly when every rung fails. Optional
 * operator-supplied cookies, a PO-token provider plugin and an upstream proxy are
 * configured elsewhere (see processor/README.md).
 */
export const DEFAULT_YOUTUBE_LADDER = "default;android_vr,web_embedded,tv;mweb";
const MAX_ATTEMPTS = 3;
const CLIENT_NAME = /^[a-z0-9_]{2,32}$/;
const PREFERENCE_TTL_MS = 30 * 60 * 1000;

export function isYoutubeProvider(provider) {
  return provider === "youtube";
}

export function parseYoutubeLadder(raw = DEFAULT_YOUTUBE_LADDER) {
  const attempts = [];
  const seen = new Set();
  for (const part of String(raw || "").split(";")) {
    const group = part.trim().toLowerCase();
    if (!group || seen.has(group)) continue;
    if (group === "default") {
      attempts.push({ id: "default", args: [] });
      seen.add(group);
      continue;
    }
    const clients = group.split(",").map((value) => value.trim()).filter(Boolean);
    if (!clients.length || !clients.every((client) => CLIENT_NAME.test(client))) continue;
    seen.add(group);
    attempts.push({ id: clients.join(","), args: ["--extractor-args", `youtube:player_client=${clients.join(",")}`] });
  }
  if (!attempts.length) return parseYoutubeLadder(DEFAULT_YOUTUBE_LADDER);
  return attempts.slice(0, MAX_ATTEMPTS);
}

/**
 * Errors where another player-client set may succeed: bot checks, 403s, missing formats
 * and unsolved player challenges. Missing/private/removed videos, rate limits, timeouts and
 * size limits fail the same way on every client, so retrying only wastes time.
 */
export function shouldAdvanceYoutubeAttempt(error) {
  const message = String(error?.message || error || "");
  if (/^(?:INVALID_URL|PRIVATE_CONTENT|RATE_LIMITED|NETWORK_TIMEOUT|JOB_TIMEOUT|FILE_TOO_LARGE|DURATION_TOO_LONG|SERVER_CAPACITY|INVALID_REQUEST_BODY|UNSUPPORTED_SOURCE):/.test(message)) return false;
  if (/^SOURCE_UNAVAILABLE:/.test(message)) return /invalid metadata response|player challenge/i.test(message);
  if (/^DOWNLOAD_NOT_PERMITTED:/.test(message)) return /refused this request/i.test(message);
  return /^(?:SOURCE_CHALLENGE|AUTH_REQUIRED|NO_DOWNLOADABLE_FORMAT|FORMAT_UNAVAILABLE|PROVIDER_ERROR|MANIFEST_PARSE_FAILED|SEGMENT_FAILED):/.test(message);
}

const ERROR_PRIORITY = ["SOURCE_CHALLENGE", "AUTH_REQUIRED", "DOWNLOAD_NOT_PERMITTED", "NO_DOWNLOADABLE_FORMAT"];

/** Report the most informative failure when every attempt failed. */
export function chooseYoutubeError(errors) {
  if (!errors.length) return new Error("PROVIDER_ERROR: YouTube extraction failed.");
  for (const code of ERROR_PRIORITY) {
    const match = errors.find((error) => String(error?.message || "").startsWith(`${code}:`));
    if (match) return match;
  }
  // Nothing outranks the rest: the latest attempt's error is the most specific one
  // (for example "private video" surfacing after an earlier generic failure).
  return errors.at(-1);
}

export function createYoutubeLadder(env = process.env, now = () => Date.now()) {
  const ladder = parseYoutubeLadder(env.URL_MEDIA_YOUTUBE_CLIENTS);
  let preferred = null;
  let preferredUntil = 0;
  return {
    /** Attempts in order, the last successful rung (within its TTL) first. */
    attempts() {
      if (!preferred || now() > preferredUntil) return ladder;
      const first = ladder.find((attempt) => attempt.id === preferred);
      return first ? [first, ...ladder.filter((attempt) => attempt !== first)] : ladder;
    },
    succeeded(id) {
      preferred = id;
      preferredUntil = now() + PREFERENCE_TTL_MS;
    },
    get preferred() { return now() > preferredUntil ? null : preferred; },
  };
}