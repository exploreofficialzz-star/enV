import { computeChromagram, detectChords, estimateKey, keyLabel } from "/home/claude/w/enV/src/lib/music-studio/analysis/harmony.ts";
import { chordTrack, keyedPiece, type ChordSpec } from "/home/claude/w/enV/src/lib/music-studio/analysis/synth.ts";
let correct = 0; const wrong: string[] = []; const conf: number[] = [];
for (let tonic = 0; tonic < 12; tonic++) for (const minor of [false, true]) {
  const { audio, sampleRate } = keyedPiece(tonic, minor, 28, tonic * 2 + (minor ? 1 : 0) + 11);
  const key = estimateKey(await computeChromagram([audio], sampleRate)); const exp = keyLabel(tonic, minor ? "minor" : "major");
  if (key.label === exp) correct++; else wrong.push(`${exp}->${key.label}`); conf.push(key.confidence);
}
console.log(`keys: ${correct}/24 correct; misses: ${wrong.join(", ") || "none"}; mean confidence ${(conf.reduce((a, b) => a + b, 0) / conf.length).toFixed(2)}`);
// negative control: random noise should give low confidence
const noise = new Float32Array(44100 * 20); let s = 5; for (let i = 0; i < noise.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; noise[i] = (s / 4294967296 - 0.5) * 0.2; }
const nk = estimateKey(await computeChromagram([noise], 44100)); console.log(`white noise: ${nk.label} confidence ${nk.confidence.toFixed(2)} (should be low)`);
// wrong-answer control: does the chord test fail if I deliberately mislabel?
const prog: ChordSpec[] = [{ root: 0, minor: false }, { root: 9, minor: true }, { root: 5, minor: false }, { root: 7, minor: false }, { root: 0, minor: false }, { root: 4, minor: true }, { root: 2, minor: true }, { root: 7, minor: false }];
const { audio, sampleRate, truth } = chordTrack(prog, 2.5);
const found = detectChords(await computeChromagram([audio], sampleRate));
console.log("detected:", found.map((c) => `${c.label}@${c.start.toFixed(1)}-${c.end.toFixed(1)}`).join(" "));
console.log("truth:   ", truth.map((c) => `${c.label}@${c.start.toFixed(1)}`).join(" "));
let right = 0, total = 0; for (let t = 0.2; t < 19.8; t += 0.1) { const e = truth.find((c) => t >= c.start && t < c.end)!.label; total++; if ((found.find((c) => t >= c.start && t < c.end)?.label) === e) right++; }
console.log(`frame accuracy ${(right / total * 100).toFixed(1)}%`);
// shifted-truth control: compare against truth shifted by one chord; accuracy should collapse
let wrongRight = 0; for (let t = 0.2; t < 17.2; t += 0.1) { const e = truth.find((c) => t + 2.5 >= c.start && t + 2.5 < c.end)!.label; if ((found.find((c) => t >= c.start && t < c.end)?.label) === e) wrongRight++; }
console.log(`control (truth shifted by one chord): ${(wrongRight / 170 * 100).toFixed(1)}% (should be near 0-20%)`);
