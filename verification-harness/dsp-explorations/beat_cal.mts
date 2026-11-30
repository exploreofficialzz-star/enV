import { computeOnsetEnvelope, estimateTempo, trackBeats } from "/home/claude/w/enV/src/lib/music-studio/analysis/rhythm.ts";
import { drumTrack } from "/home/claude/w/enV/src/lib/music-studio/analysis/synth.ts";
const med = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };
for (const bpm of [78, 100, 128, 160]) {
  const { audio, beats, sampleRate } = drumTrack({ bpm, seconds: 32, seed: bpm });
  const env = await computeOnsetEnvelope([audio], sampleRate);
  const tempo = estimateTempo(env);
  const found = trackBeats(env, tempo.bpm);
  const signed = found.map((t) => { let best = beats[0]!; for (const x of beats) if (Math.abs(x - t) < Math.abs(best - t)) best = x; return t - best; });
  console.log(`${bpm} BPM -> ${tempo.bpm.toFixed(2)}  frameRate ${env.frameRate.toFixed(1)}  latency ${(env.latencySeconds * 1000).toFixed(1)} ms  signed median error ${(med(signed) * 1000).toFixed(1)} ms  (frames=${found.length}/${beats.length})`);
}
