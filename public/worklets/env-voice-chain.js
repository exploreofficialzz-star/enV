// @ts-nocheck
/**
 * enV Voice Chain — local AudioWorklet (no network, no dependencies, no model downloads).
 *
 * Signal path (mono): DC block -> hum notch -> spectral noise reduction -> noise gate
 *                     -> de-esser -> pitch tracker (YIN) -> AutoPitch (TD-PSOLA) -> output
 *
 * The same classes are exported so they can be unit-tested in Node without a browser.
 * Inside an AudioWorkletGlobalScope the file registers the "env-voice-chain" processor.
 *
 * Honest limits (also shown in the UI):
 *  - Noise reduction is a stationary-noise spectral Wiener filter. It is not a neural speech separator.
 *  - AutoPitch is monophonic. It tracks one voice or one melodic instrument at a time.
 *  - AutoPitch adds fixed latency (about 2.75 periods of the lowest pitch in the selected range);
 *    the processor reports it so recordings can be aligned with the backing track.
 */

const TWO_PI = Math.PI * 2;

export const clamp = (value, low, high) => (value < low ? low : value > high ? high : value);
export const dbToLin = (db) => Math.pow(10, db / 20);
export const linToDb = (lin) => 20 * Math.log10(Math.max(lin, 1e-12));
const finiteOr = (value, fallback) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

function nextPow2(value) {
  let power = 1;
  while (power < value) power <<= 1;
  return power;
}

/* ------------------------------------------------------------------ */
/* Music theory (mirrored by src/lib/live-studio/music-theory.ts)       */
/* ------------------------------------------------------------------ */

export const SCALE_INTERVALS = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  "harmonic-minor": [0, 2, 3, 5, 7, 8, 11],
  "pentatonic-major": [0, 2, 4, 7, 9],
  "pentatonic-minor": [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

export function buildScaleMask(root, scaleId) {
  const intervals = SCALE_INTERVALS[scaleId] ?? SCALE_INTERVALS.chromatic;
  const mask = new Array(12).fill(false);
  const tonic = ((Math.round(finiteOr(root, 0)) % 12) + 12) % 12;
  for (const interval of intervals) mask[(tonic + interval) % 12] = true;
  return mask;
}

export function hzToMidi(hz, refA = 440) {
  return 69 + 12 * Math.log2(hz / refA);
}

export function midiToHz(midi, refA = 440) {
  return refA * Math.pow(2, (midi - 69) / 12);
}

/** Nearest allowed integer MIDI note to a fractional MIDI pitch. */
export function nearestAllowedNote(midi, mask) {
  const centre = Math.round(midi);
  let best = centre;
  let bestDistance = Infinity;
  for (let candidate = centre - 7; candidate <= centre + 7; candidate++) {
    if (!mask[((candidate % 12) + 12) % 12]) continue;
    const distance = Math.abs(candidate - midi);
    if (distance < bestDistance) { bestDistance = distance; best = candidate; }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Basic DSP building blocks                                           */
/* ------------------------------------------------------------------ */

export class FFT {
  constructor(size) {
    if ((size & (size - 1)) !== 0 || size < 4) throw new Error("FFT size must be a power of two.");
    this.size = size;
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((TWO_PI * i) / size);
      this.sin[i] = Math.sin((TWO_PI * i) / size);
    }
    this.reverse = new Uint32Array(size);
    const bits = Math.round(Math.log2(size));
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.reverse[i] = r;
    }
  }

  forward(re, im) {
    const n = this.size;
    const rev = this.reverse;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const c = this.cos[k];
          const s = this.sin[k];
          const tre = re[l] * c + im[l] * s;
          const tim = im[l] * c - re[l] * s;
          re[l] = re[j] - tre; im[l] = im[j] - tim;
          re[j] += tre; im[j] += tim;
        }
      }
    }
  }

  inverse(re, im) {
    this.forward(im, re);
    const scale = 1 / this.size;
    for (let i = 0; i < this.size; i++) { re[i] *= scale; im[i] *= scale; }
  }
}

export class Biquad {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0;
    this.z1 = 0; this.z2 = 0;
  }

  set(b0, b1, b2, a0, a1, a2) {
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0;
    this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }

  lowpass(fs, freq, q = Math.SQRT1_2) {
    const w = (TWO_PI * clamp(freq, 10, fs * 0.49)) / fs, cs = Math.cos(w), alpha = Math.sin(w) / (2 * q);
    return this.set((1 - cs) / 2, 1 - cs, (1 - cs) / 2, 1 + alpha, -2 * cs, 1 - alpha);
  }

  highpass(fs, freq, q = Math.SQRT1_2) {
    const w = (TWO_PI * clamp(freq, 10, fs * 0.49)) / fs, cs = Math.cos(w), alpha = Math.sin(w) / (2 * q);
    return this.set((1 + cs) / 2, -(1 + cs), (1 + cs) / 2, 1 + alpha, -2 * cs, 1 - alpha);
  }

  bandpass(fs, freq, q = 1) {
    const w = (TWO_PI * clamp(freq, 10, fs * 0.49)) / fs, cs = Math.cos(w), alpha = Math.sin(w) / (2 * q);
    return this.set(alpha, 0, -alpha, 1 + alpha, -2 * cs, 1 - alpha);
  }

  notch(fs, freq, q = 30) {
    const w = (TWO_PI * clamp(freq, 10, fs * 0.49)) / fs, cs = Math.cos(w), alpha = Math.sin(w) / (2 * q);
    return this.set(1, -2 * cs, 1, 1 + alpha, -2 * cs, 1 - alpha);
  }

  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  reset() { this.z1 = 0; this.z2 = 0; }
}

/* ------------------------------------------------------------------ */
/* Hum notch (mains frequency and harmonics)                           */
/* ------------------------------------------------------------------ */

