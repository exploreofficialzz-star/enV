import { isScaleId, normalizeRoot, type ScaleId } from "./music-theory.ts";
import { PCM_RECORDER_WORKLET_URL } from "./wav.ts";

/** Same-origin worklet. It is bundled with the app, so recording keeps working offline once cached. */
export const VOICE_CHAIN_WORKLET_URL = "/worklets/env-voice-chain.js";
export const VOICE_CHAIN_PROCESSOR = "env-voice-chain";

export type NoiseMode = "voice" | "instrument";
export type VoiceRange = "low" | "mid" | "high";
export type NoiseQuality = "balanced" | "fast";

export interface NoiseSettings {
  enabled: boolean;
  /** 0–1. Higher removes more steady noise and risks dulling the source. */
  strength: number;
  mode: NoiseMode;
  quality: NoiseQuality;
  /** Capture two quiet seconds of room tone before the take so the reducer starts with a real profile. */
  learnFromPreRoll: boolean;
}

export interface HumSettings {
  enabled: boolean;
  mains: 50 | 60;
}

export interface GateSettings {
  enabled: boolean;
  thresholdDb: number;
  rangeDb: number;
  attackMs: number;
  holdMs: number;
  releaseMs: number;
}

export interface DeEsserSettings {
  enabled: boolean;
  amount: number;
}

export interface TuneSettings {
  enabled: boolean;
  rootNote: number;
  scale: ScaleId;
  refA: number;
  /** 0 = instant "hard tune" snap; larger values glide to the note. */
  retuneMs: number;
  /** 0–1. How much natural vibrato and drift is kept. */
  humanize: number;
  /** 0–1 dry/corrected balance of the pitch shift. */
  amount: number;
  maxCents: number;
  voiceRange: VoiceRange;
}

export interface VoiceChainConfig {
  noise: NoiseSettings;
  hum: HumSettings;
  gate: GateSettings;
  deEsser: DeEsserSettings;
  tune: TuneSettings;
}

export const DEFAULT_VOICE_CHAIN_CONFIG: VoiceChainConfig = {
  noise: { enabled: true, strength: 0.6, mode: "voice", quality: "balanced", learnFromPreRoll: true },
  hum: { enabled: false, mains: 50 },
  gate: { enabled: false, thresholdDb: -52, rangeDb: -40, attackMs: 1.5, holdMs: 90, releaseMs: 160 },
  deEsser: { enabled: false, amount: 0.5 },
  tune: { enabled: false, rootNote: 0, scale: "chromatic", refA: 440, retuneMs: 40, humanize: 0.3, amount: 1, maxCents: 200, voiceRange: "mid" },
};

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, parsed));
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Accepts untrusted data (saved setups, imported presets) and returns a fully bounded config. */
export function normalizeVoiceChainConfig(input: unknown): VoiceChainConfig {
  const source = record(input);
  const noise = record(source.noise), hum = record(source.hum), gate = record(source.gate), deEsser = record(source.deEsser), tune = record(source.tune);
  const defaults = DEFAULT_VOICE_CHAIN_CONFIG;
  return {
    noise: {
      enabled: typeof noise.enabled === "boolean" ? noise.enabled : defaults.noise.enabled,
      strength: bounded(noise.strength, defaults.noise.strength, 0, 1),
      mode: noise.mode === "instrument" ? "instrument" : "voice",
      quality: noise.quality === "fast" ? "fast" : "balanced",
      learnFromPreRoll: typeof noise.learnFromPreRoll === "boolean" ? noise.learnFromPreRoll : defaults.noise.learnFromPreRoll,
    },
    hum: {
      enabled: typeof hum.enabled === "boolean" ? hum.enabled : defaults.hum.enabled,
      mains: hum.mains === 60 ? 60 : 50,
    },
    gate: {
      enabled: typeof gate.enabled === "boolean" ? gate.enabled : defaults.gate.enabled,
      thresholdDb: bounded(gate.thresholdDb, defaults.gate.thresholdDb, -80, -20),
      rangeDb: bounded(gate.rangeDb, defaults.gate.rangeDb, -80, -6),
      attackMs: bounded(gate.attackMs, defaults.gate.attackMs, 0.5, 30),
      holdMs: bounded(gate.holdMs, defaults.gate.holdMs, 0, 500),
      releaseMs: bounded(gate.releaseMs, defaults.gate.releaseMs, 20, 1000),
    },
    deEsser: {
      enabled: typeof deEsser.enabled === "boolean" ? deEsser.enabled : defaults.deEsser.enabled,
      amount: bounded(deEsser.amount, defaults.deEsser.amount, 0, 1),
    },
    tune: {
      enabled: typeof tune.enabled === "boolean" ? tune.enabled : defaults.tune.enabled,
      rootNote: normalizeRoot(tune.rootNote),
      scale: isScaleId(tune.scale) ? tune.scale : defaults.tune.scale,
      refA: bounded(tune.refA, defaults.tune.refA, 415, 466),
      retuneMs: bounded(tune.retuneMs, defaults.tune.retuneMs, 0, 400),
      humanize: bounded(tune.humanize, defaults.tune.humanize, 0, 1),
      amount: bounded(tune.amount, defaults.tune.amount, 0, 1),
      maxCents: bounded(tune.maxCents, defaults.tune.maxCents, 20, 600),
      voiceRange: tune.voiceRange === "low" || tune.voiceRange === "high" ? tune.voiceRange : "mid",
    },
  };
}

