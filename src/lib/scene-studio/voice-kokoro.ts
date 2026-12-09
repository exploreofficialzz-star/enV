/**
 * Kokoro voice for Scene Studio: a {@link VoiceEngine} that speaks with the Kokoro-82M model on the person's device.
 *
 * This file holds everything that can be tested without a browser: choosing a voice for each speaker, resampling,
 * turning the model's word and mouth-shape timing into {@link SpokenAudio}, and the engine itself. The model is
 * reached through a {@link SpeechBackend}; the one real backend (voice-headtts-backend.ts) is the only code that
 * touches the browser, a Web Worker or the model files, and it is loaded on demand so a missing model can never
 * break the build or the rest of the tool.
 *
 * Voices: Kokoro-82M is Apache-2.0 and the HeadTTS runner used here is MIT (both read from their repositories on 24 Nov
 * 2026). HeadTTS documents English only, so the catalogue below is the 28 English voices. Every id was checked against
 * the model's published `voices/` folder (see apps/shared/scene-studio/voice-models.json, which pins each file by
 * SHA-256). A voice that is missing from the installed files is still swapped for the default one with a plain-words
 * note, never a failure.
 */
import type { SpeakRequest, SpokenAudio, SpokenViseme, SpokenWordTime, VoiceEngine } from "./voice.ts";

export const KOKORO_SAMPLE_RATE = 24_000;
export const DEFAULT_FEMALE_KOKORO_VOICE = "af_bella";
export const DEFAULT_MALE_KOKORO_VOICE = "am_adam";
/** The two small voice packs installed automatically when Scene Studio opens. */
export const DEFAULT_SCENE_KOKORO_VOICES: readonly string[] = [
  DEFAULT_FEMALE_KOKORO_VOICE,
  DEFAULT_MALE_KOKORO_VOICE,
];
/** Backwards-compatible name for the default female voice. */
export const DEFAULT_KOKORO_VOICE = DEFAULT_FEMALE_KOKORO_VOICE;

export interface KokoroVoiceInfo {
  id: string;
  label: string;
  gender: "female" | "male";
  accent: "american" | "british";
}

export const KOKORO_VOICES: readonly KokoroVoiceInfo[] = [
  { id: "af_alloy", label: "Alloy (American, female)", gender: "female", accent: "american" },
  { id: "af_aoede", label: "Aoede (American, female)", gender: "female", accent: "american" },
  { id: "af_bella", label: "Bella (American, female)", gender: "female", accent: "american" },
  { id: "af_heart", label: "Heart (American, female)", gender: "female", accent: "american" },
  { id: "af_jessica", label: "Jessica (American, female)", gender: "female", accent: "american" },
  { id: "af_kore", label: "Kore (American, female)", gender: "female", accent: "american" },
  { id: "af_nicole", label: "Nicole (American, female)", gender: "female", accent: "american" },
  { id: "af_nova", label: "Nova (American, female)", gender: "female", accent: "american" },
  { id: "af_river", label: "River (American, female)", gender: "female", accent: "american" },
  { id: "af_sarah", label: "Sarah (American, female)", gender: "female", accent: "american" },
  { id: "af_sky", label: "Sky (American, female)", gender: "female", accent: "american" },
  { id: "am_adam", label: "Adam (American, male)", gender: "male", accent: "american" },
  { id: "am_echo", label: "Echo (American, male)", gender: "male", accent: "american" },
  { id: "am_eric", label: "Eric (American, male)", gender: "male", accent: "american" },
  { id: "am_fenrir", label: "Fenrir (American, male)", gender: "male", accent: "american" },
  { id: "am_liam", label: "Liam (American, male)", gender: "male", accent: "american" },
  { id: "am_michael", label: "Michael (American, male)", gender: "male", accent: "american" },
  { id: "am_onyx", label: "Onyx (American, male)", gender: "male", accent: "american" },
  { id: "am_puck", label: "Puck (American, male)", gender: "male", accent: "american" },
  { id: "am_santa", label: "Santa (American, male)", gender: "male", accent: "american" },
  { id: "bf_alice", label: "Alice (British, female)", gender: "female", accent: "british" },
  { id: "bf_emma", label: "Emma (British, female)", gender: "female", accent: "british" },
  { id: "bf_isabella", label: "Isabella (British, female)", gender: "female", accent: "british" },
  { id: "bf_lily", label: "Lily (British, female)", gender: "female", accent: "british" },
  { id: "bm_daniel", label: "Daniel (British, male)", gender: "male", accent: "british" },
  { id: "bm_fable", label: "Fable (British, male)", gender: "male", accent: "british" },
  { id: "bm_george", label: "George (British, male)", gender: "male", accent: "british" },
  { id: "bm_lewis", label: "Lewis (British, male)", gender: "male", accent: "british" },
];

