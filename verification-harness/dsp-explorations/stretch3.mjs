import { StretchEngine, FFT } from "/home/claude/w/enV/public/worklets/env-stretch.js";
const FS = 44100;
function harmonic(seconds, freqs, amp = 0.2, pan = "C") { const n = Math.round(FS * seconds), L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i++) { let v = 0; for (const f of freqs) v += Math.sin(2*Math.PI*f*i/FS) + 0.4*Math.sin(4*Math.PI*f*i/FS) + 0.2*Math.sin(6*Math.PI*f*i/FS); v *= amp / freqs.length; L[i] = pan === "R" ? 0 : v; R[i] = pan === "L" ? 0 : v; } return [L, R]; }
function run(e, seconds) { const n = Math.round(FS * seconds); const L = new Float32Array(n), R = new Float32Array(n); const a = new Float64Array(128), b = new Float64Array(128); for (let i = 0; i < n; i += 128) { const m = Math.min(128, n - i); e.render(a, b, m); for (let j = 0; j < m; j++) { L[i+j] = a[j]; R[i+j] = b[j]; } } return [L, R]; }
function peakList(x, start) { const N = 1 << 15; const fft = new FFT(N); const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = x[start+i] * (0.5 - 0.5*Math.cos(2*Math.PI*i/N)); fft.forward(re, im); const mags = []; for (let k = 0; k < N/2; k++) mags.push(Math.hypot(re[k], im[k])); return (hz) => { const k0 = Math.round(hz*N/FS); let b = 0; for (let k = k0-3; k <= k0+3; k++) b = Math.max(b, mags[k]); return b; }; }
const chord = harmonic(8, [220, 277.18, 329.63], 0.3, "L");
const t = Math.pow(2, 5/12);
for (const size of [2048, 4096, 8192]) {
  const e = new StretchEngine(FS, { size }); e.load([{ channels: chord }]); e.setParams({ tempo: 0.8, semitones: 5 }); e.seek(0); e.play();
  const out = run(e, 11); const bin = peakList(out[0], FS * 2); const ref = peakList(chord[0], FS * 2);
  const strength = [220, 277.18, 329.63].map((f) => (bin(f * t) / ref(f)).toFixed(2));
  // modulation depth of the strongest shifted note: sample the envelope of the narrowband component
  const f1 = 220 * t; let minEnv = Infinity, maxEnv = 0; for (let s = FS * 2; s < FS * 6; s += 2205) { const w = peakList(out[0], s); const v = w(f1); minEnv = Math.min(minEnv, v); maxEnv = Math.max(maxEnv, v); }
  console.log(`N=${size}: shifted-note strength vs input [220,277,330] = ${strength.join(", ")} (1.00 ideal) | level ${(20*Math.log10(Math.sqrt(out[0].slice(FS*2,FS*6).reduce((a,b)=>a+b*b,0)/(FS*4)) / Math.sqrt(chord[0].slice(FS*2,FS*6).reduce((a,b)=>a+b*b,0)/(FS*4)))).toFixed(2)} dB | 220-note envelope min/max ${(minEnv/maxEnv).toFixed(2)}`);
}
// speed (cpu)
for (const size of [2048, 4096]) { const stems = [0,1,2,3].map((i) => harmonic(30, [110*(i+1), 165*(i+1)], 0.1)); const e = new StretchEngine(FS, { size }); e.load(stems.map((channels) => ({ channels }))); e.setParams({ tempo: 0.8, semitones: 3 }); e.seek(0); e.play(); const t0 = process.hrtime.bigint(); run(e, 10); console.log(`N=${size} cpu for 10s with 4 stems: ${(Number(process.hrtime.bigint()-t0)/1e9).toFixed(2)} s`); }
