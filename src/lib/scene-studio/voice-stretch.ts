/**
 * Speech speed without a change of pitch, for speech engines that take no speed setting per line (Phonon). A scene
 * voice's `speed` (0.5 to 2) is applied to the finished audio by WSOLA (waveform-similarity overlap-add): 30 ms
 * Hann-windowed pieces are copied at the new rate, each one moved by up to 10 ms to where it best continues the piece
 * before it, so the voice keeps its pitch and does not warble. Pure and quick (well under a tenth of the audio's
 * length on a phone), and tested in Node.
 */

const WINDOW_SECONDS = 0.03;
const SEARCH_SECONDS = 0.01;
/** Correlation is measured on every fourth sample and every second offset, then refined around the best one. */
const SAMPLE_STEP = 4;
const COARSE_STEP = 2;

const clampSpeed = (speed: number) => (Number.isFinite(speed) ? Math.min(2, Math.max(0.5, speed)) : 1);

/** Samples played at `speed` times the pace (2 is twice as fast, 0.5 half), at the same pitch. Speed 1 gives a copy. */
export function timeStretch(samples: Float32Array, sampleRate: number, speed: number): Float32Array {
  const rate = clampSpeed(speed);
  const clean = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) clean[i] = Number.isFinite(samples[i]) ? samples[i] : 0;
  if (Math.abs(rate - 1) < 0.01 || !(sampleRate > 0) || samples.length === 0) return clean;

  const size = Math.max(8, 2 * Math.round((WINDOW_SECONDS * sampleRate) / 2));
  const hop = size / 2;
  const search = Math.max(1, Math.round(SEARCH_SECONDS * sampleRate));
  const outLength = Math.max(1, Math.round(samples.length / rate));
  if (samples.length < size * 2) {
    // Too short for overlap-add: resample (a pitch change this short is not heard).
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const pos = Math.min(samples.length - 1, i * rate);
      const a = Math.floor(pos);
      const b = Math.min(samples.length - 1, a + 1);
      out[i] = clean[a] + (clean[b] - clean[a]) * (pos - a);
    }
    return out;
  }

  // Zero padding at the end lets the last pieces read a full window.
  const input = new Float32Array(samples.length + size + search);
  input.set(clean);
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);

  const frames = Math.ceil(outLength / hop) + 1;
  const out = new Float32Array(frames * hop + size);
  const norm = new Float32Array(out.length);
  const lastStart = input.length - size;

  const correlation = (a: number, b: number, step: number): number => {
    let sum = 0;
    for (let i = 0; i < size; i += step) sum += input[a + i] * input[b + i];
    return sum;
  };

  let previous = 0;
  for (let k = 0; k < frames; k++) {
    const nominal = Math.round(k * hop * rate);
    let start = Math.min(lastStart, nominal);
    if (k > 0) {
      // The piece that would follow the previous one without a seam.
      const natural = Math.min(lastStart, previous + hop);
      const from = Math.max(0, nominal - search);
      const to = Math.min(lastStart, nominal + search);
      if (from <= to) {
        let best = Math.min(Math.max(from, nominal), to);
        let bestScore = -Infinity;
        for (let p = from; p <= to; p += COARSE_STEP) {
          const score = correlation(natural, p, SAMPLE_STEP);
          if (score > bestScore) {
            bestScore = score;
            best = p;
          }
        }
        const lo = Math.max(from, best - COARSE_STEP + 1);
        const hi = Math.min(to, best + COARSE_STEP - 1);
        for (let p = lo; p <= hi; p++) {
          const score = correlation(natural, p, SAMPLE_STEP);
          if (score > bestScore) {
            bestScore = score;
            best = p;
          }
        }
        start = best;
      }
    }
    const at = k * hop;
    for (let i = 0; i < size; i++) {
      out[at + i] += input[start + i] * window[i];
      norm[at + i] += window[i];
    }
    previous = start;
  }

  const result = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) result[i] = norm[i] > 1e-3 ? out[i] / norm[i] : out[i];
  return result;
}
