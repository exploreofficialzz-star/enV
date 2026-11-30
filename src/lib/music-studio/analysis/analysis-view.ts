/**
 * Pure helpers that turn a TrackAnalysis into what the Music Studio analysis panel draws.
 * No DOM and no React, so every rule here is unit tested (analysis-view.test.ts).
 */
import { PITCH_CLASSES, type ChordSegment } from "./harmony.ts";
import type { TrackAnalysis } from "./analyze-track.ts";
import { suggestCapoShapes, suggestDiatonicChords } from "../../engines/audio-studio.ts";

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** m:ss for a position in seconds; negative or invalid values read as 0:00. */
export function formatClock(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export interface ChordBlock {
  label: string;
  start: number;
  end: number;
  /** Position and width as a percentage of the track length, for the timeline strip. */
  leftPct: number;
  widthPct: number;
  minor: boolean;
  /** True for stretches with no clear harmony (the detector labels them "N"). */
  silent: boolean;
}

/** Chord segments as timeline blocks. Segments are clipped to the track and empty ones are dropped. */
export function chordBlocks(chords: readonly ChordSegment[], durationSeconds: number): ChordBlock[] {
  if (!(durationSeconds > 0)) return [];
  const blocks: ChordBlock[] = [];
  for (const chord of chords) {
    const start = clamp(chord.start, 0, durationSeconds), end = clamp(chord.end, 0, durationSeconds);
    if (!(end > start)) continue;
    blocks.push({
      label: chord.label, start, end,
      leftPct: (start / durationSeconds) * 100, widthPct: ((end - start) / durationSeconds) * 100,
      minor: chord.minor, silent: chord.label === "N",
    });
  }
  return blocks;
}

export interface BeatMark { time: number; leftPct: number; bar: boolean }

/** Beat ticks for the grid strip; the first beat of each bar is marked so it can be drawn taller. */
export function beatMarks(beats: readonly number[], downbeats: readonly number[], durationSeconds: number): BeatMark[] {
  if (!(durationSeconds > 0)) return [];
  const bars = new Set(downbeats.map((time) => Math.round(time * 1000)));
  const marks: BeatMark[] = [];
  for (const time of beats) {
    if (!(time >= 0 && time <= durationSeconds)) continue;
    marks.push({ time, leftPct: (time / durationSeconds) * 100, bar: bars.has(Math.round(time * 1000)) });
  }
  return marks;
}

/** Index of the last value that is <= target in an ascending list, or -1 when every value is later. */
function lastAtOrBefore(sorted: readonly number[], target: number): number {
  let low = 0, high = sorted.length - 1, found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (sorted[mid]! <= target) { found = mid; low = mid + 1; } else high = mid - 1;
  }
  return found;
}

/** Bar and beat under a playhead position, or null before the first bar start (a pickup or intro). */
export function positionAt(analysis: Pick<TrackAnalysis, "beats" | "downbeats" | "beatsPerBar">, seconds: number): { bar: number; beat: number } | null {
  const bar = lastAtOrBefore(analysis.downbeats, seconds);
  if (bar < 0) return null;
  const barStart = analysis.downbeats[bar]!;
  const firstBeat = lastAtOrBefore(analysis.beats, barStart + 1e-6);
  const nowBeat = lastAtOrBefore(analysis.beats, seconds);
  const beat = firstBeat < 0 || nowBeat < firstBeat ? 1 : nowBeat - firstBeat + 1;
  return { bar: bar + 1, beat: clamp(beat, 1, analysis.beatsPerBar) };
}

/** Plain-language tuning note. Detuning below 5 cents is not audible, so it reads as in tune. */
export function describeTuning(cents: number): string {
  if (!Number.isFinite(cents) || Math.abs(cents) < 5) return "In tune with A=440";
  const rounded = Math.round(Math.abs(cents));
  return `${rounded} cents ${cents > 0 ? "sharp" : "flat"} of A=440`;
}

export type ConfidenceLabel = "High" | "Medium" | "Low";

export function confidenceLabel(confidence: number): ConfidenceLabel {
  if (confidence >= 0.66) return "High";
  if (confidence >= 0.33) return "Medium";
  return "Low";
}

/** Tempo readings to offer: the detected one first, then half and double time. Empty when no tempo was found. */
export function tempoChoices(tempo: TrackAnalysis["tempo"]): number[] {
  if (!(tempo.bpm > 0)) return [];
  const seen = new Set<number>();
  return [tempo.bpm, ...tempo.alternatives].filter((value) => {
    if (!Number.isFinite(value) || value <= 0 || seen.has(value)) return false;
    seen.add(value); return true;
  });
}

/**
 * Below this a tempo is only a weak guess (a solo melody or noise scored 0.23 and 0.03, steady drums 0.79 on test audio).
 * A weak tempo is still shown, but the studio does not act on it by itself. Tuned on synthetic audio: revisit with real songs.
 */
