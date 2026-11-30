import { AutoTuner, PitchTracker, hzToMidi } from "/home/claude/w/enV/public/worklets/env-voice-chain.js";
const fs=48000;
function voice(fs, seconds, f0Fn, amp=0.25){ const n=Math.round(fs*seconds); const o=new Float64Array(n); let ph=0; for(let i=0;i<n;i++){ const t=i/fs; const f=f0Fn(t); ph+=2*Math.PI*f/fs; let v=0; for(let h=1;h<=18;h++){ if(f*h>fs*0.45)break; v+=(1/h+0.6*Math.exp(-Math.pow((f*h-800)/300,2)))*Math.sin(h*ph);} o[i]=amp*v/3; } return o; }
const cents=(a,b)=>1200*Math.log2(a/b);
const rms=(a,s,e)=>{let p=0;for(let i=s;i<e;i++)p+=a[i]*a[i];return Math.sqrt(p/(e-s));};
function measureF0(x, start, end){ const tr=new PitchTracker(fs,{minHz:70,maxHz:1000}); const est=[]; for(let i=start;i<end;i++){ tr.push(x[i]); if(i>start+fs*0.15 && i%1024===0 && tr.voiced) est.push(tr.f0);} return est; }
function runTuner(sig, params, range={minHz:100,maxHz:900}){ const t=new AutoTuner(fs,range); t.configure(params); const out=new Float64Array(sig.length); for(let i=0;i<sig.length;i++) out[i]=t.step(sig[i]); return {out, tuner:t}; }

console.log("== 1. hard-tune: flat singer 215Hz (A3=220) key A chromatic, retune 0");
for (const f0 of [215, 226, 196, 300, 410]) {
  const sig=voice(fs,2.0,()=>f0);
  const {out,tuner}=runTuner(sig,{scale:"chromatic",rootNote:0,retuneMs:0,humanize:0,amount:1,maxCents:200});
  const est=measureF0(out, Math.round(fs*0.7), fs*2);
  const midi=hzToMidi(f0); const targetMidi=Math.round(midi); const targetHz=440*Math.pow(2,(targetMidi-69)/12);
  const mean=est.reduce((a,b)=>a+b,0)/est.length;
  console.log(`in ${f0} Hz (${(100*(midi-targetMidi)).toFixed(0)}c from nearest note) -> out mean ${mean.toFixed(2)} Hz target ${targetHz.toFixed(2)} err ${cents(mean,targetHz).toFixed(1)}c spread ${(Math.max(...est.map(e=>cents(e,mean)))-Math.min(...est.map(e=>cents(e,mean)))).toFixed(1)}c | rms in ${rms(sig,fs*0.7,fs*2).toFixed(3)} out ${rms(out,fs*0.7+tuner.delay,fs*2).toFixed(3)}`);
}
console.log("== 2. scale snapping C major: input 233 Hz (A#3) should go to A3 220 or B3 247 (nearest in scale: 233->A 220? A#=233.08; A=220 (-100c), B=246.9(+100c))");
{ const sig=voice(fs,2.0,()=>227); const {out}=runTuner(sig,{scale:"major",rootNote:0,retuneMs:0,humanize:0}); const est=measureF0(out,Math.round(fs*0.7),fs*2); console.log("227Hz in C major ->", (est.reduce((a,b)=>a+b,0)/est.length).toFixed(2), "Hz (expect 220)"); }
console.log("== 3. humanize: vibrato 5.5Hz +-40c around 218Hz (A3 -16c). humanize 1 keeps vibrato; humanize 0 flattens");
for (const h of [0,1]) {
  const sig=voice(fs,3.0,(t)=>218*Math.pow(2,(40*Math.sin(2*Math.PI*5.5*t))/1200));
  const {out}=runTuner(sig,{scale:"chromatic",retuneMs:30,humanize:h,amount:1,maxCents:200});
  const est=measureF0(out,Math.round(fs*1.0),fs*3); const c=est.map(e=>cents(e,220));
  const mean=c.reduce((a,b)=>a+b,0)/c.length; const dev=Math.sqrt(c.reduce((a,b)=>a+(b-mean)**2,0)/c.length);
  console.log(`humanize ${h}: output mean offset from A3 ${mean.toFixed(1)}c, vibrato std ${dev.toFixed(1)}c (input std ~28c)`);
}
console.log("== 4. glide: note change 220->247 with retune 0 vs 120ms, input slides at 150ms");
{ const sig=voice(fs,2.4,(t)=> t<1.0?222: t<1.15? 222*Math.pow(247/222,(t-1.0)/0.15): 247+2); const {out}=runTuner(sig,{scale:"chromatic",retuneMs:0,humanize:0}); const est=measureF0(out,Math.round(fs*0.5),fs*2.4); console.log("out pitches:", est.map(e=>e.toFixed(1)).join(" ")); }
console.log("== 5. unvoiced/silence passthrough + latency + no NaN");
{ const n=fs*1; const x=new Float64Array(n); let s=1; for(let i=0;i<n;i++){ s=(s*1664525+1013904223)>>>0; x[i]=0.05*((s/4294967296)*2-1);} const {out,tuner}=runTuner(x,{scale:"chromatic",retuneMs:0}); let bad=0; for(const v of out) if(!Number.isFinite(v)) bad++; // dry delayed: out[i+D]==x[i]
  let maxDiff=0; for(let i=0;i<n-tuner.delay;i++){ maxDiff=Math.max(maxDiff,Math.abs(out[i+tuner.delay]-x[i])); } console.log("noise: NaN count",bad,"| max |out[i+D]-in[i]| =",maxDiff.toExponential(2),"| delay",tuner.delay,"samples =",(tuner.delay/fs*1000).toFixed(1),"ms"); }
console.log("== 6. disabled tuner is exact delayed passthrough");
{ const sig=voice(fs,1,()=>215); const t=new AutoTuner(fs,{minHz:100,maxHz:900}); t.setEnabled(false); const out=new Float64Array(sig.length); for(let i=0;i<sig.length;i++) out[i]=t.step(sig[i]); let md=0; for(let i=0;i<sig.length-t.delay;i++) md=Math.max(md,Math.abs(out[i+t.delay]-sig[i])); console.log("max diff", md.toExponential(2)); }
