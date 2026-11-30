import { StretchEngine } from "/home/claude/w/enV/public/worklets/env-stretch.js";
const FS = 44100;
function bed(seconds, times) { const n = Math.round(FS*seconds), L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = 0.06*Math.sin(2*Math.PI*220*i/FS); for (const t of times) { const s = Math.round(t*FS); for (let i = 0; i < 900 && s+i < n; i++) L[s+i] += 0.8*Math.exp(-i/120)*Math.sin(i*0.9); } return [L, L.slice()]; }
const e = new StretchEngine(FS); e.load([{ channels: bed(6.5, [1,2,3,4,5]) }]); e.setParams({ tempo: 0.6, transients: true }); e.seek(0); e.play();
const a = new Float64Array(128), b = new Float64Array(128); for (let i = 0; i < FS*12; i += 128) e.render(a, b, 128);
console.log("transient resets fired:", e.transientCount ?? 0, "of 5 hits; fluxAverage", e.fluxAverage.toFixed(2));
// peek at flux values around the hit
const e2 = new StretchEngine(FS); e2.load([{ channels: bed(6.5, [1,2,3,4,5]) }]); e2.setParams({ tempo: 0.6, transients: true }); e2.seek(0.5); e2.play();
const flux = []; const orig = e2.produceFrame.bind(e2);
e2.produceFrame = function () { const before = this.fluxAverage; orig(); flux.push([(this.prevPos/FS).toFixed(2), this.fluxAverage.toFixed(2)]); };
for (let i = 0; i < FS*3; i += 128) e2.render(a, b, 128);
console.log("source position / smoothed flux:", JSON.stringify(flux.slice(0, 14)));
