import { StretchEngine } from "/home/claude/w/enV/public/worklets/env-stretch.js";
const FS = 44100;
function rng(seed){ let s=seed>>>0; return ()=>{ s=(Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296-0.5; }; }
// music-like: chord progression + noisy percussion hits + a melody
function music(seconds) { const n = Math.round(FS*seconds), L = new Float32Array(n), R = new Float32Array(n); const r = rng(4);
  const chords = [[220,277.18,329.63],[196,246.94,293.66],[174.61,220,261.63],[196,246.94,392]];
  for (let i = 0; i < n; i++) { const t = i/FS; const ch = chords[Math.floor(t/2) % 4]; let v = 0; for (const f of ch) v += Math.sin(2*Math.PI*f*t) + 0.3*Math.sin(4*Math.PI*f*t); v *= 0.07;
    const mel = 0.1*Math.sin(2*Math.PI*(440+60*Math.sin(t*1.3))*t);
    const beat = (t % 0.5); const drum = beat < 0.05 ? 0.5*Math.exp(-beat/0.008)*(r()*2) : 0;
    L[i] = v + mel + drum; R[i] = v*0.9 - mel*0.3 + drum*0.8 + 0.01*r(); } return [L, R]; }
const src = music(12);
function run(e, seconds) { const n = Math.round(FS*seconds); const L = new Float32Array(n), R = new Float32Array(n); const a = new Float64Array(128), b = new Float64Array(128); for (let i = 0; i < n; i += 128) { const m = Math.min(128, n-i); e.render(a, b, m); for (let j = 0; j < m; j++) { L[i+j] = a[j]; R[i+j] = b[j]; } } return [L, R]; }
const e = new StretchEngine(FS); e.load([{ channels: src }]); e.setParams({ tempo: 1, semitones: 0 }); e.seek(0); e.play();
const out = run(e, 12);
// find best alignment lag
let bestLag = 0, bestC = -1; for (let lag = -400; lag <= 400; lag++) { let c = 0, a2 = 0, b2 = 0; for (let i = FS; i < FS*2; i++) { const x = src[0][i], y = out[0][i+lag]; c += x*y; a2 += x*x; b2 += y*y; } const n = c/Math.sqrt(a2*b2+1e-12); if (n > bestC) { bestC = n; bestLag = lag; } }
let err = 0, sig = 0, errR = 0, sigR = 0; for (let i = FS; i < FS*10; i++) { const d = out[0][i+bestLag]-src[0][i]; err += d*d; sig += src[0][i]**2; const dr = out[1][i+bestLag]-src[1][i]; errR += dr*dr; sigR += src[1][i]**2; }
console.log(`transparency at 1.0x/0 semitones: lag ${bestLag} samples, SNR L ${(10*Math.log10(sig/err)).toFixed(1)} dB, R ${(10*Math.log10(sigR/errR)).toFixed(1)} dB`);