const KNOWN_IDS = new Set(KOKORO_VOICES.map((v) => v.id));

/** Scenes without explicit voice directions use only the two packs installed at startup. */
const SPREAD: readonly string[] = DEFAULT_SCENE_KOKORO_VOICES;

/** FNV-1a, 32 bit: the same text gives the same number on every platform. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const poolFor = (gender: "female" | "male" | null, accent: "american" | "british" | null): string[] =>
  KOKORO_VOICES.filter((v) => (!gender || v.gender === gender) && (!accent || v.accent === accent)).map((v) => v.id);

/**
 * The Kokoro voice for a scene's `voice` value and the speaker's name.
 *  - An exact Kokoro id ("am_adam") is used as is.
 *  - Words like "female", "man", "british" pick from the matching voices, one per speaker name.
 *  - "default" or anything unknown spreads speakers over a fixed list by name.
 * No speaker name gives the default voice.
 */
export function resolveKokoroVoice(requested: string | undefined, speaker?: string): string {
  const wanted = (requested ?? "default").trim().toLowerCase();
  if (KNOWN_IDS.has(wanted)) return wanted;
  const key = speaker ? fnv1a(speaker.toLowerCase()) : 0;
  const words = wanted.split(/[\s_,/-]+/).filter(Boolean);
  const has = (...names: string[]) => words.some((w) => names.includes(w));
  const gender = has("female", "woman", "girl", "lady", "f") ? "female" : has("male", "man", "boy", "guy", "m") ? "male" : null;
  const accent = has("british", "uk", "english") ? "british" : has("american", "us") ? "american" : null;
  if (gender && (!accent || accent === "american")) {
    return gender === "male" ? DEFAULT_MALE_KOKORO_VOICE : DEFAULT_FEMALE_KOKORO_VOICE;
  }
  if (gender || accent) {
    const pool = poolFor(gender, accent);
    if (pool.length > 0) return speaker ? pool[key % pool.length] : pool[0];
  }
  return speaker ? SPREAD[key % SPREAD.length] : DEFAULT_KOKORO_VOICE;
}

// ---- audio helpers ---------------------------------------------------------------------------

/** Linear-interpolation resampling. Same rate returns a copy. Non-finite samples become 0. */
export function resampleLinear(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (!(fromRate > 0) || !(toRate > 0) || samples.length === 0) return new Float32Array(0);
  if (fromRate === toRate) {
    const copy = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) copy[i] = Number.isFinite(samples[i]) ? samples[i] : 0;
    return copy;
  }
  const length = Math.max(1, Math.round((samples.length * toRate) / fromRate));
  const out = new Float32Array(length);
  const step = fromRate / toRate;
  for (let i = 0; i < length; i++) {
    const pos = i * step;
    const a = Math.min(samples.length - 1, Math.floor(pos));
    const b = Math.min(samples.length - 1, a + 1);
    const frac = pos - a;
    const x = Number.isFinite(samples[a]) ? samples[a] : 0;
    const y = Number.isFinite(samples[b]) ? samples[b] : 0;
    out[i] = x + (y - x) * frac;
  }
  return out;
}

// ---- backend ---------------------------------------------------------------------------------

export interface BackendSynthesisRequest {
  text: string;
  /** A Kokoro voice id. */
  voice: string;
  speed: number;
}

