import test from "node:test";
import assert from "node:assert/strict";
import {
  AutoTuner, DeEsser, FFT, HumFilter, NoiseGate, PitchTracker, SpectralDenoiser, VoiceChainCore, hzToMidi,
} from "../../../public/worklets/env-voice-chain.js";
import { DEFAULT_VOICE_CHAIN_CONFIG, createVoiceChain, normalizeVoiceChainConfig, prefetchLiveStudioWorklets, toWorkletParams } from "./voice-chain.ts";

const FS = 48000;

function rng(seed: number) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
function gaussian(random: () => number) { return Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random()); }
/** A harmonic "voice" with formant-like bumps. */
function voice(fs: number, seconds: number, f0: (t: number) => number, amplitude = 0.25): Float64Array {
  const length = Math.round(fs * seconds);
  const out = new Float64Array(length);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const f = f0(i / fs);
    phase += (2 * Math.PI * f) / fs;
    let value = 0;
    for (let h = 1; h <= 18; h++) {
      if (f * h > fs * 0.45) break;
      value += (1 / h + 0.6 * Math.exp(-Math.pow((f * h - 800) / 300, 2))) * Math.sin(h * phase);
    }
    out[i] = (amplitude * value) / 3;
  }
  return out;
}
const rms = (x: ArrayLike<number>, start: number, end: number) => { let p = 0; for (let i = start; i < end; i++) p += (x[i] as number) ** 2; return Math.sqrt(p / (end - start)); };
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
function runBlocks(input: Float64Array, process: (inp: Float64Array, out: Float64Array) => void): Float64Array {
  const out = new Float64Array(input.length);
  for (let i = 0; i < input.length; i += 128) {
    const end = Math.min(input.length, i + 128);
    process(input.subarray(i, end), out.subarray(i, end));
  }
  return out;
}
function measureF0(x: ArrayLike<number>, start: number, end: number, fs = FS): number[] {
  const tracker = new PitchTracker(fs, { minHz: 70, maxHz: 1000 });
  const estimates: number[] = [];
  for (let i = start; i < end; i++) {
    tracker.push(x[i] as number);
    if (i > start + fs * 0.15 && i % 1024 === 0 && tracker.voiced) estimates.push(tracker.f0);
  }
  return estimates;
}
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

test("FFT round-trips a signal and puts a tone in the right bin", () => {
  const fft = new FFT(1024);
  const re = new Float64Array(1024), im = new Float64Array(1024);
  for (let i = 0; i < 1024; i++) re[i] = Math.sin((2 * Math.PI * 32 * i) / 1024);
  const original = Float64Array.from(re);
  fft.forward(re, im);
  const magnitudes = Array.from(re, (value, k) => Math.hypot(value, im[k] as number));
  assert.equal(magnitudes.indexOf(Math.max(...magnitudes.slice(0, 512))), 32);
  fft.inverse(re, im);
  for (let i = 0; i < 1024; i++) assert.ok(Math.abs((re[i] as number) - (original[i] as number)) < 1e-9);
});

test("pitch tracker is accurate to a few cents across the singing range at common sample rates", () => {
  for (const fs of [48000, 44100]) {
    for (const f0 of [82, 110, 220, 440, 880]) {
      const estimates = measureF0(voice(fs, 1, () => f0), Math.round(fs * 0.4), fs, fs);
      assert.ok(estimates.length >= 8, `no pitch found for ${f0} Hz at ${fs}`);
      for (const estimate of estimates) assert.ok(Math.abs(cents(estimate, f0)) < 2, `${f0} Hz at ${fs} read ${estimate}`);
    }
  }
});

test("pitch tracker stays on pitch in moderate noise and reports no pitch in pure noise", () => {
  const random = rng(11);
  const clean = voice(FS, 1.5, () => 220);
  const noiseRms = rms(clean, 0, clean.length) / Math.pow(10, 15 / 20);
  const noisy = Float64Array.from(clean, (value) => value + noiseRms * gaussian(random));
  const estimates = measureF0(noisy, Math.round(FS * 0.4), noisy.length);
  assert.ok(estimates.length > 10);
  for (const estimate of estimates) assert.ok(Math.abs(cents(estimate, 220)) < 8);
  const tracker = new PitchTracker(FS);
  let voiced = 0;
  for (let i = 0; i < FS; i++) { tracker.push(0.02 * gaussian(random)); if (i > FS * 0.3 && i % 2048 === 0 && tracker.voiced) voiced++; }
  assert.equal(voiced, 0);
});

