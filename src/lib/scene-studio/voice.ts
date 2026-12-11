/**
 * Voice and sound: turn dialogue into timed speech, and mix speech with sound tracks into one mono audio buffer.
 *
 * Honest scope: this file contains no speech synthesiser. A {@link VoiceEngine} is the plug-in point for one that runs
 * on the person's own device (voice-engine.ts with voice-phonon-backend.ts runs Phonon 31m once its files are installed). Without one, the
 * scene still gets correct caption timing (estimated) and a silent speech track, and says so in plain words.
 * Recorded narration goes in as normal audio tracks. An engine that reports per-word and mouth-shape timing makes the
 * captions and the character's mouth follow the real voice.
 *
 * The mixing rules are plain arithmetic so Android and iOS can reproduce them exactly:
 *  - each source is placed at `start` seconds, read with linear interpolation, multiplied by `volume`;
 *  - looping sources repeat until the end of the scene;
 *  - the sum is only ever turned DOWN (to a peak of 0.98) when it would clip, never boosted.
 */
import { estimateSpokenLines, retimeFromDurations, retimeFromWordTimes } from "./captions.ts";
import type { RealWordTime, SpokenLine } from "./captions.ts";
import { estimateVisemes, parseViseme } from "./lip-sync.ts";
import type { MouthTrack, VisemeEvent } from "./lip-sync.ts";
import type { Scene, SceneIssue, VoiceSetting } from "./types.ts";

export interface SpeakRequest {
  text: string;
  voice: string;
  /** 0.5 to 2; the engine applies it. */
  speed: number;
  sampleRate: number;
  /** Who is speaking, so an engine can give each speaker a different voice when the scene names none. */
  speaker?: string;
  /** Cancels an in-flight worker request when the person cancels the scene build. */
  signal?: AbortSignal;
}

/** A word of the spoken audio: seconds from the start of that audio. */
export interface SpokenWordTime extends RealWordTime {
  text: string;
}

/** A mouth shape (an Oculus viseme name such as "aa") held for a while: seconds from the start of that audio. */
export interface SpokenViseme {
  viseme: string;
  start: number;
  end: number;
}

export interface SpokenAudio {
  samples: Float32Array;
  sampleRate: number;
  /** Real word timing, when the engine knows it. Captions then follow the voice instead of an estimate. */
  words?: SpokenWordTime[];
  /** Real mouth shapes, when the engine knows them. Otherwise they are estimated from the words. */
  visemes?: SpokenViseme[];
}

export interface VoiceEngine {
  id: string;
  /** Plain-words note shown to the person when this engine is in use, if any. */
  note?: string;
  /** Speak `text`, or return null when this engine cannot (the caption timing then stays estimated). */
  speak(req: SpeakRequest): Promise<SpokenAudio | null>;
  /** Plain-words notes gathered while speaking (for example a voice that had to be swapped). Read once after all lines. */
  report?(): string[];
}

/** Keeps timing and captions working with no sound: a silent track as long as the speech should take. */
export const SilentVoiceEngine: VoiceEngine = {
  id: "silent",
  note: "No voice is installed, so the speech is silent. Captions are timed to how long the words should take.",
  async speak(req) {
    const [line] = estimateSpokenLines([{ speaker: "x", text: req.text, start: 0 }], { x: { voice: req.voice, speed: req.speed } });
    const seconds = line ? line.end : 0;
    return { samples: new Float32Array(Math.ceil(seconds * req.sampleRate)), sampleRate: req.sampleRate };
  },
};

/** For devices where speech was asked for but nothing can make it: returns nothing and keeps the reason. */
export function unavailableVoiceEngine(reason: string): VoiceEngine {
  return { id: "unavailable", note: reason, async speak() { return null; } };
}

export interface SpeechClip {
  lineIndex: number;
  speaker: string;
  start: number;
  audio: SpokenAudio;
}

/** True when the audio reports usable per-word timing. */
const hasWordTiming = (audio: SpokenAudio): audio is SpokenAudio & { words: SpokenWordTime[] } => Array.isArray(audio.words) && audio.words.length > 0;