export class HumFilter {
  constructor(fs) {
    this.fs = fs;
    this.filters = [];
    this.enabled = false;
    this.mains = 50;
  }

  configure({ enabled = false, mains = 50, harmonics = 4, q = 28 } = {}) {
    this.enabled = Boolean(enabled);
    this.mains = mains === 60 ? 60 : 50;
    this.filters = [];
    if (!this.enabled) return;
    for (let h = 1; h <= clamp(Math.round(harmonics), 1, 8); h++) {
      const frequency = this.mains * h;
      if (frequency < this.fs * 0.45) this.filters.push(new Biquad().notch(this.fs, frequency, q));
    }
  }

  process(x) {
    if (!this.enabled) return x;
    let y = x;
    for (const filter of this.filters) y = filter.process(y);
    return y;
  }
}

/* ------------------------------------------------------------------ */
/* Spectral noise reduction (Wiener gain, decision-directed)           */
/* ------------------------------------------------------------------ */

export class SpectralDenoiser {
  /**
   * @param {number} fs sample rate
   * @param {{quality?: "fast"|"balanced", hop?: number}} options
   */
  constructor(fs, options = {}) {
    this.fs = fs;
    this.hop = clamp(Math.round(options.hop ?? 128), 32, 512);
    this.size = options.quality === "fast" ? 512 : 1024;
    if (this.size < this.hop * 4) this.size = nextPow2(this.hop * 4);
    this.fft = new FFT(this.size);
    this.bins = this.size / 2 + 1;
    this.window = new Float64Array(this.size);
    for (let i = 0; i < this.size; i++) this.window[i] = Math.sqrt(0.5 - 0.5 * Math.cos((TWO_PI * i) / this.size));
    let overlapSum = 0;
    for (let offset = 0; offset < this.size; offset += this.hop) {
      const w = this.window[offset];
      overlapSum += w * w;
    }
    this.olaScale = 1 / overlapSum;
    this.inBuffer = new Float64Array(this.size);
    this.stage = new Float64Array(this.hop);
    this.staged = 0;
    this.outAccumulator = new Float64Array(this.size);
    this.fifo = new Float64Array(nextPow2(this.size * 2));
    this.fifoRead = 0;
    this.fifoCount = 0;
    this.re = new Float64Array(this.size);
    this.im = new Float64Array(this.size);
    this.power = new Float64Array(this.bins);
    this.smoothedPower = new Float64Array(this.bins);
    this.noise = new Float64Array(this.bins);
    this.gain = new Float64Array(this.bins).fill(1);
    this.smoothedGain = new Float64Array(this.bins).fill(1);
    this.previousSignalPower = new Float64Array(this.bins);
    this.learnAccumulator = new Float64Array(this.bins);
    this.learnFramesTarget = 0;
    this.learnFrames = 0;
    this.initFrames = 0;
    this.initialised = false;
    this.learned = false;
    this.onLearned = null;
    this.reductionDb = 0;
    this.activity = 0;
    this.latencySamples = this.size - this.hop;
    this.configure({ strength: 0.7, mode: "voice" });
  }

  configure({ strength = 0.7, mode = "voice" } = {}) {
    const s = clamp(finiteOr(strength, 0.7), 0, 1);
    const instrument = mode === "instrument";
    this.strength = s;
    this.mode = instrument ? "instrument" : "voice";
    this.overSubtraction = 1 + (instrument ? 1.0 : 1.6) * s;
    this.floorGain = s <= 0 ? 1 : dbToLin(-((instrument ? 4 : 6) + (instrument ? 14 : 26) * s));
    this.ddAlpha = Math.pow(0.92, this.hop / 256);
    const frameScale = this.hop / 128;
    this.powerSmoothing = Math.pow(0.85, frameScale);
    this.noiseRise = 1 + (instrument ? 0.0002 : 0.0004) * frameScale;
    this.noiseDown = Math.pow(0.92, frameScale);
    this.noiseUp = Math.pow(0.996, frameScale);
    // The asymmetric tracker settles below the true mean of stationary noise; this restores it.
    this.noiseBias = 1.5;
  }

  /** Start capturing a room-noise profile. The caller should keep the room quiet. */
  learn(seconds, callback) {
    const frames = Math.max(4, Math.round((clamp(finiteOr(seconds, 1.5), 0.3, 6) * this.fs) / this.hop));
    this.learnAccumulator.fill(0);
    this.learnFrames = 0;
    this.learnFramesTarget = frames;
    this.onLearned = callback ?? null;
  }

  isLearning() { return this.learnFramesTarget > 0; }

  reset() {
    this.inBuffer.fill(0); this.outAccumulator.fill(0); this.stage.fill(0); this.staged = 0;
    this.fifoRead = 0; this.fifoCount = 0; this.smoothedGain.fill(1); this.previousSignalPower.fill(0);
    this.noise.fill(0); this.initFrames = 0; this.initialised = false; this.learned = false;
  }

  process(input, output) {
    const length = input.length;
    for (let i = 0; i < length; i++) {
      this.stage[this.staged++] = input[i];
      if (this.staged === this.hop) {
        this.inBuffer.copyWithin(0, this.hop);
        this.inBuffer.set(this.stage, this.size - this.hop);
        this.staged = 0;
        this.processFrame();
      }
    }
    const mask = this.fifo.length - 1;
    for (let i = 0; i < length; i++) {
      if (this.fifoCount > 0) {
        output[i] = this.fifo[this.fifoRead];
        this.fifoRead = (this.fifoRead + 1) & mask;
        this.fifoCount--;
      } else output[i] = 0;
    }
  }

