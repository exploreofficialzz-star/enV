import test from "node:test";
import assert from "node:assert/strict";
import { FFT, StretchEngine, STRETCH_LIMITS } from "../../../public/worklets/env-stretch.js";

const FS = 44100;
type Channels = [Float32Array, Float32Array];

function harmonic(seconds: number, freqs: number[], amp = 0.2, pan: "L" | "R" | "C" = "C"): Channels {
  const n = Math.round(FS * seconds);
  const left = new Float32Array(n), right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const f of freqs) v += Math.sin((2 * Math.PI * f * i) / FS) + 0.4 * Math.sin((4 * Math.PI * f * i) / FS) + 0.2 * Math.sin((6 * Math.PI * f * i) / FS);
    v *= amp / freqs.length;
    left[i] = pan === "R" ? 0 : v; right[i] = pan === "L" ? 0 : v;
  }
  return [left, right];
}
function run(engine: InstanceType<typeof StretchEngine>, seconds: number): Channels {
  const n = Math.round(FS * seconds);
  const left = new Float32Array(n), right = new Float32Array(n);
  const a = new Float64Array(128), b = new Float64Array(128);
  for (let i = 0; i < n; i += 128) {
    const m = Math.min(128, n - i);
    engine.render(a, b, m);
    for (let j = 0; j < m; j++) { left[i + j] = a[j]!; right[i + j] = b[j]!; }
  }
  return [left, right];
}
function player(channels: Channels, params: { tempo?: number; semitones?: number } = {}, start = 0) {
  const engine = new StretchEngine(FS);
  engine.load([{ channels }]);
  engine.setParams({ tempo: 1, semitones: 0, ...params });
  engine.seek(start); engine.play();
  return engine;
}
function dominantHz(x: Float32Array, start: number): number {
  const N = 1 << 15, fft = new FFT(N), re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft.forward(re, im);
  let best = 1, value = 0;
  for (let k = 1; k < N / 2; k++) { const v = re[k]! ** 2 + im[k]! ** 2; if (v > value) { value = v; best = k; } }
  const a = Math.hypot(re[best - 1]!, im[best - 1]!), b = Math.hypot(re[best]!, im[best]!), c = Math.hypot(re[best + 1]!, im[best + 1]!);
  return (best + (0.5 * (a - c)) / (a - 2 * b + c)) * (FS / N);
}
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const rms = (x: Float32Array, a: number, b: number) => { let p = 0; for (let i = a; i < b; i++) p += x[i]! ** 2; return Math.sqrt(p / Math.max(1, b - a)); };
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));
function lastAudible(x: Float32Array, threshold = 0.01) { let i = x.length - 1; while (i > 0 && Math.abs(x[i]!) < threshold) i--; return i; }

test("speed changes leave the key alone and key changes leave the speed alone", () => {
  const source = harmonic(8, [440]);
  for (const tempo of [0.5, 0.75, 1.25, 1.5]) {
    const out = run(player(source, { tempo }), 8 / tempo + 1);
    assert.ok(Math.abs(cents(dominantHz(out[0], FS * 1.5), 440)) < 3, `tempo ${tempo} moved the pitch`);
    assert.ok(Math.abs(lastAudible(out[0]) / FS - 8 / tempo) < 0.15, `tempo ${tempo} duration ${lastAudible(out[0]) / FS}`);
    assert.ok(Math.abs(db(rms(out[0], FS * 2, FS * 4)) - db(rms(source[0], FS * 2, FS * 4))) < 0.5);
  }
  for (const semitones of [-12, -5, 3, 7, 12]) {
    const out = run(player(source, { semitones }), 9);
    assert.ok(Math.abs(cents(dominantHz(out[0], FS * 1.5), 440 * Math.pow(2, semitones / 12))) < 4, `${semitones} semitones off pitch`);
    assert.ok(Math.abs(lastAudible(out[0]) / FS - 8) < 0.15, `${semitones} semitones changed the length`);
    assert.ok(Math.abs(db(rms(out[0], FS * 2, FS * 4)) - db(rms(source[0], FS * 2, FS * 4))) < 0.7);
  }
  const both = run(player(source, { tempo: 0.8, semitones: 2 }), 11);
  assert.ok(Math.abs(cents(dominantHz(both[0], FS * 1.5), 440 * Math.pow(2, 2 / 12))) < 4);
  assert.ok(Math.abs(lastAudible(both[0]) / FS - 10) < 0.2);
});