function noisyScene() {
  const random = rng(7);
  const segments: Array<[string, number]> = [["noise", 1.2], ["voice", 2], ["noise", 1.5], ["voice", 2]];
  const total = segments.reduce((sum, [, seconds]) => sum + seconds, 0);
  const length = Math.round(FS * total);
  const clean = new Float64Array(length), noisy = new Float64Array(length);
  const marks: Array<{ kind: string; start: number; end: number }> = [];
  let position = 0;
  for (const [kind, seconds] of segments) {
    const count = Math.round(FS * seconds);
    const v = kind === "voice" ? voice(FS, seconds, () => 196, 0.25) : null;
    for (let i = 0; i < count; i++) clean[position + i] = v ? (v[i] as number) : 0;
    marks.push({ kind, start: position, end: position + count });
    position += count;
  }
  const noiseLevel = Math.pow(10, -42 / 20);
  for (let i = 0; i < length; i++) noisy[i] = (clean[i] as number) + noiseLevel * gaussian(random) + 0.003 * Math.sin((2 * Math.PI * 50 * i) / FS);
  return { clean, noisy, marks };
}

test("noise reduction removes steady noise and hum while keeping the voice level", () => {
  const { clean, noisy, marks } = noisyScene();
  for (const quality of ["balanced", "fast"] as const) {
    const denoiser = new SpectralDenoiser(FS, { quality });
    denoiser.configure({ strength: 0.7, mode: "voice" });
    const output = runBlocks(noisy, (a, b) => denoiser.process(a, b)).subarray(denoiser.latencySamples);
    const quiet = marks[2]!;
    const reduction = db(rms(noisy, quiet.start + FS * 0.3, quiet.end - 1000)) - db(rms(output, quiet.start + FS * 0.3, quiet.end - 1000));
    assert.ok(reduction >= 12, `${quality}: only ${reduction.toFixed(1)} dB of noise reduction`);
    const sung = marks[3]!;
    const levelChange = db(rms(output, sung.start + FS * 0.4, sung.end - 1000)) - db(rms(clean, sung.start + FS * 0.4, sung.end - 1000));
    assert.ok(Math.abs(levelChange) < 1, `${quality}: voice level changed by ${levelChange.toFixed(2)} dB`);
    let errorBefore = 0, errorAfter = 0;
    for (let i = sung.start + FS * 0.4; i < sung.end - 1000; i++) {
      errorBefore += ((noisy[i] as number) - (clean[i] as number)) ** 2;
      errorAfter += ((output[i] as number) - (clean[i] as number)) ** 2;
    }
    assert.ok(10 * Math.log10(errorBefore / errorAfter) >= 2, `${quality}: signal-to-noise ratio did not improve enough`);
  }
});

test("learning a room-noise profile gives strong reduction in later quiet passages", () => {
  const { noisy, marks } = noisyScene();
  const denoiser = new SpectralDenoiser(FS);
  denoiser.configure({ strength: 0.8 });
  let learned = false;
  denoiser.learn(1.0, () => { learned = true; });
  const output = runBlocks(noisy, (a, b) => denoiser.process(a, b)).subarray(denoiser.latencySamples);
  assert.equal(learned, true);
  assert.equal(denoiser.learned, true);
  const quiet = marks[2]!;
  const reduction = db(rms(noisy, quiet.start + FS * 0.3, quiet.end - 1000)) - db(rms(output, quiet.start + FS * 0.3, quiet.end - 1000));
  assert.ok(reduction >= 12, `learned profile reduced noise by only ${reduction.toFixed(1)} dB`);
});

