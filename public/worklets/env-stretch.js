// @ts-nocheck
/**
 * enV Stretch Player: independent speed and key for practice, local AudioWorklet, no dependencies.
 *
 * Time-stretch: phase vocoder with peak-locked bins (Laroche and Dolson identity phase locking) and
 * stereo phases linked through the mid signal so the image does not wander. Pitch shift: stretch by (tempo / pitchRatio), then resample by pitchRatio
 * (cubic interpolation, low-passed first when shifting up so nothing aliases).
 *
 * The player holds the audio as 16-bit samples (half the memory of float), mixes any number of sources
 * (for example four stems) with live gains before the vocoder, and loops a region without a break.
 *
 * Honest limits: this is a classic phase vocoder with a 4096-sample window (about 93 ms), chosen so that
 * closely spaced notes in chords stay separate. It is clean for music at moderate settings (about 0.5x to
 * 1.5x speed, plus or minus 12 semitones) but not as transparent as commercial stretchers; extreme settings
 * add a soft, slightly "phasey" character, and very soft attacks can pre-echo slightly.
 */

const TWO_PI = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class FFT {
  constructor(size) {
    this.size = size;
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) { this.cos[i] = Math.cos((TWO_PI * i) / size); this.sin[i] = Math.sin((TWO_PI * i) / size); }
    this.reverse = new Uint32Array(size);
    const bits = Math.round(Math.log2(size));
    for (let i = 0; i < size; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.reverse[i] = r; }
  }

  forward(re, im) {
    const n = this.size, rev = this.reverse;
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half, c = this.cos[k], s = this.sin[k];
          const tre = re[l] * c + im[l] * s, tim = im[l] * c - re[l] * s;
          re[l] = re[j] - tre; im[l] = im[j] - tim; re[j] += tre; im[j] += tim;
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

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  lowpass(fs, freq, q) {
    const w = (TWO_PI * clamp(freq, 20, fs * 0.49)) / fs, cs = Math.cos(w), alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
    this.b0 = (1 - cs) / 2 / a0; this.b1 = (1 - cs) / a0; this.b2 = (1 - cs) / 2 / a0; this.a1 = (-2 * cs) / a0; this.a2 = (1 - alpha) / a0;
  }
  process(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
  reset() { this.z1 = 0; this.z2 = 0; }
}

export const STRETCH_LIMITS = { minTempo: 0.25, maxTempo: 2, minSemitones: -12, maxSemitones: 12 };

export class StretchEngine {
  constructor(sampleRate, { size = 4096 } = {}) {
    this.fs = sampleRate;
    this.size = size;
    this.bins = size / 2 + 1;
    this.fft = new FFT(size);
    this.window = new Float64Array(size);
    for (let i = 0; i < size; i++) this.window[i] = 0.5 - 0.5 * Math.cos((TWO_PI * i) / size);
    this.reL = new Float64Array(size); this.imL = new Float64Array(size);
    this.reR = new Float64Array(size); this.imR = new Float64Array(size);
    this.mixL = new Float64Array(size); this.mixR = new Float64Array(size);
    this.mag = new Float64Array(this.bins);
    this.phi = new Float64Array(this.bins); this.prevPhi = new Float64Array(this.bins);
    this.psi = new Float64Array(this.bins); this.prevPsi = new Float64Array(this.bins);
    this.mur = new Float64Array(this.bins); this.mui = new Float64Array(this.bins);
    this.peaks = new Int32Array(this.bins);
    this.olaL = new Float64Array(size); this.olaR = new Float64Array(size);
    this.ringSize = 1 << 15; this.ringMask = this.ringSize - 1;
    this.strL = new Float64Array(this.ringSize); this.strR = new Float64Array(this.ringSize);
    this.anchors = { stretchStart: new Float64Array(32).fill(-1), sourcePos: new Float64Array(32), head: 0 };
    this.lowL = [new Biquad(), new Biquad()]; this.lowR = [new Biquad(), new Biquad()];
    this.filterRatio = 0;
    this.sources = [];
    this.gains = []; this.gainTargets = [];
    this.master = 1; this.masterTarget = 1;
    this.length = 0;
    this.tempo = 1; this.semitones = 0;
    this.pitchRatio = 1; this.pitchTarget = 1;
    this.loopStart = -1; this.loopEnd = -1;
    this.playing = false;
    this.ended = false;
    this.pauseLeft = 0; this.pauseTotal = 1;
    this.fade = 0; this.fadeSamples = Math.round(sampleRate * 0.02);
    this.resetState(0);
  }

  /** @param {{channels: Array<Int16Array|Float32Array>}[]} sources all the same length; Int16 data is scaled to +-1. */
  load(sources) {
    this.sources = sources.map((source) => ({ channels: source.channels, scale: source.channels[0] instanceof Int16Array ? 1 / 32768 : 1 }));
    this.length = sources.length ? Math.max(...sources.map((s) => s.channels[0].length)) : 0;
    this.gains = this.sources.map(() => 1); this.gainTargets = this.sources.map(() => 1);
    this.resetState(0);
  }

  setGains(gains) { this.gainTargets = this.sources.map((_, i) => (Number.isFinite(gains[i]) ? clamp(gains[i], 0, 4) : 1)); }
  setMaster(value) { this.masterTarget = clamp(Number.isFinite(value) ? value : 1, 0, 4); }

  setParams({ tempo = this.tempo, semitones = this.semitones } = {}) {
    this.tempo = clamp(Number.isFinite(tempo) ? tempo : 1, STRETCH_LIMITS.minTempo, STRETCH_LIMITS.maxTempo);
    this.semitones = clamp(Number.isFinite(semitones) ? semitones : 0, STRETCH_LIMITS.minSemitones, STRETCH_LIMITS.maxSemitones);
    this.pitchTarget = Math.pow(2, this.semitones / 12);
  }

  setLoop(startSeconds, endSeconds) {
    const mapped = this.mapIndex(this.pos); // keep the current place when the loop changes
    this.prevPos += mapped - this.pos;
    this.pos = mapped;
    if (Number.isFinite(startSeconds) && Number.isFinite(endSeconds) && endSeconds - startSeconds > 0.1) {
      this.loopStart = Math.max(0, Math.round(startSeconds * this.fs));
      this.loopEnd = Math.min(this.length, Math.round(endSeconds * this.fs));
      if (this.loopEnd - this.loopStart < this.fs * 0.1) { this.loopStart = -1; this.loopEnd = -1; }
    } else { this.loopStart = -1; this.loopEnd = -1; }
  }

  seek(seconds) { this.resetState(clamp(Math.round(seconds * this.fs), 0, Math.max(0, this.length))); }
  play() { this.playing = true; this.ended = false; this.fade = 0; this.pauseLeft = 0; }
  pause() { if (this.playing && this.pauseLeft === 0) { this.pauseTotal = Math.max(64, Math.round(this.fs * 0.012)); this.pauseLeft = this.pauseTotal; } }

  resetState(positionSamples) {
    this.pos = positionSamples;
    this.prevPos = positionSamples;
    this.firstFrame = true;
    this.olaL.fill(0); this.olaR.fill(0);
    this.strL.fill(0); this.strR.fill(0);
    this.strHead = 0; this.strRead = 0;
    this.prevPhi.fill(0); this.prevPsi.fill(0);
    this.anchors.stretchStart.fill(-1); this.anchors.head = 0;
    for (const f of this.lowL) f.reset(); for (const f of this.lowR) f.reset();
    this.fade = 0; this.ended = false; this.finished = false; this.pauseLeft = 0;
    this.pitchRatio = this.pitchTarget;
    this.needsPrime = true; this.floorIndex = -Infinity;
  }

  mapIndex(index) {
    if (this.loopEnd > this.loopStart && index >= this.loopEnd) return this.loopStart + ((index - this.loopStart) % (this.loopEnd - this.loopStart));
    return index;
  }

  /** Current source position in seconds (the content being heard now, which sits half a window behind the newest frame). */
  positionSeconds() {
    const a = this.anchors, half = this.size / 2;
    const target = this.strRead - half;
    let best = -1, bestStart = -Infinity, earliest = -1, earliestStart = Infinity;
    for (let i = 0; i < 32; i++) {
      const start = a.stretchStart[i];
      if (start < 0) continue;
      if (start <= target && start > bestStart) { bestStart = start; best = i; }
      if (start < earliestStart) { earliestStart = start; earliest = i; }
    }
    if (earliest < 0) return this.mapIndex(this.pos) / this.fs;
    if (best < 0) best = earliest, bestStart = earliestStart;
    const ratio = this.currentRatio();
    const unwrapped = a.sourcePos[best] + (target - bestStart) * ratio + half;
    return Math.max(0, this.mapIndex(unwrapped)) / this.fs;
  }

  currentRatio() { return this.tempo / this.pitchRatio; }

  /** Analysis and synthesis hops for the current settings (analysis hop never exceeds a quarter window). */
  hops() {
    const ratio = this.currentRatio();
    const quarter = this.size / 4;
    const hs = Math.max(32, Math.round(ratio > 1 ? quarter / ratio : quarter));
    return { hs, ha: hs * ratio };
  }

  /** Mix all sources into the analysis frame buffers starting at `start`. */
  fillFrame(start) {
    const { size, mixL, mixR } = this;
    mixL.fill(0); mixR.fill(0);
    const loopLength = this.loopEnd - this.loopStart;
    for (let s = 0; s < this.sources.length; s++) {
      const source = this.sources[s];
      this.gains[s] += (this.gainTargets[s] - this.gains[s]) * 0.5;
      const g = this.gains[s];
      if (g < 1e-5) continue;
      const left = source.channels[0], right = source.channels[1] ?? source.channels[0], scale = source.scale * g, len = left.length;
      for (let n = 0; n < size; n++) {
        let i = start + n;
        if (i < this.floorIndex) continue; // pre-roll must not leak audio from before the requested start
        if (loopLength > 0 && i >= this.loopEnd) i = this.loopStart + ((i - this.loopStart) % loopLength);
        if (i < 0 || i >= len) continue;
        mixL[n] += left[i] * scale; mixR[n] += right[i] * scale;
      }
    }
  }

  /**
   * Warm the overlap-add with frames that start before the requested position (with that earlier audio
   * silenced), then discard what they produced. Playback then starts at full level exactly at the position.
   */
  prime() {
    this.needsPrime = false;
    const { hs, ha } = this.hops();
    const frames = Math.max(0, Math.ceil(this.size / hs) - 1);
    const start = this.pos;
    this.floorIndex = start;
    this.pos = start - frames * ha;
    this.prevPos = Math.round(this.pos);
    for (let f = 0; f < frames; f++) this.produceFrame();
    this.floorIndex = -Infinity;
    this.strRead = this.strHead; // drop the warm-up output
    this.pos = Math.max(this.pos, start); // continue from the requested position
  }

  /** Produce one frame of stretched audio and append `hs` finished samples to the stretched stream. */
  produceFrame() {
    const { size, bins, reL, imL, reR, imR, window, fft } = this;
    const { hs, ha } = this.hops();
    const posInt = Math.round(this.pos);
    const actualHop = this.firstFrame ? ha : Math.max(1, posInt - this.prevPos);
    this.fillFrame(posInt);
    for (let n = 0; n < size; n++) { reL[n] = this.mixL[n] * window[n]; imL[n] = 0; reR[n] = this.mixR[n] * window[n]; imR[n] = 0; }
    fft.forward(reL, imL); fft.forward(reR, imR);

    const { mag, phi, prevPhi, psi, prevPsi, mur, mui, peaks } = this;
    let maxMag = 0;
    for (let k = 0; k < bins; k++) {
      const mr = reL[k] + reR[k], mi = imL[k] + imR[k];
      const m = Math.hypot(mr, mi);
      mag[k] = m; phi[k] = Math.atan2(mi, mr);
      if (m > 1e-12) { mur[k] = mr / m; mui[k] = mi / m; } else { mur[k] = 1; mui[k] = 0; }
      if (m > maxMag) maxMag = m;
    }

    if (this.firstFrame) {
      for (let k = 0; k < bins; k++) psi[k] = phi[k]; // first frame: keep the original phase
    } else {
      // Peaks in the mid spectrum
      let peakCount = 0;
      const floor = maxMag * 1e-4;
      for (let k = 1; k < bins - 1; k++) {
        const m = mag[k];
        if (m > floor && m > mag[k - 1] && m >= mag[k + 1] && (k < 2 || m > mag[k - 2]) && (k > bins - 3 || m >= mag[k + 2])) peaks[peakCount++] = k;
      }
      if (peakCount === 0) { for (let k = 0; k < bins; k++) psi[k] = prevPsi[k] + hs * ((TWO_PI * k) / size); }
      else {
        for (let p = 0; p < peakCount; p++) {
          const k = peaks[p];
          const omega = (TWO_PI * k) / size;
          let delta = phi[k] - prevPhi[k] - omega * actualHop;
          delta -= TWO_PI * Math.round(delta / TWO_PI);
          psi[k] = prevPsi[k] + hs * (omega + delta / actualHop);
          const lo = p === 0 ? 0 : Math.floor((peaks[p - 1] + k) / 2) + 1;
          const hi = p === peakCount - 1 ? bins - 1 : Math.floor((k + peaks[p + 1]) / 2);
          for (let j = lo; j <= hi; j++) if (j !== k) psi[j] = psi[k] + (phi[j] - phi[k]);
        }
      }
    }

    // Rebuild each channel with the linked phase, inverse transform, window and overlap-add.
    for (let k = 0; k < bins; k++) {
      const c = Math.cos(psi[k]), s = Math.sin(psi[k]);
      // Unit rotation = conj(mid unit) * e^{i psi}
      const rr = mur[k] * c + mui[k] * s, ri = mur[k] * s - mui[k] * c; // (mur - i*mui) * (c + i*s)
      const xl = reL[k], yl = imL[k], xr = reR[k], yr = imR[k];
      reL[k] = xl * rr - yl * ri; imL[k] = xl * ri + yl * rr;
      reR[k] = xr * rr - yr * ri; imR[k] = xr * ri + yr * rr;
      if (k > 0 && k < size / 2) { reL[size - k] = reL[k]; imL[size - k] = -imL[k]; reR[size - k] = reR[k]; imR[size - k] = -imR[k]; }
    }
    imL[0] = 0; imR[0] = 0; imL[size / 2] = 0; imR[size / 2] = 0;
    fft.inverse(reL, imL); fft.inverse(reR, imR);
    const scale = (hs / size) * (8 / 3);
    for (let n = 0; n < size; n++) { const w = window[n] * scale; this.olaL[n] += reL[n] * w; this.olaR[n] += reR[n] * w; }

    // Record where this frame sits in the stretched stream and source
    const a = this.anchors;
    a.stretchStart[a.head] = this.strHead; a.sourcePos[a.head] = this.pos; a.head = (a.head + 1) & 31;

    // The first hs samples are now complete. Low-pass when shifting up, then append.
    this.updateAntiAlias();
    for (let n = 0; n < hs; n++) {
      let l = this.olaL[n], r = this.olaR[n];
      if (this.filterRatio > 1.0001) { l = this.lowL[1].process(this.lowL[0].process(l)); r = this.lowR[1].process(this.lowR[0].process(r)); }
      const at = (this.strHead + n) & this.ringMask;
      this.strL[at] = l; this.strR[at] = r;
    }
    this.strHead += hs;
    this.olaL.copyWithin(0, hs); this.olaL.fill(0, size - hs);
    this.olaR.copyWithin(0, hs); this.olaR.fill(0, size - hs);

    for (let k = 0; k < bins; k++) { prevPhi[k] = phi[k]; prevPsi[k] = psi[k]; }
    this.prevPos = posInt;
    this.firstFrame = false;
    this.pos += ha;
    const limit = this.loopEnd > this.loopStart ? Infinity : this.length + size / 2;
    if (this.pos >= limit) this.finished = true;
  }

  updateAntiAlias() {
    const ratio = this.pitchRatio;
    if (ratio > 1.0001 && Math.abs(ratio - this.filterRatio) > 0.01) {
      const cutoff = 0.45 * this.fs / ratio;
      this.lowL[0].lowpass(this.fs, cutoff, 0.54); this.lowL[1].lowpass(this.fs, cutoff, 1.31);
      this.lowR[0].lowpass(this.fs, cutoff, 0.54); this.lowR[1].lowpass(this.fs, cutoff, 1.31);
    }
    this.filterRatio = ratio > 1.0001 ? ratio : 0;
  }

  /** Fill `frames` output samples. Silent while paused or finished. */
  render(outL, outR, frames) {
    for (let i = 0; i < frames; i++) { outL[i] = 0; outR[i] = 0; }
    if (!this.playing || !this.sources.length) return;
    if (this.needsPrime) this.prime();
    const ring = this.ringMask;
    for (let i = 0; i < frames; i++) {
      this.pitchRatio += (this.pitchTarget - this.pitchRatio) * 0.002;
      const need = this.strRead + this.pitchRatio + 3;
      while (this.strHead < need && !this.finished) this.produceFrame();
      if (this.strHead < need) { // finished and drained
        if (!this.ended) { this.ended = true; }
        this.playing = false;
        return;
      }
      const base = Math.floor(this.strRead), t = this.strRead - base;
      const i0 = (base - 1) & ring, i1 = base & ring, i2 = (base + 1) & ring, i3 = (base + 2) & ring;
      const hermite = (ys0, ys1, ys2, ys3) => {
        const c0 = ys1, c1 = 0.5 * (ys2 - ys0), c2 = ys0 - 2.5 * ys1 + 2 * ys2 - 0.5 * ys3, c3 = 0.5 * (ys3 - ys0) + 1.5 * (ys1 - ys2);
        return ((c3 * t + c2) * t + c1) * t + c0;
      };
      this.master += (this.masterTarget - this.master) * 0.002;
      const f = this.fade < this.fadeSamples ? this.fade++ / this.fadeSamples : 1;
      let gain = this.master * f;
      if (this.pauseLeft > 0) { gain *= this.pauseLeft / this.pauseTotal; if (--this.pauseLeft === 0) { this.playing = false; outL[i] = 0; outR[i] = 0; this.strRead += this.pitchRatio; return; } }
      outL[i] = hermite(this.strL[i0], this.strL[i1], this.strL[i2], this.strL[i3]) * gain;
      outR[i] = hermite(this.strR[i0], this.strR[i1], this.strR[i2], this.strR[i3]) * gain;
      this.strRead += this.pitchRatio;
    }
  }
}

if (typeof AudioWorkletProcessor !== "undefined" && typeof registerProcessor === "function") {
  class EnvStretchProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.engine = new StretchEngine(sampleRate);
      this.blocks = 0;
      this.reportEvery = Math.max(1, Math.round(sampleRate / 128 / 20));
      this.wasPlaying = false;
      this.port.onmessage = (event) => {
        const m = event.data || {};
        const e = this.engine;
        if (m.type === "load") { e.load(m.sources); this.port.postMessage({ type: "loaded", length: e.length, sampleRate }); }
        else if (m.type === "params") e.setParams(m.params || {});
        else if (m.type === "gains") { e.setGains(m.gains || []); if (m.master !== undefined) e.setMaster(m.master); }
        else if (m.type === "loop") e.setLoop(m.start, m.end);
        else if (m.type === "seek") e.seek(m.seconds);
        else if (m.type === "play") e.play();
        else if (m.type === "pause") e.pause();
        else if (m.type === "dispose") this.dead = true;
      };
      this.port.postMessage({ type: "ready", sampleRate });
    }

    process(inputs, outputs) {
      if (this.dead) return false;
      const out = outputs[0];
      if (!out || !out.length) return true;
      const left = out[0], right = out[1] || out[0];
      const frames = left.length;
      this.engine.render(left, right, frames);
      if (out[1] === undefined) { /* mono output already holds the left channel */ }
      if (++this.blocks % this.reportEvery === 0 || (this.wasPlaying && !this.engine.playing)) {
        this.port.postMessage({ type: "position", seconds: this.engine.positionSeconds(), playing: this.engine.playing });
      }
      if (this.engine.ended) { this.engine.ended = false; this.port.postMessage({ type: "ended" }); }
      this.wasPlaying = this.engine.playing;
      return true;
    }
  }
  registerProcessor("env-stretch", EnvStretchProcessor);
}
