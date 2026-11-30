/** One call that analyses a track: tempo, beats, bar starts, key and chords. Everything runs on this device. */
import { type AnalysisControl } from "./dsp.ts";
import { computeChromagram, detectChords, estimateKey, type ChordSegment, type KeyEstimate } from "./harmony.ts";
import { computeOnsetEnvelope, estimateMeter, estimateTempo, trackBeats } from "./rhythm.ts";

export interface TrackAnalysis {
  durationSeconds: number;
  tempo: { bpm: number; confidence: number; /** Other plausible readings, for example half or double time. */ alternatives: number[] };
  beats: number[];
  beatsPerBar: 3 | 4;
  downbeats: number[];
  meterConfidence: number;
  key: KeyEstimate;
  chords: ChordSegment[];
}

/** The beat grid itself is a more precise tempo reading than the autocorrelation peak. */
export function tempoFromBeats(beats: readonly number[], estimate: number): number {
  if (beats.length < 8 || !(estimate > 0)) return estimate;
  const gaps: number[] = [];
  for (let i = 1; i < beats.length; i++) gaps.push(beats[i]! - beats[i - 1]!);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)]!;
  const bpm = 60 / median;
  return Math.abs(bpm - estimate) / estimate < 0.03 ? bpm : estimate;
}

export function chordAt(chords: readonly ChordSegment[], seconds: number): ChordSegment | null {
  return chords.find((chord) => seconds >= chord.start && seconds < chord.end) ?? null;
}

/** The chords that make up most of the track, most-used first (ignoring silence). */
export function mostUsedChords(chords: readonly ChordSegment[], limit = 6): Array<{ label: string; seconds: number; share: number }> {
  const totals = new Map<string, number>();
  let all = 0;
  for (const chord of chords) { if (chord.label === "N") continue; const d = chord.end - chord.start; totals.set(chord.label, (totals.get(chord.label) ?? 0) + d); all += d; }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([label, seconds]) => ({ label, seconds, share: all ? seconds / all : 0 }));
}

export async function analyzeTrack(channels: readonly Float32Array[], sampleRate: number, control?: AnalysisControl): Promise<TrackAnalysis> {
  if (!channels.length || !channels[0]!.length) throw new Error("There is no audio to analyse.");
  const durationSeconds = channels[0]!.length / sampleRate;
  const stage = (offset: number, share: number): AnalysisControl => ({ ...control, onProgress: (fraction) => control?.onProgress?.(offset + fraction * share) });
  const envelope = await computeOnsetEnvelope(channels, sampleRate, stage(0, 0.4));
  const tempo = estimateTempo(envelope);
  const beats = trackBeats(envelope, tempo.bpm);
  const meter = estimateMeter(envelope, beats);
  const bpm = tempoFromBeats(beats, tempo.bpm);
  const chroma = await computeChromagram(channels, sampleRate, stage(0.4, 0.55));
  const key = estimateKey(chroma);
  const chords = detectChords(chroma);
  control?.onProgress?.(1);
  const alternatives = bpm > 0 ? [bpm / 2, bpm * 2].filter((v) => v >= 40 && v <= 220).map((v) => Math.round(v * 10) / 10) : [];
  return {
    durationSeconds,
    tempo: { bpm: Math.round(bpm * 10) / 10, confidence: tempo.confidence, alternatives },
    beats, beatsPerBar: meter.beatsPerBar, downbeats: meter.downbeats, meterConfidence: meter.confidence,
    key, chords,
  };
}
