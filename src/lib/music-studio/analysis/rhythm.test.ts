import test from "node:test";
import assert from "node:assert/strict";
import { computeOnsetEnvelope, estimateMeter, estimateTempo, trackBeats } from "./rhythm.ts";
import { drumTrack } from "./synth.ts";

function beatError(found: number[], truth: number[]) {
  const errors = found.map((t) => { let best = Infinity; for (const x of truth) best = Math.min(best, Math.abs(x - t)); return t - truth.reduce((a, x) => (Math.abs(x - t) < Math.abs(a - t) ? x : a), truth[0]!); });
  return errors;
}
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };

test("tempo and beat positions are found on drum patterns at many tempos", async () => {
  for (const bpm of [78, 92, 100, 120, 128, 140, 160]) {
    const { audio, beats, sampleRate } = drumTrack({ bpm, seconds: 32, seed: bpm });
    const envelope = await computeOnsetEnvelope([audio], sampleRate);
    const tempo = estimateTempo(envelope);
    assert.ok(Math.abs(tempo.bpm - bpm) / bpm < 0.015, `${bpm} BPM read as ${tempo.bpm.toFixed(2)} (candidates ${tempo.candidates.map((c) => c.bpm.toFixed(1)).join(", ")})`);
    assert.ok(tempo.confidence > 0.3, `${bpm} BPM confidence ${tempo.confidence.toFixed(2)}`);
    const found = trackBeats(envelope, tempo.bpm);
    assert.ok(found.length > beats.length * 0.9 && found.length < beats.length * 1.1, `${bpm}: ${found.length} beats vs ${beats.length}`);
    const errors = beatError(found, beats).map((e) => Math.abs(e));
    const within = errors.filter((e) => e < 0.05).length / errors.length;
    assert.ok(within > 0.9, `${bpm} BPM: only ${(within * 100).toFixed(0)}% of beats within 50 ms (median ${(median(errors) * 1000).toFixed(0)} ms)`);
    assert.ok(median(errors) < 0.03, `${bpm} BPM: median beat error ${(median(errors) * 1000).toFixed(0)} ms`);
  }
});

test("a tonal pad and human timing wobble do not throw the tracker off", async () => {
  const { audio, beats, sampleRate } = drumTrack({ bpm: 112, seconds: 40, withPad: true, jitterSeconds: 0.012, seed: 9 });
  const envelope = await computeOnsetEnvelope([audio, audio.slice()], sampleRate);
  const tempo = estimateTempo(envelope);
  assert.ok(Math.abs(tempo.bpm - 112) < 2, `read ${tempo.bpm}`);
  const found = trackBeats(envelope, tempo.bpm);
  const errors = beatError(found, beats).map(Math.abs);
  assert.ok(errors.filter((e) => e < 0.06).length / errors.length > 0.9);
});

test("works at other sample rates and returns nothing for silence or very short input", async () => {
  const { audio, beats, sampleRate } = drumTrack({ bpm: 124, seconds: 24, sampleRate: 48000, seed: 3 });
  const envelope = await computeOnsetEnvelope([audio], sampleRate);
  const tempo = estimateTempo(envelope);
  assert.ok(Math.abs(tempo.bpm - 124) < 2);
  assert.ok(median(beatError(trackBeats(envelope, tempo.bpm), beats).map(Math.abs)) < 0.03);
  const silent = await computeOnsetEnvelope([new Float32Array(44100 * 10)], 44100);
  const result = estimateTempo(silent);
  assert.ok(result.confidence < 0.2 || result.bpm === 0, "silence must not look like a confident tempo");
  const tiny = await computeOnsetEnvelope([new Float32Array(500)], 44100);
  assert.equal(estimateTempo(tiny).bpm, 0);
  assert.deepEqual(trackBeats(tiny, 120), []);
});

test("bar starts and the number of beats per bar are estimated for 4/4 and 3/4 patterns", async () => {
  const four = drumTrack({ bpm: 110, seconds: 40, seed: 5, startOffset: 0.2 });
  const e4 = await computeOnsetEnvelope([four.audio], four.sampleRate);
  const t4 = estimateTempo(e4), b4 = trackBeats(e4, t4.bpm), m4 = estimateMeter(e4, b4);
  assert.equal(m4.beatsPerBar, 4);
  // The true bar starts are every 4th true beat starting with the first.
  const truthBars = four.beats.filter((_, i) => i % 4 === 0);
  const hits = m4.downbeats.filter((d) => truthBars.some((x) => Math.abs(x - d) < 0.06)).length;
  assert.ok(hits / m4.downbeats.length > 0.8, `${hits} of ${m4.downbeats.length} bar starts matched`);
  const three = drumTrack({ bpm: 96, seconds: 40, seed: 6, startOffset: 0.2, beatsPerBar: 3 });
  const e3 = await computeOnsetEnvelope([three.audio], three.sampleRate);
  const t3 = estimateTempo(e3), m3 = estimateMeter(e3, trackBeats(e3, t3.bpm));
  assert.equal(m3.beatsPerBar, 3);
});

test("analysis can be canceled and reports progress", async () => {
  const { audio, sampleRate } = drumTrack({ bpm: 120, seconds: 20, seed: 2 });
  const progress: number[] = [];
  await computeOnsetEnvelope([audio], sampleRate, { yieldEvery: 200, onProgress: (f) => progress.push(f) });
  assert.ok(progress.length > 3 && progress.at(-1)! <= 1);
  let calls = 0;
  await assert.rejects(computeOnsetEnvelope([audio], sampleRate, { yieldEvery: 50, isCanceled: () => ++calls > 3 }), /canceled/);
});
