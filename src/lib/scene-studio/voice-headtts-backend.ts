/**
 * Browser TTS adapter. HeadTTS runs Kokoro locally in a module Web Worker; only the version-pinned engine,
 * dictionary, voice and model files are downloaded. Spoken text is synthesized in the browser and is not sent to
 * a speech API. HeadTTS 1.4.0 requires Transformers.js 4.3.x; the worker and module URLs below are pinned together.
 */
import {
  DEFAULT_FEMALE_KOKORO_VOICE,
  DEFAULT_MALE_KOKORO_VOICE,
  KOKORO_SAMPLE_RATE,
  KOKORO_VOICES,
  resampleLinear,
} from "./voice-kokoro.ts";
import { KOKORO_VOICE_SHA256 } from "./voice-hashes.ts";
import type { BackendSynthesis, BackendSynthesisRequest, SpeechBackend } from "./voice-kokoro.ts";

/** Same value as `model.id` in voice-models.json (a test keeps them equal). */
export const HEADTTS_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";
/** Immutable Hugging Face snapshot used for the q8 model, tokenizer and config. */
export const HEADTTS_MODEL_REVISION = "dd4401a9add81ac692d20e240d22ec9dda82cc29";
/** Kept for the optional self-hosted asset manifest and its integrity checker. */
export const VOICE_PUBLIC_BASE = "/models/voice/";
/** Pinned HeadTTS release used for dictionary assets and provenance. */
export const HEADTTS_PACKAGE_BASE = "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4.0/";
/** Browser entrypoint is served by enV so the runtime can start a same-origin module worker directly. */
export const HEADTTS_LOCAL_BASE = "/models/voice/headtts/";
/** Cache key shared with the vendored HeadTTS module-worker dependency graph. */
export const HEADTTS_RUNTIME_VERSION = "20261209-voice-runtime-4";
/** Stable Cache Storage bucket for the pinned runtime and verified voice assets. */
export const HEADTTS_CACHE_NAME = `enV-voice-${HEADTTS_RUNTIME_VERSION}`;
/** Must match HeadTTS 1.4.0's Transformers.js 4.3.x dependency. */
export const TRANSFORMERS_MODULE_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
/** Voice embeddings are fetched as model data; inference remains in the browser worker. */
export const KOKORO_VOICE_BASE = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices";

/** The parts of one HeadTTS result message this file reads. */
export interface HeadTtsPart {
  type?: string;
  data?: {
    error?: string;
    audio?: unknown;
    words?: string[];
    wtimes?: number[];
    wdurations?: number[];
    visemes?: (string | number)[];
    vtimes?: number[];
    vdurations?: number[];
  };
}

