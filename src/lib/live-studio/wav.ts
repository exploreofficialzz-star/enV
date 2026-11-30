/** Lossless WAV encoding and the main-thread side of the PCM capture worklet. */

export type WavBitDepth = 16 | 24 | 32;

export const PCM_RECORDER_WORKLET_URL = "/worklets/env-pcm-recorder.js";
export const PCM_RECORDER_PROCESSOR = "env-pcm-recorder";

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/** Deterministic triangular dither so 16-bit exports are reproducible and testable. */
function ditherGenerator(seed = 0x9e3779b9) {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return () => next() - next();
}

/**
 * Encode planar float channels as a canonical RIFF/WAVE file.
 * 16-bit and 24-bit are integer PCM (16-bit gets TPDF dither); 32-bit is IEEE float.
 */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number, bitDepth: WavBitDepth = 24): ArrayBuffer {
  if (!channels.length) throw new Error("At least one audio channel is required.");
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 384000) throw new Error("Sample rate is out of range.");
  const frames = channels[0]!.length;
  for (const channel of channels) if (channel.length !== frames) throw new Error("All channels must have the same length.");
  const channelCount = channels.length;
  const bytesPerSample = bitDepth / 8;
  const dataBytes = frames * channelCount * bytesPerSample;
  if (dataBytes > 0xfffffff0 - 44) throw new Error("This recording is too long for a single WAV file.");
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, bitDepth === 32 ? 3 : 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * bytesPerSample, true);
  view.setUint16(32, channelCount * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  const dither = bitDepth === 16 ? ditherGenerator() : null;
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (let c = 0; c < channelCount; c++) {
      const raw = channels[c]![frame] ?? 0;
      const sample = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
      if (bitDepth === 32) {
        view.setFloat32(offset, sample, true);
      } else if (bitDepth === 24) {
        const value = Math.round(sample * 8388607);
        view.setUint8(offset, value & 0xff);
        view.setUint8(offset + 1, (value >> 8) & 0xff);
        view.setUint8(offset + 2, (value >> 16) & 0xff);
      } else {
        const noise = dither ? dither() / 32768 : 0;
        view.setInt16(offset, Math.max(-32768, Math.min(32767, Math.round((sample + noise) * 32767))), true);
      }
      offset += bytesPerSample;
    }
  }
  return buffer;
}

export function peakDbfs(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) for (let i = 0; i < channel.length; i++) { const v = Math.abs(channel[i] ?? 0); if (v > peak) peak = v; }
  return 20 * Math.log10(Math.max(peak, 1e-9));
}

/** Drop the first `frames` samples of every channel (used to remove known processing latency). */
export function trimLeadingFrames(channels: readonly Float32Array[], frames: number): Float32Array[] {
  const drop = Math.max(0, Math.min(Math.floor(frames), channels[0]?.length ?? 0));
  return channels.map((channel) => channel.slice(drop));
}

export function concatChunks(chunks: ReadonlyArray<readonly Float32Array[]>, channelCount: number): Float32Array[] {
  const total = chunks.reduce((sum, chunk) => sum + (chunk[0]?.length ?? 0), 0);
  const out = Array.from({ length: channelCount }, () => new Float32Array(total));
  let offset = 0;
  for (const chunk of chunks) {
    const length = chunk[0]?.length ?? 0;
    for (let c = 0; c < channelCount; c++) out[c]!.set(chunk[Math.min(c, chunk.length - 1)] ?? new Float32Array(length), offset);
    offset += length;
  }
  return out;
}

export interface PcmCapture {
  /** Stop capturing and return the complete take. */
  stop(): Promise<{ channels: Float32Array[]; sampleRate: number }>;
  /** Frames captured so far (approximate; updates as chunks arrive). */
  readonly capturedFrames: number;
  dispose(): void;
}

const loadedContexts = new WeakSet<object>();

/**
 * Tap `source` with the PCM recorder worklet. Throws when AudioWorklet is unavailable so callers can
 * continue with the compressed MediaRecorder track only.
 */
export async function startPcmCapture(context: BaseAudioContext, source: AudioNode, channels: 1 | 2 = 1): Promise<PcmCapture> {
  if (typeof AudioWorkletNode === "undefined" || !context.audioWorklet) throw new Error("Lossless capture needs AudioWorklet support.");
  if (!loadedContexts.has(context)) {
    await context.audioWorklet.addModule(PCM_RECORDER_WORKLET_URL);
    loadedContexts.add(context);
  }
  const node = new AudioWorkletNode(context, PCM_RECORDER_PROCESSOR, {
    numberOfInputs: 1, numberOfOutputs: 1, channelCount: channels, channelCountMode: "explicit", outputChannelCount: [channels], processorOptions: { channels },
  });
  const silent = context.createGain();
  silent.gain.value = 0;
  source.connect(node);
  node.connect(silent).connect(context.destination);
  const chunks: Float32Array[][] = [];
  let frames = 0;
  let finish: (() => void) | null = null;
  node.port.onmessage = (event: MessageEvent) => {
    const message = (event.data ?? {}) as { type?: string; channels?: Float32Array[] };
    if (message.type === "chunk" && message.channels) {
      chunks.push(message.channels);
      frames += message.channels[0]?.length ?? 0;
    } else if (message.type === "done") finish?.();
  };
  const dispose = () => {
    try { source.disconnect(node); } catch { /* Already disconnected. */ }
    try { node.disconnect(); silent.disconnect(); node.port.onmessage = null; } catch { /* Already disposed. */ }
  };
  return {
    get capturedFrames() { return frames; },
    stop: () => new Promise((resolve) => {
      const complete = () => { dispose(); resolve({ channels: concatChunks(chunks, channels), sampleRate: context.sampleRate }); };
      finish = complete;
      node.port.postMessage({ type: "stop" });
      setTimeout(complete, 1500);
    }),
    dispose,
  };
}
