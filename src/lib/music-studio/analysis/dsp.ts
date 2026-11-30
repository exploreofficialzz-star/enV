/** Small signal helpers shared by the song-analysis modules. Everything runs locally and has no dependencies. */

export class Fft {
  readonly size: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly reverse: Uint32Array;

  constructor(size: number) {
    if (size < 4 || (size & (size - 1)) !== 0) throw new Error("FFT size must be a power of two of at least 4.");
    this.size = size;
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / size); this.sin[i] = Math.sin((2 * Math.PI * i) / size); }
    this.reverse = new Uint32Array(size);
    const bits = Math.round(Math.log2(size));
    for (let i = 0; i < size; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.reverse[i] = r; }
  }

  forward(re: Float64Array, im: Float64Array): void {
    const n = this.size, rev = this.reverse;
    for (let i = 0; i < n; i++) { const j = rev[i]!; if (j > i) { let t = re[i]!; re[i] = re[j]!; re[j] = t; t = im[i]!; im[i] = im[j]!; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half, c = this.cos[k]!, s = this.sin[k]!;
          const tre = re[l]! * c + im[l]! * s, tim = im[l]! * c - re[l]! * s;
          re[l] = re[j]! - tre; im[l] = im[j]! - tim; re[j] = re[j]! + tre; im[j] = im[j]! + tim;
        }
      }
    }
  }
}

export function hannWindow(size: number): Float64Array {
  const w = new Float64Array(size);
  for (let i = 0; i < size; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  return w;
}

export function toMono(channels: readonly Float32Array[]): Float32Array {
  if (!channels.length) throw new Error("At least one channel is required.");
  const length = channels[0]!.length;
  if (channels.length === 1) return channels[0]!;
  const out = new Float32Array(length);
  for (const channel of channels) for (let i = 0; i < length; i++) out[i] = out[i]! + (channel[i] ?? 0);
  const scale = 1 / channels.length;
  for (let i = 0; i < length; i++) out[i] = out[i]! * scale;
  return out;
}

/** Low-pass (windowed sinc) and keep every `factor`-th sample. Returns the input untouched for factor 1. */
export function decimate(input: Float32Array, factor: number): Float32Array {
  if (!Number.isInteger(factor) || factor < 1) throw new Error("Decimation factor must be a positive whole number.");
  if (factor === 1) return input;
  const taps = factor * 8 + 1, half = (taps - 1) / 2;
  const kernel = new Float64Array(taps);
  const cutoff = 0.45 / factor; // cycles per input sample
  let sum = 0;
  for (let k = 0; k < taps; k++) {
    const x = k - half;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    kernel[k] = sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (taps - 1)));
    sum += kernel[k]!;
  }
  for (let k = 0; k < taps; k++) kernel[k] = kernel[k]! / sum;
  const length = Math.floor(input.length / factor);
  const out = new Float32Array(length);
  for (let m = 0; m < length; m++) {
    const centre = m * factor;
    let acc = 0;
    for (let k = 0; k < taps; k++) { const idx = centre + k - half; if (idx >= 0 && idx < input.length) acc += kernel[k]! * input[idx]!; }
    out[m] = acc;
  }
  return out;
}

export const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export class AnalysisCanceledError extends Error {
  constructor() { super("Analysis canceled."); this.name = "AnalysisCanceledError"; }
}

export interface AnalysisControl {
  /** Yield to the page every this many frames. 0 disables yielding (used by tests). */
  yieldEvery?: number;
  isCanceled?: () => boolean;
  onProgress?: (fraction: number) => void;
}

export async function maybeYield(control: AnalysisControl | undefined, index: number, total: number): Promise<void> {
  if (control?.isCanceled?.()) throw new AnalysisCanceledError();
  const every = control?.yieldEvery ?? 0;
  if (every > 0 && index % every === 0) { control?.onProgress?.(total > 0 ? Math.min(1, index / total) : 1); await yieldToBrowser(); }
}