test("noise reduction at strength 0 is transparent and instrument mode is gentler than voice mode", () => {
  const { noisy, marks } = noisyScene();
  const off = new SpectralDenoiser(FS);
  off.configure({ strength: 0 });
  const passthrough = runBlocks(noisy, (a, b) => off.process(a, b)).subarray(off.latencySamples);
  const sample = marks[3]!;
  let maxDiff = 0;
  for (let i = sample.start + 2000; i < sample.end - 2000; i++) maxDiff = Math.max(maxDiff, Math.abs((passthrough[i] as number) - (noisy[i] as number)));
  assert.ok(maxDiff < 1e-6, `bypass changed the signal by ${maxDiff}`);
  const voiceMode = new SpectralDenoiser(FS), instrumentMode = new SpectralDenoiser(FS);
  voiceMode.configure({ strength: 0.8, mode: "voice" });
  instrumentMode.configure({ strength: 0.8, mode: "instrument" });
  const a = runBlocks(noisy, (x, y) => voiceMode.process(x, y)).subarray(voiceMode.latencySamples);
  const b = runBlocks(noisy, (x, y) => instrumentMode.process(x, y)).subarray(instrumentMode.latencySamples);
  const quiet = marks[2]!;
  assert.ok(rms(b, quiet.start + FS * 0.3, quiet.end - 1000) > rms(a, quiet.start + FS * 0.3, quiet.end - 1000), "instrument mode should leave more of the signal");
});

test("noise gate closes on room noise and stays open for the performance", () => {
  const random = rng(5);
  const quietLevel = Math.pow(10, -60 / 20);
  const length = FS * 4;
  const input = new Float64Array(length);
  const sung = voice(FS, 2, () => 220, 0.25);
  for (let i = 0; i < length; i++) {
    const t = i / FS;
    input[i] = quietLevel * gaussian(random) + (t >= 1 && t < 3 ? (sung[i - FS] as number) : 0);
  }
  const gate = new NoiseGate(FS);
  gate.configure({ enabled: true, thresholdDb: -45, rangeDb: -40, holdMs: 80, releaseMs: 140 });
  const output = runBlocks(input, (a, b) => { for (let i = 0; i < a.length; i++) b[i] = gate.process(a[i] as number); });
  const quietChange = db(rms(output, Math.round(FS * 3.5), Math.round(FS * 3.9))) - db(rms(input, Math.round(FS * 3.5), Math.round(FS * 3.9)));
  const sungChange = db(rms(output, Math.round(FS * 1.3), Math.round(FS * 2.8))) - db(rms(input, Math.round(FS * 1.3), Math.round(FS * 2.8)));
  assert.ok(quietChange < -20, `gate only reduced room noise by ${quietChange.toFixed(1)} dB`);
  assert.ok(Math.abs(sungChange) < 0.5, `gate changed the performance by ${sungChange.toFixed(2)} dB`);
});

test("hum filter removes mains hum and leaves the voice range alone", () => {
  const length = FS * 2;
  const hum = new Float64Array(length), tone = new Float64Array(length);
  for (let i = 0; i < length; i++) { hum[i] = 0.2 * Math.sin((2 * Math.PI * 50 * i) / FS) + 0.1 * Math.sin((2 * Math.PI * 100 * i) / FS); tone[i] = 0.2 * Math.sin((2 * Math.PI * 220 * i) / FS); }
  const filter = new HumFilter(FS);
  filter.configure({ enabled: true, mains: 50 });
  const humOut = runBlocks(hum, (a, b) => { for (let i = 0; i < a.length; i++) b[i] = filter.process(a[i] as number); });
  assert.ok(db(rms(humOut, FS, length)) < db(rms(hum, FS, length)) - 30);
  const toneFilter = new HumFilter(FS);
  toneFilter.configure({ enabled: true, mains: 50 });
  const toneOut = runBlocks(tone, (a, b) => { for (let i = 0; i < a.length; i++) b[i] = toneFilter.process(a[i] as number); });
  assert.ok(Math.abs(db(rms(toneOut, FS, length)) - db(rms(tone, FS, length))) < 0.5);
});

test("de-esser reduces sibilance but not vowels", () => {
  const random = rng(3);
  const length = FS * 2;
  const vowel = voice(FS, 2, () => 220, 0.2);
  const input = new Float64Array(length);
  let previous = 0;
  for (let i = 0; i < length; i++) {
    const white = gaussian(random);
    const high = white - previous; previous = white;
    const t = i / FS;
    input[i] = (vowel[i] as number) + (t > 1 && t < 1.3 ? 0.12 * high : 0);
  }
  const deEsser = new DeEsser(FS);
  deEsser.configure({ enabled: true, amount: 0.6 });
  const output = runBlocks(input, (a, b) => { for (let i = 0; i < a.length; i++) b[i] = deEsser.process(a[i] as number); });
  const sibilance = db(rms(output, Math.round(FS * 1.05), Math.round(FS * 1.25))) - db(rms(input, Math.round(FS * 1.05), Math.round(FS * 1.25)));
  const vowelChange = db(rms(output, Math.round(FS * 0.3), Math.round(FS * 0.9))) - db(rms(input, Math.round(FS * 0.3), Math.round(FS * 0.9)));
  assert.ok(sibilance < -3, `sibilance reduced by only ${sibilance.toFixed(2)} dB`);
  assert.ok(Math.abs(vowelChange) < 0.5, `vowels changed by ${vowelChange.toFixed(2)} dB`);
});