  processFrame() {
    const { size, bins, re, im, power, noise, window, fft } = this;
    for (let i = 0; i < size; i++) { re[i] = this.inBuffer[i] * window[i]; im[i] = 0; }
    fft.forward(re, im);
    for (let k = 0; k < bins; k++) power[k] = re[k] * re[k] + im[k] * im[k];

    if (this.learnFramesTarget > 0) {
      for (let k = 0; k < bins; k++) this.learnAccumulator[k] += power[k];
      this.learnFrames++;
      if (this.learnFrames >= this.learnFramesTarget) {
        for (let k = 0; k < bins; k++) {
          const mean = this.learnAccumulator[k] / this.learnFrames;
          noise[k] = mean / this.noiseBias + 1e-12;
          this.smoothedPower[k] = mean;
        }
        this.learned = true; this.initialised = true; this.learnFramesTarget = 0;
        const callback = this.onLearned; this.onLearned = null;
        if (callback) callback();
      }
    } else if (!this.initialised) {
      for (let k = 0; k < bins; k++) { noise[k] += power[k]; this.smoothedPower[k] = power[k]; }
      this.initFrames++;
      if (this.initFrames >= 6) {
        for (let k = 0; k < bins; k++) noise[k] = noise[k] / this.initFrames / this.noiseBias + 1e-12;
        this.initialised = true;
      }
    } else {
      // Smoothed power feeds an asymmetric tracker: quick to follow dips, slow to follow rises,
      // and it averages frames that look like noise. Strong signal frames only nudge it upward.
      let signalSum = 0, noiseSum = 0;
      const limit = Math.min(bins, Math.floor(bins / 2));
      const smoothed = this.smoothedPower;
      const a = this.powerSmoothing;
      for (let k = 0; k < bins; k++) {
        const s = a * smoothed[k] + (1 - a) * power[k];
        smoothed[k] = s;
        let n = noise[k];
        if (s < n * this.noiseBias) n = n * this.noiseDown + (s / this.noiseBias) * (1 - this.noiseDown);
        else if (s < 3 * n * this.noiseBias) n = n * this.noiseUp + (s / this.noiseBias) * (1 - this.noiseUp);
        else n *= this.noiseRise;
        noise[k] = n + 1e-15;
        if (k >= 2 && k < limit) { signalSum += s; noiseSum += n * this.noiseBias; }
      }
      this.activity = signalSum / Math.max(noiseSum, 1e-12);
    }

    let reduction = 0;
    const gain = this.gain;
    if (this.strength <= 0 || !this.initialised) {
      gain.fill(1);
    } else {
      const beta = this.overSubtraction * this.noiseBias;
      for (let k = 0; k < bins; k++) {
        const gamma = power[k] / (beta * noise[k]);
        const priori = this.ddAlpha * this.previousSignalPower[k] + (1 - this.ddAlpha) * Math.max(gamma - 1, 0);
        let g = priori / (1 + priori);
        if (g < this.floorGain) g = this.floorGain;
        this.previousSignalPower[k] = g * g * gamma;
        gain[k] = g;
      }
    }
    // Light smoothing across frequency reduces "musical noise" speckle.
    const smooth = this.smoothedGain;
    smooth[0] = gain[0];
    smooth[bins - 1] = gain[bins - 1];
    for (let k = 1; k < bins - 1; k++) smooth[k] = 0.25 * gain[k - 1] + 0.5 * gain[k] + 0.25 * gain[k + 1];
    const reductionLimit = Math.min(bins - 1, Math.floor(bins / 3));
    for (let k = 2; k < reductionLimit; k++) reduction += linToDb(smooth[k]);
    reduction /= Math.max(1, reductionLimit - 2);
    this.reductionDb += (reduction - this.reductionDb) * 0.2;

    re[0] *= smooth[0]; im[0] *= smooth[0];
    re[size / 2] *= smooth[bins - 1]; im[size / 2] *= smooth[bins - 1];
    for (let k = 1; k < size / 2; k++) {
      const g = smooth[k];
      re[k] *= g; im[k] *= g; re[size - k] *= g; im[size - k] *= g;
    }
    fft.inverse(re, im);
    const acc = this.outAccumulator;
    for (let i = 0; i < size; i++) acc[i] += re[i] * window[i] * this.olaScale;

    const mask = this.fifo.length - 1;
    let write = (this.fifoRead + this.fifoCount) & mask;
    for (let i = 0; i < this.hop; i++) { this.fifo[write] = acc[i]; write = (write + 1) & mask; }
    this.fifoCount += this.hop;
    acc.copyWithin(0, this.hop);
    acc.fill(0, size - this.hop);
  }
}

/* ------------------------------------------------------------------ */
/* Noise gate / downward expander with hysteresis and hold             */
/* ------------------------------------------------------------------ */

export class NoiseGate {
  constructor(fs) {
    this.fs = fs;
    this.envelope = 0;
    this.energy = 0;
    this.gain = 1;
    this.open = true;
    this.hold = 0;
    this.configure({ enabled: false });
  }

  configure({ enabled = false, thresholdDb = -50, rangeDb = -45, hysteresisDb = 5, attackMs = 1.5, holdMs = 80, releaseMs = 140 } = {}) {
    this.enabled = Boolean(enabled);
    this.openThreshold = dbToLin(clamp(finiteOr(thresholdDb, -50), -90, -10));
    this.closeThreshold = this.openThreshold * dbToLin(-clamp(finiteOr(hysteresisDb, 5), 0, 20));
    this.rangeGain = dbToLin(clamp(finiteOr(rangeDb, -45), -80, 0));
    this.attack = 1 - Math.exp(-1 / (Math.max(0.2, finiteOr(attackMs, 1.5)) * 0.001 * this.fs));
    this.release = 1 - Math.exp(-1 / (Math.max(5, finiteOr(releaseMs, 140)) * 0.001 * this.fs));
    this.holdSamples = Math.round(Math.max(0, finiteOr(holdMs, 80)) * 0.001 * this.fs);
    // RMS detector: noise peaks sit about 10 dB above its average level, so a peak follower would never let the gate close.
    this.energyAttack = 1 - Math.exp(-1 / (0.0004 * this.fs));
    this.energyRelease = 1 - Math.exp(-1 / (0.010 * this.fs));
  }

