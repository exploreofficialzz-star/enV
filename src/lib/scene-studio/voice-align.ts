/**
 * Word timing for speech engines that return audio only (Phonon). The caption words of a line are lined up with the
 * audio itself: the speech's start and end and its pauses are found from the loudness, punctuation in the text is
 * matched to those pauses in order, and the words between two matched pauses share that stretch of time by length.
 *
 * It is an estimate, but one tied to this exact recording: captions start when the voice starts, change at the
 * sentence and comma pauses the voice really made, and end when it stops. Pure and fast (one pass over the samples),
 * so it runs in the page after each line is spoken and is tested in Node.
 */
import { splitWords } from "./captions.ts";

/** Word timing in the units of BackendSynthesis: milliseconds from the start of the audio. */
export interface AlignedWords {
  words: string[];
  wtimes: number[];
  wdurations: number[];
}

/** Loudness frames of 10 ms. */
const FRAME_SECONDS = 0.01;
/** A frame is speech when it is within 35 dB of the line's loudest frame. */
const SPEECH_FLOOR_DB = -35;
const ABSOLUTE_FLOOR = 1e-4;
/** A quiet run this long inside the speech is a pause a word boundary can sit in. */
const MIN_PAUSE_SECONDS = 0.12;

// The same length weights as captions.ts's estimate, so an aligned line and an estimated line agree in proportion.
const BASE_SECONDS_PER_WORD = 0.14;
const SECONDS_PER_LETTER = 0.055;
const SHORT_PAUSE = 0.15;
const LONG_PAUSE = 0.3;

function letterCount(word: string): number {
  let n = 0;
  for (const ch of word) if (/[\p{L}\p{N}]/u.test(ch)) n++;
  return Math.max(1, n);
}

