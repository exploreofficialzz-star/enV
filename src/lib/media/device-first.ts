/**
 * enV's own-device route for link downloads, which runs automatically before the server does.
 *
 * Some sites judge a request by the address it comes from. enV's server runs in a datacenter, which those sites
 * often challenge, while the person's own device and connection is the address they expect. When the enV device
 * helper (apps/browser-extension) is installed, every download tries the device first and falls back to the
 * server on its own. There is nothing for the person to choose.
 *
 * The rule that keeps this safe: the device route is used only when it can deliver exactly what was asked for,
 * exactly as the site publishes it. The helper cannot convert formats, cap quality or merge separate audio and
 * video, and it cannot tell which of several videos on a page is "the" video. In every such case, and on any
 * failure at all, the server does the job as it always did.
 *
 * Pure planning and choosing functions are exported so the rules are tested without a browser.
 */
import { createDeviceHelperClient, type DeviceDownloadProgress, type DeviceDownloadResult, type DeviceHelperCandidate, type DeviceHelperClient, type DeviceHelperHello } from "./device-helper";

/** Sites the device helper stays out of entirely (store policy and the site's terms). Mirrors the helper's own list. */
const DEVICE_EXCLUDED_HOSTS = ["youtube.com", "youtu.be", "youtube-nocookie.com", "googlevideo.com", "music.youtube.com"];

