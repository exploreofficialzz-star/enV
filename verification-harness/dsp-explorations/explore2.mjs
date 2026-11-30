import { SpectralDenoiser, NoiseGate, DeEsser, VoiceChainCore, linToDb } from "/home/claude/w/enV/public/worklets/env-voice-chain.js";
function rng(seed){ let s=seed>>>0; return ()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296; }; }
function gauss(r){ return Math.sqrt(-2*Math.log(r()+1e-12))*Math.cos(2*Math.PI*r()); }
function voice(fs, seconds, f0, amp){ const n=Math.round(fs*seconds); const o=new Float64Array(n); let ph=0; for(let i=0;i<n;i++){ ph+=2*Math.PI*f0/fs; let v=0; for(let h=1;h<=18;h++){ if(f0*h>fs*0.45)break; v+=(1/h+0.6*Math.exp(-Math.pow((f0*h-800)/300,2)))*Math.sin(h*ph);} o[i]=amp*v/3; } return o; }
const rms=(a,s,e)=>{ let p=0; for(let i=s;i<e;i++)p+=a[i]*a[i]; return Math.sqrt(p/(e-s)); };
const db=(x)=>20*Math.log10(Math.max(x,1e-12));
function run(proc, input){ const out=new Float64Array(input.length); const B=128; for(let i=0;i<input.length;i+=B){ const e=Math.min(input.length,i+B); proc(input.subarray(i,e), out.subarray(i,e)); } return out; }

const fs=48000;
// signal: 1s noise only, then 2s voice+noise, then 1s noise only, then 2s voice+noise
const r=rng(7);
const noiseLevel = Math.pow(10,-42/20); // ~ -42 dBFS RMS broadband
const segs=[["noise",1],["voice",2],["noise",1.5],["voice",2]];
let total=segs.reduce((a,s)=>a+s[1],0); const N=Math.round(fs*total);
const clean=new Float64Array(N), noisy=new Float64Array(N); let pos=0; const marks=[];
for(const [kind,len] of segs){ const n=Math.round(fs*len); const v = kind==="voice"? voice(fs,len,196,0.25):null; for(let i=0;i<n;i++){ clean[pos+i]= v? v[i]:0; } marks.push([kind,pos,pos+n]); pos+=n; }
for(let i=0;i<N;i++){ // pink-ish noise: white + lowpassed white + 50Hz hum
  noisy[i]=clean[i]+noiseLevel*gauss(r)+0.003*Math.sin(2*Math.PI*50*i/fs)+0.0015*Math.sin(2*Math.PI*100*i/fs);
}
console.log("input noise floor dBFS:", db(rms(noisy, 2000, 40000)).toFixed(1), " voice seg rms dBFS:", db(rms(noisy,marks[1][1]+fs*0.5,marks[1][2])).toFixed(1));

for (const quality of ["balanced","fast"]) for (const strength of [0.4,0.7,1.0]) {
  const d=new SpectralDenoiser(fs,{quality}); d.configure({strength,mode:"voice"});
  const out=run((a,b)=>d.process(a,b), noisy);
  const lat=d.latencySamples;
  // align by latency
  const aligned=out.subarray(lat);
  const noiseSeg=marks[2]; // second noise-only segment (after adaptation)
  const inN=rms(noisy,noiseSeg[1]+fs*0.3,noiseSeg[2]-1000);
  const outN=rms(aligned,noiseSeg[1]+fs*0.3,noiseSeg[2]-1000);
  const vs=marks[3];
  // signal retention: compare voice segment output rms vs clean rms (in voice seg)
  const cleanV=rms(clean,vs[1]+fs*0.4,vs[2]-1000);
  const outV=rms(aligned,vs[1]+fs*0.4,vs[2]-1000);
  // SNR improvement: error energy vs clean
  let e1=0,e2=0,c=0; for(let i=vs[1]+fs*0.4;i<vs[2]-1000;i++){ e1+=(noisy[i]-clean[i])**2; e2+=(aligned[i]-clean[i])**2; c+=clean[i]**2; }
  console.log(`${quality} s=${strength} lat=${lat} noise-only reduction ${(db(inN)-db(outN)).toFixed(1)} dB | voice level change ${(db(outV)-db(cleanV)).toFixed(2)} dB | SNR in ${(10*Math.log10(c/e1)).toFixed(1)} -> out ${(10*Math.log10(c/e2)).toFixed(1)} dB | reductionDb meter ${d.reductionDb.toFixed(1)}`);
}
// learn profile
{ const d=new SpectralDenoiser(fs,{}); d.configure({strength:0.8}); let learned=false; d.learn(1.0,()=>{learned=true}); const out=run((a,b)=>d.process(a,b), noisy); const aligned=out.subarray(d.latencySamples); const seg=marks[0]; console.log("learned callback:",learned,"| after-learn noise-only reduction", (db(rms(noisy,fs*1.2,fs*1.9))-db(rms(aligned,fs*1.2,fs*1.9))).toFixed(1), "dB (first noise seg measured at 1.2-1.9s; learn window 0-1s)"); }

// gate
{ const g=new NoiseGate(fs); g.configure({enabled:true,thresholdDb:-45,rangeDb:-40,holdMs:80,releaseMs:140});
  const out=run((a,b)=>{ for(let i=0;i<a.length;i++) b[i]=g.process(a[i]); }, noisy);
  console.log("gate: noise-only seg change", (db(rms(out,marks[2][1]+fs*0.5,marks[2][2]-500))-db(rms(noisy,marks[2][1]+fs*0.5,marks[2][2]-500))).toFixed(1),"dB | voice seg change", (db(rms(out,marks[3][1]+fs*0.3,marks[3][2]-500))-db(rms(noisy,marks[3][1]+fs*0.3,marks[3][2]-500))).toFixed(2),"dB"); }

// de-esser: vowel + sibilant burst
{ const d=new DeEsser(fs); d.configure({enabled:true,amount:0.6});
  const n=fs*2; const x=new Float64Array(n); const rr=rng(3); const v=voice(fs,2,220,0.2);
  // sibilance: noise highpassed around 7k via simple differencing of white noise then gain
  let prev=0; for(let i=0;i<n;i++){ const w=gauss(rr); const hp=w-prev; prev=w; const t=i/fs; const sib=(t>1.0&&t<1.3)? 0.12*hp:0; x[i]=v[i]+sib; }
  const out=run((a,b)=>{ for(let i=0;i<a.length;i++) b[i]=d.process(a[i]); }, x);
  console.log("de-esser: vowel region change", (db(rms(out,fs*0.3,fs*0.9))-db(rms(x,fs*0.3,fs*0.9))).toFixed(2),"dB | sibilant region change", (db(rms(out,Math.round(fs*1.05),Math.round(fs*1.25)))-db(rms(x,Math.round(fs*1.05),Math.round(fs*1.25)))).toFixed(2),"dB"); }

// speed: how long to process 10s through full chain with tune
{ const core=new VoiceChainCore(fs,{denoise:true,tune:true}); core.setParams({tune:{enabled:true},gate:{enabled:true},deEsser:{enabled:true}}); const x=noisy.subarray(0,fs*5); const t0=process.hrtime.bigint(); run((a,b)=>core.process(a,b), x); const ms=Number(process.hrtime.bigint()-t0)/1e6; console.log("full chain 5s audio took", ms.toFixed(0),"ms =>", (ms/5000*100).toFixed(1),"% of realtime budget (single core, node)"); }
