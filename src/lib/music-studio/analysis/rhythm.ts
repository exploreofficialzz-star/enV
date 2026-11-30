/** Tempo and beat tracking from the audio itself: onset strength, tempo by autocorrelation, beats by dynamic programming. */
import { Fft, decimate, hannWindow, maybeYield, toMono, type AnalysisControl } from "./dsp.ts";

export interface OnsetEnvelope {
  /** Overall onset strength per frame (mean-removed, unit scale). */
  values: Float32Array;
  /** Onset strength from the lowest bands only (kicks), used to find downbeats. */
  low: Float32Array;
  frameRate: number;
  /** Seconds to subtract from a frame's time to get the event time (negative: events lie after the frame start). */
  latencySeconds: number;
}

const FRAME = 1024, HOP = 256, BANDS = 32;
/**
 * Where an onset's flux peak sits relative to the frame start it is stamped with, in frames. The analysis
 * window starts before the event, so the peak lands about 0.6 windows early; measured on synthetic drums
 * across 78 to 160 BPM, where the error was a constant -40 ms before this value was applied.
 */
const LATENCY_FRAMES = -2.45;

export async function computeOnsetEnvelope(channels: readonly Float32Array[], sampleRate: number, control?: AnalysisControl): Promise<OnsetEnvelope> {
  const factor = Math.max(1, Math.round(sampleRate / 22050));
  const mono = decimate(toMono(channels), factor);
  const rate = sampleRate / factor;
  const frames = Math.max(0, Math.floor((mono.length - FRAME) / HOP) + 1);
  const fft = new Fft(FRAME), window = hannWindow(FRAME);
  const re = new Float64Array(FRAME), im = new Float64Array(FRAME);
  const lowHz = 60, highHz = Math.min(10000, rate * 0.45);
  const edges = Array.from({ length: BANDS + 1 }, (_, i) => lowHz * Math.pow(highHz / lowHz, i / BANDS));
  const bandOf = new Int16Array(FRAME / 2 + 1).fill(-1);
  for (let k = 1; k <= FRAME / 2; k++) {
    const f = (k * rate) / FRAME;
    if (f < lowHz || f >= highHz) continue;
    let b = 0; while (b < BANDS - 1 && f >= edges[b + 1]!) b++;
    bandOf[k] = b;
  }
  const lowBands = Math.max(1, Math.round((Math.log(220 / lowHz) / Math.log(highHz / lowHz)) * BANDS));
  const flux = new Float32Array(frames), fluxLow = new Float32Array(frames);
  let previous = new Float64Array(BANDS), current = new Float64Array(BANDS);
  const energy = new Float64Array(BANDS), counts = new Float64Array(BANDS);
  for (const b of bandOf) if (b >= 0) counts[b] = counts[b]! + 1;
  for (let t = 0; t < frames; t++) {
    const start = t * HOP;
    for (let i = 0; i < FRAME; i++) { re[i] = mono[start + i]! * window[i]!; im[i] = 0; }
    fft.forward(re, im);
    energy.fill(0);
    for (let k = 1; k <= FRAME / 2; k++) { const b = bandOf[k]!; if (b >= 0) energy[b] = energy[b]! + re[k]! * re[k]! + im[k]! * im[k]!; }
    let total = 0, low = 0;
    for (let b = 0; b < BANDS; b++) {
      current[b] = Math.log1p(100 * Math.sqrt(energy[b]! / Math.max(1, counts[b]!)) / (FRAME / 2));
      const d = t === 0 ? 0 : Math.max(0, current[b]! - previous[b]!);
      total += d; if (b < lowBands) low += d;
    }
    flux[t] = total / BANDS; fluxLow[t] = low / lowBands;
    [previous, current] = [current, previous];
    await maybeYield(control, t, frames);
  }
  return { values: normaliseOnsets(flux, rate / HOP), low: normaliseOnsets(fluxLow, rate / HOP), frameRate: rate / HOP, latencySeconds: (LATENCY_FRAMES * HOP) / rate };
}

/** Subtract a local mean (so steady loudness does not count), clamp at zero and scale to unit deviation. */
function normaliseOnsets(values: Float32Array, frameRate: number): Float32Array {
  const n = values.length, out = new Float32Array(n);
  const radius = Math.max(2, Math.round(0.2 * frameRate));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + values[i]!;
  let sum = 0, sumSq = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - radius), b = Math.min(n, i + radius + 1);
    const mean = (prefix[b]! - prefix[a]!) / Math.max(1, b - a);
    const v = Math.max(0, values[i]! - mean);
    out[i] = v; sum += v; sumSq += v * v;
  }
  const mean = n ? sum / n : 0, deviation = Math.sqrt(Math.max(0, (n ? sumSq / n : 0) - mean * mean)) || 1;
  for (let i = 0; i < n; i++) out[i] = out[i]! / deviation;
  return out;
}

export interface TempoEstimate {
  bpm: number;
  /** 0 to 1: how much the best tempo stands out from the rest. */
  confidence: number;
  candidates: Array<{ bpm: number; score: number }>;
}

