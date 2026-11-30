import test from "node:test";
import assert from "node:assert/strict";
import { PITCH_CLASSES, computeChromagram, detectChords, estimateKey, keyLabel } from "./harmony.ts";
import { chordName, chordTrack, keyedPiece, type ChordSpec } from "./synth.ts";

test("keys are recognised across all 24 major and minor keys", async () => {
  let correct = 0, relativeOrNear = 0;
  const wrong: string[] = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const minor of [false, true]) {
      const { audio, sampleRate } = keyedPiece(tonic, minor, 28, tonic * 2 + (minor ? 1 : 0) + 11);
      const chroma = await computeChromagram([audio], sampleRate);
      const key = estimateKey(chroma);
      const expected = keyLabel(tonic, minor ? "minor" : "major");
      if (key.label === expected) correct++;
      else { wrong.push(`${expected}->${key.label}`); const relative = minor ? keyLabel((tonic + 3) % 12, "major") : keyLabel((tonic + 9) % 12, "minor"); if (key.label === relative) relativeOrNear++; }
    }
  }
  assert.ok(correct >= 22, `only ${correct}/24 keys right; misses: ${wrong.join(", ")}`);
});

test("tuning offset is measured and does not break key detection on a recording that is off A=440", async () => {
  for (const cents of [-35, -20, 0, 25, 40]) {
    const { audio, sampleRate } = keyedPiece(2, true, 24, 7, 44100, cents);
    const chroma = await computeChromagram([audio], sampleRate);
    assert.ok(Math.abs(chroma.tuningCents - cents) < 8, `tuning ${chroma.tuningCents.toFixed(1)} for ${cents}`);
    assert.equal(estimateKey(chroma).label, "D minor", `detuned ${cents} cents`);
  }
});

test("a chord progression is followed with correct labels and change times", async () => {
  const progression: ChordSpec[] = [{ root: 0, minor: false }, { root: 9, minor: true }, { root: 5, minor: false }, { root: 7, minor: false }, { root: 0, minor: false }, { root: 4, minor: true }, { root: 2, minor: true }, { root: 7, minor: false }];
  const { audio, sampleRate, truth } = chordTrack(progression, 2.5);
  const chroma = await computeChromagram([audio], sampleRate);
  const found = detectChords(chroma);
  // frame-level accuracy against the truth
  const labelAt = (time: number) => found.find((c) => time >= c.start && time < c.end)?.label ?? "?";
  let right = 0, total = 0;
  for (let time = 0.2; time < 20 - 0.2; time += 0.1) { const expected = truth.find((c) => time >= c.start && time < c.end)!.label; total++; if (labelAt(time) === expected) right++; }
  assert.ok(right / total > 0.88, `chord accuracy ${(right / total * 100).toFixed(0)}% (${found.map((c) => `${c.label}@${c.start.toFixed(1)}`).join(" ")})`);
  assert.ok(found.length >= progression.length - 1 && found.length <= progression.length + 3, `${found.length} segments for ${progression.length} chords`);
  assert.equal(found[0]!.start, 0);
  for (const change of truth.slice(1)) assert.ok(found.some((c) => Math.abs(c.start - change.start) < 0.4), `no change near ${change.start}s`);
  assert.deepEqual(truth.map((c) => c.label), progression.map(chordName));
});

test("silence is labelled N and short input is handled", async () => {
  const quiet = await computeChromagram([new Float32Array(44100 * 6)], 44100);
  assert.ok(detectChords(quiet).every((c) => c.label === "N"));
  assert.equal(estimateKey(quiet).confidence, 0);
  const tiny = await computeChromagram([new Float32Array(100)], 44100);
  assert.deepEqual(detectChords(tiny), []);
  assert.equal(PITCH_CLASSES.length, 12);
});
