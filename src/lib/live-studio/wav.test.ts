import test from "node:test";
import assert from "node:assert/strict";
import { PcmChunker } from "../../../public/worklets/env-pcm-recorder.js";
import { concatChunks, encodeWav, peakDbfs, trimLeadingFrames } from "./wav.ts";

const ascii = (view: DataView, offset: number, length: number) => String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(offset + i)));

test("24-bit WAV has a correct header and round-trips samples", () => {
  const left = Float32Array.from([0, 0.5, -0.5, 1, -1]);
  const right = Float32Array.from([0.25, -0.25, 0, 0.1, -0.1]);
  const buffer = encodeWav([left, right], 48000, 24);
  const view = new DataView(buffer);
  assert.equal(ascii(view, 0, 4), "RIFF");
  assert.equal(ascii(view, 8, 4), "WAVE");
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint32(28, true), 48000 * 2 * 3);
  assert.equal(view.getUint16(34, true), 24);
  assert.equal(view.getUint32(40, true), 5 * 2 * 3);
  assert.equal(buffer.byteLength, 44 + 30);
  const read = (offset: number) => { let v = view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getUint8(offset + 2) << 16); if (v & 0x800000) v -= 0x1000000; return v / 8388607; };
  for (let i = 0; i < 5; i++) {
    assert.ok(Math.abs(read(44 + i * 6) - left[i]!) < 2e-7);
    assert.ok(Math.abs(read(44 + i * 6 + 3) - right[i]!) < 2e-7);
  }
});

test("16-bit and 32-bit float WAV encode correctly and clamp bad samples", () => {
  const data = Float32Array.from([0, 0.5, -0.5, 2, -2, Number.NaN]);
  const pcm16 = new DataView(encodeWav([data], 44100, 16));
  assert.equal(pcm16.getUint16(34, true), 16);
  assert.ok(Math.abs(pcm16.getInt16(44 + 2, true) - 16384) <= 2);
  // Over-range samples clamp to full scale (symmetric 16-bit scaling, ±1 LSB of dither).
  assert.ok(pcm16.getInt16(44 + 6, true) >= 32766);
  assert.ok(pcm16.getInt16(44 + 8, true) <= -32766);
  assert.ok(Math.abs(pcm16.getInt16(44 + 10, true)) <= 1);
  const float32 = new DataView(encodeWav([data], 44100, 32));
  assert.equal(float32.getUint16(20, true), 3);
  assert.equal(float32.getFloat32(44 + 8, true), -0.5);
  assert.equal(float32.getFloat32(44 + 12, true), 1);
  assert.equal(float32.getFloat32(44 + 20, true), 0);
});

test("WAV encoder rejects invalid input", () => {
  assert.throws(() => encodeWav([], 48000), /channel/);
  assert.throws(() => encodeWav([new Float32Array(2), new Float32Array(3)], 48000), /same length/);
  assert.throws(() => encodeWav([new Float32Array(2)], 10), /Sample rate/);
});

test("peak, trimming and chunk joining helpers behave", () => {
  assert.ok(Math.abs(peakDbfs([Float32Array.from([0.1, -0.5])]) - 20 * Math.log10(0.5)) < 1e-6);
  assert.ok(peakDbfs([new Float32Array(4)]) < -100);
  const trimmed = trimLeadingFrames([Float32Array.from([1, 2, 3, 4])], 2);
  assert.deepEqual(Array.from(trimmed[0]!), [3, 4]);
  assert.deepEqual(Array.from(trimLeadingFrames([Float32Array.from([1, 2])], 99)[0]!), []);
  const joined = concatChunks([[Float32Array.from([1, 2])], [Float32Array.from([3])]], 1);
  assert.deepEqual(Array.from(joined[0]!), [1, 2, 3]);
});

test("PCM chunker preserves every frame in order across chunk boundaries and flushes the tail", () => {
  const chunker = new PcmChunker(2, 256);
  const all: number[] = [];
  const chunks: Float32Array[][] = [];
  for (let block = 0; block < 5; block++) {
    const input = [Float32Array.from({ length: 128 }, (_, i) => block * 128 + i), Float32Array.from({ length: 128 }, (_, i) => -(block * 128 + i))];
    for (let i = 0; i < 128; i++) all.push(block * 128 + i);
    for (const chunk of chunker.push(input)) chunks.push(chunk);
  }
  const tail = chunker.flush();
  if (tail) chunks.push(tail);
  const joined = concatChunks(chunks, 2);
  assert.equal(joined[0]!.length, 640);
  assert.equal(chunker.totalFrames, 640);
  for (let i = 0; i < 640; i++) { assert.equal(joined[0]![i], all[i]); assert.equal(joined[1]![i], -all[i]!); }
  const mono = new PcmChunker(2, 128);
  const mixed = mono.push([Float32Array.from({ length: 128 }, () => 0.5)]);
  assert.equal(mixed[0]![1]![5], 0.5, "a mono input should fill both channels");
});