interface AudioBufferLike {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

const isAudioBuffer = (a: unknown): a is AudioBufferLike =>
  typeof a === "object" && a !== null && typeof (a as AudioBufferLike).getChannelData === "function" && typeof (a as AudioBufferLike).sampleRate === "number";

/** Mono samples from what HeadTTS delivers. An AudioBuffer is copied (its channels are averaged); a Float32Array is taken as 24 kHz mono. */
export function audioToSamples(audio: unknown): { samples: Float32Array; sampleRate: number } | null {
  if (isAudioBuffer(audio)) {
    const channels = Math.max(1, audio.numberOfChannels | 0);
    const out = new Float32Array(audio.length);
    for (let c = 0; c < channels; c++) {
      const data = audio.getChannelData(c);
      for (let i = 0; i < out.length; i++) out[i] += (data[i] ?? 0) / channels;
    }
    return { samples: out, sampleRate: audio.sampleRate };
  }
  if (audio instanceof Float32Array) return { samples: new Float32Array(audio), sampleRate: KOKORO_SAMPLE_RATE };
  if (audio instanceof ArrayBuffer) {
    const view = new DataView(audio);
    const samples = new Float32Array(Math.floor(view.byteLength / 2));
    for (let i = 0; i < samples.length; i++) {
      const pcm = view.getInt16(i * 2, true);
      samples[i] = pcm < 0 ? pcm / 0x8000 : pcm / 0x7fff;
    }
    return { samples, sampleRate: KOKORO_SAMPLE_RATE };
  }
  return null;
}

const allHave = <K extends keyof NonNullable<HeadTtsPart["data"]>>(parts: readonly HeadTtsPart[], key: K) => parts.every((p) => Array.isArray(p.data?.[key]) && (p.data?.[key] as unknown[]).length > 0);

/** Short dialogue still needs time for slower mobile CPUs and a cold ONNX inference. */
export const SYNTHESIS_TIMEOUT_MIN_MS = 60_000;
/** Prevent malformed or unusually long lines from holding a scene build indefinitely. */
export const SYNTHESIS_TIMEOUT_MAX_MS = 180_000;

/** Scales with spoken text while never imposing the old 30-second cutoff on a short sentence. */
export function synthesisTimeoutForText(text: string): number {
  const characters = typeof text === "string" ? text.trim().length : 0;
  return Math.min(
    SYNTHESIS_TIMEOUT_MAX_MS,
    Math.max(SYNTHESIS_TIMEOUT_MIN_MS, SYNTHESIS_TIMEOUT_MIN_MS + characters * 120),
  );
}

/**
 * Join the per-sentence results of one request into one. Times in each part start at 0, so every part's times are
 * moved by the length of the parts before it. Timing is kept only when every part has it, so it is never half right.
 */
export function combineParts(parts: readonly HeadTtsPart[]): BackendSynthesis {
  const decoded: { samples: Float32Array; sampleRate: number; part: HeadTtsPart }[] = [];
  const workerErrors = parts
    .filter((part) => part.type === "error")
    .map((part) => part.data?.error)
    .filter((message): message is string => typeof message === "string" && message.trim().length > 0);
  if (workerErrors.length > 0) throw new Error(workerErrors.join("; "));
  for (const part of parts) {
    if (part.type !== undefined && part.type !== "audio") continue;
    const audio = audioToSamples(part.data?.audio);
    if (audio && audio.samples.length > 0) decoded.push({ ...audio, part });
  }
  if (decoded.length === 0) throw new Error("The voice made no audio for this text.");
  const rate = decoded[0].sampleRate;
  if (!(rate > 0) || !Number.isFinite(rate)) throw new Error("The speech worker returned an invalid sample rate.");
  const chunks = decoded.map((d) => (d.sampleRate === rate ? d.samples : resampleLinear(d.samples, d.sampleRate, rate)));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  if (total === 0) throw new Error("The speech worker returned an empty audio buffer.");
  const samples = new Float32Array(total);
  const offsetsMs: number[] = [];
  let at = 0;
  for (const c of chunks) {
    offsetsMs.push((at / rate) * 1000);
    samples.set(c, at);
    at += c.length;
  }
  let peak = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample)) throw new Error("The speech worker returned invalid audio samples.");
    peak = Math.max(peak, Math.abs(sample));
  }
  if (peak < 0.00001) throw new Error("The speech worker returned silent audio instead of speech.");
  const used = decoded.map((d) => d.part);
  const out: BackendSynthesis = { samples, sampleRate: rate };
  const shifted = (key: "wtimes" | "vtimes") => used.flatMap((p, i) => (p.data?.[key] ?? []).map((t) => t + offsetsMs[i]));
  const joined = <K extends "words" | "wdurations" | "visemes" | "vdurations">(key: K) => used.flatMap((p) => (p.data?.[key] ?? []) as never[]);
  if (allHave(used, "words") && allHave(used, "wtimes")) {
    out.words = joined("words") as string[];
    out.wtimes = shifted("wtimes");
    if (allHave(used, "wdurations")) out.wdurations = joined("wdurations") as number[];
  }
  if (allHave(used, "visemes") && allHave(used, "vtimes")) {
    out.visemes = joined("visemes") as (string | number)[];
    out.vtimes = shifted("vtimes");
    if (allHave(used, "vdurations")) out.vdurations = joined("vdurations") as number[];
  }
  return out;
}

/** Download progress from a ProgressEvent-like object; null when it carries no usable size. */
export function progressFraction(e: { loaded?: number; total?: number }): number | null {
  if (typeof e.loaded !== "number" || typeof e.total !== "number" || !(e.total > 0)) return null;
  return Math.min(1, Math.max(0, e.loaded / e.total));
}

