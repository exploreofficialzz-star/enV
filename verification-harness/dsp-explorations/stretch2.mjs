import { StretchEngine, FFT } from "/home/claude/w/enV/public/worklets/env-stretch.js";
const FS = 44100;
function harmonic(seconds, freqs, amp = 0.2, pan = "C") { const n = Math.round(FS * seconds), L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i++) { let v = 0; for (const f of freqs) v += Math.sin(2*Math.PI*f*i/FS) + 0.4*Math.sin(4*Math.PI*f*i/FS) + 0.2*Math.sin(6*Math.PI*f*i/FS); v *= amp / freqs.length; L[i] = pan === "R" ? 0 : v; R[i] = pan === "L" ? 0 : v; } return [L, R]; }
function run(e, seconds) { const n = Math.round(FS * seconds); const L = new Float32Array(n), R = new Float32Array(n); const a = new Float64Array(128), b = new Float64Array(128); for (let i = 0; i < n; i += 128) { const m = Math.min(128, n - i); e.render(a, b, m); for (let j = 0; j < m; j++) { L[i+j] = a[j]; R[i+j] = b[j]; } } return [L, R]; }
function spectrum(x, start) { const N = 1 << 15, fft = new FFT(N), re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = x[start + i] * (0.5 - 0.5 * Math.cos(2*Math.PI*i/N)); fft.forward(re, im); return (hz) => { let best = 0; const k0 = Math.round(hz * N / FS); for (let k = k0 - 3; k <= k0 + 3; k++) best = Math.max(best, Math.hypot(re[k], im[k])); return best; }; }
const chord = harmonic(8, [220, 277.18, 329.63], 0.3, "L");
const e = new StretchEngine(FS); e.load([{ channels: chord }]); e.setParams({ tempo: 0.8, semitones: 5 }); e.seek(0); e.play();
const out = run(e, 11); const bin = spectrum(out[0], FS * 2); const bin0 = spectrum(chord[0], FS * 2);
const t = Math.pow(2, 5/12);
console.log("input strengths  220:", bin0(220).toFixed(0), "277:", bin0(277.18).toFixed(0), "330:", bin0(329.63).toFixed(0));
for (const f of [220, 277.18, 329.63]) { console.log(`shifted ${f}->${(f*t).toFixed(1)}: ${bin(f*t).toFixed(0)} | unshifted ${f}: ${bin(f).toFixed(0)} | at x1.19: ${bin(f*t*1.19).toFixed(0)}`); }
// list top peaks
const N = 1 << 15; const fft = new FFT(N); const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = out[0][FS*2+i] * (0.5 - 0.5*Math.cos(2*Math.PI*i/N)); fft.forward(re, im);
const peaks = []; for (let k = 5; k < N/2 - 5; k++) { const m = Math.hypot(re[k], im[k]); if (m > Math.hypot(re[k-1], im[k-1]) && m >= Math.hypot(re[k+1], im[k+1]) && m > 300) peaks.push([(k*FS/N).toFixed(1), m.toFixed(0)]); }
console.log("output peaks:", JSON.stringify(peaks.slice(0, 14)));

console.log("\n== transient sharpness");
function clicks(seconds, times) { const n = Math.round(FS*seconds), L = new Float32Array(n), R = new Float32Array(n); for (const t of times) { const s = Math.round(t*FS); for (let i = 0; i < 900 && s+i < n; i++) { const v = 0.8*Math.exp(-i/120)*Math.sin(i*0.9); L[s+i] += v; R[s+i] += v; } } return [L, R]; }
const times = [0.5,1,1.5,2,2.5,3,3.5]; const src = clicks(4.2, times);
for (const transients of [true, false]) {
  const en = new StretchEngine(FS); en.load([{ channels: src }]); en.setParams({ tempo: 0.5, transients }); en.seek(0); en.play();
  const o = run(en, 9);
  const results = [];
  for (const t of times) { const center = Math.round(t * 2 * FS); let best = center - 3000; let bv = 0; for (let i = center - 3000; i < center + 3000; i++) if (Math.abs(o[0][i]) > bv) { bv = Math.abs(o[0][i]); best = i; } let near = 0, wide = 0; for (let i = best - 4000; i < best + 4000; i++) { const v = o[0][i] ** 2; wide += v; if (Math.abs(i - best) < 1100) near += v; } results.push((near / wide).toFixed(2) + "@" + ((best/FS)/2).toFixed(3)); }
  console.log(`transients=${transients}: concentration per hit`, results.join(" "));
}