test("settings are clamped to the supported range", () => {
  const engine = new StretchEngine(FS);
  engine.setParams({ tempo: 99, semitones: -99 });
  assert.equal(engine.tempo, STRETCH_LIMITS.maxTempo);
  assert.equal(engine.semitones, STRETCH_LIMITS.minSemitones);
  engine.setParams({ tempo: Number.NaN, semitones: Number.NaN });
  assert.equal(engine.tempo, 1);
  assert.equal(engine.semitones, 0);
});

test("a chord keeps all its notes and stereo placement through a combined speed and key change", () => {
  const chord = harmonic(8, [220, 277.18, 329.63], 0.3, "L");
  const out = run(player(chord, { tempo: 0.8, semitones: 5 }), 11);
  // Everything stays on the left: the right channel remains far quieter.
  assert.ok(db(rms(out[0], FS * 2, FS * 6)) - db(rms(out[1], FS * 2, FS * 6)) > 25, "left-only content leaked to the right");
  assert.ok(Math.abs(db(rms(out[0], FS * 2, FS * 6)) - db(rms(chord[0], FS * 2, FS * 6))) < 1.5);
  // Shifted root of the chord: 220 Hz + 5 semitones = 293.66 Hz must be a strong component.
  const N = 1 << 15, fft = new FFT(N), re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = out[0][FS * 2 + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft.forward(re, im);
  const bin = (hz: number) => { let best = 0; const k0 = Math.round((hz * N) / FS); for (let k = k0 - 3; k <= k0 + 3; k++) best = Math.max(best, Math.hypot(re[k]!, im[k]!)); return best; };
  const target = Math.pow(2, 5 / 12);
  const reference = (() => { const re2 = new Float64Array(N), im2 = new Float64Array(N); for (let i = 0; i < N; i++) re2[i] = chord[0][FS * 2 + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); fft.forward(re2, im2); return (hz: number) => { let best = 0; const k0 = Math.round((hz * N) / FS); for (let k = k0 - 3; k <= k0 + 3; k++) best = Math.max(best, Math.hypot(re2[k]!, im2[k]!)); return best; }; })();
  for (const f of [220, 277.18, 329.63]) {
    const strength = bin(f * target) / reference(f);
    assert.ok(strength > 0.8 && strength < 1.3, `shifted note ${f} has ${strength.toFixed(2)}x its original strength`);
    assert.ok(bin(f * target) > 8 * bin(f * target * 1.04), `shifted note ${f} is not a clean peak`);
  }
  // Centre-panned content stays centred.
  const centred = run(player(harmonic(6, [330], 0.3, "C"), { tempo: 0.7, semitones: -3 }), 9);
  assert.ok(Math.abs(db(rms(centred[0], FS * 2, FS * 4)) - db(rms(centred[1], FS * 2, FS * 4))) < 0.3);
});

function clicks(seconds: number, times: number[]): Channels {
  const n = Math.round(FS * seconds), left = new Float32Array(n), right = new Float32Array(n);
  for (const t of times) { const s = Math.round(t * FS); for (let i = 0; i < 900 && s + i < n; i++) { const v = 0.8 * Math.exp(-i / 120) * Math.sin(i * 0.9); left[s + i] += v; right[s + i] += v; } }
  return [left, right];
}
function peaksOf(x: Float32Array, minGap: number, threshold: number): number[] {
  const out: number[] = []; let i = 0;
  while (i < x.length) { if (Math.abs(x[i]!) > threshold) { let j = i, best = i; while (j < Math.min(x.length, i + minGap)) { if (Math.abs(x[j]!) > Math.abs(x[best]!)) best = j; j++; } out.push(best); i += minGap; } else i++; }
  return out;
}

test("drum hits stay crisp and keep their spacing, with limited pre-echo, when slowed down", () => {
  const times = [1, 2, 3, 4, 5];
  const n = Math.round(FS * 6.5), left = new Float32Array(n);
  for (let i = 0; i < n; i++) left[i] = 0.06 * Math.sin((2 * Math.PI * 220 * i) / FS); // a sustained bed under the hits
  for (const t of times) { const s0 = Math.round(t * FS); for (let i = 0; i < 900 && s0 + i < n; i++) left[s0 + i] += 0.8 * Math.exp(-i / 120) * Math.sin(i * 0.9); }
  const out = run(player([left, left.slice()], { tempo: 0.6 }), 6.5 / 0.6 + 1);
  const bedRms = 0.06 / Math.SQRT2;
  const found: number[] = [];
  for (const t of times) {
    const centre = Math.round((t / 0.6) * FS); let best = centre - 4000, value = 0;
    for (let i = centre - 4000; i < centre + 4000; i++) if (Math.abs(out[0][i]!) > value) { value = Math.abs(out[0][i]!); best = i; }
    found.push(best / FS);
    assert.ok(Math.abs(best / FS - t / 0.6) < 0.06, `hit at ${t}s landed at ${best / FS}`);
    // Pre-echo: energy just before the hit should stay close to the bed (1.0), not smear the hit backwards.
    assert.ok(rms(out[0], best - 2200, best - 300) / bedRms < 2.5, `pre-echo ${(rms(out[0], best - 2200, best - 300) / bedRms).toFixed(2)}x before hit at ${t}s`);
    // Judge sharpness against the source itself: the sustained bed caps the ratio, a smeared hit would fall below it.
    const concentration = (signal: Float32Array, at: number) => { let near = 0, wide = 0; for (let i = at - 4000; i < at + 4000; i++) { const e = signal[i]! ** 2; wide += e; if (Math.abs(i - at) < 1100) near += e; } return near / wide; };
    const sourceHit = Math.round(t * FS) + 40;
    assert.ok(concentration(out[0], best) > 0.9 * concentration(left, sourceHit), `hit at ${t}s is smeared: ${concentration(out[0], best).toFixed(2)} vs source ${concentration(left, sourceHit).toFixed(2)}`);
  }
  assert.equal(found.length, times.length);
});

test("the position readout tracks the music being heard", () => {
  const times = [1, 2, 3, 4, 5];
  for (const [tempo, semitones] of [[0.75, 0], [1.25, 0], [1, 4], [0.8, -3]] as const) {
    const engine = player(clicks(6.5, times), { tempo, semitones });
    const a = new Float64Array(128), b = new Float64Array(128);
    const seen: Array<{ sample: number; position: number }> = [];
    const total = Math.round(FS * (6.5 / tempo + 1));
    let heard: number[] = [];
    for (let i = 0; i < total; i += 128) {
      engine.render(a, b, 128);
      for (let j = 0; j < 128; j++) if (Math.abs(a[j]!) > 0.3) { if (!heard.length || i + j - heard.at(-1)! > FS * 0.2) { heard.push(i + j); seen.push({ sample: i + j, position: engine.positionSeconds() }); } }
    }
    assert.ok(seen.length >= 4, `${tempo}/${semitones}: heard ${seen.length}`);
    seen.slice(0, 5).forEach((entry, index) => assert.ok(Math.abs(entry.position - times[index]!) < 0.08, `${tempo}/${semitones}: hit ${index} reported ${entry.position.toFixed(3)} s, expected ${times[index]}`));
  }
});

test("a loop keeps playing without gaps or jumps, and stays in the region", () => {
  const source = harmonic(10, [330], 0.25);
  const engine = player(source, { tempo: 0.8, semitones: 2 }, 2);
  engine.setLoop(3, 5);
  const out = run(engine, 20);
  // continuous energy: no 50 ms window drops below half the typical level (apart from the fade-in at the start)
  const window = Math.round(FS * 0.05), levels: number[] = [];
  for (let i = FS; i + window < out[0].length; i += window) levels.push(rms(out[0], i, i + window));
  assert.ok(Math.min(...levels) > 0.5 * Math.max(...levels), `loop has a gap: min ${Math.min(...levels)} max ${Math.max(...levels)}`);
  let worst = 0; for (let i = FS; i < out[0].length - 1; i++) worst = Math.max(worst, Math.abs(out[0][i + 1]! - out[0][i]!));
  assert.ok(worst < 0.15, `click at loop point: ${worst}`);
  const position = engine.positionSeconds();
  assert.ok(position >= 2.9 && position <= 5.1, `position ${position} escaped the loop`);
  assert.equal(engine.ended, false);
  // Turning the loop off lets playback continue past the region and finish.
  engine.setLoop(Number.NaN, Number.NaN);
  const rest = run(engine, 12);
  assert.ok(lastAudible(rest[0]) > 0, "playback should continue after the loop is removed");
});

test("seek, pause and resume, and end of track behave", () => {
  const sweep = (() => { const n = FS * 8, l = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / FS; l[i] = 0.3 * Math.sin(2 * Math.PI * (200 * t + 50 * t * t)); } return [l, l.slice()] as Channels; })();
  const engine = player(sweep, {}, 0);
  run(engine, 0.5);
  engine.seek(4); engine.play();
  const out = run(engine, 1);
  const f = dominantHz(out[0], 3000);
  const expected = 200 + 100 * (4 + (3000 + 16384) / FS); // the measurement window is 0.74 s long, so it reads the sweep at its midpoint
  assert.ok(Math.abs(f - expected) < 25, `after seek the sweep is at ${f} Hz, expected ${expected}`);
  assert.ok(Math.abs(engine.positionSeconds() - 5) < 0.1, `position ${engine.positionSeconds()}`);
  engine.pause();
  const paused = run(engine, 0.2);
  assert.ok(rms(paused[0], FS * 0.05, FS * 0.2) === 0, "paused engine must be silent");
  let worst = 0; const edge = paused[0]; for (let i = 1; i < 500; i++) worst = Math.max(worst, Math.abs(edge[i]! - edge[i - 1]!));
  assert.ok(worst < 0.05, `pause click ${worst}`);
  engine.play();
  assert.ok(rms(run(engine, 0.5)[0], FS * 0.1, FS * 0.5) > 0.05, "resumed engine plays");
  engine.seek(7.5); engine.play();
  run(engine, 3);
  assert.equal(engine.playing, false);
  assert.equal(engine.ended, true);
});

