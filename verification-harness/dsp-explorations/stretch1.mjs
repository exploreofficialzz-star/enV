import { StretchEngine } from "/home/claude/w/enV/public/worklets/env-stretch.js";
const fs = 44100;
function tone(seconds, freqs, amp = 0.2, pan = null) { const n = Math.round(fs * seconds); const L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i++) { let v = 0; for (const f of freqs) v += Math.sin(2 * Math.PI * f * i / fs) + 0.4 * Math.sin(2 * Math.PI * 2 * f * i / fs); v *= amp / freqs.length; L[i] = v * (pan === "L" ? 1 : pan === "R" ? 0 : 1); R[i] = v * (pan === "L" ? 0 : 1); } return [L, R]; }
function render(engine, seconds) { const n = Math.round(fs * seconds); const L = new Float32Array(n), R = new Float32Array(n); const a = new Float64Array(128), b = new Float64Array(128); for (let i = 0; i < n; i += 128) { const m = Math.min(128, n - i); engine.render(a, b, m); for (let j = 0; j < m; j++) { L[i + j] = a[j]; R[i + j] = b[j]; } } return [L, R]; }
function peakHz(x, start, len = 32768) { // FFT-free: zero-crossing refine via DFT scan near strongest bin using simple periodogram on a decimated grid
  const N = 1 << 15; const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); re[i] = (x[start + i] ?? 0) * w; }
  // naive radix-2
  const bits = 15; for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); if (r > i) { [re[i], re[r]] = [re[r], re[i]]; } }
  for (let size = 2; size <= N; size <<= 1) { const half = size >> 1; for (let i = 0; i < N; i += size) for (let j = 0; j < half; j++) { const ang = -2 * Math.PI * j / size, c = Math.cos(ang), s = Math.sin(ang); const l = i + j + half; const tre = re[l] * c - im[l] * s, tim = re[l] * s + im[l] * c; re[l] = re[i + j] - tre; im[l] = im[i + j] - tim; re[i + j] += tre; im[i + j] += tim; } }
  let best = 1, bv = 0; for (let k = 1; k < N / 2; k++) { const v = re[k] ** 2 + im[k] ** 2; if (v > bv) { bv = v; best = k; } }
  const a = Math.hypot(re[best - 1], im[best - 1]), b = Math.hypot(re[best], im[best]), c = Math.hypot(re[best + 1], im[best + 1]); const off = 0.5 * (a - c) / (a - 2 * b + c); return (best + off) * fs / N; }
const cents = (a, b) => 1200 * Math.log2(a / b);
const rms = (x, a, b) => { let p = 0; for (let i = a; i < b; i++) p += x[i] ** 2; return Math.sqrt(p / (b - a)); };

const src = tone(8, [440]);
console.log("== tempo only (pitch must stay 440 Hz)");
for (const tempo of [0.5, 0.75, 1.0, 1.25, 1.5, 2.0]) {
  const e = new StretchEngine(fs); e.load([{ channels: src }]); e.setParams({ tempo, semitones: 0 }); e.seek(0); e.play();
  const secs = 8 / tempo + 1; const out = render(e, secs);
  // find last audible sample
  let last = out[0].length - 1; while (last > 0 && Math.abs(out[0][last]) < 0.01) last--;
  console.log(`tempo ${tempo}: pitch ${peakHz(out[0], Math.round(fs * 1.5)).toFixed(2)} Hz (${cents(peakHz(out[0], Math.round(fs * 1.5)), 440).toFixed(1)}c)  duration ${(last / fs).toFixed(2)}s (expect ${(8 / tempo).toFixed(2)})  level ${(20 * Math.log10(rms(out[0], fs * 2, fs * 4) / rms(src[0], fs * 2, fs * 4))).toFixed(2)} dB`);
}
console.log("== pitch only (duration must stay 8 s)");
for (const semis of [-12, -5, 2, 3, 7, 12]) {
  const e = new StretchEngine(fs); e.load([{ channels: src }]); e.setParams({ tempo: 1, semitones: semis }); e.seek(0); e.play();
  const out = render(e, 9); let last = out[0].length - 1; while (last > 0 && Math.abs(out[0][last]) < 0.01) last--;
  const f = peakHz(out[0], Math.round(fs * 1.5)); const want = 440 * Math.pow(2, semis / 12);
  console.log(`semis ${semis}: ${f.toFixed(2)} Hz want ${want.toFixed(2)} (${cents(f, want).toFixed(1)}c)  duration ${(last / fs).toFixed(2)}s  level ${(20 * Math.log10(rms(out[0], fs * 2, fs * 4) / rms(src[0], fs * 2, fs * 4))).toFixed(2)} dB`);
}