/** A first install may need to fetch the 92.4 MB q8 model on a slow mobile connection. */
export const HEADTTS_CONNECT_TIMEOUT_MS = 15 * 60_000;
/** Abort only after five full minutes with no download or worker-startup progress. */
export const HEADTTS_CONNECT_STALL_TIMEOUT_MS = 5 * 60_000;

const timeoutLabel = (milliseconds: number): string => {
  if (milliseconds >= 60_000) {
    const value = Math.ceil(milliseconds / 60_000);
    return `${value} minute${value === 1 ? "" : "s"}`;
  }
  const value = Math.max(1, Math.ceil(milliseconds / 1_000));
  return `${value} second${value === 1 ? "" : "s"}`;
};

interface HeadTtsInstance {
  connect(settings: Record<string, unknown> | null, onprogress?: (e: ProgressEvent) => void, onerror?: (e: unknown) => void): Promise<void>;
  setup(settings: Record<string, unknown>): Promise<void>;
  synthesize(request: { input: string }): Promise<HeadTtsPart[]>;
  /** Present on the pinned HeadTTS runtime; kept optional so lightweight test adapters remain valid. */
  clear?: () => void;
  ww?: { terminate?: () => void } | null;
  ws?: { close?: () => void } | null;
  rest?: unknown;
  isConnected?: boolean;
  isConnecting?: boolean;
  disconnect?: () => void;
}

export interface HeadTtsBackendConfig {
  /** Optional directory containing headtts.mjs, worker-tts.mjs, utils.mjs and the language modules. */
  base?: string;
  /** Prefer WebGPU and let HeadTTS fall back to WASM when the adapter cannot run this model. */
  preferredRuntime?: "webgpu" | "wasm";
  /** Voice ids whose files are available from the pinned voice repository. */
  installedVoices?: readonly string[];
  /** Hard maximum for a first model download and worker startup. Defaults to 15 minutes. */
  connectTimeoutMs?: number;
  /** Maximum time without a download/worker progress event. Defaults to five minutes. */
  connectStallTimeoutMs?: number;
  /** Maximum time a voice change may wait for the worker to acknowledge setup. Defaults to 45 seconds. */
  setupTimeoutMs?: number;
  /** Fixed per-request synthesis limit for tests/custom devices. Otherwise it scales with text length, up to 2 minutes. */
  synthesisTimeoutMs?: number;
  /** Longer allowance for the first model inference and voice-embedding warmup on cold/low-power devices. */
  warmupTimeoutMs?: number;
  /** For tests: replaces the dynamic import. */
  importModule?: (url: string) => Promise<unknown>;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : "an unknown error");