export interface SpeechTimeline {
  engineId: string;
  /** Lines retimed to the real spoken length where the engine returned audio. */
  lines: SpokenLine[];
  clips: SpeechClip[];
  /** Plain-words notes for the person (what could not be spoken, which engine is used). */
  notes: string[];
}

/** Minimum per-line allowance; the speech worker itself allows 60–180 seconds per line (voice-phonon-backend.ts). */
export const SCENE_SPEECH_BUDGET_MS = 60_000;
/** A scene-level safety ceiling, not a per-line cutoff. */
export const MAX_SCENE_SPEECH_BUDGET_MS = 15 * 60_000;

/**
 * Give every dialogue line enough time to use the same text-scaled window as the speech worker.
 * The former 60-second scene deadline could cancel one valid line before its own timeout.
 */
export function speechBudgetForLines(lines: readonly Pick<SpokenLine, "text">[]): number {
  if (lines.length === 0) return 0;
  const perLine = lines.reduce((total, line) => {
    const textLength = line.text.trim().length;
    const synthesisAllowance = Math.min(180_000, Math.max(SCENE_SPEECH_BUDGET_MS, SCENE_SPEECH_BUDGET_MS + textLength * 120));
    return total + synthesisAllowance + 2_000;
  }, 0);
  return Math.min(MAX_SCENE_SPEECH_BUDGET_MS, perLine);
}

/** Refuse a voice-enabled export when any dialogue line is missing or contains silent PCM. */
/** A requested audio track must survive the final scene mix with audible samples. */
export function assertRequiredAudioMix(requiresAudio: boolean, mixedHasSound: boolean): void {
  if (requiresAudio && !mixedHasSound) {
    throw new Error("The scene requires voice or sound, but the final audio mix contains no audible samples. No mute video was exported.");
  }
}

export function assertCompleteSpeechAudio(
  expectedLines: number,
  completedClips: number,
  silentLineIndexes: readonly number[] = [],
  detail?: string,
): void {
  if (expectedLines <= 0) return;
  const silent = new Set(silentLineIndexes).size;
  const missing = Math.max(0, expectedLines - completedClips) + silent;
  if (missing === 0) return;
  const reason = detail ? ` First issue: ${detail}` : "";
  throw new Error(`Voice generation failed for ${missing} of ${expectedLines} dialogue line(s). No video was exported.${reason}`);
}

