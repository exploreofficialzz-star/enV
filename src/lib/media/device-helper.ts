/**
 * Client for the enV device helper, a browser extension that finds and saves media on the person's own device,
 * with their own connection and sign-ins (apps/browser-extension). The helper talks to this page through
 * window.postMessage; this file is the web side of that conversation.
 *
 * The helper never gives the page media links or file contents. The page can only ask it to open a public page,
 * list what it found (labels and sizes), save one of the findings, or save a link to a media file.
 */

export type DeviceHelperHello = {
  version: string;
  /** `auto` is set by helpers that can capture without ever waiting for a person (needed for enV's automatic route). */
  features: { direct: boolean; hls: boolean; dash: boolean; auto?: boolean };
  excludes: string[];
};

export type DeviceHelperCandidate = {
  id: string;
  kind: "direct" | "hls" | "dash";
  mediaType: "video" | "audio" | "unknown";
  ext: string;
  host: string;
  label: string;
  detail: string;
  size?: number;
  /** Present when the item is listed but cannot be saved (live or protected streams, unsupported formats). */
  disabled?: string;
  /** The type of file a save would produce ("mp4", "mp3", "ts"…). Absent when the helper could not tell. */
  output?: string;
  /** True when saving would give two files because the stream keeps its sound in a separate rendition. */
  separateAudio?: boolean;
};

export type DeviceCaptureStatus = "ready" | "needs-interaction" | "none";

export type DeviceCaptureResult = {
  sessionId: string;
  status: DeviceCaptureStatus;
  title: string;
  candidates: DeviceHelperCandidate[];
};

export type DeviceDownloadResult = { files: { filename: string; bytes: number }[]; note?: string };
export type DeviceDownloadProgress = { status: string; progress?: number; received?: number; total?: number };

export class DeviceHelperError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeviceHelperError";
  }
}

type BridgeWindow = Pick<Window, "addEventListener" | "removeEventListener" | "postMessage"> & { location: { origin: string } };
type Payload = Record<string, unknown>;
type Reply = { ok?: boolean; error?: string } & Payload;

const REQUEST_TIMEOUT_MS = 15_000;
const LONG_REQUEST_TIMEOUT_MS = 90_000;
/** A download can run for a long time; the helper reports progress, and every report extends the wait. */
const DOWNLOAD_IDLE_TIMEOUT_MS = 120_000;