  process(x) {
    if (!this.enabled) { this.gain = 1; this.open = true; return x; }
    const sq = x * x;
    this.energy += (sq - this.energy) * (sq > this.energy ? this.energyAttack : this.energyRelease);
    this.envelope = Math.sqrt(this.energy);
    if (!this.open) {
      if (this.envelope >= this.openThreshold) { this.open = true; this.hold = this.holdSamples; }
    } else if (this.envelope >= this.closeThreshold) {
      this.hold = this.holdSamples;
    } else if (--this.hold <= 0) {
      this.open = false;
    }
    const target = this.open ? 1 : this.rangeGain;
    this.gain += (target - this.gain) * (target > this.gain ? this.attack : this.release);
    return x * this.gain;
  }
}

/* ------------------------------------------------------------------ */
/* Split-band de-esser                                                 */
/* ------------------------------------------------------------------ */

export class DeEsser {
  constructor(fs) {
    this.fs = fs;
    this.detector = new Biquad();
    this.band = new Biquad();
    this.energy = 0;
    this.gain = 1;
    this.configure({ enabled: false });
  }

  configure({ enabled = false, amount = 0.5, centerHz = 6500 } = {}) {
    this.enabled = Boolean(enabled);
    const a = clamp(finiteOr(amount, 0.5), 0, 1);
    const centre = clamp(finiteOr(centerHz, 6500), 3000, this.fs * 0.4);
    this.detector.bandpass(this.fs, centre, 1.1);
    this.band.highpass(this.fs, centre * 0.72, 0.9);
    this.thresholdDb = -26 - 18 * a;
    this.ratio = 3 + 5 * a;
    this.maxReductionDb = 3 + 9 * a;
    this.energyAttack = 1 - Math.exp(-1 / (0.0008 * this.fs));
    this.energyRelease = 1 - Math.exp(-1 / (0.03 * this.fs));
    this.gainAttack = 1 - Math.exp(-1 / (0.0015 * this.fs));
    this.gainRelease = 1 - Math.exp(-1 / (0.05 * this.fs));
  }

  process(x) {
    if (!this.enabled) { this.gain = 1; return x; }
    const sib = this.detector.process(x);
    const band = this.band.process(x);
    const sq = sib * sib;
    this.energy += (sq - this.energy) * (sq > this.energy ? this.energyAttack : this.energyRelease);
    const levelDb = 10 * Math.log10(this.energy + 1e-12);
    const over = levelDb - this.thresholdDb;
    const reduction = over > 0 ? Math.min(this.maxReductionDb, over * (1 - 1 / this.ratio)) : 0;
    const target = dbToLin(-reduction);
    this.gain += (target - this.gain) * (target < this.gain ? this.gainAttack : this.gainRelease);
    return x - band * (1 - this.gain);
  }
}

/* ------------------------------------------------------------------ */
/* Pitch tracker (YIN with full-rate refinement)                       */
/* ------------------------------------------------------------------ */

export class PitchTracker {
  constructor(fs, { minHz = 70, maxHz = 1000, threshold = 0.2 } = {}) {
    this.fs = fs;
    this.minHz = minHz;
    this.maxHz = maxHz;
    this.threshold = threshold;
    this.decimation = Math.max(1, Math.round(fs / 12000));
    this.fsD = fs / this.decimation;
    this.tauMax = Math.ceil(this.fsD / minHz) + 2;
    this.tauMin = Math.max(2, Math.floor(this.fsD / maxHz));
    this.window = Math.max(256, Math.ceil(this.tauMax * 1.5));
    this.need = this.window + this.tauMax;
    this.decRing = new Float64Array(nextPow2(this.need * 2));
    this.decMask = this.decRing.length - 1;
    this.decCount = 0;
    this.decPhase = 0;
    this.hopD = 64;
    this.fullRing = new Float64Array(nextPow2(Math.ceil((fs / minHz) * 6) + 4096));
    this.fullMask = this.fullRing.length - 1;
    this.count = 0;
    this.lp1 = new Biquad();
    this.lp2 = new Biquad();
    if (this.decimation > 1) {
      this.lp1.lowpass(fs, this.fsD * 0.4, 0.54);
      this.lp2.lowpass(fs, this.fsD * 0.4, 1.31);
    }
    this.linear = new Float64Array(this.need);
    this.diff = new Float64Array(this.tauMax + 1);
    this.cmnd = new Float64Array(this.tauMax + 1);
    this.f0 = 0;
    this.period = 0;
    this.confidence = 0;
    this.voiced = false;
    this.unvoicedRun = 0;
    this.rms = 0;
    this.history = { time: new Float64Array(64).fill(-1e12), f0: new Float64Array(64), voiced: new Uint8Array(64), head: 0 };
    this.recent = [];
  }

  push(sample) {
    this.fullRing[this.count & this.fullMask] = sample;
    this.count++;
    const filtered = this.decimation > 1 ? this.lp2.process(this.lp1.process(sample)) : sample;
    if (++this.decPhase >= this.decimation) {
      this.decPhase = 0;
      this.decRing[this.decCount & this.decMask] = filtered;
      this.decCount++;
      if (this.decCount >= this.need && this.decCount % this.hopD === 0) this.detect();
    }
  }