test("several sources are mixed with live gains and master volume", () => {
  const low = harmonic(8, [220], 0.2), high = harmonic(8, [880], 0.2);
  const engine = new StretchEngine(FS);
  engine.load([{ channels: low }, { channels: high }]);
  engine.setParams({ tempo: 0.9, semitones: 1 }); engine.setGains([1, 0]); engine.seek(0); engine.play();
  const first = run(engine, 2);
  assert.ok(Math.abs(cents(dominantHz(first[0], FS), 220 * Math.pow(2, 1 / 12))) < 5, "only the low source should sound");
  engine.setGains([0, 1]);
  const second = run(engine, 2);
  assert.ok(Math.abs(cents(dominantHz(second[0], FS), 880 * Math.pow(2, 1 / 12))) < 5, "gain change should switch to the high source within a second");
  engine.setGains([1, 1]); engine.setMaster(0.5);
  const mixed = run(engine, 2);
  assert.ok(db(rms(mixed[0], FS, FS * 2)) < db(rms(low[0], FS, FS * 2)) + 3, "master volume halves the level");
});

test("16-bit and float sources sound the same, and stereo 16-bit input works", () => {
  const source = harmonic(6, [261.63, 329.63], 0.25);
  const int16: [Int16Array, Int16Array] = [Int16Array.from(source[0], (v) => Math.round(v * 32767)), Int16Array.from(source[1], (v) => Math.round(v * 32767))];
  const a = run(player(source, { tempo: 0.85, semitones: 2 }), 7);
  const engine = new StretchEngine(FS); engine.load([{ channels: int16 }]); engine.setParams({ tempo: 0.85, semitones: 2 }); engine.seek(0); engine.play();
  const b = run(engine, 7);
  let diff = 0, ref = 0; for (let i = FS; i < FS * 5; i++) { diff += (a[0][i]! - b[0][i]!) ** 2; ref += a[0][i]! ** 2; }
  assert.ok(10 * Math.log10(ref / diff) > 60, "int16 storage should be transparent for practice playback");
});