let counter = 0;
const newId = () => `w${Date.now().toString(36)}${(counter += 1).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export type DeviceHelperClient = ReturnType<typeof createDeviceHelperClient>;

export function createDeviceHelperClient(win: BridgeWindow = window) {
  type Listener = (type: string, payload: unknown) => void;
  const listeners = new Map<string, Listener>();
  let attached = false;

  function onMessage(event: Event) {
    const message = event as MessageEvent;
    const data = message.data as { source?: string; id?: string; type?: string; payload?: unknown } | null;
    // Only this window, only its own origin, only the helper's envelope.
    if (message.source !== (win as unknown) || message.origin !== win.location.origin) return;
    if (!data || data.source !== "env-helper" || typeof data.id !== "string" || typeof data.type !== "string") return;
    listeners.get(data.id)?.(data.type, data.payload);
  }
  function attach() {
    if (attached) return;
    win.addEventListener("message", onMessage);
    attached = true;
  }
  function detachIfIdle() {
    if (attached && listeners.size === 0) { win.removeEventListener("message", onMessage); attached = false; }
  }

  /** Sends one request and resolves with the helper's reply; `onEvent` receives progress and updates for the same request. */
  function request<T extends Reply>(type: string, payload: Payload, options: { timeoutMs?: number; signal?: AbortSignal; onEvent?: Listener } = {}): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = newId();
      attach();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

      const cleanup = () => { if (timer) clearTimeout(timer); options.signal?.removeEventListener("abort", onAbort); listeners.delete(id); detachIfIdle(); };
      const finish = (action: () => void) => { if (settled) return; settled = true; cleanup(); action(); };
      const armTimer = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => finish(() => reject(new DeviceHelperError("The enV device helper did not respond."))), timeoutMs); };
      const onAbort = () => finish(() => reject(Object.assign(new Error("Cancelled."), { name: "AbortError" })));

      listeners.set(id, (eventType, eventPayload) => {
        if (eventType === `${type}.result`) {
          const reply = (eventPayload || {}) as T;
          if (reply.ok === false) finish(() => reject(new DeviceHelperError(String(reply.error || "The enV device helper could not do that."))));
          else finish(() => resolve(reply));
          return;
        }
        armTimer(); // progress means the helper is alive
        options.onEvent?.(eventType, eventPayload);
      });
      if (options.signal?.aborted) { onAbort(); return; }
      options.signal?.addEventListener("abort", onAbort, { once: true });
      armTimer();
      win.postMessage({ source: "env-web", id, type, payload }, win.location.origin);
    });
  }

  return {
    /** Resolves with the helper's details, or null when it is not installed (or this browser cannot run it). */
    async detect(timeoutMs = 1200): Promise<DeviceHelperHello | null> {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const reply = await request<Reply & DeviceHelperHello>("hello", {}, { timeoutMs });
          return { version: String(reply.version || ""), features: reply.features, excludes: reply.excludes || [] };
        } catch (error) {
          if (!(error instanceof DeviceHelperError) || !/did not respond/i.test(error.message)) return null;
        }
      }
      return null;
    },

    /**
     * Opens `url` in a helper-controlled window on this device and lists the media the page loads.
     * Resolves with the first result. When the page needs a click ("needs-interaction"), the helper keeps its window
     * open and `onUpdate` fires once the media appears (or the window is closed).
     * With `interactive: false` the helper never waits for a person: a page that needs a click ends with status "none"
     * and its window closes. `maxWaitMs` shortens how long it waits for media (the helper allows 3–20 seconds).
     */
    capture(url: string, options: { title?: string; signal?: AbortSignal; onUpdate?: (result: DeviceCaptureResult) => void; interactive?: boolean; maxWaitMs?: number } = {}): Promise<DeviceCaptureResult> {
      return new Promise<DeviceCaptureResult>((resolve, reject) => {
        const id = newId();
        attach();
        let first = true;
        let startTimer: ReturnType<typeof setTimeout> | undefined;
        let lifetime: ReturnType<typeof setTimeout> | undefined;
        const stop = () => { if (startTimer) clearTimeout(startTimer); if (lifetime) clearTimeout(lifetime); options.signal?.removeEventListener("abort", onAbort); listeners.delete(id); detachIfIdle(); };
        const onAbort = () => { stop(); reject(Object.assign(new Error("Cancelled."), { name: "AbortError" })); };
        const toResult = (value: unknown): DeviceCaptureResult => {
          const reply = (value || {}) as Partial<DeviceCaptureResult>;
          return { sessionId: String(reply.sessionId || ""), status: (reply.status || "none") as DeviceCaptureStatus, title: reply.title || "", candidates: reply.candidates || [] };
        };
        listeners.set(id, (type, payload) => {
          if (type === "capture.start.result") {
            const reply = (payload || {}) as Reply;
            if (startTimer) clearTimeout(startTimer);
            if (reply.ok === false) { stop(); reject(new DeviceHelperError(String(reply.error || "The enV device helper could not open that page."))); return; }
            const result = toResult(reply);
            if (first) { first = false; resolve(result); }
            if (result.status !== "needs-interaction") stop();
            return;
          }
          if (type === "capture.update") {
            const update = toResult(payload);
            options.onUpdate?.(update);
            if (update.status !== "needs-interaction") stop();
          }
        });
        if (options.signal?.aborted) { onAbort(); return; }
        options.signal?.addEventListener("abort", onAbort, { once: true });
        // The helper waits up to ~20 s for media before it answers; a missing helper never answers at all.
        startTimer = setTimeout(() => { stop(); reject(new DeviceHelperError("The enV device helper did not respond.")); }, LONG_REQUEST_TIMEOUT_MS);
        // A capture that waits for a click is ended by the helper after a few minutes; never keep listening past that.
        lifetime = setTimeout(stop, 6 * 60_000);
        win.postMessage({ source: "env-web", id, type: "capture.start", payload: { url, title: options.title, ...(options.interactive === false ? { interactive: false } : {}), ...(options.maxWaitMs ? { maxWaitMs: options.maxWaitMs } : {}) } }, win.location.origin);
      });
    },

    async download(sessionId: string, candidateId: string, options: { title?: string; audioOnly?: boolean; maxHeight?: number; signal?: AbortSignal; onProgress?: (progress: DeviceDownloadProgress) => void } = {}): Promise<DeviceDownloadResult> {
      const reply = await request<Reply & DeviceDownloadResult>("capture.download", { sessionId, candidateId, title: options.title, audioOnly: options.audioOnly, maxHeight: options.maxHeight }, {
        timeoutMs: DOWNLOAD_IDLE_TIMEOUT_MS, signal: options.signal,
        onEvent: (type, payload) => { if (type === "capture.progress") options.onProgress?.(payload as DeviceDownloadProgress); },
      });
      return { files: reply.files || [], note: reply.note };
    },

    /** Saves a link that points at a media file itself, with this device's connection. No page is opened. */
    async downloadLink(url: string, options: { title?: string; signal?: AbortSignal; onProgress?: (progress: DeviceDownloadProgress) => void } = {}): Promise<DeviceDownloadResult> {
      const reply = await request<Reply & DeviceDownloadResult>("direct.download", { url, title: options.title }, {
        timeoutMs: DOWNLOAD_IDLE_TIMEOUT_MS, signal: options.signal,
        onEvent: (type, payload) => { if (type === "capture.progress") options.onProgress?.(payload as DeviceDownloadProgress); },
      });
      return { files: reply.files || [], note: reply.note };
    },

    async cancel(sessionId: string): Promise<void> {
      try { await request("capture.cancel", { sessionId }, { timeoutMs: 3000 }); } catch { /* the window may already be closed */ }
    },
  };
}