export function hostOfUrl(value: string): string {
  try { return new URL(value).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

export function isDeviceExcludedUrl(value: string): boolean {
  const host = hostOfUrl(value);
  return DEVICE_EXCLUDED_HOSTS.some((name) => host === name || host.endsWith(`.${name}`));
}

/** True for a browser that can load the helper: a desktop Chromium browser (Chrome, Edge, Brave, Opera, Vivaldi, Arc). */
export function browserCanRunDeviceHelper(userAgent: string | undefined, maxTouchPoints = 0): boolean {
  const ua = String(userAgent || "");
  if (!/\b(?:Chrome|Chromium|Edg|OPR|Vivaldi)\//.test(ua)) return false;
  if (/\b(?:Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS|EdgiOS)\b/.test(ua)) return false;
  // iPadOS reports a desktop Safari user agent; real desktop Chromium has no multi-touch table.
  return !(maxTouchPoints > 1 && /Macintosh/.test(ua) && !/Chrome\//.test(ua));
}

/** Where people get the helper. The zip is built from apps/browser-extension by `npm run build:device-helper`. */
export const DEVICE_HELPER_DOWNLOAD_PATH = "/downloads/enV-device-helper.zip";

export const DEVICE_HELPER_INSTALL_STEPS = [
  "Download the helper and unzip it.",
  "Open your browser's extensions page (chrome://extensions, edge://extensions or brave://extensions).",
  "Turn on Developer mode, choose Load unpacked, and select the unzipped enV-device-helper folder.",
  "Reload this page. Downloads will then start from your own connection first.",
] as const;

// ---------------------------------------------------------------------------------------------------------------
// What was asked for, and whether this device can deliver exactly that
// ---------------------------------------------------------------------------------------------------------------

/** What the person asked for, reduced to what decides whether the device route can serve it. */
export type DeviceWant =
  /** A link to an audio or video file itself, saved exactly as published. */
  | { kind: "file"; url: string }
  | { kind: "video"; url: string; format: string; quality: string }
  | { kind: "audio"; url: string; format: string; embedCover: boolean };

export type DeviceSkipReason =
  | "invalid-url"
  | "excluded-site"
  | "unsupported-browser"
  | "helper-missing"
  /** The request needs the server: a conversion, a quality cap or cover art. */
  | "needs-server"
  /** The page showed nothing the device can save, or several things (so the right one is unknown). */
  | "nothing-found"
  | "ambiguous"
  /** The page showed one item, but it is not the file that was asked for. */
  | "not-as-asked"
  | "failed";

export type DeviceHelperState = "unknown" | "ready" | "outdated" | "missing" | "unsupported";

type Environment = { userAgent?: string; maxTouchPoints?: number; helperState: DeviceHelperState };

/** Decides, before anything is opened, whether the device route is worth trying for this request. */
export function deviceFirstPlan(want: DeviceWant, env: Environment): { go: true } | { go: false; reason: DeviceSkipReason } {
  if (!/^https?:\/\//i.test(want.url)) return { go: false, reason: "invalid-url" };
  if (isDeviceExcludedUrl(want.url)) return { go: false, reason: "excluded-site" };
  if (!browserCanRunDeviceHelper(env.userAgent, env.maxTouchPoints)) return { go: false, reason: "unsupported-browser" };
  if (want.kind === "video" && want.quality !== "best") return { go: false, reason: "needs-server" };
  if (want.kind === "audio" && want.embedCover) return { go: false, reason: "needs-server" };
  if (env.helperState === "missing" || env.helperState === "outdated") return { go: false, reason: "helper-missing" };
  return { go: true };
}

const sameType = (a: string | undefined, b: string) => String(a || "").toLowerCase() === b.toLowerCase();

/**
 * Picks the one item that is exactly what was asked for, or nothing. The page must have shown exactly one item the
 * device can save: with two or more, enV cannot know which is "the" video (a preview, an ad, a related clip), so the
 * server, which reads the page properly, takes over.
 */
export function chooseDeviceCandidate(candidates: readonly DeviceHelperCandidate[], want: DeviceWant): { candidate: DeviceHelperCandidate } | { reason: Extract<DeviceSkipReason, "nothing-found" | "ambiguous" | "not-as-asked"> } {
  const usable = candidates.filter((c) => !c.disabled && c.kind !== "dash");
  if (usable.length === 0) return { reason: "nothing-found" };
  if (usable.length > 1) return { reason: "ambiguous" };
  const [only] = usable;
  // Unknown output means the helper could not read the stream, so it cannot promise the file.
  if (!only.output || only.separateAudio) return { reason: "not-as-asked" };
  switch (want.kind) {
    case "video":
      return only.mediaType !== "audio" && want.quality === "best" && sameType(only.output, want.format) ? { candidate: only } : { reason: "not-as-asked" };
    case "audio":
      return only.mediaType === "audio" && only.kind === "direct" && !want.embedCover && sameType(only.output, want.format) ? { candidate: only } : { reason: "not-as-asked" };
    default:
      return { candidate: only };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The runner
// ---------------------------------------------------------------------------------------------------------------

export type DeviceFirstOutcome =
  | { used: true; files: DeviceDownloadResult["files"]; note?: string }
  | { used: false; reason: DeviceSkipReason };

export type DeviceFirstOptions = {
  title?: string;
  signal?: AbortSignal;
  onProgress?: (progress: DeviceDownloadProgress) => void;
};

/** How long the helper may look at a page before giving up. A server download follows, so this stays short. */
const AUTO_CAPTURE_WAIT_MS = 10_000;
/** A helper that was not found is looked for again after this long (for example, after the person installs it). */
const RECHECK_AFTER_MS = 30_000;

const isAbort = (error: unknown) => (error as Error | undefined)?.name === "AbortError";

export function createDeviceFirst(options: { client?: DeviceHelperClient; userAgent?: string; maxTouchPoints?: number; captureWaitMs?: number } = {}) {
  let client = options.client;
  const getClient = () => (client ??= createDeviceHelperClient());
  const userAgent = () => options.userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const maxTouchPoints = () => options.maxTouchPoints ?? (typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0);

  let state: DeviceHelperState = "unknown";
  let checkedAt = 0;
  let looking: Promise<DeviceHelperState> | null = null;

  /** Looks for the helper. The answer is remembered, and concurrent callers share one look. */
  function refresh(): Promise<DeviceHelperState> {
    if (looking) return looking;
    if (!browserCanRunDeviceHelper(userAgent(), maxTouchPoints())) { state = "unsupported"; return Promise.resolve(state); }
    looking = (async () => {
      let hello: DeviceHelperHello | null = null;
      try { hello = await getClient().detect(); } catch { hello = null; }
      state = !hello ? "missing" : hello.features?.auto ? "ready" : "outdated";
      checkedAt = Date.now();
      return state;
    })().finally(() => { looking = null; });
    return looking;
  }

  const environment = (): Environment => ({ userAgent: userAgent(), maxTouchPoints: maxTouchPoints(), helperState: state });

  async function tryDownload(want: DeviceWant, run: DeviceFirstOptions = {}): Promise<DeviceFirstOutcome> {
    const early = deviceFirstPlan(want, { ...environment(), helperState: "ready" });
    if (!early.go) return { used: false, reason: early.reason };

    if (state === "unknown") await refresh();
    else if ((state === "missing" || state === "outdated") && Date.now() - checkedAt > RECHECK_AFTER_MS) void refresh();
    if (state !== "ready") return { used: false, reason: "helper-missing" };

    try {
      const helper = getClient();
      if (want.kind === "file") {
        const saved = await helper.downloadLink(want.url, { title: run.title, signal: run.signal, onProgress: run.onProgress });
        return saved.files.length ? { used: true, files: saved.files, note: saved.note } : { used: false, reason: "failed" };
      }
      const captured = await helper.capture(want.url, { title: run.title, signal: run.signal, interactive: false, maxWaitMs: options.captureWaitMs ?? AUTO_CAPTURE_WAIT_MS });
      const chosen = chooseDeviceCandidate(captured.candidates, want);
      if ("reason" in chosen) return { used: false, reason: chosen.reason };
      if (run.signal?.aborted) throw Object.assign(new Error("Cancelled."), { name: "AbortError" });
      const saved = await helper.download(captured.sessionId, chosen.candidate.id, { title: run.title || captured.title, signal: run.signal, onProgress: run.onProgress });
      return saved.files.length ? { used: true, files: saved.files, note: saved.note } : { used: false, reason: "failed" };
    } catch (error) {
      // Cancelling stops everything. Any other problem is not the person's concern: the server takes over.
      if (isAbort(error)) throw error;
      return { used: false, reason: "failed" };
    }
  }

  return { refresh, state: () => state, tryDownload };
}

export type DeviceFirst = ReturnType<typeof createDeviceFirst>;

let shared: DeviceFirst | undefined;
/** The one instance the pages share, so the helper is looked for once per page load. */
export function getDeviceFirst(): DeviceFirst {
  return (shared ??= createDeviceFirst());
}