export function createHeadTtsBackend(config: HeadTtsBackendConfig = {}): SpeechBackend {
  const base = (config.base ?? HEADTTS_LOCAL_BASE).replace(/\/*$/, "/");
  const installed = new Set(config.installedVoices ?? KOKORO_VOICES.map((v) => v.id));
  const importModule = config.importModule ?? ((url: string) => import(/* @vite-ignore */ url));
  const abs = (path: string) => new URL(base + path, (globalThis as { location?: { href: string } }).location?.href ?? "http://localhost/").href;
  let tts: HeadTtsInstance | null = null;
  let lastError: string | null = null;
  let activeSetupKey: string | null = null;
  const warmedVoices = new Set<string>();

  const interruptWorker = (instance: HeadTtsInstance, reason: string) => {
    if (tts === instance) {
      tts = null;
      activeSetupKey = null;
      lastError = reason;
      warmedVoices.clear();
    }

    // The pinned HeadTTS 1.4 runtime does not expose disconnect(). Its actual browser
    // transport is held in the ww field; clear queued requests, terminate that module worker,
    // and reset the transport fields so no orphan inference worker keeps consuming RAM/CPU.
    try {
      instance.clear?.();
    } catch {
      // The worker is terminated below even when clearing a pending result fails.
    }
    try {
      instance.ww?.terminate?.();
    } catch {
      // Continue resetting the adapter state.
    }
    try {
      instance.ws?.close?.();
    } catch {
      // The WebSocket path is unused by the browser worker, but reset it if present.
    }
    instance.ww = null;
    instance.ws = null;
    instance.rest = null;
    instance.isConnected = false;
    instance.isConnecting = false;
    try {
      instance.disconnect?.();
    } catch {
      // Some injected/test backends expose an additional cleanup hook.
    }
  };

  const runWorkerRequest = <T>(
    instance: HeadTtsInstance,
    start: () => Promise<T>,
    timeoutMs: number,
    timeoutMessage: string,
    signal?: AbortSignal,
  ): Promise<T> => new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const finish = (error: unknown, value?: T) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(value as T);
    };
    const onAbort = () => {
      const error = new Error("Voice preparation was cancelled.");
      error.name = "AbortError";
      interruptWorker(instance, error.message);
      finish(error);
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => {
      const error = new Error(timeoutMessage);
      error.name = "TimeoutError";
      // HeadTTS has no per-request cancellation API. Closing its worker is the only safe way
      // to release a request whose promise never settles and prevent it blocking later scenes.
      interruptWorker(instance, error.message);
      finish(error);
    }, Math.max(1, timeoutMs));

    Promise.resolve()
      .then(start)
      .then((value) => finish(null, value), (error) => finish(error));
  });

  const setupTimeoutMs = Math.max(1, config.setupTimeoutMs ?? 45_000);
  const warmupTimeoutMs = Math.max(1, config.warmupTimeoutMs ?? 120_000);
  const ensureSetup = async (voice: string, speed: number, signal?: AbortSignal) => {
    const instance = tts;
    if (!instance) throw new Error("the voice has not been started");
    const key = `${voice}|en-us|${speed}|wav`;
    if (activeSetupKey === key) return;
    await runWorkerRequest(
      instance,
      () => instance.setup({ voice, language: "en-us", speed, audioEncoding: "pcm" }),
      setupTimeoutMs,
      `The speech worker did not finish preparing the ${voice} voice within ${Math.ceil(setupTimeoutMs / 1000)} seconds.`,
      signal,
    );
    if (tts !== instance) throw new Error("The speech worker stopped while preparing the selected voice.");
    activeSetupKey = key;
  };

  return {
    async load(onProgress) {
      let mod: { HeadTTS?: new (settings: Record<string, unknown>) => HeadTtsInstance };
      try {
        mod = (await importModule(abs(`headtts.mjs?v=${HEADTTS_RUNTIME_VERSION}`))) as typeof mod;
      } catch (e) {
        throw new Error(`the pinned speech runner could not be loaded (${errorText(e)}). Check the network connection and the HeadTTS CDN URL.`);
      }
      if (typeof mod?.HeadTTS !== "function") throw new Error("the pinned HeadTTS module did not export the expected runner.");
      const preferredRuntime = config.preferredRuntime ?? "wasm";
      const connectTimeoutMs = Math.max(1, config.connectTimeoutMs ?? HEADTTS_CONNECT_TIMEOUT_MS);
      const connectStallTimeoutMs = Math.max(1, config.connectStallTimeoutMs ?? HEADTTS_CONNECT_STALL_TIMEOUT_MS);
      const instance = new mod.HeadTTS({
        // HeadTTS tries endpoints in order; WebGPU falls back to the same q8 model on WASM.
        endpoints: preferredRuntime === "webgpu" ? ["webgpu", "wasm"] : ["wasm"],
        // null makes HeadTTS resolve a same-origin worker from import.meta.url rather than use a blob wrapper.
        workerModule: null,
        transformersModule: TRANSFORMERS_MODULE_URL,
        model: HEADTTS_MODEL_ID,
        revision: HEADTTS_MODEL_REVISION,
        dtypeWebgpu: "q8",
        // q4 is unusually large for this model (305 MB). q8 selects the documented
        // 92.4 MB model_quantized.onnx artefact and matches the checked-in manifest.
        dtypeWasm: "q8",
        voiceURL: KOKORO_VOICE_BASE,
        dictionaryURL: new URL("dictionaries/", HEADTTS_PACKAGE_BASE).href,
        // Only the two startup defaults are fetched automatically. The other 26 packs
        // are warmed after an explicit user Download action.
        voices: [DEFAULT_FEMALE_KOKORO_VOICE, DEFAULT_MALE_KOKORO_VOICE],
        voiceHashes: KOKORO_VOICE_SHA256,
        languages: ["en-us"],
        audioSampleRate: KOKORO_SAMPLE_RATE,
        defaultVoice: DEFAULT_FEMALE_KOKORO_VOICE,
        // Raw PCM avoids AudioContext.decodeAudioData() in HeadTTS, which can remain pending on
        // mobile browsers and turn a successful worker inference into a synthesis timeout.
        defaultAudioEncoding: "pcm",
        splitSentences: true,
        splitLength: 500,
        cacheKey: HEADTTS_CACHE_NAME,
        // HeadTTS has its own start-up watchdog. Keep it just behind this file's, so the limits above decide and
        // the message that reaches the person (with the step it stopped on) is this file's.
        startTimeoutMs: connectStallTimeoutMs + 15_000,
        stallTimeoutMs: connectStallTimeoutMs + 15_000,
      });
      if (!instance || typeof instance.connect !== "function") {
        throw new Error("the pinned HeadTTS runner does not expose a usable connect() method.");
      }
      let best = 0;
      let connectionError: string | null = null;
      let lastStage = "starting the speech worker";
      let connectTimer: ReturnType<typeof setTimeout> | undefined;
      let stallTimer: ReturnType<typeof setTimeout> | undefined;
      let rejectWorkerFailure: (error: Error) => void = () => undefined;
      let rejectStall: (error: Error) => void = () => undefined;
      const workerFailure = new Promise<never>((_, reject) => { rejectWorkerFailure = reject; });
      const stalled = new Promise<never>((_, reject) => { rejectStall = reject; });
      const resetStallTimer = () => {
        if (stallTimer !== undefined) clearTimeout(stallTimer);
        stallTimer = setTimeout(
          () => rejectStall(new Error(
            `The speech worker made no model-download or startup progress for ${timeoutLabel(connectStallTimeoutMs)} (last step: ${lastStage}). Check the connection and retry.`,
          )),
          connectStallTimeoutMs,
        );
      };
      try {
        resetStallTimer();
        const connection = instance.connect(
          {},
          (e) => {
            // A progressing download must not be killed by the old fixed three-minute deadline.
            // Keep the timer alive on every progress event, including events for a new file whose
            // individual fraction is lower than the previous file's fraction.
            resetStallTimer();
            const stage = (e as { stage?: unknown } | null)?.stage;
            if (typeof stage === "string" && stage.length > 0) lastStage = stage;
            const f = progressFraction(e);
            if (f !== null && f > best) {
              best = Math.min(0.99, f); // the final worker handshake moves progress to 1
              onProgress(best);
            }
          },
          (e) => {
            connectionError = errorText(e);
            lastError = connectionError;
            rejectWorkerFailure(new Error(`The speech worker failed to connect: ${connectionError}`));
          },
        );
        const totalTimeout = new Promise<never>((_, reject) => {
          connectTimer = setTimeout(
            () => reject(new Error(
              `Voice model startup exceeded its ${timeoutLabel(connectTimeoutMs)} total limit (last step: ${lastStage}). Check the connection and retry.`,
            )),
            connectTimeoutMs,
          );
        });
        await Promise.race([connection, totalTimeout, stalled, workerFailure]);
      } catch (e) {
        interruptWorker(instance, errorText(e));
        throw new Error(`the speech worker could not start (${errorText(e)}).`);
      } finally {
        if (connectTimer !== undefined) clearTimeout(connectTimer);
        if (stallTimer !== undefined) clearTimeout(stallTimer);
      }
      // HeadTTS can report a worker/runtime error through onerror without rejecting
      // connect(). Do not mark the controller ready unless the worker actually started.
      if (connectionError !== null) {
        interruptWorker(instance, connectionError);
        throw new Error(`the speech worker failed to connect (${connectionError}).`);
      }
      onProgress(1);
      tts = instance;
      activeSetupKey = null;
    },

    async prepareVoice(voice: string, signal?: AbortSignal): Promise<void> {
      if (!installed.has(voice)) throw new Error(`The voice ${voice} is not available in the selected voice catalogue.`);
      const instance = tts;
      if (!instance) throw new Error("the voice has not been started");
      await ensureSetup(voice, 1, signal);
      if (tts !== instance) throw new Error("The speech worker stopped while loading the selected voice.");
      // HeadTTS setup() only changes settings; the embedding itself is fetched on synthesis.
      // Warm it before a scene starts, with a separate cold-start allowance for model compilation.
      if (warmedVoices.has(voice)) return;
      const parts = await runWorkerRequest(
        instance,
        () => instance.synthesize({ input: "Ready." }),
        warmupTimeoutMs,
        `The speech worker did not finish loading the ${voice} voice within ${Math.ceil(warmupTimeoutMs / 1000)} seconds.`,
        signal,
      );
      combineParts(parts);
      warmedVoices.add(voice);
    },

    async synthesize(req: BackendSynthesisRequest, signal?: AbortSignal): Promise<BackendSynthesis> {
      const instance = tts;
      if (!instance) throw new Error("the voice has not been started");
      if (!installed.has(req.voice)) throw new Error(`The voice ${req.voice} is not available in the selected voice catalogue.`);
      lastError = null;
      try {
        // HeadTTS keeps setup state in its worker. Reusing active voice/speed avoids
        // queueing an unnecessary setup request before every dialogue sentence.
        await ensureSetup(req.voice, req.speed, signal);
        if (tts !== instance) throw new Error("The speech worker stopped before dialogue synthesis could start.");
        const isWarmup = req.text.trim() === "Ready.";
        const timeoutMs = isWarmup
          ? warmupTimeoutMs
          : Math.max(1, config.synthesisTimeoutMs ?? synthesisTimeoutForText(req.text));
        const parts = await runWorkerRequest(
          instance,
          () => instance.synthesize({ input: req.text }),
          timeoutMs,
          `The speech worker did not finish synthesizing this dialogue within ${Math.ceil(timeoutMs / 1000)} seconds.`,
          signal,
        );
        const result = combineParts(parts);
        if (isWarmup) warmedVoices.add(req.voice);
        return result;
      } catch (e) {
        if (signal?.aborted || (e instanceof Error && e.name === "AbortError")) {
          const cancelled = new Error("Voice preparation was cancelled.");
          cancelled.name = "AbortError";
          throw cancelled;
        }
        if (tts === instance) {
          activeSetupKey = null;
          if (instance.isConnected === false) {
            // Prefer the structured error returned from HeadTTS.clear() over its generic ErrorEvent.
            warmedVoices.clear();
            lastError = null;
          }
        }
        throw new Error(lastError ?? errorText(e));
      }
    },

    dispose() {
      const instance = tts;
      if (instance) interruptWorker(instance, "The voice worker was closed.");
      tts = null;
      activeSetupKey = null;
    },
  };
}

