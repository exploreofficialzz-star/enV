/**
 * The one piece of the voice that touches a browser: it loads the HeadTTS runner (MIT) from this site, which runs the
 * Kokoro model in its own Web Worker, and turns what comes back into a {@link BackendSynthesis}.
 *
 * Verified from HeadTTS's own source (commit pinned in voice-models.json): the constructor options used below;
 * `connect(settings, onprogress, onerror)` reporting model download progress as ProgressEvents; and `synthesize()`
 * resolving with one message per split sentence, each with `data.audio` as an AudioBuffer (the default "wav"
 * encoding is decoded with Web Audio).
 * NOT verified in a real browser: that this exact configuration (self-hosted files, worker-shim.mjs) starts and
 * speaks. That check is listed under "pending" in apps/shared/scene-studio/voice-models.json. Every failure below
 * becomes a plain-words message, so a problem can only ever mean "no voice", never a broken tool.
 *
 * The module is loaded with a runtime address, not an import the bundler can see, so the build never depends on
 * the model files being present.
 */
import { DEFAULT_KOKORO_VOICE, KOKORO_SAMPLE_RATE, KOKORO_VOICES, resampleLinear } from "./voice-kokoro.ts";
import type { BackendSynthesis, BackendSynthesisRequest, SpeechBackend } from "./voice-kokoro.ts";

/** Same value as `model.id` in voice-models.json (a test keeps them equal). */
export const HEADTTS_MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";
export const VOICE_PUBLIC_BASE = "/models/voice/";

/** The parts of one HeadTTS result message this file reads. */
export interface HeadTtsPart {
  type?: string;
  data?: {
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
  return null;
}

const allHave = <K extends keyof NonNullable<HeadTtsPart["data"]>>(parts: readonly HeadTtsPart[], key: K) => parts.every((p) => Array.isArray(p.data?.[key]) && (p.data?.[key] as unknown[]).length > 0);

/**
 * Join the per-sentence results of one request into one. Times in each part start at 0, so every part's times are
 * moved by the length of the parts before it. Timing is kept only when every part has it, so it is never half right.
 */
export function combineParts(parts: readonly HeadTtsPart[]): BackendSynthesis {
  const decoded: { samples: Float32Array; sampleRate: number; part: HeadTtsPart }[] = [];
  for (const part of parts) {
    if (part.type !== undefined && part.type !== "audio") continue;
    const audio = audioToSamples(part.data?.audio);
    if (audio && audio.samples.length > 0) decoded.push({ ...audio, part });
  }
  if (decoded.length === 0) throw new Error("The voice made no audio for this text.");
  const rate = decoded[0].sampleRate;
  const chunks = decoded.map((d) => (d.sampleRate === rate ? d.samples : resampleLinear(d.samples, d.sampleRate, rate)));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const samples = new Float32Array(total);
  const offsetsMs: number[] = [];
  let at = 0;
  for (const c of chunks) {
    offsetsMs.push((at / rate) * 1000);
    samples.set(c, at);
    at += c.length;
  }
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

interface HeadTtsInstance {
  connect(settings: Record<string, unknown> | null, onprogress?: (e: ProgressEvent) => void, onerror?: (e: unknown) => void): Promise<void>;
  setup(settings: Record<string, unknown>): Promise<void>;
  synthesize(request: { input: string }): Promise<HeadTtsPart[]>;
  disconnect?: () => void;
}

export interface HeadTtsBackendConfig {
  /** Where the site serves the voice folder; "/models/voice/" by default. */
  base?: string;
  /** Voice ids whose files are installed; others are refused up front with a clear message. */
  installedVoices?: readonly string[];
  /** For tests: replaces the dynamic import. */
  importModule?: (url: string) => Promise<unknown>;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : "an unknown error");

export function createHeadTtsBackend(config: HeadTtsBackendConfig = {}): SpeechBackend {
  const base = (config.base ?? VOICE_PUBLIC_BASE).replace(/\/*$/, "/");
  const installed = new Set(config.installedVoices ?? KOKORO_VOICES.map((v) => v.id));
  const importModule = config.importModule ?? ((url: string) => import(/* @vite-ignore */ url));
  const abs = (path: string) => new URL(base + path, (globalThis as { location?: { href: string } }).location?.href ?? "http://localhost/").href;
  let tts: HeadTtsInstance | null = null;
  let lastError: string | null = null;

  return {
    async load(onProgress) {
      let mod: { HeadTTS?: new (settings: Record<string, unknown>) => HeadTtsInstance };
      try {
        mod = (await importModule(abs("headtts/headtts.mjs"))) as typeof mod;
      } catch (e) {
        throw new Error(`the speech runner could not be loaded (${errorText(e)}). Run "npm run fetch:voice-models" to put its files on this site.`);
      }
      if (typeof mod?.HeadTTS !== "function") throw new Error("the speech runner file is not what was expected. Run \"npm run fetch:voice-models\".");
      const instance = new mod.HeadTTS({
        endpoints: ["wasm"],
        workerModule: abs("worker-shim.mjs"),
        transformersModule: abs("transformers/transformers.min.js"),
        model: HEADTTS_MODEL_ID,
        dtypeWasm: "q8",
        voiceURL: abs("voices"),
        dictionaryURL: abs("dictionaries"),
        voices: [...installed],
        languages: ["en-us"],
        audioSampleRate: KOKORO_SAMPLE_RATE,
        defaultVoice: DEFAULT_KOKORO_VOICE,
        defaultAudioEncoding: "wav",
        splitSentences: true,
      });
      let best = 0;
      await instance.connect(
        {},
        (e) => {
          const f = progressFraction(e);
          if (f !== null && f > best) {
            best = Math.min(0.99, f); // the last step (starting the model) is what takes it to 1
            onProgress(best);
          }
        },
        (e) => {
          lastError = errorText(e);
        },
      );
      onProgress(1);
      tts = instance;
    },

    async synthesize(req: BackendSynthesisRequest): Promise<BackendSynthesis> {
      if (!tts) throw new Error("the voice has not been started");
      if (!installed.has(req.voice)) throw new Error(`The voice ${req.voice} is not installed.`);
      lastError = null;
      try {
        await tts.setup({ voice: req.voice, language: "en-us", speed: req.speed, audioEncoding: "wav" });
        const parts = await tts.synthesize({ input: req.text });
        return combineParts(parts);
      } catch (e) {
        throw new Error(lastError ?? errorText(e));
      }
    },

    dispose() {
      try {
        tts?.disconnect?.();
      } catch {
        // already gone
      }
      tts = null;
    },
  };
}

/** What the screen passes to the voice controller: loads the runner only when the person turns the voice on. */
export const defaultVoiceBackendFactory = async (): Promise<SpeechBackend> => createHeadTtsBackend();
