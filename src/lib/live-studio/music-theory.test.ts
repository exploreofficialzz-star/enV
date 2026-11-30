import test from "node:test";
import assert from "node:assert/strict";
import { buildScaleMask, hzToMidi as workletHzToMidi, nearestAllowedNote as workletNearest, SCALE_INTERVALS } from "../../../public/worklets/env-voice-chain.js";
import { SCALES, formatCents, hzToMidi, midiToHz, nearestAllowedNote, noteName, normalizeRoot, readTuner, scaleMask } from "./music-theory.ts";

test("note names, frequency conversion and tuner readings are correct", () => {
  assert.equal(noteName(69), "A4");
  assert.equal(noteName(60), "C4");
  assert.equal(noteName(61), "C♯4");
  assert.ok(Math.abs(hzToMidi(440) - 69) < 1e-9);
  assert.ok(Math.abs(midiToHz(60) - 261.6256) < 0.001);
  const flat = readTuner(215)!;
  assert.equal(flat.note, "A3");
  assert.ok(flat.cents < -30 && flat.cents > -50);
  assert.equal(readTuner(5), null);
  assert.equal(readTuner(Number.NaN), null);
  assert.equal(formatCents(12.4), "+12¢");
  assert.equal(formatCents(-7.6), "-8¢");
});

test("scales build the right pitch classes and roots wrap", () => {
  const cMajor = scaleMask(0, "major");
  assert.deepEqual(cMajor.map((on, i) => (on ? i : -1)).filter((i) => i >= 0), [0, 2, 4, 5, 7, 9, 11]);
  const aMinor = scaleMask(9, "minor");
  assert.deepEqual(aMinor.map((on, i) => (on ? i : -1)).filter((i) => i >= 0), [0, 2, 4, 5, 7, 9, 11]);
  assert.equal(normalizeRoot(14), 2);
  assert.equal(normalizeRoot(-1), 11);
  assert.equal(normalizeRoot(Number.NaN), 0);
  assert.equal(scaleMask(3, "chromatic").every(Boolean), true);
});

test("the worklet's copy of the theory matches the app's copy", () => {
  assert.deepEqual(Object.keys(SCALE_INTERVALS).sort(), SCALES.map((scale) => scale.id).sort());
  for (const scale of SCALES) {
    assert.deepEqual([...SCALE_INTERVALS[scale.id as keyof typeof SCALE_INTERVALS]], [...scale.intervals], scale.id);
    for (let root = 0; root < 12; root++) assert.deepEqual(buildScaleMask(root, scale.id), scaleMask(root, scale.id));
  }
  assert.equal(workletHzToMidi(261.63), hzToMidi(261.63));
  const mask = scaleMask(7, "pentatonic-minor");
  for (let midi = 40; midi < 90; midi += 0.37) assert.equal(workletNearest(midi, mask), nearestAllowedNote(midi, mask));
});

test("nearest allowed note stays inside the scale", () => {
  const cMajor = scaleMask(0, "major");
  assert.equal(nearestAllowedNote(61.2, cMajor), 62); // C#4 -> D4 (nearer than C4? 61.2 is 1.2 from C, 0.8 from D)
  assert.equal(nearestAllowedNote(60.3, cMajor), 60);
  for (let midi = 40; midi < 90; midi += 0.1) assert.ok(cMajor[((nearestAllowedNote(midi, cMajor) % 12) + 12) % 12]);
});