/** What a model runner returns for one piece of text. Times are milliseconds from the start of the audio (HeadTTS's units). */
export interface BackendSynthesis {
  samples: Float32Array;
  sampleRate: number;
  words?: string[];
  wtimes?: number[];
  wdurations?: number[];
  visemes?: (string | number)[];
  vtimes?: number[];
  vdurations?: number[];
}

export interface SpeechBackend {
  /** Download (first use) and start the model. `onProgress` gets 0 to 1. Resolves when the model can speak. */
  load(onProgress: (fraction: number) => void): Promise<void>;
  /** Resolve/cache a voice embedding before a long dialogue render begins. */
  prepareVoice?(voice: string, signal?: AbortSignal): Promise<void>;
  synthesize(req: BackendSynthesisRequest, signal?: AbortSignal): Promise<BackendSynthesis>;
  dispose(): void;
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Word timing in seconds from the backend's millisecond arrays; null when they are missing, mismatched or unusable. */
export function wordTimesFrom(s: BackendSynthesis, shift = 0): SpokenWordTime[] | null {
  const { words, wtimes, wdurations } = s;
  if (!words || !wtimes || words.length === 0 || words.length !== wtimes.length) return null;
  const out: SpokenWordTime[] = [];
  for (let i = 0; i < words.length; i++) {
    const start = wtimes[i];
    const end = wdurations && finite(wdurations[i]) ? start + wdurations[i] : i + 1 < wtimes.length ? wtimes[i + 1] : start;
    if (!finite(start) || !finite(end) || start < 0 || end < start) return null;
    out.push({ text: String(words[i]), start: start / 1000 + shift, end: end / 1000 + shift });
  }
  return out;
}

/** Mouth-shape timing in seconds; entries that are not a known viseme or have no length are dropped. */
export function visemeTimesFrom(s: BackendSynthesis, shift = 0): SpokenViseme[] | null {
  const { visemes, vtimes, vdurations } = s;
  if (!visemes || !vtimes || visemes.length === 0 || visemes.length !== vtimes.length) return null;
  const out: SpokenViseme[] = [];
  for (let i = 0; i < visemes.length; i++) {
    const start = vtimes[i];
    const end = vdurations && finite(vdurations[i]) ? start + vdurations[i] : i + 1 < vtimes.length ? vtimes[i + 1] : start;
    if (!finite(start) || !finite(end) || end <= start || start < 0) continue;
    out.push({ viseme: String(visemes[i]), start: start / 1000 + shift, end: end / 1000 + shift });
  }
  return out.length > 0 ? out : null;
}

/** Seconds of silence put in front of every line. Guards against a cold start clipping the first sound (a reported risk). */
export const LEAD_SILENCE_SECONDS = 0.04;

/** Turn a backend result into audio at `sampleRate`, with word and mouth timing moved by the lead silence. */
export function toSpokenAudio(s: BackendSynthesis, sampleRate: number, lead = LEAD_SILENCE_SECONDS): SpokenAudio | null {
  if (!s.samples || s.samples.length === 0) return null;
  const body = resampleLinear(s.samples, s.sampleRate, sampleRate);
  if (body.length === 0) return null;
  const pad = Math.max(0, Math.round(lead * sampleRate));
  const samples = new Float32Array(pad + body.length);
  samples.set(body, pad);
  const shift = pad / sampleRate;
  const audio: SpokenAudio = { samples, sampleRate };
  const words = wordTimesFrom(s, shift);
  if (words) audio.words = words;
  const visemes = visemeTimesFrom(s, shift);
  if (visemes) audio.visemes = visemes;
  return audio;
}

// ---- engine ----------------------------------------------------------------------------------

const clampSpeed = (v: number) => (Number.isFinite(v) ? Math.min(2, Math.max(0.5, v)) : 1);
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isMissingVoiceError = (e: unknown) => /not installed|not available|not found|\b404\b|failed to fetch|fetch failed/i.test(errorText(e));

function assertAudibleSynthesis(result: BackendSynthesis, voice: string): void {
  if (!(result.sampleRate > 0) || result.samples.length === 0) {
    throw new Error(`The ${voice} voice returned no audio samples.`);
  }
  let peak = 0;
  for (const sample of result.samples) {
    if (!Number.isFinite(sample)) throw new Error(`The ${voice} voice returned invalid audio samples.`);
    peak = Math.max(peak, Math.abs(sample));
  }
  if (peak < 0.00001) throw new Error(`The ${voice} voice generated silent audio.`);
}

export class KokoroVoiceEngine implements VoiceEngine {
  readonly id = "kokoro";
  readonly note = "Speech is made on this device with the Kokoro voice.";
  private readonly backend: SpeechBackend;
  private readonly lead: number;
  private readonly notes = new Set<string>();
  private readonly voiceFallbacks = new Map<string, string>();
  private readonly preparedVoices = new Set<string>();
  /** HeadTTS keeps voice/speed in shared worker state, so each setup+synthesis pair is serialized. */
  private synthesisQueue: Promise<void> = Promise.resolve();
  private loading: Promise<void> | null = null;
  private loadFailure: string | null = null;
  private warmupFailure: string | null = null;

