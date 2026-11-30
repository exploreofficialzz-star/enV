import fs from "node:fs";
import { analyzeTrack } from "/home/claude/work/enV/src/lib/music-studio/analysis/analyze-track.ts";
import { positionAt } from "/home/claude/work/enV/src/lib/music-studio/analysis/analysis-view.ts";
function readWav(file) { const b = fs.readFileSync(file); const n = (b.length - 44) / 2, out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = b.readInt16LE(44 + i * 2) / 32768; return out; }
const noise = new Float32Array(44100 * 6); let s = 5; for (let i = 0; i < noise.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; noise[i] = (s / 4294967296 - 0.5) * 0.4; }
for (const [name, audio] of [["song.wav", readWav("song.wav")], ["melody.wav", readWav("melody.wav")], ["white noise 6 s", noise], ["silence 6 s", new Float32Array(44100 * 6)]]) {
  const r = await analyzeTrack([audio], 44100);
  console.log(`${name}: bpm ${r.tempo.bpm} conf ${r.tempo.confidence.toFixed(2)} beats ${r.beats.length} meter ${r.beatsPerBar} (conf ${r.meterConfidence.toFixed(2)}) key ${r.key.label} (conf ${r.key.confidence.toFixed(2)}) chords ${r.chords.length}`);
  if (name === "song.wav") {
    console.log("  first beats:", r.beats.slice(0, 6).map((x) => x.toFixed(3)).join(" "), "| first downbeats:", r.downbeats.slice(0, 4).map((x) => x.toFixed(3)).join(" "));
    for (const t of [0, 0.5, 2.39, 2.4, 2.6, 4.9]) console.log(`  positionAt(${t}) =`, JSON.stringify(positionAt(r, t)));
  }
}