/** Parameters the worklet accepts at runtime (no latency-affecting options). */
export function toWorkletParams(config: VoiceChainConfig) {
  return {
    noise: { enabled: config.noise.enabled, strength: config.noise.strength, mode: config.noise.mode },
    hum: { ...config.hum },
    gate: { ...config.gate },
    deEsser: { ...config.deEsser },
    tune: {
      enabled: config.tune.enabled, rootNote: config.tune.rootNote, scale: config.tune.scale, refA: config.tune.refA,
      retuneMs: config.tune.retuneMs, humanize: config.tune.humanize, amount: config.tune.amount, maxCents: config.tune.maxCents,
    },
  };
}

export interface VoiceChainMeters {
  inputPeakDb: number;
  outputPeakDb: number;
  noiseReductionDb: number;
  noiseLearned: boolean;
  learning: boolean;
  gateOpen: boolean;
  f0: number;
  confidence: number;
  voiced: boolean;
  targetMidi: number | null;
  deviationCents: number;
  correctionCents: number;
  latencySamples: number;
  sampleRate: number;
}

export const EMPTY_METERS: VoiceChainMeters = {
  inputPeakDb: -120, outputPeakDb: -120, noiseReductionDb: 0, noiseLearned: false, learning: false, gateOpen: true,
  f0: 0, confidence: 0, voiced: false, targetMidi: null, deviationCents: 0, correctionCents: 0, latencySamples: 0, sampleRate: 48000,
};

export interface VoiceChain {
  /** Connect the microphone into this node and take processed audio from it. */
  readonly node: AudioWorkletNode;
  /** Fixed processing delay in seconds. Use it to align the processed voice with the backing track. */
  readonly latencySeconds: number;
  update(config: VoiceChainConfig): void;
  /** Capture a room-noise profile; resolves when finished. Keep the room quiet while it runs. */
  learnNoise(seconds: number): Promise<void>;
  getMeters(): VoiceChainMeters;
  dispose(): void;
}

export interface CreateVoiceChainOptions {
  workletUrl?: string;
  readyTimeoutMs?: number;
}

const loadedContexts = new WeakSet<object>();

export function isVoiceChainSupported(): boolean {
  return typeof window !== "undefined" && typeof AudioWorkletNode !== "undefined";
}

/**
 * Loads the local worklet and returns a controller. Throws with a human-readable message if the
 * browser cannot run it, so the caller can fall back to the basic Web Audio chain.
 */
export async function createVoiceChain(context: BaseAudioContext, config: VoiceChainConfig, options: CreateVoiceChainOptions = {}): Promise<VoiceChain> {
  if (typeof AudioWorkletNode === "undefined" || !context.audioWorklet) {
    throw new Error("This browser cannot run the on-device voice processor (AudioWorklet is unavailable).");
  }
  if (!loadedContexts.has(context)) {
    await context.audioWorklet.addModule(options.workletUrl ?? VOICE_CHAIN_WORKLET_URL);
    loadedContexts.add(context);
  }
  const normalized = normalizeVoiceChainConfig(config);
  const node = new AudioWorkletNode(context, VOICE_CHAIN_PROCESSOR, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 1,
    channelCountMode: "explicit",
    outputChannelCount: [1],
    processorOptions: {
      // Latency-affecting stages exist only when requested at start, so a plain take adds no delay.
      denoise: normalized.noise.enabled,
      quality: normalized.noise.quality,
      tune: normalized.tune.enabled,
      // Pitch analysis for the tuner readout is free of delay, so it always runs.
      trackPitch: true,
      voiceRange: normalized.tune.voiceRange,
      params: toWorkletParams(normalized),
    },
  });
  let meters: VoiceChainMeters = { ...EMPTY_METERS };
  let latencySamples = 0;
  const learnWaiters: Array<() => void> = [];
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => { resolveReady = resolve; });
  node.port.onmessage = (event: MessageEvent) => {
    const message = (event.data ?? {}) as { type?: string; latencySamples?: number; meters?: VoiceChainMeters };
    if (message.type === "ready") {
      latencySamples = Number(message.latencySamples) || 0;
      resolveReady();
    } else if (message.type === "meters" && message.meters) {
      meters = message.meters;
    } else if (message.type === "noise-learned") {
      while (learnWaiters.length) learnWaiters.shift()?.();
    }
  };
  await Promise.race([ready, new Promise<void>((resolve) => setTimeout(resolve, options.readyTimeoutMs ?? 1500))]);
  const sampleRate = context.sampleRate;
  return {
    node,
    get latencySeconds() { return (latencySamples || meters.latencySamples) / sampleRate; },
    update(next: VoiceChainConfig) {
      node.port.postMessage({ type: "params", params: toWorkletParams(normalizeVoiceChainConfig(next)) });
    },
    learnNoise(seconds: number) {
      const duration = Math.min(6, Math.max(0.3, seconds));
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, duration * 1000 + 2500);
        learnWaiters.push(() => { clearTimeout(timer); resolve(); });
        node.port.postMessage({ type: "learn-noise", seconds: duration });
      });
    },
    getMeters: () => meters,
    dispose() {
      try { node.port.postMessage({ type: "dispose" }); } catch { /* Port may already be closed. */ }
      try { node.port.onmessage = null; node.disconnect(); } catch { /* Node may already be disconnected. */ }
    },
  };
}

/**
 * Fetch the same-origin worklets once while online so the service worker caches them.
 * Recording with noise reduction, AutoPitch and lossless capture then keeps working offline.
 */
export function prefetchLiveStudioWorklets(): void {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  for (const url of [VOICE_CHAIN_WORKLET_URL, PCM_RECORDER_WORKLET_URL]) void fetch(url, { credentials: "same-origin" }).catch(() => undefined);
}