  constructor(backend: SpeechBackend, options: { leadSilenceSeconds?: number } = {}) {
    this.backend = backend;
    this.lead = options.leadSilenceSeconds ?? LEAD_SILENCE_SECONDS;
  }

  /**
   * Load the model (once) and speak a short phrase so the first real line is not the cold start. Safe to call many
   * times: everyone shares one load. Rejects with a plain-words message when the model cannot start.
   */
  prepare(onProgress: (fraction: number) => void = () => undefined): Promise<void> {
    if (this.loadFailure) return Promise.reject(new Error(this.loadFailure));
    if (!this.loading) {
      this.loading = (async () => {
        try {
          await this.backend.load(onProgress);
        } catch (e) {
          this.loadFailure = `The voice could not start: ${errorText(e)}`;
          this.loading = null;
          throw new Error(this.loadFailure);
        }
        try {
          // "ready" means both default genders have actually generated audible PCM, not merely
          // that files downloaded or the worker emitted its ready event.
          for (const voice of DEFAULT_SCENE_KOKORO_VOICES) {
            const sample = await this.synthesizeQueued({ text: "Ready.", voice, speed: 1 });
            assertAudibleSynthesis(sample, voice);
            this.preparedVoices.add(voice);
          }
        } catch (e) {
          this.warmupFailure = errorText(e);
          this.loadFailure = `The voice could not start: ${this.warmupFailure}`;
          this.loading = null;
          throw new Error(this.loadFailure);
        }
      })();
    }
    return this.loading;
  }

  /** Queue an entire setup+synthesis operation because HeadTTS has one worker-wide voice setting. */
  private synthesizeQueued(request: BackendSynthesisRequest, signal?: AbortSignal): Promise<BackendSynthesis> {
    const work = this.synthesisQueue.catch(() => undefined).then(() => this.backend.synthesize(request, signal));
    this.synthesisQueue = work.then(() => undefined, () => undefined);
    return work;
  }

  /** Download and verify exactly this voice; never substitute a different speaker's voice. */
  async prepareExactVoice(requestedVoice: string, signal?: AbortSignal): Promise<void> {
    await this.prepare();
    if (signal?.aborted) {
      const error = new Error("Voice preparation was cancelled.");
      error.name = "AbortError";
      throw error;
    }
    const voice = resolveKokoroVoice(requestedVoice);
    if (this.preparedVoices.has(voice)) return;
    const sample = await this.synthesizeQueued({ text: "Ready.", voice, speed: 1 }, signal);
    assertAudibleSynthesis(sample, voice);
    this.preparedVoices.add(voice);
    this.voiceFallbacks.delete(voice);
  }

  /** Map a prompt-requested voice to a prepared gender-matched default until its download completes. */
  usePreparedFallback(requestedVoice: string, fallbackVoice: string): void {
    const requested = resolveKokoroVoice(requestedVoice);
    const fallback = resolveKokoroVoice(fallbackVoice);
    if (!this.preparedVoices.has(fallback)) throw new Error(`The fallback voice "${fallback}" is not prepared.`);
    this.voiceFallbacks.set(requested, fallback);
  }

