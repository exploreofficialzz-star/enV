/**
 * Offline render of a mix at a chosen speed and key, using the same engine as the live player.
 * Runs on the main thread in short slices (roughly 20x faster than real time) so the page stays responsive.
 */
import { toContextRate } from "./stretch-player.ts";

export interface StretchEngineLike {
  load(sources: Array<{ channels: Float32Array[] }>): void;
  setGains(gains: number[]): void;
  setMaster(value: number): void;
  setParams(params: { tempo: number; semitones: number }): void;
  seek(seconds: number): void;
  play(): void;
  render(left: Float64Array, right: Float64Array, frames: number): void;
  readonly playing: boolean;
  readonly ended: boolean;
}

export type StretchEngineFactory = (sampleRate: number) => StretchEngineLike;

export const STRETCH_ENGINE_URL = "/worklets/env-stretch.js";

/** Loads the engine class from the same file the AudioWorklet uses. */
export async function loadStretchEngineFactory(url = STRETCH_ENGINE_URL): Promise<StretchEngineFactory> {
  const module = (await import(/* @vite-ignore */ url)) as { StretchEngine: new (sampleRate: number) => StretchEngineLike };
  return (sampleRate) => new module.StretchEngine(sampleRate);
}

export interface RenderStretchedOptions {
  buffers: readonly AudioBuffer[];
  gains: readonly number[];
  master?: number;
  tempo: number;
  semitones: number;
  onProgress?: (fraction: number) => void;
  isCanceled?: () => boolean;
  createEngine?: StretchEngineFactory;
  yieldToEventLoop?: () => Promise<void>;
}

export interface StretchedAudio {
  channels: [Float32Array, Float32Array];
  sampleRate: number;
}

export class StretchRenderCanceledError extends Error {
  constructor() { super("Export canceled."); this.name = "StretchRenderCanceledError"; }
}

export async function renderStretched(options: RenderStretchedOptions): Promise<StretchedAudio> {
  if (!options.buffers.length) throw new Error("There is nothing to render.");
  const rate = options.buffers[0]!.sampleRate;
  const sources: Array<{ channels: Float32Array[] }> = [];
  let frames = 0;
  for (const original of options.buffers) {
    const buffer = Math.abs(original.sampleRate - rate) < 1 ? original : await toContextRate(original, rate);
    const channels = [buffer.getChannelData(0), buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1))];
    sources.push({ channels });
    frames = Math.max(frames, buffer.length);
  }
  const factory = options.createEngine ?? await loadStretchEngineFactory();
  const engine = factory(rate);
  engine.load(sources);
  engine.setGains(options.gains.map((gain) => (Number.isFinite(gain) ? gain : 1)));
  engine.setMaster(options.master ?? 1);
  engine.setParams({ tempo: options.tempo, semitones: options.semitones });
  engine.seek(0); engine.play();

  const expected = Math.ceil(frames / Math.max(0.25, Math.min(2, options.tempo))) + rate; // one second of headroom for the tail
  const left: Float32Array[] = [], right: Float32Array[] = [];
  const blockSize = 4096, blockL = new Float64Array(blockSize), blockR = new Float64Array(blockSize);
  const yieldNow = options.yieldToEventLoop ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  let produced = 0, sinceYield = 0;
  while (engine.playing && produced < expected + rate * 5) {
    if (options.isCanceled?.()) throw new StretchRenderCanceledError();
    engine.render(blockL, blockR, blockSize);
    const l = new Float32Array(blockSize), r = new Float32Array(blockSize);
    for (let i = 0; i < blockSize; i++) { l[i] = blockL[i]!; r[i] = blockR[i]!; }
    left.push(l); right.push(r);
    produced += blockSize; sinceYield += blockSize;
    if (sinceYield >= rate) { sinceYield = 0; options.onProgress?.(Math.min(1, produced / expected)); await yieldNow(); }
    if (engine.ended) break;
  }
  options.onProgress?.(1);
  // Join the blocks and trim trailing silence (keep a short tail).
  const total = left.length * blockSize;
  const outL = new Float32Array(total), outR = new Float32Array(total);
  left.forEach((block, index) => outL.set(block, index * blockSize));
  right.forEach((block, index) => outR.set(block, index * blockSize));
  let last = total - 1;
  while (last > 0 && Math.abs(outL[last]!) < 1e-4 && Math.abs(outR[last]!) < 1e-4) last--;
  const end = Math.min(total, last + 1 + Math.round(rate * 0.25));
  return { channels: [outL.slice(0, end), outR.slice(0, end)], sampleRate: rate };
}
