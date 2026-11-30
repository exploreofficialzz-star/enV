/**
 * Small, dependency-free music theory helpers for the live studio UI.
 * The AudioWorklet in public/worklets/env-voice-chain.js carries its own copy of the scale and
 * nearest-note logic (worklets cannot import app modules); music-theory.test.ts keeps both in sync.
 */

export const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"] as const;

export type ScaleId =
  | "chromatic"
  | "major"
  | "minor"
  | "harmonic-minor"
  | "pentatonic-major"
  | "pentatonic-minor"
  | "blues"
  | "dorian"
  | "mixolydian";

export const SCALES: ReadonlyArray<{ id: ScaleId; label: string; intervals: readonly number[]; hint: string }> = [
  { id: "chromatic", label: "Chromatic (any note)", intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], hint: "Snaps to the nearest semitone. Safest when you do not know the key." },
  { id: "major", label: "Major", intervals: [0, 2, 4, 5, 7, 9, 11], hint: "Bright, most pop and gospel." },
  { id: "minor", label: "Natural minor", intervals: [0, 2, 3, 5, 7, 8, 10], hint: "Darker, common in R&B, trap and rock." },
  { id: "harmonic-minor", label: "Harmonic minor", intervals: [0, 2, 3, 5, 7, 8, 11], hint: "Dramatic leading tone." },
  { id: "pentatonic-major", label: "Major pentatonic", intervals: [0, 2, 4, 7, 9], hint: "Five forgiving notes; country, gospel, folk." },
  { id: "pentatonic-minor", label: "Minor pentatonic", intervals: [0, 3, 5, 7, 10], hint: "Rock, blues and afrobeats melodies." },
  { id: "blues", label: "Blues", intervals: [0, 3, 5, 6, 7, 10], hint: "Adds the blue note." },
  { id: "dorian", label: "Dorian", intervals: [0, 2, 3, 5, 7, 9, 10], hint: "Minor with a lifted sixth." },
  { id: "mixolydian", label: "Mixolydian", intervals: [0, 2, 4, 5, 7, 9, 10], hint: "Major with a flat seventh." },
];

export function isScaleId(value: unknown): value is ScaleId {
  return typeof value === "string" && SCALES.some((scale) => scale.id === value);
}

export function normalizeRoot(root: unknown): number {
  const value = typeof root === "number" && Number.isFinite(root) ? Math.round(root) : 0;
  return ((value % 12) + 12) % 12;
}

/** Twelve flags, true where the pitch class belongs to the scale. */
export function scaleMask(root: number, scaleId: ScaleId): boolean[] {
  const scale = SCALES.find((candidate) => candidate.id === scaleId) ?? SCALES[0]!;
  const mask = new Array<boolean>(12).fill(false);
  const tonic = normalizeRoot(root);
  for (const interval of scale.intervals) mask[(tonic + interval) % 12] = true;
  return mask;
}

export function hzToMidi(hz: number, referenceA = 440): number {
  return 69 + 12 * Math.log2(hz / referenceA);
}

export function midiToHz(midi: number, referenceA = 440): number {
  return referenceA * Math.pow(2, (midi - 69) / 12);
}

export function noteName(midi: number): string {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12] ?? "C";
  return `${name}${Math.floor(rounded / 12) - 1}`;
}

export interface TunerReading {
  note: string;
  midi: number;
  /** Signed distance from the nearest chromatic note, −50…+50. */
  cents: number;
  frequency: number;
}

/** Tuner-style reading against the nearest chromatic note; null when there is no usable pitch. */
export function readTuner(frequency: number, referenceA = 440): TunerReading | null {
  if (!Number.isFinite(frequency) || frequency < 20 || frequency > 5000) return null;
  const midiFloat = hzToMidi(frequency, referenceA);
  const midi = Math.round(midiFloat);
  return { note: noteName(midi), midi, cents: (midiFloat - midi) * 100, frequency };
}

/** Nearest allowed integer MIDI note for a fractional pitch. Matches the worklet implementation. */
export function nearestAllowedNote(midi: number, mask: readonly boolean[]): number {
  const centre = Math.round(midi);
  let best = centre;
  let bestDistance = Infinity;
  for (let candidate = centre - 7; candidate <= centre + 7; candidate++) {
    if (!mask[((candidate % 12) + 12) % 12]) continue;
    const distance = Math.abs(candidate - midi);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}

export function formatCents(cents: number): string {
  const rounded = Math.round(cents);
  return `${rounded > 0 ? "+" : ""}${rounded}¢`;
}
