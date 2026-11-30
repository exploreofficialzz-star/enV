/** Key and chord analysis from a tuning-aware chromagram. Pure signal processing, no models, runs locally. */
import { Fft, decimate, hannWindow, maybeYield, toMono, type AnalysisControl } from "./dsp.ts";

export const PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

export interface Chromagram {
  /** Frame-major 12-value vectors, each scaled to a maximum of 1. */
  values: Float32Array;
  frames: number;
  /** Frame loudness before scaling, used to ignore near-silence. */
  energy: Float32Array;
  frameRate: number;
  /** How far the recording sits from A=440, in cents (positive = sharp). */
  tuningCents: number;
}

const FRAME = 4096, HOP = 1024;
const LOW_HZ = 65, HIGH_HZ = 2100;

interface Spectrum { re: Float64Array; im: Float64Array; mag: Float64Array }

function computeSpectrum(fft: Fft, window: Float64Array, mono: Float32Array, start: number, spectrum: Spectrum) {
  const n = fft.size;
  for (let i = 0; i < n; i++) { spectrum.re[i] = (mono[start + i] ?? 0) * window[i]!; spectrum.im[i] = 0; }
  fft.forward(spectrum.re, spectrum.im);
  for (let k = 0; k <= n / 2; k++) spectrum.mag[k] = Math.hypot(spectrum.re[k]!, spectrum.im[k]!);
}

/** Estimate how far the music is tuned from A=440 using the strongest spectral peaks. */
function estimateTuning(fft: Fft, window: Float64Array, mono: Float32Array, rate: number, frames: number): number {
  const spectrum: Spectrum = { re: new Float64Array(FRAME), im: new Float64Array(FRAME), mag: new Float64Array(FRAME / 2 + 1) };
  let sin = 0, cos = 0;
  const step = Math.max(1, Math.floor(frames / 80));
  for (let t = 0; t < frames; t += step) {
    computeSpectrum(fft, window, mono, t * HOP, spectrum);
    let max = 0; for (let k = 1; k < FRAME / 2; k++) if (spectrum.mag[k]! > max) max = spectrum.mag[k]!;
    if (max <= 0) continue;
    for (let k = 2; k < FRAME / 2 - 1; k++) {
      const f = (k * rate) / FRAME;
      if (f < 100 || f > 1500) continue;
      const m = spectrum.mag[k]!;
      if (m < 0.15 * max || m <= spectrum.mag[k - 1]! || m < spectrum.mag[k + 1]!) continue;
      const a = Math.log(spectrum.mag[k - 1]! + 1e-9), b = Math.log(m + 1e-9), c = Math.log(spectrum.mag[k + 1]! + 1e-9);
      const denominator = a - 2 * b + c;
      const offset = denominator < 0 ? (0.5 * (a - c)) / denominator : 0;
      const midi = 69 + 12 * Math.log2(((k + offset) * rate) / FRAME / 440);
      const angle = 2 * Math.PI * (midi - Math.round(midi));
      sin += m * Math.sin(angle); cos += m * Math.cos(angle);
    }
  }
  if (sin === 0 && cos === 0) return 0;
  return (Math.atan2(sin, cos) / (2 * Math.PI)) * 100;
}