function tune(signal: Float64Array, params: Record<string, unknown>) {
  const tuner = new AutoTuner(FS, { minHz: 100, maxHz: 900 });
  tuner.configure(params);
  const output = new Float64Array(signal.length);
  for (let i = 0; i < signal.length; i++) output[i] = tuner.step(signal[i] as number);
  return { tuner, output };
}

test("AutoPitch snaps a flat or sharp note to the target note within a few cents", () => {
  for (const f0 of [215, 226, 300, 410]) {
    const { tuner, output } = tune(voice(FS, 2, () => f0), { scale: "chromatic", retuneMs: 0, humanize: 0, amount: 1, maxCents: 200 });
    const target = 440 * Math.pow(2, (Math.round(hzToMidi(f0)) - 69) / 12);
    const estimates = measureF0(output, Math.round(FS * 0.7), FS * 2);
    assert.ok(estimates.length > 10);
    assert.ok(Math.abs(cents(mean(estimates), target)) < 2, `${f0} Hz -> ${mean(estimates)} Hz, target ${target}`);
    assert.equal(tuner.latencySamples, tuner.delay);
  }
});

test("AutoPitch obeys the chosen scale and keeps harmonic purity (no stray tones)", () => {
  const { output } = tune(voice(FS, 2.5, () => 227), { scale: "major", rootNote: 0, retuneMs: 0, humanize: 0 });
  const estimates = measureF0(output, Math.round(FS * 0.9), FS * 2.5);
  assert.ok(Math.abs(cents(mean(estimates), 220)) < 2, "227 Hz in C major should land on A3");
  const size = 16384, fft = new FFT(size), re = new Float64Array(size), im = new Float64Array(size);
  const start = FS + 1400;
  for (let i = 0; i < size; i++) re[i] = (output[start + i] as number) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  fft.forward(re, im);
  let total = 0, harmonic = 0;
  for (let k = 1; k < size / 2; k++) {
    const power = (re[k] as number) ** 2 + (im[k] as number) ** 2, f = (k * FS) / size, h = Math.round(f / 220);
    total += power;
    if (h >= 1 && Math.abs(f - h * 220) < 220 * 0.025) harmonic += power;
  }
  assert.ok(harmonic / total > 0.99, `only ${(harmonic / total * 100).toFixed(2)}% of power is harmonic`);
});

test("AutoPitch humanize keeps vibrato while retune-0/humanize-0 flattens it", () => {
  const vibrato = voice(FS, 3, (t) => 218 * Math.pow(2, (40 * Math.sin(2 * Math.PI * 5.5 * t)) / 1200));
  const spread = (output: Float64Array) => {
    const values = measureF0(output, Math.round(FS * 1.0), FS * 3).map((f) => cents(f, 220));
    const centre = mean(values);
    return { centre, deviation: Math.sqrt(mean(values.map((v) => (v - centre) ** 2))) };
  };
  const natural = spread(tune(vibrato, { scale: "chromatic", retuneMs: 30, humanize: 1, amount: 1 }).output);
  const flat = spread(tune(vibrato, { scale: "chromatic", retuneMs: 30, humanize: 0, amount: 1 }).output);
  assert.ok(Math.abs(natural.centre) < 4 && Math.abs(flat.centre) < 4, "both should be centred on A3");
  assert.ok(natural.deviation > 20, `natural vibrato depth ${natural.deviation.toFixed(1)}c should stay near the input's ~28c`);
  assert.ok(flat.deviation < 12, `hard setting still has ${flat.deviation.toFixed(1)}c of vibrato`);
});