/** Ask the engine to speak every line, in order, and retime the captions to the real lengths. */
export async function buildSpeechTimeline(
  lines: readonly SpokenLine[],
  voices: Readonly<Record<string, VoiceSetting>>,
  engine: VoiceEngine,
  sampleRate: number,
  signal?: AbortSignal,
  onProgress?: (completed: number, total: number, line: SpokenLine) => void,
  onAudio?: (clip: SpeechClip) => void,
  maxDurationMs = speechBudgetForLines(lines),
): Promise<SpeechTimeline> {
  const clips: SpeechClip[] = [];
  const durations: (number | undefined)[] = [];
  const notes: string[] = [];
  const missing = new Set<string>();
  if (engine.note) notes.push(engine.note);

  // Per-line worker timeouts prevent an infinite wait. The scene deadline sums those
  // bounded allowances instead of cancelling a valid line at the old 60-second mark.
  const speechAbort = new AbortController();
  const forwardAbort = () => speechAbort.abort();
  if (signal?.aborted) forwardAbort();
  else signal?.addEventListener("abort", forwardAbort, { once: true });
  const budget = Math.max(1, Number.isFinite(maxDurationMs) ? maxDurationMs : SCENE_SPEECH_BUDGET_MS);
  let budgetExpired = false;
  const budgetTimer = lines.length > 0
    ? setTimeout(() => {
        budgetExpired = true;
        speechAbort.abort();
      }, budget)
    : undefined;

  const markRemainingAsEstimated = (from: number) => {
    for (let remaining = from; remaining < lines.length; remaining++) {
      durations.push(undefined);
      missing.add(lines[remaining].speaker);
    }
    if (from < lines.length) {
      notes.push(`The scene reached its ${Math.ceil(budget / 1000)}-second voice-generation budget before all dialogue could be synthesized.`);
      onProgress?.(lines.length, lines.length, lines[lines.length - 1]);
    }
  };

  try {
    for (let i = 0; i < lines.length; i++) {
      if (signal?.aborted) {
        const e = new Error("The voice was cancelled.");
        e.name = "AbortError";
        throw e;
      }
      if (budgetExpired) {
        markRemainingAsEstimated(i);
        break;
      }
      const line = lines[i];
      const setting = voices[line.speaker];
      onProgress?.(i, lines.length, line);
      let audio: SpokenAudio | null = null;
      try {
        audio = await engine.speak({
          text: line.text,
          voice: setting?.voice ?? "default",
          speed: setting?.speed ?? 1,
          sampleRate,
          speaker: line.speaker,
          signal: speechAbort.signal,
        });
      } catch (e) {
        if (signal?.aborted) {
          const cancelled = new Error("The voice was cancelled.");
          cancelled.name = "AbortError";
          throw cancelled;
        }
        if (budgetExpired) {
          markRemainingAsEstimated(i);
          break;
        }
        notes.push(`The voice could not speak "${line.text.slice(0, 40)}": ${e instanceof Error ? e.message : String(e)}`);
      }
      if (audio && audio.samples.length > 0 && audio.sampleRate > 0) {
        const clip = { lineIndex: i, speaker: line.speaker, start: line.start, audio };
        const audioDuration = audio.samples.length / audio.sampleRate;
        clips.push(clip);
        durations.push(audioDuration);
        // The caller may immediately mix this PCM and clear clip.audio.samples to keep
        // long projects from retaining every dialogue line in memory at the same time.
        onAudio?.(clip);
      } else {
        durations.push(undefined);
        missing.add(line.speaker);
      }
      onProgress?.(i + 1, lines.length, line);
    }
  } finally {
    if (budgetTimer !== undefined) clearTimeout(budgetTimer);
    signal?.removeEventListener("abort", forwardAbort);
  }
  if (missing.size > 0 && engine.id !== "silent") notes.push(`No speech could be made for: ${[...missing].join(", ")}. Their captions are timed by estimate.`);
  if (engine.report) {
    try {
      notes.push(...engine.report());
    } catch {
      // a note that cannot be read is not worth failing the video over
    }
  }
  // Even stretch for every line first, then real per-word times for the lines whose voice reported them.
  const retimed = retimeFromDurations(lines, durations);
  for (const clip of clips) {
    if (hasWordTiming(clip.audio)) retimed[clip.lineIndex] = retimeFromWordTimes(lines[clip.lineIndex], clip.audio.words, durations[clip.lineIndex] as number);
  }
  return { engineId: engine.id, lines: retimed, clips, notes };
}

/**
 * Mouth shapes for every speaker, in scene seconds. A line whose voice reported real mouth shapes uses them;
 * every other line gets shapes estimated from its (retimed) words, so the mouth moves for silent scenes too.
 */
export function mouthTrackFor(timeline: Pick<SpeechTimeline, "lines" | "clips">): MouthTrack {
  const real = new Map(timeline.clips.map((c) => [c.lineIndex, c] as const));
  const out: Record<string, VisemeEvent[]> = {};
  const estimated = estimateVisemes(timeline.lines.filter((_, i) => !(real.get(i)?.audio.visemes?.length)));
  for (const [speaker, events] of Object.entries(estimated)) out[speaker] = [...events];
  timeline.lines.forEach((line, i) => {
    const clip = real.get(i);
    const given = clip?.audio.visemes;
    if (!clip || !given || given.length === 0) return;
    const list = (out[line.speaker] ??= []);
    for (const v of given) {
      const viseme = parseViseme(v.viseme);
      if (!viseme || !Number.isFinite(v.start) || !Number.isFinite(v.end) || v.end <= v.start) continue;
      list.push({ viseme, start: clip.start + v.start, end: clip.start + v.end });
    }
  });
  for (const list of Object.values(out)) list.sort((a, b) => a.start - b.start || a.end - b.end);
  return out;
}

// ---- mixing ----------------------------------------------------------------------------------