  detect() {
    const { window: W, tauMax, tauMin, linear, diff, cmnd } = this;
    const start = this.decCount - this.need;
    let energy = 0;
    for (let i = 0; i < this.need; i++) {
      const v = this.decRing[(start + i) & this.decMask];
      linear[i] = v;
      if (i >= this.need - W) energy += v * v;
    }
    this.rms = Math.sqrt(energy / W);
    if (this.rms < 0.0008) { this.setUnvoiced(); return; }

    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let j = 0; j < W; j++) { const d = linear[j] - linear[j + tau]; sum += d * d; }
      diff[tau] = sum;
    }
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      running += diff[tau];
      cmnd[tau] = running > 0 ? (diff[tau] * tau) / running : 1;
    }

    let tauEst = -1;
    for (let tau = tauMin; tau < tauMax - 1; tau++) {
      if (cmnd[tau] < this.threshold) {
        while (tau + 1 < tauMax - 1 && cmnd[tau + 1] < cmnd[tau]) tau++;
        tauEst = tau;
        break;
      }
    }
    if (tauEst < 0) { this.setUnvoiced(); return; }

    // Continuity guard against octave jumps.
    if (this.voiced && this.period > 0) {
      const previousTau = this.period / this.decimation;
      const closeToPrevious = (tau) => Math.abs(tau / previousTau - 1) < 0.06;
      if (!closeToPrevious(tauEst)) {
        for (const candidate of [tauEst * 2, Math.round(tauEst / 2), Math.round(tauEst * 1.5), Math.round(tauEst / 1.5)]) {
          const c = Math.round(candidate);
          if (c >= tauMin && c < tauMax - 1 && closeToPrevious(c) && cmnd[c] < this.threshold + 0.15) { tauEst = c; break; }
        }
      }
    }

    let tauFraction = tauEst;
    const a = cmnd[tauEst - 1], b = cmnd[tauEst], c = cmnd[tauEst + 1];
    const denominator = a - 2 * b + c;
    if (denominator > 1e-12) tauFraction = tauEst + (a - c) / (2 * denominator);
    const confidence = clamp(1 - cmnd[tauEst], 0, 1);

    // Full-rate refinement around the coarse estimate.
    let period = tauFraction * this.decimation;
    if (this.decimation > 1) period = this.refine(period);
    const f0 = this.fs / period;
    if (!(f0 >= this.minHz * 0.97 && f0 <= this.maxHz * 1.03)) { this.setUnvoiced(); return; }

    this.recent.push(f0);
    if (this.recent.length > 3) this.recent.shift();
    const sorted = [...this.recent].sort((x, y) => x - y);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.f0 = Math.abs(median / f0 - 1) < 0.03 ? f0 : median;
    this.period = this.fs / this.f0;
    this.confidence = confidence;
    this.voiced = true;
    this.unvoicedRun = 0;
    this.recordHistory(true, ((this.need * this.decimation) / 2) | 0);
  }

  refine(coarsePeriod) {
    const e = this.count - 1;
    const span = this.decimation + 1;
    const lagLow = Math.max(4, Math.floor(coarsePeriod) - span);
    const lagHigh = Math.ceil(coarsePeriod) + span;
    const windowLength = Math.min(Math.round(coarsePeriod * 2), 1536);
    const best = { lag: -1, value: Infinity };
    const values = [];
    for (let lag = lagLow; lag <= lagHigh; lag++) {
      let sum = 0;
      for (let j = 0; j < windowLength; j++) {
        const d = this.fullRing[(e - j) & this.fullMask] - this.fullRing[(e - j - lag) & this.fullMask];
        sum += d * d;
      }
      values.push(sum);
      if (sum < best.value) { best.value = sum; best.lag = lag; }
    }
    const index = best.lag - lagLow;
    if (index <= 0 || index >= values.length - 1) return coarsePeriod;
    const a = values[index - 1], b = values[index], c = values[index + 1];
    const denominator = a - 2 * b + c;
    const offset = denominator > 1e-18 ? (a - c) / (2 * denominator) : 0;
    const refined = best.lag + clamp(offset, -0.5, 0.5);
    return Math.abs(refined - coarsePeriod) <= span ? refined : coarsePeriod;
  }

  setUnvoiced() {
    this.unvoicedRun++;
    this.confidence = 0;
    if (this.unvoicedRun >= 3) { this.voiced = false; this.recent.length = 0; }
    this.recordHistory(this.voiced, 0);
  }

  recordHistory(voiced, centreOffset) {
    const h = this.history;
    h.time[h.head] = this.count - 1 - centreOffset;
    h.f0[h.head] = this.f0;
    h.voiced[h.head] = voiced ? 1 : 0;
    h.head = (h.head + 1) & 63;
  }

  /** Pitch recorded closest to an absolute sample index, or 0 if none. */
  f0At(time) {
    const h = this.history;
    let bestDistance = Infinity, bestF0 = 0;
    for (let i = 0; i < 64; i++) {
      if (!h.voiced[i]) continue;
      const distance = Math.abs(h.time[i] - time);
      if (distance < bestDistance) { bestDistance = distance; bestF0 = h.f0[i]; }
    }
    return bestDistance < this.fs * 0.05 ? bestF0 : 0;
  }
}

/* ------------------------------------------------------------------ */
/* Pitch correction decision logic                                     */
/* ------------------------------------------------------------------ */

export class PitchCorrector {
  constructor() {
    this.params = {};
    this.configure({});
    this.reset();
  }

  configure({ rootNote = 0, scale = "chromatic", refA = 440, retuneMs = 40, humanize = 0.3, amount = 1, maxCents = 200, customMask = null } = {}) {
    this.mask = Array.isArray(customMask) && customMask.length === 12 && customMask.some(Boolean) ? customMask.map(Boolean) : buildScaleMask(rootNote, scale);
    this.refA = clamp(finiteOr(refA, 440), 400, 480);
    this.retuneMs = clamp(finiteOr(retuneMs, 40), 0, 800);
    this.humanize = clamp(finiteOr(humanize, 0.3), 0, 1);
    this.amount = clamp(finiteOr(amount, 1), 0, 1);
    this.maxCents = clamp(finiteOr(maxCents, 200), 20, 600);
  }

