import test from "node:test";
import assert from "node:assert/strict";
import { timeStretch } from "./voice-stretch.ts";

const SR = 24_000;
const tone = (seconds: number, hz: number, amp = 0.5) => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));
/** Pitch from zero crossings, ignoring the fade at each end. */
const pitch = (x: Float32Array) => {
  const body = x.subarray(2000, x.length - 2000);
  let n = 0;
  for (let i = 1; i < body.length; i++) if ((body[i - 1] < 0) !== (body[i] < 0)) n++;
  return n / (body.length / SR) / 2;
};

test("speed changes the length, not the pitch", () => {
  const voice = tone(2, 200);
  for (const speed of [0.5, 0.8, 1.25, 2]) {
    const out = timeStretch(voice, SR, speed);
    assert.equal(out.length, Math.round(voice.length / speed), `length at ${speed}`);
    assert.ok(Math.abs(pitch(out) - 200) < 2, `pitch at ${speed} is ${pitch(out)}`);
    let peak = 0;
    for (const v of out.subarray(2000, out.length - 2000)) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak > 0.45 && peak < 0.55, `level at ${speed} is ${peak}`);
  }
});

test("speed 1 is an exact copy and the speed is held to 0.5 to 2", () => {
  const voice = tone(0.5, 200);
  const same = timeStretch(voice, SR, 1);
  assert.notEqual(same, voice);
  assert.deepEqual([...same], [...voice]);
  assert.equal(timeStretch(voice, SR, 9).length, Math.round(voice.length / 2));
  assert.equal(timeStretch(voice, SR, 0.01).length, Math.round(voice.length / 0.5));
  assert.equal(timeStretch(voice, SR, Number.NaN).length, voice.length);
});

test("bad samples become silence and very short audio is still stretched", () => {
  const withNaN = tone(0.5, 200);
  withNaN[100] = Number.NaN;
  withNaN[200] = Number.POSITIVE_INFINITY;
  assert.ok(timeStretch(withNaN, SR, 1.5).every(Number.isFinite));
  const short = tone(0.02, 200);
  assert.equal(timeStretch(short, SR, 2).length, Math.round(short.length / 2));
  assert.equal(timeStretch(new Float32Array(0), SR, 2).length, 0);
});
