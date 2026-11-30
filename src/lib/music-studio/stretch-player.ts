/** Main-thread controller for the independent speed and key player (public/worklets/env-stretch.js). */

export const STRETCH_WORKLET_URL = "/worklets/env-stretch.js";
export const STRETCH_PROCESSOR = "env-stretch";

export const STRETCH_TEMPO_RANGE = { min: 0.25, max: 2 } as const;
export const STRETCH_SEMITONE_RANGE = { min: -12, max: 12 } as const;

/** Triangular dither generator, deterministic so loading is reproducible. */
function ditherSource(seed = 0x2545f491) {
  let state = seed >>> 0;
  const next = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  return () => next() - next();
}

/** Convert float samples to dithered 16-bit. The practice player keeps audio at half the memory of float. */
export function floatToInt16(channel: Float32Array, dither: () => number = ditherSource()): Int16Array {
  const out = new Int16Array(channel.length);
  for (let i = 0; i < channel.length; i++) {
    const v = channel[i] ?? 0;
    const sample = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    out[i] = Math.max(-32768, Math.min(32767, Math.round(sample * 32767 + dither())));
  }
  return out;
}

export interface StretchPlayer {
  readonly node: AudioWorkletNode;
  /** Replace the sources (different lengths and sample rates are fine). Resolves once the processor has them. Mono buffers are played on both sides. */
  load(buffers: readonly AudioBuffer[]): Promise<void>;
  setParams(params: { tempo?: number; semitones?: number }): void;
  setGains(gains: readonly number[], master?: number): void;
  /** Loop between two points in seconds, or pass nulls to play straight through. */
  setLoop(startSeconds: number | null, endSeconds: number | null): void;
  seek(seconds: number): void;
  play(): void;
  pause(): void;
  /** Source position in seconds, extrapolated between the processor's reports. */
  getPosition(): number;
  readonly playing: boolean;
  readonly durationSeconds: number;
  onEnded: (() => void) | null;
  dispose(): void;
}

const loadedContexts = new WeakSet<object>();

export function isStretchPlayerSupported(): boolean {
  return typeof window !== "undefined" && typeof AudioWorkletNode !== "undefined";
}

const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The player reads samples at the context's rate, so anything recorded at another rate is converted first. */
export async function toContextRate(buffer: AudioBuffer, rate: number): Promise<AudioBuffer> {
  if (Math.abs(buffer.sampleRate - rate) < 1) return buffer;
  if (typeof OfflineAudioContext === "undefined") throw new Error("This browser cannot convert the sample rate for the practice player.");
  const frames = Math.max(1, Math.ceil(buffer.duration * rate));
  const offline = new OfflineAudioContext(Math.min(2, buffer.numberOfChannels), frames, rate);
  const source = offline.createBufferSource();
  source.buffer = buffer; source.connect(offline.destination); source.start();
  return offline.startRendering();
}

export async function createStretchPlayer(context: BaseAudioContext, destination?: AudioNode, workletUrl = STRETCH_WORKLET_URL): Promise<StretchPlayer> {
  if (typeof AudioWorkletNode === "undefined" || !context.audioWorklet) throw new Error("This browser cannot run the pitch-safe practice player (AudioWorklet is unavailable).");
  if (!loadedContexts.has(context)) {
    await context.audioWorklet.addModule(workletUrl);
    loadedContexts.add(context);
  }
  const node = new AudioWorkletNode(context, STRETCH_PROCESSOR, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
  if (destination) node.connect(destination);
  let lastPosition = 0, lastReportTime = context.currentTime, playing = false, tempo = 1, duration = 0, disposed = false;
  let loopStart = Number.NaN, loopEnd = Number.NaN;
  let loadWaiter: (() => void) | null = null;
  const player: StretchPlayer = {
    node,
    onEnded: null,
    get playing() { return playing; },
    get durationSeconds() { return duration; },
    async load(buffers) {
      if (!buffers.length) throw new Error("There is no audio to load into the practice player.");
      const dither = ditherSource();
      const sources: Array<{ channels: Int16Array[] }> = [];
      const transfer: ArrayBuffer[] = [];
      let longest = 0;
      for (const original of buffers) {
        const buffer = await toContextRate(original, context.sampleRate);
        longest = Math.max(longest, buffer.length);
        const channels: Int16Array[] = [];
        for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) {
          // Convert in pieces so a long track does not freeze the page.
          const data = buffer.getChannelData(c);
          const out = new Int16Array(data.length);
          const piece = 1 << 20;
          for (let start = 0; start < data.length; start += piece) {
            out.set(floatToInt16(data.subarray(start, Math.min(data.length, start + piece)), dither), start);
            if (start + piece < data.length) await yieldToBrowser();
          }
          channels.push(out); transfer.push(out.buffer);
        }
        sources.push({ channels });
      }
      duration = longest / context.sampleRate;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 5000);
        loadWaiter = () => { clearTimeout(timer); resolve(); };
        node.port.postMessage({ type: "load", sources }, transfer);
      });
      lastPosition = 0; playing = false;
    },
    setParams(params) {
      if (params.tempo !== undefined) tempo = Math.min(STRETCH_TEMPO_RANGE.max, Math.max(STRETCH_TEMPO_RANGE.min, params.tempo));
      node.port.postMessage({ type: "params", params: { ...params, ...(params.tempo !== undefined ? { tempo } : {}) } });
    },
    setGains(gains, master) { node.port.postMessage({ type: "gains", gains: Array.from(gains), master }); },
    setLoop(start, end) { loopStart = start ?? Number.NaN; loopEnd = end ?? Number.NaN; node.port.postMessage({ type: "loop", start: loopStart, end: loopEnd }); },
    seek(seconds) { lastPosition = Math.max(0, Math.min(duration, seconds)); lastReportTime = context.currentTime; node.port.postMessage({ type: "seek", seconds: lastPosition }); },
    play() { playing = true; lastReportTime = context.currentTime; node.port.postMessage({ type: "play" }); },
    pause() { playing = false; node.port.postMessage({ type: "pause" }); },
    getPosition() {
      if (!playing) return lastPosition;
      const raw = lastPosition + Math.max(0, context.currentTime - lastReportTime) * tempo;
      if (Number.isFinite(loopStart) && Number.isFinite(loopEnd) && loopEnd > loopStart && raw >= loopEnd) return loopStart + ((raw - loopStart) % (loopEnd - loopStart));
      return Math.min(duration || Infinity, raw);
    },
    dispose() {
      if (disposed) return;
      disposed = true; playing = false;
      try { node.port.postMessage({ type: "dispose" }); } catch { /* Port may be closed. */ }
      try { node.port.onmessage = null; node.disconnect(); } catch { /* Already disconnected. */ }
    },
  };
  node.port.onmessage = (event: MessageEvent) => {
    const message = (event.data ?? {}) as { type?: string; seconds?: number; playing?: boolean };
    if (message.type === "loaded") { loadWaiter?.(); loadWaiter = null; }
    else if (message.type === "position" && typeof message.seconds === "number") {
      lastPosition = message.seconds; lastReportTime = context.currentTime;
      if (message.playing === false) playing = false;
    } else if (message.type === "ended") { playing = false; player.onEnded?.(); }
  };
  return player;
}

/** Fetch the worklet once while online so the service worker caches it for offline practice. */
export function prefetchStretchWorklet(): void {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  void fetch(STRETCH_WORKLET_URL, { credentials: "same-origin" }).catch(() => undefined);
}
