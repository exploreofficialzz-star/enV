import { StretchEngine } from "/home/claude/w/enV/public/worklets/env-stretch.js";
const FS = 44100;
function tone(seconds, f, amp) { const n = Math.round(FS*seconds), L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = amp*Math.sin(2*Math.PI*f*i/FS); return [L, L.slice()]; }
function run(e, seconds) { const n = Math.round(FS*seconds); const L = new Float32Array(n); const a = new Float64Array(128), b = new Float64Array(128); for (let i = 0; i < n; i += 128) { const m = Math.min(128, n-i); e.render(a, b, m); for (let j = 0; j < m; j++) L[i+j] = a[j]; } return L; }
const rms = (x, a, b) => { let p = 0; for (let i = a; i < b; i++) p += x[i]**2; return Math.sqrt(p/(b-a)); };
for (const [tempo, semis] of [[1,0],[0.75,0],[0.8,3]]) {
  const e = new StretchEngine(FS); e.load([{ channels: tone(8, 330, 0.3) }]); e.setParams({ tempo, semitones: semis }); e.seek(2); e.play();
  const out = run(e, 2);
  console.log(`tempo ${tempo} semis ${semis}: level first 30ms ${(rms(out, 0, 1300)/0.2121).toFixed(2)}x, 30-100ms ${(rms(out, 1300, 4400)/0.2121).toFixed(2)}x, 1-2s ${(rms(out, FS, 2*FS)/0.2121).toFixed(2)}x  (1.00 = full level; includes the 20 ms click-free fade-in)`);
}
// bed + clicks: pre-echo
function bed(seconds, times) { const n = Math.round(FS*seconds), L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = 0.06*Math.sin(2*Math.PI*220*i/FS); for (const t of times) { const s = Math.round(t*FS); for (let i = 0; i < 900 && s+i < n; i++) L[s+i] += 0.8*Math.exp(-i/120)*Math.sin(i*0.9); } return [L, L.slice()]; }
const times = [1, 2, 3, 4, 5];
for (const transients of [true, false]) {
  const e = new StretchEngine(FS); e.load([{ channels: bed(6.5, times) }]); e.setParams({ tempo: 0.6, transients }); e.seek(0); e.play();
  const o = run(e, 12); const ratios = [];
  for (const t of times) { const c = Math.round(t/0.6*FS); let best = c-4000, bv = 0; for (let i = c-4000; i < c+4000; i++) if (Math.abs(o[i]) > bv) { bv = Math.abs(o[i]); best = i; } const pre = rms(o, best-4410, best-441), hit = rms(o, best, best+1323); ratios.push((pre/hit).toFixed(3)); }
  console.log(`transients=${transients}: pre-echo/hit ${ratios.join(" ")}`);
}
console.log("--- pre-echo relative to the bed's own level (1.0 = none)");
const bedRms = 0.06/Math.SQRT2;
for (const tempo of [0.6, 0.8, 1.25]) for (const transients of [true, false]) {
  const e = new StretchEngine(FS); e.load([{ channels: bed(6.5, times) }]); e.setParams({ tempo, transients }); e.seek(0); e.play();
  const o = run(e, 6.5/tempo+1); const pre = [], post = [];
  for (const t of times) { const c = Math.round(t/tempo*FS); let best = c-4000, bv = 0; for (let i = c-4000; i < c+4000; i++) if (Math.abs(o[i]) > bv) { bv = Math.abs(o[i]); best = i; } pre.push(rms(o, best-2200, best-300)/bedRms); post.push(rms(o, best+8000, best+12000)/bedRms); }
  console.log(`tempo ${tempo} transients=${transients}: just before hits ${pre.map((v)=>v.toFixed(2)).join(" ")} | after decay ${post.map((v)=>v.toFixed(2)).join(" ")}`);
}