  reset() {
    this.note = null;
    this.slow = 0;
    this.corrCents = 0;
    this.targetMidi = null;
    this.deviationCents = 0;
  }

  /** Returns the frequency ratio to apply for an input pitch. `dt` is seconds since the previous call. */
  step(f0, dt) {
    if (!(f0 > 20)) { this.reset(); return 1; }
    const midi = hzToMidi(f0, this.refA);
    const nearest = nearestAllowedNote(midi, this.mask);
    if (this.note === null) this.note = nearest;
    else if (nearest !== this.note) {
      // Hysteresis: stay on the current note until the pitch is clearly closer to a new one.
      const distanceToCurrent = Math.abs(midi - this.note);
      const distanceToNearest = Math.abs(midi - nearest);
      if (distanceToCurrent - distanceToNearest > 0.3) this.note = nearest;
    }
    const deviation = (midi - this.note) * 100;
    const smoothing = 1 - Math.exp(-dt / 0.12);
    this.slow += (deviation - this.slow) * smoothing;
    const vibrato = deviation - this.slow;
    const desired = this.humanize * vibrato - deviation;
    const tau = this.retuneMs / 3000;
    this.corrCents += tau <= 0 ? desired - this.corrCents : (desired - this.corrCents) * (1 - Math.exp(-dt / Math.max(tau, 1e-4)));
    let applied = this.corrCents * this.amount;
    applied = clamp(applied, -this.maxCents, this.maxCents);
    this.targetMidi = this.note;
    this.deviationCents = deviation;
    return Math.pow(2, applied / 1200);
  }
}

/* ------------------------------------------------------------------ */
/* AutoPitch: TD-PSOLA with correlation-locked pitch marks             */
/* ------------------------------------------------------------------ */

export class AutoTuner {
  constructor(fs, { minHz = 80, maxHz = 900 } = {}) {
    this.fs = fs;
    this.minHz = minHz;
    this.maxHz = maxHz;
    this.tracker = new PitchTracker(fs, { minHz, maxHz });
    this.corrector = new PitchCorrector();
    this.maxPeriod = Math.ceil(fs / minHz);
    this.delay = Math.ceil(2.75 * this.maxPeriod) + 8;
    this.size = nextPow2(7 * this.maxPeriod + 256);
    this.mask = this.size - 1;
    this.buffer = new Float64Array(this.size);
    this.accumulator = new Float64Array(this.size);
    this.weights = new Float64Array(this.size);
    this.count = 0;
    this.enabled = true;
    this.marks = [];
    this.chainActive = false;
    this.chainId = 0;
    this.voicedRun = 0;
    this.lastMark = -1;
    this.weakMarks = 0;
    this.synthActive = false;
    this.nextSynth = 0;
    this.lastStep = 0;
    this.latencySamples = this.delay;
    this.lastRatio = 1;
  }