  /**
   * Load each voice embedding needed by a scene before its first spoken line. HeadTTS
   * stores these in its worker, so a late first-use download cannot stall the middle of a render.
   */
  async prepareVoices(
    requestedVoices: readonly string[],
    onProgress: (done: number, total: number, voiceId: string) => void = () => undefined,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.prepare();
    const voices = [...new Set(requestedVoices.map((voice) => resolveKokoroVoice(voice)))];
    for (let i = 0; i < voices.length; i++) {
      if (signal?.aborted) {
        const error = new Error("Voice preparation was cancelled.");
        error.name = "AbortError";
        throw error;
      }
      const voice = voices[i];
      if (!this.preparedVoices.has(voice)) {
        try {
          await this.prepareExactVoice(voice, signal);
        } catch (cause) {
          if (signal?.aborted || (cause instanceof Error && cause.name === "AbortError") ||
              DEFAULT_SCENE_KOKORO_VOICES.includes(voice) || !isMissingVoiceError(cause)) throw cause;
          const fallback = KOKORO_VOICES.find((item) => item.id === voice)?.gender === "male"
            ? DEFAULT_MALE_KOKORO_VOICE
            : DEFAULT_FEMALE_KOKORO_VOICE;
          if (!this.preparedVoices.has(fallback)) throw cause;
          this.voiceFallbacks.set(voice, fallback);
          this.notes.add(`The voice "${voice}" is not available yet, so "${fallback}" will be used. Download the selected voice in Scene Studio to use it.`);
        }
      }
      onProgress(i + 1, voices.length, voice);
    }
  }

  async speak(req: SpeakRequest): Promise<SpokenAudio | null> {
    if (req.text.trim().length === 0) return null;
    try {
      await this.prepare();
    } catch (e) {
      if (this.warmupFailure) {
        this.notes.add(`The voice could not start: ${this.warmupFailure}`);
        throw new Error(this.warmupFailure);
      }
      this.notes.add(errorText(e));
      return null;
    }
    const speed = clampSpeed(req.speed);
    const requestedVoice = resolveKokoroVoice(req.voice, req.speaker);
    const gender = KOKORO_VOICES.find((item) => item.id === requestedVoice)?.gender ?? "female";
    const fallback = gender === "male" ? DEFAULT_MALE_KOKORO_VOICE : DEFAULT_FEMALE_KOKORO_VOICE;
    let voice = this.voiceFallbacks.get(requestedVoice);

    // Never fetch an optional voice as a side effect of scene rendering or speech synthesis.
    // Only prepareExactVoice(), called by the explicit Download action, can add it to this set.
    if (!voice && this.preparedVoices.has(requestedVoice)) {
      voice = requestedVoice;
    } else if (!voice) {
      if (!this.preparedVoices.has(fallback)) {
        throw new Error(`The prepared ${gender} default voice "${fallback}" is not available.`);
      }
      voice = fallback;
      this.voiceFallbacks.set(requestedVoice, fallback);
      this.notes.add(
        `The voice "${requestedVoice}" has not been downloaded. The prepared ${gender} voice "${fallback}" was used instead. Choose Download to install it.`,
      );
    }

    let result: BackendSynthesis;
    try {
      result = await this.synthesizeQueued({ text: req.text, voice, speed }, req.signal);
    } catch (first) {
      if (req.signal?.aborted || (first instanceof Error && first.name === "AbortError") ||
          voice === fallback || !isMissingVoiceError(first)) throw first;
      this.notes.add(`The voice "${voice}" is not installed, so the prepared ${gender} voice "${fallback}" was used for it.`);
      this.voiceFallbacks.set(requestedVoice, fallback);
      result = await this.synthesizeQueued({ text: req.text, voice: fallback, speed }, req.signal);
    }
    return toSpokenAudio(result, req.sampleRate, this.lead);
  }

  report(): string[] {
    return [...this.notes];
  }

  dispose(): void {
    this.backend.dispose();
    this.preparedVoices.clear();
    this.synthesisQueue = Promise.resolve();
    this.loading = null;
  }
}