export interface WebGpuAdapterProbe {
  requestAdapter?: () => Promise<unknown | null>;
}

/**
 * The WebGPU API can exist even when the browser has no usable adapter (headless Chromium,
 * blocked GPU, driver failure, or software-only contexts). Probe the adapter before selecting
 * WebGPU; otherwise use the small q8 WASM runtime directly instead of failing worker startup.
 */
export async function resolvePreferredVoiceRuntime(
  preferredRuntime: "webgpu" | "wasm",
  gpu?: WebGpuAdapterProbe | null,
): Promise<"webgpu" | "wasm"> {
  if (preferredRuntime !== "webgpu") return "wasm";
  let candidate = gpu;
  if (candidate === undefined) {
    const nav = typeof navigator !== "undefined"
      ? navigator as Navigator & { gpu?: WebGpuAdapterProbe }
      : undefined;
    candidate = nav?.gpu ?? null;
  }
  if (typeof candidate?.requestAdapter !== "function") return "wasm";
  try {
    const adapter = await candidate.requestAdapter();
    return adapter ? "webgpu" : "wasm";
  } catch {
    return "wasm";
  }
}

/**
 * What the screen passes to the voice controller: loads the local runner only when Scene Studio opens.
 *
 * Keep production on q8 WASM for now. Some mobile browsers expose a WebGPU adapter that passes the
 * availability probe but stalls inside ONNX inference; that failure cannot be recovered without
 * rebuilding the worker. The WebGPU resolver remains available for an explicit opt-in later.
 */
export const defaultVoiceBackendFactory = async (preferredRuntime: "webgpu" | "wasm" = "wasm"): Promise<SpeechBackend> => {
  void preferredRuntime;
  return createHeadTtsBackend({ preferredRuntime: "wasm" });
};