  configure(params) { this.corrector.configure(params); }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this.corrector.reset();
  }

  /** Process one sample. Output is the input delayed by `delay` samples, with pitch corrected when enabled. */
  step(x) {
    const mask = this.mask;
    this.buffer[this.count & mask] = x;
    this.tracker.push(x);
    this.count++;
    if (this.enabled) {
      this.updateMarks();
      this.synthesise();
    } else if (this.chainActive || this.synthActive) {
      this.endChain();
      this.synthActive = false;
    }
    const t = this.count - 1 - this.delay;
    if (t < 0) return 0;
    const index = t & mask;
    const dry = this.buffer[index];
    const weight = this.weights[index];
    let y = dry;
    if (weight > 0.05) {
      const wet = this.accumulator[index] / weight;
      const alpha = clamp((weight - 0.05) / 0.35, 0, 1);
      y = wet * alpha + dry * (1 - alpha);
    }
    this.accumulator[index] = 0;
    this.weights[index] = 0;
    return y;
  }

  endChain() {
    this.chainActive = false;
    this.voicedRun = 0;
    this.weakMarks = 0;
  }

  updateMarks() {
    const tracker = this.tracker;
    const newest = this.count - 1;
    if (!tracker.voiced || tracker.period < 4) {
      if (this.chainActive) this.endChain();
      this.voicedRun = 0;
      return;
    }
    const period = tracker.period;
    this.voicedRun++;
    if (!this.chainActive) {
      if (this.voicedRun < Math.ceil(2.5 * period) + 4) return;
      // Anchor on the strongest peak in an already-complete window.
      const centre = newest - Math.round(1.5 * period);
      const half = Math.max(2, Math.round(period / 2));
      let best = centre, bestValue = -1;
      for (let i = centre - half; i <= centre + half; i++) {
        const v = Math.abs(this.buffer[i & this.mask]);
        if (v > bestValue) { bestValue = v; best = i; }
      }
      this.chainId++;
      this.chainActive = true;
      this.weakMarks = 0;
      this.marks.length = 0;
      this.marks.push({ pos: best, period, chain: this.chainId });
      this.lastMark = best;
      this.synthActive = true;
      this.nextSynth = best;
      this.lastStep = period / this.fs;
      this.corrector.reset();
      return;
    }
    const searchEnd = this.lastMark + Math.ceil(1.75 * period) + 2;
    if (newest < searchEnd) return;
    this.placeNextMark(period);
  }

  placeNextMark(period) {
    const reference = this.lastMark;
    const half = Math.max(2, Math.round(period / 2));
    const length = Math.max(4, Math.round(period));
    const stride = length > 320 ? 2 : 1;
    const expected = reference + Math.round(period);
    const searchRange = Math.max(2, Math.ceil(period * 0.25));
    let referenceEnergy = 0;
    for (let j = 0; j < length; j += stride) { const a = this.buffer[(reference - half + j) & this.mask]; referenceEnergy += a * a; }
    let bestScore = -Infinity, bestPosition = expected;
    for (let d = -searchRange; d <= searchRange; d += stride) {
      const candidate = expected + d;
      let dot = 0, energy = 0;
      for (let j = 0; j < length; j += stride) {
        const a = this.buffer[(reference - half + j) & this.mask];
        const b = this.buffer[(candidate - half + j) & this.mask];
        dot += a * b; energy += b * b;
      }
      const score = dot / Math.sqrt(referenceEnergy * energy + 1e-18);
      if (score > bestScore) { bestScore = score; bestPosition = candidate; }
    }
    if (bestScore < 0.25) {
      this.weakMarks++;
      if (this.weakMarks >= 2) { this.endChain(); return; }
    } else this.weakMarks = 0;
    const spacing = bestPosition - reference;
    this.marks.push({ pos: bestPosition, period: spacing, chain: this.chainId });
    if (this.marks.length > 48) this.marks.shift();
    this.lastMark = bestPosition;
  }

  nearestMark(time) {
    let best = null, bestDistance = Infinity;
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const mark = this.marks[i];
      if (mark.chain !== this.chainId) break;
      const distance = Math.abs(mark.pos - time);
      if (distance < bestDistance) { bestDistance = distance; best = mark; }
      else if (mark.pos < time - this.maxPeriod) break;
    }
    return best && bestDistance <= best.period * 0.75 ? best : null;
  }

  synthesise() {
    if (!this.synthActive) return;
    const newest = this.count - 1;
    let guard = 0;
    while (guard++ < 8) {
      const expected = this.tracker.voiced && this.tracker.period > 0 ? this.tracker.period : (this.marks.length ? this.marks[this.marks.length - 1].period : this.maxPeriod);
      const horizon = this.nextSynth + Math.ceil(1.75 * Math.max(expected, 8)) + 4;
      if (horizon > newest) return;
      const mark = this.nearestMark(this.nextSynth);
      if (!mark) {
        if (!this.chainActive) this.synthActive = false;
        else this.nextSynth += Math.max(8, expected); // coverage gap inside a live chain
        return;
      }
      const halfLength = Math.max(2, Math.round(clamp(mark.period, this.fs / this.maxHz, this.fs / this.minHz)));
      const measured = this.fs / halfLength;
      let inputF0 = this.tracker.f0At(this.nextSynth);
      if (!(inputF0 > 0) || Math.abs(inputF0 / measured - 1) > 0.12) inputF0 = measured;
      const ratio = this.corrector.step(inputF0, this.lastStep);
      this.lastRatio = ratio;
      const outputPeriod = clamp(halfLength / ratio, halfLength * 0.5, halfLength * 2);
      const centre = Math.round(this.nextSynth);
      for (let j = -halfLength; j <= halfLength; j++) {
        const w = 0.5 + 0.5 * Math.cos((Math.PI * j) / halfLength);
        const source = this.buffer[(mark.pos + j) & this.mask];
        const target = (centre + j) & this.mask;
        this.accumulator[target] += source * w;
        this.weights[target] += w;
      }
      this.lastStep = outputPeriod / this.fs;
      this.nextSynth += outputPeriod;
    }
  }

  process(input, output) {
    for (let i = 0; i < input.length; i++) output[i] = this.step(input[i]);
  }
}

/* ------------------------------------------------------------------ */
/* Complete chain                                                      */
/* ------------------------------------------------------------------ */

export const DEFAULT_CHAIN_PARAMS = {
  noise: { enabled: true, strength: 0.65, mode: "voice" },
  hum: { enabled: false, mains: 50 },
  gate: { enabled: false, thresholdDb: -52, rangeDb: -40, attackMs: 1.5, holdMs: 90, releaseMs: 160 },
  deEsser: { enabled: false, amount: 0.5 },
  tune: { enabled: false, rootNote: 0, scale: "chromatic", refA: 440, retuneMs: 40, humanize: 0.3, amount: 1, maxCents: 200 },
};

export class VoiceChainCore {
  /**
   * @param {number} fs
   * @param {{denoise?: boolean, quality?: "fast"|"balanced", tune?: boolean, trackPitch?: boolean, voiceRange?: "low"|"mid"|"high"}} options
   * The latency-affecting options are fixed at construction so alignment never changes mid-take.
   */
  constructor(fs, options = {}) {
    this.fs = fs;
    this.hasDenoise = options.denoise !== false;
    this.hasTune = Boolean(options.tune);
    this.dc = new Biquad().highpass(fs, 12, Math.SQRT1_2);
    this.hum = new HumFilter(fs);
    this.denoiser = this.hasDenoise ? new SpectralDenoiser(fs, { quality: options.quality ?? "balanced", hop: 128 }) : null;
    this.gate = new NoiseGate(fs);
    this.deEsser = new DeEsser(fs);
    const range = options.voiceRange === "low" ? { minHz: 65, maxHz: 700 } : options.voiceRange === "high" ? { minHz: 150, maxHz: 1100 } : { minHz: 100, maxHz: 900 };
    this.tuner = this.hasTune ? new AutoTuner(fs, range) : null;
    // Tuner readout without any added delay when AutoPitch itself is off.
    this.analysisTracker = !this.hasTune && options.trackPitch ? new PitchTracker(fs, range) : null;
    this.scratchA = new Float64Array(128);
    this.scratchB = new Float64Array(128);
    this.inputPeak = 0;
    this.outputPeak = 0;
    this.setParams(DEFAULT_CHAIN_PARAMS);
  }

  get latencySamples() {
    return (this.denoiser ? this.denoiser.latencySamples : 0) + (this.tuner ? this.tuner.latencySamples : 0);
  }