export function estimateTempo(envelope: OnsetEnvelope, minBpm = 55, maxBpm = 190): TempoEstimate {
  const { values, frameRate } = envelope;
  const n = values.length;
  const minLag = Math.max(2, Math.floor((60 * frameRate) / maxBpm)), maxLag = Math.min(n - 1, Math.ceil((60 * frameRate) / minBpm));
  if (n < maxLag * 3 || maxLag <= minLag) return { bpm: 0, confidence: 0, candidates: [] };
  let zero = 0; for (let i = 0; i < n; i++) zero += values[i]! * values[i]!;
  const acf = new Float64Array(maxLag * 2 + 2);
  for (let lag = 1; lag < acf.length && lag < n; lag++) { let s = 0; for (let i = lag; i < n; i++) s += values[i]! * values[i - lag]!; acf[lag] = s / Math.max(1e-9, zero) * (n / (n - lag)); }
  const score = new Float64Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * frameRate) / lag;
    // Prefer lags whose multiples also carry energy (a real beat repeats), weighted toward everyday tempos.
    const comb = acf[lag]! + 0.5 * (acf[lag * 2] ?? 0) + 0.25 * (acf[lag * 3] ?? 0);
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 1.1, 2));
    score[lag] = Math.max(0, comb) * prior;
  }
  const peaks: Array<{ lag: number; value: number }> = [];
  for (let lag = minLag + 1; lag < maxLag; lag++) if (score[lag]! > score[lag - 1]! && score[lag]! >= score[lag + 1]!) peaks.push({ lag, value: score[lag]! });
  peaks.sort((a, b) => b.value - a.value);
  if (!peaks.length) return { bpm: 0, confidence: 0, candidates: [] };
  const refine = (lag: number) => { const a = score[lag - 1]!, b = score[lag]!, c = score[lag + 1]!; const d = a - 2 * b + c; return d < 0 ? lag + (0.5 * (a - c)) / d : lag; };
  const candidates = peaks.slice(0, 4).map((p) => ({ bpm: (60 * frameRate) / refine(p.lag), score: p.value }));
  let mean = 0, count = 0; for (let lag = minLag; lag <= maxLag; lag++) { mean += score[lag]!; count++; }
  mean /= Math.max(1, count);
  const best = peaks[0]!.value, second = peaks[1]?.value ?? 0;
  const confidence = Math.max(0, Math.min(1, 0.5 * Math.min(1, (best / Math.max(1e-9, mean) - 1) / 6) + 0.5 * (1 - second / Math.max(1e-9, best))));
  return { bpm: candidates[0]!.bpm, confidence, candidates };
}

/** Dynamic-programming beat tracker (Ellis, 2007): each beat is placed at an onset, roughly one period after the last. */
export function trackBeats(envelope: OnsetEnvelope, bpm: number, tightness = 100): number[] {
  const { values, frameRate, latencySeconds } = envelope;
  const n = values.length;
  if (!(bpm > 0) || n < 4) return [];
  const period = (60 * frameRate) / bpm;
  const lo = Math.max(1, Math.round(period / 2)), hi = Math.max(lo + 1, Math.round(period * 2));
  const best = new Float64Array(n), from = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    let bestScore = 0, bestPrev = -1;
    for (let p = lo; p <= hi && t - p >= 0; p++) {
      const s = best[t - p]! - tightness * Math.pow(Math.log(p / period), 2);
      if (bestPrev < 0 || s > bestScore) { bestScore = s; bestPrev = t - p; }
    }
    if (bestPrev >= 0) { best[t] = values[t]! + bestScore; from[t] = bestPrev; } else best[t] = values[t]!;
  }
  // End at the strongest score within the last period or two.
  let end = n - 1, endScore = -Infinity;
  for (let t = Math.max(0, n - Math.round(period * 1.5)); t < n; t++) if (best[t]! > endScore) { endScore = best[t]!; end = t; }
  const frames: number[] = [];
  for (let t = end; t >= 0; t = from[t]!) { frames.push(t); if (from[t]! < 0) break; }
  frames.reverse();
  return frames.map((t) => Math.max(0, t / frameRate - latencySeconds));
}

export interface MeterEstimate {
  beatsPerBar: 3 | 4;
  /** Index into the beats array of the first beat that is probably a bar start. */
  downbeatOffset: number;
  downbeats: number[];
  confidence: number;
}

/** Rough meter and bar-start guess: bar starts tend to carry the strongest low-frequency onset. Treat as an estimate. */
export function estimateMeter(envelope: OnsetEnvelope, beats: readonly number[]): MeterEstimate {
  const strengths = beats.map((time) => {
    const centre = Math.round((time + envelope.latencySeconds) * envelope.frameRate);
    let s = 0; for (let k = -2; k <= 2; k++) s += (envelope.low[centre + k] ?? 0) + 0.5 * (envelope.values[centre + k] ?? 0);
    return s;
  });
  const evaluate = (perBar: 3 | 4) => {
    const sums = new Array<number>(perBar).fill(0), counts = new Array<number>(perBar).fill(0);
    strengths.forEach((s, i) => { sums[i % perBar] = sums[i % perBar]! + s; counts[i % perBar] = counts[i % perBar]! + 1; });
    const means = sums.map((v, i) => v / Math.max(1, counts[i]!));
    const top = Math.max(...means), avg = means.reduce((a, b) => a + b, 0) / perBar;
    return { offset: means.indexOf(top), contrast: avg > 0 ? (top - avg) / avg : 0 };
  };
  const four = evaluate(4), three = evaluate(3);
  const perBar: 3 | 4 = three.contrast > four.contrast * 1.5 && three.contrast > 0.35 ? 3 : 4;
  const chosen = perBar === 4 ? four : three;
  const downbeats = beats.filter((_, i) => i >= chosen.offset && (i - chosen.offset) % perBar === 0);
  return { beatsPerBar: perBar, downbeatOffset: chosen.offset, downbeats: [...downbeats], confidence: Math.max(0, Math.min(1, chosen.contrast)) };
}