export async function computeChromagram(channels: readonly Float32Array[], sampleRate: number, control?: AnalysisControl): Promise<Chromagram> {
  const factor = Math.max(1, Math.round(sampleRate / 11025));
  const mono = decimate(toMono(channels), factor);
  const rate = sampleRate / factor;
  const frames = Math.max(0, Math.floor((mono.length - FRAME) / HOP) + 1);
  const fft = new Fft(FRAME), window = hannWindow(FRAME);
  const tuningCents = frames ? estimateTuning(fft, window, mono, rate, frames) : 0;
  const values = new Float32Array(frames * 12), energy = new Float32Array(frames);
  const spectrum: Spectrum = { re: new Float64Array(FRAME), im: new Float64Array(FRAME), mag: new Float64Array(FRAME / 2 + 1) };
  const midiOfBin = new Float64Array(FRAME / 2 + 1).fill(Number.NaN);
  for (let k = 1; k <= FRAME / 2; k++) { const f = (k * rate) / FRAME; if (f >= LOW_HZ && f <= HIGH_HZ) midiOfBin[k] = 69 + 12 * Math.log2(f / 440) - tuningCents / 100; }
  for (let t = 0; t < frames; t++) {
    computeSpectrum(fft, window, mono, t * HOP, spectrum);
    const chroma = new Float64Array(12);
    let total = 0;
    for (let k = 1; k <= FRAME / 2; k++) {
      const midi = midiOfBin[k]!;
      if (Number.isNaN(midi)) continue;
      const weight = Math.sqrt(spectrum.mag[k]!);
      total += weight;
      const lower = Math.floor(midi), fraction = midi - lower;
      chroma[((lower % 12) + 12) % 12] = chroma[((lower % 12) + 12) % 12]! + weight * (1 - fraction);
      chroma[(((lower + 1) % 12) + 12) % 12] = chroma[(((lower + 1) % 12) + 12) % 12]! + weight * fraction;
    }
    let max = 0; for (let c = 0; c < 12; c++) if (chroma[c]! > max) max = chroma[c]!;
    energy[t] = total;
    for (let c = 0; c < 12; c++) values[t * 12 + c] = max > 0 ? chroma[c]! / max : 0;
    await maybeYield(control, t, frames);
  }
  return { values, frames, energy, frameRate: rate / HOP, tuningCents };
}

export interface KeyEstimate {
  tonic: number;
  mode: "major" | "minor";
  label: string;
  /** 0 to 1. Low when two keys fit almost equally well (for example a key and its relative). */
  confidence: number;
  alternatives: Array<{ tonic: number; mode: "major" | "minor"; label: string; score: number }>;
  tuningCents: number;
}

// Krumhansl and Kessler (1982) probe-tone profiles.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let ma = 0, mb = 0; const n = a.length;
  for (let i = 0; i < n; i++) { ma += a[i]!; mb += b[i]!; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { const x = a[i]! - ma, y = b[i]! - mb; num += x * y; da += x * x; db += y * y; }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

export const keyLabel = (tonic: number, mode: "major" | "minor") => `${PITCH_CLASSES[((tonic % 12) + 12) % 12]} ${mode}`;

export function estimateKey(chroma: Chromagram): KeyEstimate {
  const mean = new Float64Array(12);
  let maxEnergy = 0; for (let t = 0; t < chroma.frames; t++) if (chroma.energy[t]! > maxEnergy) maxEnergy = chroma.energy[t]!;
  let weightSum = 0;
  for (let t = 0; t < chroma.frames; t++) {
    const w = chroma.energy[t]! > maxEnergy * 0.1 ? chroma.energy[t]! : 0;
    if (!w) continue;
    weightSum += w;
    for (let c = 0; c < 12; c++) mean[c] = mean[c]! + w * chroma.values[t * 12 + c]!;
  }
  if (!weightSum) return { tonic: 0, mode: "major", label: keyLabel(0, "major"), confidence: 0, alternatives: [], tuningCents: chroma.tuningCents };
  const scores: Array<{ tonic: number; mode: "major" | "minor"; label: string; score: number }> = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = (profile: number[]) => Array.from({ length: 12 }, (_, i) => profile[(((i - tonic) % 12) + 12) % 12]!);
    scores.push({ tonic, mode: "major", label: keyLabel(tonic, "major"), score: correlation(mean, rotated(MAJOR_PROFILE)) });
    scores.push({ tonic, mode: "minor", label: keyLabel(tonic, "minor"), score: correlation(mean, rotated(MINOR_PROFILE)) });
  }
  scores.sort((a, b) => b.score - a.score);
  const [best, second] = [scores[0]!, scores[1]!];
  const confidence = Math.max(0, Math.min(1, (best.score - second.score) / 0.12)) * Math.max(0, Math.min(1, best.score / 0.7));
  return { tonic: best.tonic, mode: best.mode, label: best.label, confidence, alternatives: scores.slice(1, 4), tuningCents: chroma.tuningCents };
}

export interface ChordSegment { start: number; end: number; label: string; root: number | null; minor: boolean }

