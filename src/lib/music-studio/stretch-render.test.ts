import test from "node:test";
import assert from "node:assert/strict";
import { StretchEngine, FFT } from "../../../public/worklets/env-stretch.js";
import { StretchRenderCanceledError, renderStretched, type StretchEngineFactory } from "./stretch-render.ts";

const FS = 44100;
function buffer(channels: Float32Array[], sampleRate = FS) {
  return { length: channels[0]!.length, sampleRate, duration: channels[0]!.length / sampleRate, numberOfChannels: channels.length, getChannelData: (c: number) => channels[c]! } as unknown as AudioBuffer;
}
function tone(seconds: number, f: number, amp = 0.3) { const n = Math.round(FS * seconds), out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * f * i) / FS); return out; }
function dominantHz(x: Float32Array, start: number): number {
  const N = 1 << 15, fft = new FFT(N), re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft.forward(re, im);
  let best = 1, value = 0;
  for (let k = 1; k < N / 2; k++) { const v = re[k]! ** 2 + im[k]! ** 2; if (v > value) { value = v; best = k; } }
  const a = Math.hypot(re[best - 1]!, im[best - 1]!), b = Math.hypot(re[best]!, im[best]!), c = Math.hypot(re[best + 1]!, im[best + 1]!);
  return (best + (0.5 * (a - c)) / (a - 2 * b + c)) * (FS / N);
}
const factory: StretchEngineFactory = (rate) => new StretchEngine(rate) as never;
const noYield = async () => undefined;
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

test("exports a mix at the chosen speed and key with the right length and pitch", async () => {
  const low = tone(6, 220), high = tone(6, 660);
  const slow = await renderStretched({ buffers: [buffer([low]), buffer([high, high])], gains: [1, 0], tempo: 0.75, semitones: 3, createEngine: factory, yieldToEventLoop: noYield });
  assert.equal(slow.channels.length, 2);
  assert.equal(slow.sampleRate, FS);
  assert.ok(Math.abs(slow.channels[0].length / FS - (6 / 0.75 + 0.25)) < 0.3, `length ${slow.channels[0].length / FS}`);
  assert.ok(Math.abs(cents(dominantHz(slow.channels[0], FS * 2), 220 * Math.pow(2, 3 / 12))) < 6, "only the 220 Hz stem is audible and it is shifted by 3 semitones");
  const fast = await renderStretched({ buffers: [buffer([low])], gains: [1], tempo: 1.5, semitones: 0, createEngine: factory, yieldToEventLoop: noYield });
  assert.ok(Math.abs(fast.channels[0].length / FS - (4 + 0.25)) < 0.3);
  assert.ok(Math.abs(cents(dominantHz(fast.channels[0], FS), 220)) < 4, "faster playback keeps the key");
});

test("master gain, progress and cancellation work and nothing is rendered for empty input", async () => {
  const progress: number[] = [];
  const quiet = await renderStretched({ buffers: [buffer([tone(3, 330)])], gains: [1], master: 0.5, tempo: 1, semitones: 0, createEngine: factory, yieldToEventLoop: noYield, onProgress: (f) => progress.push(f) });
  const loud = await renderStretched({ buffers: [buffer([tone(3, 330)])], gains: [1], master: 1, tempo: 1, semitones: 0, createEngine: factory, yieldToEventLoop: noYield });
  let peakQuiet = 0, peakLoud = 0; for (let i = FS; i < FS * 2; i++) { peakQuiet = Math.max(peakQuiet, Math.abs(quiet.channels[0][i]!)); peakLoud = Math.max(peakLoud, Math.abs(loud.channels[0][i]!)); }
  assert.ok(Math.abs(peakQuiet / peakLoud - 0.5) < 0.03);
  assert.ok(progress.length >= 2 && progress.at(-1) === 1 && progress.every((v, i) => i === 0 || v >= progress[i - 1]!));
  let calls = 0;
  await assert.rejects(renderStretched({ buffers: [buffer([tone(20, 330)])], gains: [1], tempo: 1, semitones: 0, createEngine: factory, yieldToEventLoop: noYield, isCanceled: () => ++calls > 20 }), StretchRenderCanceledError);
  await assert.rejects(renderStretched({ buffers: [], gains: [], tempo: 1, semitones: 0, createEngine: factory }), /nothing to render/);
});
