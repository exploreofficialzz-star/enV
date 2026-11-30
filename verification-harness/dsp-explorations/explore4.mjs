import { AutoTuner, FFT } from "/home/claude/w/enV/public/worklets/env-voice-chain.js";
const fs=48000;
function voice(seconds, f0Fn, amp=0.25){ const n=Math.round(fs*seconds); const o=new Float64Array(n); let ph=0; for(let i=0;i<n;i++){ const f=f0Fn(i/fs); ph+=2*Math.PI*f/fs; let v=0; for(let h=1;h<=18;h++){ if(f*h>fs*0.45)break; v+=(1/h+0.6*Math.exp(-Math.pow((f*h-800)/300,2)))*Math.sin(h*ph);} o[i]=amp*v/3; } return o; }
function harmonicPurity(x, start, f0){ const N=16384; const fft=new FFT(N); const re=new Float64Array(N), im=new Float64Array(N); for(let i=0;i<N;i++){ const w=0.5-0.5*Math.cos(2*Math.PI*i/N); re[i]=x[start+i]*w; } fft.forward(re,im); let total=0, harm=0; for(let k=1;k<N/2;k++){ const p=re[k]*re[k]+im[k]*im[k]; const f=k*fs/N; total+=p; const h=Math.round(f/f0); if(h>=1 && Math.abs(f-h*f0)<f0*0.025) harm+=p; } return harm/total; }
for (const [fin, label] of [[215,"+40c up"],[226,"-47c down"],[300,"-37c down"]]) {
  const sig=voice(2.5,()=>fin); const t=new AutoTuner(fs,{minHz:100,maxHz:900}); t.configure({scale:"chromatic",retuneMs:0,humanize:0}); const out=new Float64Array(sig.length); for(let i=0;i<sig.length;i++) out[i]=t.step(sig[i]);
  const target=440*Math.pow(2,(Math.round(69+12*Math.log2(fin/440))-69)/12);
  const pIn=harmonicPurity(sig,fs, fin), pOut=harmonicPurity(out,fs+t.delay, target);
  // click metric: max |x[i]-x[i-1]| compared with input's
  let jIn=0,jOut=0; for(let i=fs;i<fs*2;i++){ jIn=Math.max(jIn,Math.abs(sig[i]-sig[i-1])); jOut=Math.max(jOut,Math.abs(out[i+t.delay]-out[i+t.delay-1])); }
  console.log(`${fin}Hz ${label}: harmonic power fraction in ${(pIn*100).toFixed(2)}% -> out ${(pOut*100).toFixed(2)}% (target ${target.toFixed(1)} Hz) | max step in ${jIn.toFixed(4)} out ${jOut.toFixed(4)}`);
}
// pitch-modulated onset/offset: voice burst 0.3s on, 0.2 off, repeated; check no NaN, bounded amplitude
{ const f0=(t)=>200+10*Math.sin(2*Math.PI*3*t); const full=voice(3,f0); const sig=new Float64Array(full); for(let i=0;i<sig.length;i++){ const t=i/fs; const phase=(t%0.5); if(phase>0.3) sig[i]=0; }
  const t=new AutoTuner(fs,{minHz:100,maxHz:900}); t.configure({scale:"major",rootNote:0,retuneMs:20,humanize:0.4}); let peak=0,bad=0; const out=new Float64Array(sig.length); for(let i=0;i<sig.length;i++){ out[i]=t.step(sig[i]); if(!Number.isFinite(out[i])) bad++; peak=Math.max(peak,Math.abs(out[i])); }
  let inPeak=0; for(const v of sig) inPeak=Math.max(inPeak,Math.abs(v)); console.log("gated bursts: NaN",bad,"peak in",inPeak.toFixed(3),"out",peak.toFixed(3)); }