const TRIADS = Array.from({ length: 12 }, (_, root) => [false, true].map((minor) => {
  const template = new Float64Array(12);
  template[root] = 1; template[(root + (minor ? 3 : 4)) % 12] = 0.85; template[(root + 7) % 12] = 0.8;
  return { root, minor, label: `${PITCH_CLASSES[root]}${minor ? "m" : ""}`, template };
})).flat();

function cosine(chroma: Float32Array, offset: number, template: Float64Array): number {
  let dot = 0, na = 0, nb = 0;
  for (let c = 0; c < 12; c++) { const x = chroma[offset + c]!; dot += x * template[c]!; na += x * x; nb += template[c]! * template[c]!; }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

/** Major and minor triads with smoothing: a chord must keep fitting to be replaced. `N` marks near-silence. */
export function detectChords(chroma: Chromagram, options: { minSeconds?: number; stay?: number } = {}): ChordSegment[] {
  const frames = chroma.frames;
  if (!frames) return [];
  const states = TRIADS.length + 1, noChord = TRIADS.length;
  let maxEnergy = 0; for (let t = 0; t < frames; t++) if (chroma.energy[t]! > maxEnergy) maxEnergy = chroma.energy[t]!;
  const stay = Math.log(options.stay ?? 0.9), move = Math.log((1 - (options.stay ?? 0.9)) / (states - 1));
  const emit = new Float64Array(frames * states);
  for (let t = 0; t < frames; t++) {
    const quiet = chroma.energy[t]! < maxEnergy * 0.03;
    for (let s = 0; s < TRIADS.length; s++) emit[t * states + s] = quiet ? -4 : 8 * cosine(chroma.values, t * 12, TRIADS[s]!.template);
    emit[t * states + noChord] = quiet ? 2 : 0.5;
  }
  const score = new Float64Array(states), next = new Float64Array(states), back = new Int16Array(frames * states);
  for (let s = 0; s < states; s++) score[s] = emit[s]!;
  for (let t = 1; t < frames; t++) {
    let bestPrev = 0; for (let s = 1; s < states; s++) if (score[s]! > score[bestPrev]!) bestPrev = s;
    for (let s = 0; s < states; s++) {
      const stayScore = score[s]! + stay, moveScore = score[bestPrev]! + move;
      if (stayScore >= moveScore) { next[s] = stayScore + emit[t * states + s]!; back[t * states + s] = s; }
      else { next[s] = moveScore + emit[t * states + s]!; back[t * states + s] = bestPrev; }
    }
    score.set(next);
  }
  let state = 0; for (let s = 1; s < states; s++) if (score[s]! > score[state]!) state = s;
  const path = new Int16Array(frames);
  for (let t = frames - 1; t >= 0; t--) { path[t] = state; state = back[t * states + state]!; }
  const frameSeconds = 1 / chroma.frameRate, shift = (FRAME / 2) / (chroma.frameRate * HOP); // frame centre
  const segments: ChordSegment[] = [];
  for (let t = 0; t < frames; t++) {
    const s = path[t]!;
    const label = s === noChord ? "N" : TRIADS[s]!.label;
    const last = segments[segments.length - 1];
    if (last && last.label === label) last.end = t * frameSeconds + shift + frameSeconds;
    else segments.push({ start: t * frameSeconds + shift, end: t * frameSeconds + shift + frameSeconds, label, root: s === noChord ? null : TRIADS[s]!.root, minor: s === noChord ? false : TRIADS[s]!.minor });
  }
  // Absorb very short segments into the longer neighbour.
  const minLength = options.minSeconds ?? 0.4;
  let changed = true;
  while (changed && segments.length > 1) {
    changed = false;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      if (seg.end - seg.start >= minLength) continue;
      const prev = segments[i - 1], nxt = segments[i + 1];
      const target = prev && nxt ? (prev.end - prev.start >= nxt.end - nxt.start ? prev : nxt) : prev ?? nxt;
      if (!target) continue;
      if (target === prev) prev.end = seg.end; else if (nxt) nxt.start = seg.start;
      segments.splice(i, 1); changed = true; break;
    }
  }
  const merged: ChordSegment[] = [];
  for (const seg of segments) { const last = merged[merged.length - 1]; if (last && last.label === seg.label) last.end = seg.end; else merged.push({ ...seg }); }
  if (merged.length) merged[0]!.start = 0;
  return merged;
}
