import test from "node:test";
import assert from "node:assert/strict";
import { alignWordsToAudio, findSpeech, matchBoundaries } from "./voice-align.ts";
import { splitWords } from "./captions.ts";
import { wordTimesFrom } from "./voice-engine.ts";

const SR = 24_000;
const tone = (seconds: number, hz: number, amp = 0.5) => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));
const quiet = (seconds: number) => new Float32Array(Math.round(seconds * SR));
const join = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const near = (a: number, b: number, within: number) => assert.ok(Math.abs(a - b) <= within, `${a} is not within ${within} of ${b}`);

test("speech start, end and pauses are found from the loudness", () => {
  const audio = join(quiet(0.2), tone(0.8, 220), quiet(0.4), tone(1.2, 200), tone(0.05, 200, 0.001), quiet(0.3));
  const speech = findSpeech(audio, SR)!;
  near(speech.start, 0.2, 0.011);
  near(speech.end, 2.6, 0.011);
  assert.equal(speech.pauses.length, 1);
  near(speech.pauses[0].start, 1.0, 0.011);
  near(speech.pauses[0].end, 1.4, 0.011);
  assert.equal(findSpeech(quiet(1), SR), null);
  assert.equal(findSpeech(new Float32Array(0), SR), null);
  assert.equal(findSpeech(tone(1, 200), 0), null);
});

test("a short dip inside a word is not a pause", () => {
  const audio = join(tone(0.5, 220), quiet(0.05), tone(0.5, 220));
  assert.deepEqual(findSpeech(audio, SR)!.pauses, []);
});

test("punctuation is matched to the pauses in order, and only within the tolerance", () => {
  const pauses = [{ start: 0.9, end: 1.1 }, { start: 2.0, end: 2.2 }, { start: 3.4, end: 3.6 }];
  assert.deepEqual(matchBoundaries([1.0, 3.5], pauses, 0.25), [0, 2]);
  assert.deepEqual(matchBoundaries([1.0, 1.05], pauses, 0.25), [0, -1], "one pause serves one boundary");
  assert.deepEqual(matchBoundaries([5.0], pauses, 0.25), [-1]);
  assert.deepEqual(matchBoundaries([], pauses, 0.25), []);
  assert.deepEqual(matchBoundaries([1.0], [], 0.25), [-1]);
});

test("the caption words follow the voice: they start with it, break at its pause and end with it", () => {
  const text = "Hello there. How are you today?";
  const audio = join(quiet(0.2), tone(0.8, 220), quiet(0.4), tone(1.2, 200), quiet(0.3));
  const aligned = alignWordsToAudio(text, audio, SR)!;
  assert.deepEqual(aligned.words, splitWords(text));
  near(aligned.wtimes[0], 200, 11);
  // "there." ends at the pause and "How" starts after it.
  near(aligned.wtimes[1] + aligned.wdurations[1], 1000, 11);
  near(aligned.wtimes[2], 1400, 11);
  const last = aligned.words.length - 1;
  near(aligned.wtimes[last] + aligned.wdurations[last], 2600, 11);
  for (let i = 1; i < aligned.words.length; i++) assert.ok(aligned.wtimes[i] >= aligned.wtimes[i - 1] + aligned.wdurations[i - 1] - 1e-6);
  // The engine reads it as real word timing.
  const words = wordTimesFrom({ samples: audio, sampleRate: SR, ...aligned })!;
  assert.equal(words.length, 6);
  near(words[2].start, 1.4, 0.011);
});

test("a pause with no punctuation does not pull a boundary, and one word spans the whole speech", () => {
  const audio = join(tone(0.5, 220), quiet(0.3), tone(0.5, 220));
  const aligned = alignWordsToAudio("Three plain words", audio, SR)!;
  near(aligned.wtimes[0], 0, 11);
  near(aligned.wtimes[2] + aligned.wdurations[2], 1300, 11);
  const one = alignWordsToAudio("Hi", join(quiet(0.1), tone(0.3, 220)), SR)!;
  near(one.wtimes[0], 100, 11);
  near(one.wdurations[0], 300, 11);
});

test("no words or no audible speech gives no timing", () => {
  assert.equal(alignWordsToAudio("   ", tone(1, 220), SR), null);
  assert.equal(alignWordsToAudio("Hello", quiet(1), SR), null);
  assert.equal(alignWordsToAudio("Hello", Float32Array.of(Number.NaN, Number.NaN), SR), null);
});