test("AutoPitch passes unvoiced sound through untouched and bypass is an exact delay", () => {
  const random = rng(9);
  const noise = Float64Array.from({ length: FS }, () => 0.05 * (random() * 2 - 1));
  const { tuner, output } = tune(noise, { scale: "chromatic", retuneMs: 0 });
  let maxDifference = 0;
  for (let i = 0; i < noise.length - tuner.delay; i++) {
    assert.ok(Number.isFinite(output[i + tuner.delay] as number));
    maxDifference = Math.max(maxDifference, Math.abs((output[i + tuner.delay] as number) - (noise[i] as number)));
  }
  assert.equal(maxDifference, 0);
  const sung = voice(FS, 1, () => 215);
  const bypassed = new AutoTuner(FS, { minHz: 100, maxHz: 900 });
  bypassed.setEnabled(false);
  const out = new Float64Array(sung.length);
  for (let i = 0; i < sung.length; i++) out[i] = bypassed.step(sung[i] as number);
  for (let i = 0; i < sung.length - bypassed.delay; i++) assert.equal(out[i + bypassed.delay], sung[i]);
});

test("AutoPitch stays finite and bounded on gated bursts with moving pitch", () => {
  const full = voice(FS, 3, (t) => 200 + 10 * Math.sin(2 * Math.PI * 3 * t));
  const bursts = Float64Array.from(full, (value, i) => ((i / FS) % 0.5 > 0.3 ? 0 : value));
  const { output } = tune(bursts, { scale: "major", rootNote: 0, retuneMs: 20, humanize: 0.4 });
  let peakIn = 0, peakOut = 0;
  for (let i = 0; i < output.length; i++) { assert.ok(Number.isFinite(output[i] as number)); peakIn = Math.max(peakIn, Math.abs(bursts[i] as number)); peakOut = Math.max(peakOut, Math.abs(output[i] as number)); }
  assert.ok(peakOut <= peakIn * 1.15, `output peak ${peakOut} exceeds input peak ${peakIn}`);
});

test("complete chain reports its latency, finds pitch and stays finite", () => {
  const { noisy } = noisyScene();
  const core = new VoiceChainCore(FS, { denoise: true, tune: true, voiceRange: "mid" });
  core.setParams({ noise: { enabled: true, strength: 0.6 }, gate: { enabled: true, thresholdDb: -50 }, deEsser: { enabled: true }, tune: { enabled: true, scale: "chromatic", retuneMs: 40 } });
  const output = runBlocks(noisy, (a, b) => core.process(a, b));
  for (const value of output) assert.ok(Number.isFinite(value));
  const meters = core.meters();
  assert.equal(meters.latencySamples, core.latencySamples);
  assert.equal(meters.sampleRate, FS);
  assert.ok(core.latencySamples > 2000, "denoise plus tune latency should be counted");
  assert.ok(meters.inputPeakDb > -60);
  const noTune = new VoiceChainCore(FS, { denoise: false, tune: false });
  assert.equal(noTune.latencySamples, 0, "a plain chain must add no delay");
});

test("tuner readout works with AutoPitch off and adds no delay", () => {
  const core = new VoiceChainCore(FS, { denoise: false, tune: false, trackPitch: true });
  assert.equal(core.latencySamples, 0);
  const sung = voice(FS, 1.5, () => 330);
  const output = runBlocks(sung, (a, b) => core.process(a, b));
  const meters = core.meters();
  assert.equal(meters.voiced, true);
  assert.ok(Math.abs(cents(meters.f0, 330)) < 3, `read ${meters.f0}`);
  assert.equal(meters.correctionCents, 0);
  assert.ok(Math.abs(rms(output, FS, output.length) / rms(sung, FS, sung.length) - 1) < 0.05, "signal passes through at unity gain");
  const without = new VoiceChainCore(FS, { denoise: false, tune: false });
  runBlocks(sung, (a, b) => without.process(a, b));
  assert.equal(without.meters().voiced, false);
});

