import { SpectralDenoiser } from "/home/claude/w/enV/public/worklets/env-voice-chain.js";
function rng(seed){ let s=seed>>>0; return ()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296; }; }
function gauss(r){ return Math.sqrt(-2*Math.log(r()+1e-12))*Math.cos(2*Math.PI*r()); }
const fs=48000, r=rng(5); const d=new SpectralDenoiser(fs,{}); d.configure({strength:0.8});
const B=128; const out=new Float64Array(B); const inp=new Float64Array(B);
for(let blk=0; blk<400; blk++){ for(let i=0;i<B;i++) inp[i]=0.008*gauss(r); d.process(inp,out); if(blk%80===0){ let pi=0,po=0; for(let i=0;i<B;i++){pi+=inp[i]**2;po+=out[i]**2;} console.log("blk",blk,"init",d.initialised,"strength",d.strength,"floor",d.floorGain.toFixed(4),"beta",d.overSubtraction,"meanGain",(d.gain.reduce((a,b)=>a+b,0)/d.gain.length).toFixed(3),"noise[50]",d.noise[50].toExponential(2),"power[50]",d.power[50].toExponential(2),"inRms",Math.sqrt(pi/B).toExponential(2),"outRms",Math.sqrt(po/B).toExponential(2)); } }