test("it runs far faster than real time with four stems and a combined change", () => {
  const stems = [0, 1, 2, 3].map((i) => harmonic(30, [110 * (i + 1), 165 * (i + 1)], 0.1));
  const engine = new StretchEngine(FS);
  engine.load(stems.map((channels) => ({ channels })));
  engine.setParams({ tempo: 0.8, semitones: 3 }); engine.seek(0); engine.play();
  const started = process.hrtime.bigint();
  run(engine, 10);
  const seconds = Number(process.hrtime.bigint() - started) / 1e9;
  assert.ok(seconds < 3, `10 s of audio took ${seconds.toFixed(2)} s (must stay well under real time)`);
});

test("playback starts at full level right at the requested position", () => {
  const n = FS * 8, tone = new Float32Array(n);
  for (let i = 0; i < n; i++) tone[i] = 0.3 * Math.sin((2 * Math.PI * 330 * i) / FS);
  for (const [tempo, semitones] of [[1, 0], [0.75, 0], [0.8, 3]] as const) {
    const out = run(player([tone, tone.slice()], { tempo, semitones }, 2), 1);
    const full = 0.3 / Math.SQRT2;
    assert.ok(rms(out[0], Math.round(FS * 0.03), Math.round(FS * 0.1)) / full > 0.95, `${tempo}/${semitones}: slow start`);
    assert.ok(rms(out[0], 0, Math.round(FS * 0.02)) / full < 0.9, "the first few milliseconds fade in to avoid a click");
  }
});