test("voice chain config is clamped, defaults safely and converts to worklet params", () => {
  const config = normalizeVoiceChainConfig({
    noise: { strength: 9, mode: "weird" }, hum: { mains: 60 }, gate: { thresholdDb: -500 }, deEsser: { amount: -1 },
    tune: { rootNote: 14, scale: "nope", refA: 100, humanize: 4, retuneMs: -5, voiceRange: "high" },
  });
  assert.equal(config.noise.strength, 1);
  assert.equal(config.noise.mode, "voice");
  assert.equal(config.hum.mains, 60);
  assert.equal(config.gate.thresholdDb, -80);
  assert.equal(config.deEsser.amount, 0);
  assert.equal(config.tune.rootNote, 2);
  assert.equal(config.tune.scale, "chromatic");
  assert.equal(config.tune.refA, 415);
  assert.equal(config.tune.humanize, 1);
  assert.equal(config.tune.retuneMs, 0);
  assert.equal(config.tune.voiceRange, "high");
  assert.deepEqual(normalizeVoiceChainConfig(undefined), DEFAULT_VOICE_CHAIN_CONFIG);
  assert.deepEqual(normalizeVoiceChainConfig("garbage"), DEFAULT_VOICE_CHAIN_CONFIG);
  assert.equal("quality" in toWorkletParams(config).noise, false);
});

test("createVoiceChain loads the same-origin worklet and wires params, learning and cleanup", async () => {
  const posted: unknown[] = [];
  let constructed: { name: string; options: Record<string, unknown> } | null = null;
  let disconnected = false;
  class FakeNode {
    port: { onmessage: ((event: { data: unknown }) => void) | null; postMessage: (message: unknown) => void } = {
      onmessage: null,
      postMessage: (message: unknown) => {
        posted.push(message);
        const typed = message as { type: string };
        if (typed.type === "learn-noise") queueMicrotask(() => this.port.onmessage?.({ data: { type: "noise-learned" } }));
      },
    };
    constructor(_context: unknown, name: string, options: Record<string, unknown>) {
      constructed = { name, options };
      queueMicrotask(() => this.port.onmessage?.({ data: { type: "ready", latencySamples: 2400 } }));
    }
    disconnect() { disconnected = true; }
  }
  const globals = globalThis as unknown as Record<string, unknown>;
  const original = globals.AudioWorkletNode;
  globals.AudioWorkletNode = FakeNode;
  try {
    const modules: string[] = [];
    const context = { sampleRate: 48000, audioWorklet: { addModule: async (url: string) => { modules.push(url); } } } as unknown as BaseAudioContext;
    const config = { ...DEFAULT_VOICE_CHAIN_CONFIG, tune: { ...DEFAULT_VOICE_CHAIN_CONFIG.tune, enabled: true } };
    const chain = await createVoiceChain(context, config);
    assert.deepEqual(modules, ["/worklets/env-voice-chain.js"]);
    assert.equal(constructed!.name, "env-voice-chain");
    const processorOptions = constructed!.options.processorOptions as Record<string, unknown>;
    assert.equal(processorOptions.tune, true);
    assert.equal(processorOptions.denoise, true);
    assert.equal(processorOptions.trackPitch, true);
    assert.equal(chain.latencySeconds, 2400 / 48000);
    chain.update({ ...config, noise: { ...config.noise, strength: 0.9 } });
    assert.equal((posted.at(-1) as { type: string }).type, "params");
    await chain.learnNoise(1.5);
    assert.ok(posted.some((message) => (message as { type: string }).type === "learn-noise"));
    chain.dispose();
    assert.equal(disconnected, true);
    await createVoiceChain(context, config);
    assert.equal(modules.length, 1, "the module should only be added once per context");
  } finally {
    globals.AudioWorkletNode = original;
  }
});

test("createVoiceChain fails with a clear message when AudioWorklet is unavailable", async () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const original = globals.AudioWorkletNode;
  globals.AudioWorkletNode = undefined;
  try {
    await assert.rejects(createVoiceChain({ sampleRate: 48000 } as unknown as BaseAudioContext, DEFAULT_VOICE_CHAIN_CONFIG), /AudioWorklet is unavailable/);
  } finally {
    globals.AudioWorkletNode = original;
  }
});

test("worklet prefetch requests both same-origin files so the service worker can cache them", async () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const originalWindow = globals.window, originalFetch = globals.fetch;
  const requested: string[] = [];
  globals.window = {};
  globals.fetch = async (url: string) => { requested.push(url); return {}; };
  try {
    prefetchLiveStudioWorklets();
    await Promise.resolve();
    assert.deepEqual(requested.sort(), ["/worklets/env-pcm-recorder.js", "/worklets/env-voice-chain.js"]);
  } finally {
    globals.window = originalWindow; globals.fetch = originalFetch;
  }
});