export const MIN_TEMPO_CONFIDENCE = 0.25;
export const tempoIsClear = (tempo: Pick<TrackAnalysis["tempo"], "bpm" | "confidence">) => tempo.bpm > 0 && tempo.confidence >= MIN_TEMPO_CONFIDENCE;

/**
 * Browsers can land a hair before the time they are asked for, which would show the previous chord.
 * Jumping slightly into a chord avoids that; the nudge stays inside short chords.
 */
export const SEEK_NUDGE_SECONDS = 0.02;
export const chordSeekTime = (block: Pick<ChordBlock, "start" | "end">) => block.start + Math.min(SEEK_NUDGE_SECONDS, (block.end - block.start) / 2);

/** Metronome and the studio clamp tempos to this range, so only offer values that fit it. */
export const METRONOME_MIN_BPM = 40;
export const METRONOME_MAX_BPM = 240;
export const fitsMetronome = (bpm: number) => bpm >= METRONOME_MIN_BPM && bpm <= METRONOME_MAX_BPM;

export interface NamedBuffer<B> { name: string; buffer: B }

/** Melody to MIDI follows one line, so prefer the vocal stem when stems exist and fall back to the whole mix. */
export function pickMelodySource<B>(tracks: ReadonlyArray<NamedBuffer<B>>, source: B | null): { buffer: B; fromStem: boolean } | null {
  const vocals = tracks.find((track) => track.name.trim().toLowerCase() === "vocals");
  if (vocals) return { buffer: vocals.buffer, fromStem: true };
  return source ? { buffer: source, fromStem: false } : null;
}

/** "My Song (final).mp3" becomes "My Song final-melody.mid". Never empty, never a path. */
export function midiFileName(sourceName: string | undefined): string {
  const base = (sourceName ?? "").replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[^A-Za-z0-9 _-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return `${base || "song"}-melody.mid`;
}

/* ---------------------------------------------------------------------------------------------------------------------
 * Chord suggestions for the detected key.
 * The analysis library spells keys and chords with "#" ("C# minor", "F#m") and never uses flats. The older suggestion
 * helpers in engines/audio-studio only understand "♯"/"♭" and return nothing for a key spelled with "#", and they mix
 * flats and sharps. So keys are converted on the way in, and chords are compared by pitch class and re-spelled with
 * sharps on the way out, which keeps every chord on the screen in one spelling and makes the "heard in this song"
 * highlight match.
 * ------------------------------------------------------------------------------------------------------------------ */

const LETTER_PITCH_CLASS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export interface ParsedChord { root: number; minor: boolean; diminished: boolean }

/** Root pitch class (0 = C) and quality of a chord name such as "C#m", "B♭" or "G♯°"; null when it cannot be read. */
export function parseChordName(name: string): ParsedChord | null {
  const match = /^([A-G])([#♯b♭]?)(m|°)?$/.exec(name.trim());
  if (!match) return null;
  let root = LETTER_PITCH_CLASS[match[1]!]!;
  if (match[2] === "#" || match[2] === "♯") root += 1;
  else if (match[2] === "b" || match[2] === "♭") root -= 1;
  return { root: ((root % 12) + 12) % 12, minor: match[3] === "m", diminished: match[3] === "°" };
}

/** "C# minor" becomes "C♯ minor", the spelling the suggestion helpers expect. */
export const toTheoryLabel = (keyLabel: string) => keyLabel.replace("#", "♯");

const chordText = (chord: ParsedChord) => `${PITCH_CLASSES[chord.root]}${chord.diminished ? "°" : chord.minor ? "m" : ""}`;

export interface KeyChord { degree: string; label: string; /** True when this chord was also found in the song. */ heard: boolean }

/** The seven chords that belong to the key, in the analyser's spelling, marked when the song used them. */
export function inKeyChords(keyLabel: string, chords: readonly ChordSegment[]): KeyChord[] {
  return suggestDiatonicChords(toTheoryLabel(keyLabel)).flatMap((item) => {
    const parsed = parseChordName(item.chord);
    if (!parsed) return [];
    // Only major and minor triads are ever detected, so a diminished chord can never count as heard.
    const heard = !parsed.diminished && chords.some((chord) => chord.root === parsed.root && chord.minor === parsed.minor);
    return [{ degree: item.degree, label: chordText(parsed), heard }];
  });
}

export interface CapoOption { fret: number; shape: string; text: string }

/** The easiest open-chord shapes for playing in the key, lowest capo position first. */
export function capoOptions(keyLabel: string, limit = 3): CapoOption[] {
  return suggestCapoShapes(toTheoryLabel(keyLabel)).slice(0, limit).map(({ fret, shape }) => ({
    fret, shape, text: fret === 0 ? `No capo: ${shape} shapes` : `Capo ${fret}: ${shape} shapes`,
  }));
}
