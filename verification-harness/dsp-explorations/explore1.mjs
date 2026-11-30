import { PitchTracker, SpectralDenoiser, NoiseGate, DeEsser, AutoTuner, VoiceChainCore, hzToMidi } from "/home/claude/w/enV/public/worklets/env-voice-chain.js";

function rng(seed){ let s=seed>>>0; return ()=>{ s = (s*1664525+1013904223)>>>0; return s/4294967296; }; }
function gaussian(r){ return Math.sqrt(-2*Math.log(r()+1e-12))*Math.cos(2*Math.PI*r()); }
function voiceSignal(fs, seconds, f0Fn, amp=0.3, harmonics=18){
  const n=Math.round(fs*seconds); const out=new Float64Array(n); let phase=0;
  for(let i=0;i<n;i++){ const t=i/fs; const f=f0Fn(t); phase+=2*Math.PI*f/fs; let v=0; for(let h=1;h<=harmonics;h++){ if(f*h>fs*0.45) break; const formant = 1/h + 0.6*Math.exp(-Math.pow((f*h-800)/300,2)) + 0.4*Math.exp(-Math.pow((f*h-2400)/500,2)); v+=formant*Math.sin(h*phase);} out[i]=amp*v/3; }
  return out;
}
const cents=(a,b)=>1200*Math.log2(a/b);

for (const fs of [48000, 44100]) {
  console.log("== tracker accuracy fs", fs);
  for (const f0 of [82, 110, 165, 220, 330, 440, 660, 880]) {
    const tr = new PitchTracker(fs, { minHz: 70, maxHz: 1000 });
    const sig = voiceSignal(fs, 1.0, ()=>f0);
    const est=[]; for(let i=0;i<sig.length;i++){ tr.push(sig[i]); if(i>fs*0.4 && i%2048===0 && tr.voiced) est.push(tr.f0); }
    const mean = est.reduce((a,b)=>a+b,0)/Math.max(1,est.length);
    const worst = Math.max(...est.map(e=>Math.abs(cents(e,f0))));
    console.log(f0, "n", est.length, "mean", mean.toFixed(2), "meanErr c", cents(mean,f0).toFixed(2), "worst c", worst.toFixed(2));
  }
}
console.log("== tracker with noise (SNR ~15dB) 220Hz");
{ const fs=48000, r=rng(1); const tr=new PitchTracker(fs); const sig=voiceSignal(fs,1.5,()=>220,0.3); let p=0; for(const v of sig)p+=v*v; const sigRms=Math.sqrt(p/sig.length); const noiseRms=sigRms/Math.pow(10,15/20);
 const est=[]; for(let i=0;i<sig.length;i++){ tr.push(sig[i]+noiseRms*gaussian(r)); if(i>fs*0.4&&i%2048===0) est.push(tr.voiced?tr.f0:0);} console.log(est.map(e=>e.toFixed(1)).join(" ")); }
console.log("== silence/noise only => unvoiced");
{ const fs=48000, r=rng(2); const tr=new PitchTracker(fs); let voiced=0, total=0; for(let i=0;i<fs;i++){ tr.push(0.02*gaussian(r)); if(i%2048===0&&i>fs*0.3){ total++; if(tr.voiced) voiced++; } } console.log("voiced frames in noise:", voiced, "/", total); }