  setParams(params = {}) {
    const merged = {
      noise: { ...DEFAULT_CHAIN_PARAMS.noise, ...(params.noise ?? {}) },
      hum: { ...DEFAULT_CHAIN_PARAMS.hum, ...(params.hum ?? {}) },
      gate: { ...DEFAULT_CHAIN_PARAMS.gate, ...(params.gate ?? {}) },
      deEsser: { ...DEFAULT_CHAIN_PARAMS.deEsser, ...(params.deEsser ?? {}) },
      tune: { ...DEFAULT_CHAIN_PARAMS.tune, ...(params.tune ?? {}) },
    };
    this.params = merged;
    this.hum.configure(merged.hum);
    if (this.denoiser) this.denoiser.configure({ strength: merged.noise.enabled ? merged.noise.strength : 0, mode: merged.noise.mode });
    this.gate.configure(merged.gate);
    this.deEsser.configure(merged.deEsser);
    if (this.tuner) { this.tuner.configure(merged.tune); this.tuner.setEnabled(merged.tune.enabled); }
  }

  learnNoise(seconds, callback) {
    if (this.denoiser) this.denoiser.learn(seconds, callback);
    else if (callback) callback();
  }

  ensureScratch(length) {
    if (this.scratchA.length < length) { this.scratchA = new Float64Array(length); this.scratchB = new Float64Array(length); }
  }

  process(input, output) {
    const length = input.length;
    this.ensureScratch(length);
    const a = this.scratchA, b = this.scratchB;
    let peakIn = 0;
    for (let i = 0; i < length; i++) {
      const x = input[i];
      const abs = Math.abs(x);
      if (abs > peakIn) peakIn = abs;
      a[i] = this.hum.process(this.dc.process(x));
    }
    this.inputPeak = Math.max(peakIn, this.inputPeak * 0.92);
    if (this.denoiser) this.denoiser.process(a, b); else for (let i = 0; i < length; i++) b[i] = a[i];
    for (let i = 0; i < length; i++) a[i] = this.deEsser.process(this.gate.process(b[i]));
    let peakOut = 0;
    if (this.tuner) {
      for (let i = 0; i < length; i++) { const y = this.tuner.step(a[i]); output[i] = y; const abs = Math.abs(y); if (abs > peakOut) peakOut = abs; }
    } else {
      const tracker = this.analysisTracker;
      for (let i = 0; i < length; i++) { output[i] = a[i]; const abs = Math.abs(a[i]); if (abs > peakOut) peakOut = abs; if (tracker) tracker.push(a[i]); }
    }
    this.outputPeak = Math.max(peakOut, this.outputPeak * 0.92);
  }

  meters() {
    const tracker = this.tuner ? this.tuner.tracker : this.analysisTracker;
    const corrector = this.tuner ? this.tuner.corrector : null;
    const f0 = tracker && tracker.voiced ? tracker.f0 : 0;
    return {
      inputPeakDb: linToDb(this.inputPeak),
      outputPeakDb: linToDb(this.outputPeak),
      noiseReductionDb: this.denoiser ? this.denoiser.reductionDb : 0,
      noiseLearned: this.denoiser ? this.denoiser.learned : false,
      learning: this.denoiser ? this.denoiser.isLearning() : false,
      gateOpen: this.gate.enabled ? this.gate.open : true,
      f0,
      confidence: tracker ? tracker.confidence : 0,
      voiced: Boolean(tracker && tracker.voiced),
      targetMidi: corrector && f0 > 0 ? corrector.targetMidi : null,
      deviationCents: corrector && f0 > 0 ? corrector.deviationCents : 0,
      correctionCents: corrector && f0 > 0 ? 1200 * Math.log2(this.tuner.lastRatio) : 0,
      latencySamples: this.latencySamples,
      sampleRate: this.fs,
    };
  }
}

/* ------------------------------------------------------------------ */
/* AudioWorklet registration (browser only)                            */
/* ------------------------------------------------------------------ */

if (typeof AudioWorkletProcessor !== "undefined" && typeof registerProcessor === "function") {
  class EnvVoiceChainProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const config = (options && options.processorOptions) || {};
      this.core = new VoiceChainCore(sampleRate, config);
      if (config.params) this.core.setParams(config.params);
      this.inBlock = new Float64Array(128);
      this.outBlock = new Float64Array(128);
      this.meterEvery = Math.max(1, Math.round(sampleRate / 128 / 30));
      this.blocks = 0;
      this.alive = true;
      this.port.postMessage({ type: "ready", latencySamples: this.core.latencySamples, sampleRate });
      this.port.onmessage = (event) => {
        const message = event.data || {};
        if (message.type === "params") this.core.setParams(message.params);
        else if (message.type === "learn-noise") this.core.learnNoise(message.seconds, () => this.port.postMessage({ type: "noise-learned" }));
        else if (message.type === "dispose") this.alive = false;
      };
    }

    process(inputs, outputs) {
      if (!this.alive) return false;
      const output = outputs[0];
      if (!output || !output.length) return true;
      const input = inputs[0] && inputs[0][0];
      const length = output[0].length;
      if (this.inBlock.length < length) { this.inBlock = new Float64Array(length); this.outBlock = new Float64Array(length); }
      const inView = this.inBlock.subarray(0, length);
      const outView = this.outBlock.subarray(0, length);
      if (input) for (let i = 0; i < length; i++) inView[i] = input[i]; else inView.fill(0);
      this.core.process(inView, outView);
      for (let channel = 0; channel < output.length; channel++) {
        const target = output[channel];
        for (let i = 0; i < length; i++) target[i] = outView[i];
      }
      if (++this.blocks % this.meterEvery === 0) this.port.postMessage({ type: "meters", meters: this.core.meters() });
      return true;
    }
  }
  registerProcessor("env-voice-chain", EnvVoiceChainProcessor);
}
