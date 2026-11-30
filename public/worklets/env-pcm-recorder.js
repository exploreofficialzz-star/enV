// @ts-nocheck
/**
 * enV PCM recorder — AudioWorklet that captures raw float samples with no codec in the way.
 * Chunks are posted to the main thread as transferable Float32Arrays, so long takes never block the UI.
 * The node produces silent output so the browser keeps pulling audio through it.
 */

export class PcmChunker {
  constructor(channels, chunkFrames = 4096) {
    this.channels = Math.max(1, Math.min(2, channels | 0));
    this.chunkFrames = chunkFrames;
    this.buffers = Array.from({ length: this.channels }, () => new Float32Array(chunkFrames));
    this.filled = 0;
    this.totalFrames = 0;
  }

  /** @param {Float32Array[]} input channel arrays for one render quantum. Returns completed chunks (arrays of Float32Array per channel). */
  push(input) {
    const completed = [];
    const length = input[0] ? input[0].length : 128;
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < this.channels; c++) {
        const source = input[Math.min(c, input.length - 1)];
        this.buffers[c][this.filled] = source ? source[i] : 0;
      }
      this.filled++;
      this.totalFrames++;
      if (this.filled === this.chunkFrames) {
        completed.push(this.buffers);
        this.buffers = Array.from({ length: this.channels }, () => new Float32Array(this.chunkFrames));
        this.filled = 0;
      }
    }
    return completed;
  }

  flush() {
    if (this.filled === 0) return null;
    const out = this.buffers.map((buffer) => buffer.slice(0, this.filled));
    this.buffers = Array.from({ length: this.channels }, () => new Float32Array(this.chunkFrames));
    this.filled = 0;
    return out;
  }
}

if (typeof AudioWorkletProcessor !== "undefined" && typeof registerProcessor === "function") {
  class EnvPcmRecorder extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const channels = (options && options.processorOptions && options.processorOptions.channels) || 1;
      this.chunker = new PcmChunker(channels);
      this.recording = true;
      this.port.onmessage = (event) => {
        const message = event.data || {};
        if (message.type === "stop") {
          this.recording = false;
          const tail = this.chunker.flush();
          if (tail) this.port.postMessage({ type: "chunk", channels: tail }, tail.map((a) => a.buffer));
          this.port.postMessage({ type: "done", totalFrames: this.chunker.totalFrames });
        }
      };
      this.port.postMessage({ type: "ready" });
    }

    process(inputs) {
      if (!this.recording) return false;
      const input = inputs[0];
      if (input && input.length) {
        for (const chunk of this.chunker.push(input)) this.port.postMessage({ type: "chunk", channels: chunk }, chunk.map((a) => a.buffer));
      }
      return true;
    }
  }
  registerProcessor("env-pcm-recorder", EnvPcmRecorder);
}