export interface MixSource {
  samples: Float32Array;
  sampleRate: number;
  /** Seconds from scene start. */
  start: number;
  volume: number;
  loop: boolean;
}

const PEAK = 0.98;

/** Add one source into an existing mono buffer without normalising yet. */
export function addMixSource(out: Float32Array, sampleRate: number, s: MixSource): void {
  const n = s.samples.length;
  if (n === 0 || !(sampleRate > 0) || !(s.sampleRate > 0) || !(s.volume > 0)) return;
  const total = out.length;
  const first = Math.max(0, Math.ceil(s.start * sampleRate));
  const lengthOut = (n / s.sampleRate) * sampleRate;
  const last = s.loop ? total : Math.min(total, Math.ceil(s.start * sampleRate + lengthOut));
  for (let i = first; i < last; i++) {
    let pos = (i / sampleRate - s.start) * s.sampleRate;
    if (s.loop) pos = pos % n;
    const a = Math.floor(pos);
    const frac = pos - a;
    const x = s.samples[a] ?? 0;
    const y = a + 1 < n ? s.samples[a + 1] : s.loop ? s.samples[0] : x;
    out[i] += (x + (y - x) * frac) * s.volume;
  }
}

/** Limit the final mix to a peak of 0.98, only turning audio down and never boosting it. */
export function normalizeMix(out: Float32Array): void {
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > PEAK) {
    const gain = PEAK / peak;
    for (let i = 0; i < out.length; i++) out[i] *= gain;
  }
}

/** Mono mix of all sources, `ceil(seconds × sampleRate)` samples long. */
export function mixAudio(sources: readonly MixSource[], sampleRate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.max(0, Math.ceil(seconds * sampleRate)));
  for (const source of sources) addMixSource(out, sampleRate, source);
  normalizeMix(out);
  return out;
}

/** True when the buffer contains any sound at all (so a silent scene can skip the audio track). */
export function hasSound(samples: Float32Array): boolean {
  for (let i = 0; i < samples.length; i++) if (samples[i] !== 0) return true;
  return false;
}

// ---- warnings --------------------------------------------------------------------------------

/**
 * Plain-words warnings about the speech, from the (estimated or real) timing: speech that runs past the end of
 * the scene, and one speaker talking over themselves.
 */
export function checkSpeech(scene: Pick<Scene, "settings" | "dialogue">, lines: readonly SpokenLine[]): SceneIssue[] {
  const issues: SceneIssue[] = [];
  const duration = scene.settings.duration;
  const index = new Map<string, number[]>();
  scene.dialogue.forEach((d, i) => index.set(`${d.speaker}\u0000${d.text}\u0000${d.start}`, [...(index.get(`${d.speaker}\u0000${d.text}\u0000${d.start}`) ?? []), i]));
  const pathOf = (l: SpokenLine) => {
    const hit = index.get(`${l.speaker}\u0000${l.text}\u0000${l.start}`)?.shift();
    return hit === undefined ? "$.dialogue" : `$.dialogue[${hit}]`;
  };
  const paths = lines.map(pathOf);
  lines.forEach((l, i) => {
    if (l.start < duration && l.end > duration + 0.05) {
      issues.push({
        severity: "warning",
        code: "speech-past-end",
        path: `${paths[i]}.start`,
        message: `"${l.text.slice(0, 40)}" will still be spoken when the scene ends at ${duration}s (it needs until about ${Math.round(l.end * 10) / 10}s), so the end is cut off.`,
        fix: `Start this line earlier, shorten it, or make "settings.duration" at least ${Math.ceil(l.end + 0.5)}.`,
      });
    }
  });
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].start >= lines[i].end) continue;
      if (lines[i].speaker !== lines[j].speaker) continue;
      issues.push({
        severity: "warning",
        code: "speech-overlap",
        path: `${paths[j]}.start`,
        message: `"${lines[j].speaker}" starts a new line at ${lines[j].start}s while still saying "${lines[i].text.slice(0, 40)}" (until about ${Math.round(lines[i].end * 10) / 10}s).`,
        fix: `Start the second line at ${Math.ceil(lines[i].end * 10) / 10}s or later, or give it to a different speaker.`,
      });
    }
  }
  return issues;
}
