import test from "node:test";
import assert from "node:assert/strict";
import { analyzeTrack, chordAt, mostUsedChords, tempoFromBeats } from "./analyze-track.ts";
import { chordTrack, drumTrack, type ChordSpec } from "./synth.ts";

function mix(a: Float32Array, b: Float32Array, gainB: number) { const out = new Float32Array(Math.max(a.length, b.length)); for (let i = 0; i < out.length; i++) out[i] = (a[i] ?? 0) + gainB * (b[i] ?? 0); return out; }

test("a song with drums and a chord progression is analysed end to end", async () => {
  const bpm = 100, barSeconds = (60 / bpm) * 4;
  const progression: ChordSpec[] = [{ root: 9, minor: true }, { root: 5, minor: false }, { root: 0, minor: false }, { root: 7, minor: false }, { root: 9, minor: true }, { root: 5, minor: false }, { root: 0, minor: false }, { root: 4, minor: false }];
  const chords = chordTrack(progression, barSeconds);
  const drums = drumTrack({ bpm, seconds: progression.length * barSeconds, startOffset: 0, seed: 21 });
  const song = mix(chords.audio, drums.audio, 0.7);
  const progress: number[] = [];
  const result = await analyzeTrack([song, song.slice()], 44100, { onProgress: (f) => progress.push(f) });
  assert.ok(Math.abs(result.durationSeconds - progression.length * barSeconds) < 0.01);
  assert.ok(Math.abs(result.tempo.bpm - bpm) < 1.2, `tempo ${result.tempo.bpm}`);
  assert.ok(result.tempo.alternatives.includes(bpm / 2 * 1) || result.tempo.alternatives.some((a) => Math.abs(a - bpm * 2) < 3), "half/double time offered");
  assert.equal(result.beatsPerBar, 4);
  assert.ok(Math.abs(result.beats.length - drums.beats.length) <= 3);
  assert.ok(["A minor", "C major"].includes(result.key.label), `key ${result.key.label}`);
  const labels = result.chords.map((c) => c.label);
  for (const expected of ["Am", "F", "C", "G"]) assert.ok(labels.includes(expected), `missing ${expected} in ${labels.join(" ")}`);
  assert.equal(chordAt(result.chords, 0.5)?.label, "Am");
  assert.equal(chordAt(result.chords, barSeconds + 0.5)?.label, "F");
  assert.equal(chordAt(result.chords, 1e6), null);
  const top = mostUsedChords(result.chords);
  assert.ok(top.length >= 3 && top.every((entry, i) => i === 0 || entry.seconds <= top[i - 1]!.seconds));
  assert.ok(Math.abs(top.reduce((sum, entry) => sum + entry.share, 0) - 1) < 0.2 || top.length === 6);
  assert.ok(progress.length > 0 && progress.at(-1) === 1);
});

test("tempo is refined from the beat grid and bad input is rejected", async () => {
  assert.ok(Math.abs(tempoFromBeats(Array.from({ length: 20 }, (_, i) => i * 0.6), 99.4) - 100) < 0.01);
  assert.equal(tempoFromBeats([0, 0.5], 120), 120);
  assert.equal(tempoFromBeats(Array.from({ length: 20 }, (_, i) => i * 0.3), 60), 60, "a grid twice as fast is not trusted over the estimate");
  await assert.rejects(analyzeTrack([], 44100), /no audio/);
  await assert.rejects(analyzeTrack([new Float32Array(0)], 44100), /no audio/);
  const silent = await analyzeTrack([new Float32Array(44100 * 8)], 44100);
  assert.ok(silent.key.confidence < 0.2);
  assert.ok(silent.chords.every((c) => c.label === "N"));
});