function pauseAfter(word: string): number {
  if (/(?:[.!?]|…)["'”’)\]]*$/u.test(word)) return LONG_PAUSE;
  if (/[,;:]["'”’)\]]*$/u.test(word)) return SHORT_PAUSE;
  return 0;
}

interface Pause {
  start: number;
  end: number;
}

/** Where the speech starts and ends, and the pauses inside it, in seconds. Null when there is no audible speech. */
export function findSpeech(samples: Float32Array, sampleRate: number): { start: number; end: number; pauses: Pause[] } | null {
  if (!(sampleRate > 0) || samples.length === 0) return null;
  const frame = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const count = Math.ceil(samples.length / frame);
  const rms = new Float32Array(count);
  let peak = 0;
  for (let f = 0; f < count; f++) {
    const from = f * frame;
    const to = Math.min(samples.length, from + frame);
    let sum = 0;
    for (let i = from; i < to; i++) {
      const s = Number.isFinite(samples[i]) ? samples[i] : 0;
      sum += s * s;
    }
    rms[f] = Math.sqrt(sum / Math.max(1, to - from));
    if (rms[f] > peak) peak = rms[f];
  }
  if (peak < ABSOLUTE_FLOOR) return null;
  const floor = Math.max(ABSOLUTE_FLOOR, peak * 10 ** (SPEECH_FLOOR_DB / 20));
  let first = -1;
  let last = -1;
  for (let f = 0; f < count; f++) {
    if (rms[f] >= floor) {
      if (first < 0) first = f;
      last = f;
    }
  }
  if (first < 0) return null;
  const seconds = frame / sampleRate;
  const minPauseFrames = Math.max(1, Math.round(MIN_PAUSE_SECONDS / seconds));
  const pauses: Pause[] = [];
  let quietFrom = -1;
  for (let f = first; f <= last; f++) {
    if (rms[f] < floor) {
      if (quietFrom < 0) quietFrom = f;
    } else if (quietFrom >= 0) {
      if (f - quietFrom >= minPauseFrames) pauses.push({ start: quietFrom * seconds, end: f * seconds });
      quietFrom = -1;
    }
  }
  return { start: first * seconds, end: Math.min(samples.length / sampleRate, (last + 1) * seconds), pauses };
}

/**
 * Match the punctuation boundaries (expected times) to the pauses found, in order: the most matches, then the least
 * total distance. A boundary matches only a pause within `tolerance` seconds of where the estimate puts it.
 * Returns, for each boundary, the index of its pause or -1.
 */
export function matchBoundaries(expected: readonly number[], pauses: readonly Pause[], tolerance: number): number[] {
  const b = expected.length;
  const g = pauses.length;
  // best[i][j]: [matches, -distance] for the first i boundaries and the first j pauses.
  const matches: number[][] = Array.from({ length: b + 1 }, () => new Array<number>(g + 1).fill(0));
  const cost: number[][] = Array.from({ length: b + 1 }, () => new Array<number>(g + 1).fill(0));
  const move: number[][] = Array.from({ length: b + 1 }, () => new Array<number>(g + 1).fill(0));
  const better = (m1: number, c1: number, m2: number, c2: number) => m1 > m2 || (m1 === m2 && c1 < c2 - 1e-12);
  for (let i = 0; i <= b; i++) {
    for (let j = 0; j <= g; j++) {
      if (i === 0 && j === 0) continue;
      let m = -1;
      let c = Infinity;
      let mv = 0;
      if (i > 0 && better(matches[i - 1][j], cost[i - 1][j], m, c)) {
        m = matches[i - 1][j];
        c = cost[i - 1][j];
        mv = 1; // boundary i-1 has no pause
      }
      if (j > 0 && better(matches[i][j - 1], cost[i][j - 1], m, c)) {
        m = matches[i][j - 1];
        c = cost[i][j - 1];
        mv = 2; // pause j-1 is not a punctuation boundary
      }
      if (i > 0 && j > 0) {
        const pause = pauses[j - 1];
        const distance = Math.abs(expected[i - 1] - (pause.start + pause.end) / 2);
        if (distance <= tolerance && better(matches[i - 1][j - 1] + 1, cost[i - 1][j - 1] + distance, m, c)) {
          m = matches[i - 1][j - 1] + 1;
          c = cost[i - 1][j - 1] + distance;
          mv = 3;
        }
      }
      matches[i][j] = m;
      cost[i][j] = c;
      move[i][j] = mv;
    }
  }
  const out = new Array<number>(b).fill(-1);
  let i = b;
  let j = g;
  while (i > 0 || j > 0) {
    const mv = move[i][j];
    if (mv === 3) {
      out[i - 1] = j - 1;
      i--;
      j--;
    } else if (mv === 1) i--;
    else j--;
  }
  return out;
}

/**
 * Caption-word timing for `text` spoken in `samples`. The words are exactly captions.ts's `splitWords(text)`, so a
 * line's caption words map one to one. Null when the text has no words or the audio has no audible speech.
 */
export function alignWordsToAudio(text: string, samples: Float32Array, sampleRate: number): AlignedWords | null {
  const words = splitWords(text);
  if (words.length === 0) return null;
  const speech = findSpeech(samples, sampleRate);
  if (!speech) return null;
  const span = speech.end - speech.start;
  if (!(span > 0)) return null;

  const weight = words.map((w) => BASE_SECONDS_PER_WORD + letterCount(w) * SECONDS_PER_LETTER);
  const gapAfter = words.map((w, i) => (i < words.length - 1 ? pauseAfter(w) : 0));
  const total = weight.reduce((a, b) => a + b, 0) + gapAfter.reduce((a, b) => a + b, 0);

  // Punctuation boundaries and where the estimate expects each one's pause to be.
  const boundaryWords: number[] = [];
  const expected: number[] = [];
  let at = 0;
  for (let i = 0; i < words.length - 1; i++) {
    at += weight[i];
    if (gapAfter[i] > 0) {
      boundaryWords.push(i);
      expected.push(speech.start + ((at + gapAfter[i] / 2) / total) * span);
    }
    at += gapAfter[i];
  }
  const matched = matchBoundaries(expected, speech.pauses, Math.max(0.25, 0.2 * span));

  // Segments of words between matched pauses, each with its own stretch of audio.
  const cuts: { word: number; pause: Pause }[] = [];
  matched.forEach((p, k) => {
    if (p >= 0) cuts.push({ word: boundaryWords[k], pause: speech.pauses[p] });
  });
  const wtimes = new Array<number>(words.length).fill(0);
  const wdurations = new Array<number>(words.length).fill(0);
  let firstWord = 0;
  let segmentStart = speech.start;
  for (let c = 0; c <= cuts.length; c++) {
    const lastWord = c < cuts.length ? cuts[c].word : words.length - 1;
    const segmentEnd = c < cuts.length ? cuts[c].pause.start : speech.end;
    let units = 0;
    for (let i = firstWord; i <= lastWord; i++) units += weight[i] + (i < lastWord ? gapAfter[i] : 0);
    const scale = units > 0 ? Math.max(0, segmentEnd - segmentStart) / units : 0;
    let t = segmentStart;
    for (let i = firstWord; i <= lastWord; i++) {
      const length = weight[i] * scale;
      wtimes[i] = t * 1000;
      wdurations[i] = length * 1000;
      t += length + (i < lastWord ? gapAfter[i] * scale : 0);
    }
    if (c < cuts.length) {
      firstWord = lastWord + 1;
      segmentStart = cuts[c].pause.end;
    }
  }
  return { words, wtimes, wdurations };
}
