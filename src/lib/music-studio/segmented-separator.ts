/**
 * Streaming overlap-add engine for fixed-length stem-separation models (Demucs-style).
 *
 * The model sees one fixed-size segment at a time. Neighbouring segments overlap and are blended with
 * complementary linear ramps, so every output sample has total weight exactly 1. Each stretch of the
 * result is finalised and handed to `emit` as soon as the last segment that touches it is done, so memory
 * stays constant (about nine segment-sized arrays) no matter how long the track is. Stems are written
 * straight into their destination, with no whole-song accumulators and no weight array.
 */

export interface SegmentPlan {
  index: number;
  /** First sample of the segment in the track. */
  start: number;
  /** Samples of the track covered by this segment (shorter than the model length for the final one). */
  length: number;
  rampIn: boolean;
  rampOut: boolean;
}

export function planSegments(totalSamples: number, segmentSamples: number, overlapSamples: number): SegmentPlan[] {
  if (!Number.isInteger(totalSamples) || totalSamples < 0) throw new Error("Track length must be a non-negative whole number of samples.");
  if (!Number.isInteger(segmentSamples) || segmentSamples < 4) throw new Error("Segment length must be a whole number of at least 4 samples.");
  if (!Number.isInteger(overlapSamples) || overlapSamples < 0 || overlapSamples * 2 > segmentSamples) throw new Error("Overlap must be between 0 and half the segment length.");
  if (totalSamples === 0) return [];
  const stride = segmentSamples - overlapSamples;
  const starts: number[] = [];
  for (let start = 0; start < totalSamples; start += stride) {
    starts.push(start);
    // A segment that already reaches the end of the track is the last one.
    if (start + segmentSamples >= totalSamples) break;
  }
  return starts.map((start, index) => ({
    index,
    start,
    length: Math.min(segmentSamples, totalSamples - start),
    rampIn: index > 0,
    rampOut: index < starts.length - 1,
  }));
}

/** Input is planar `channels x segmentSamples`; output is planar `stems x channels x segmentSamples`. */
export type SegmentRunner = (planarInput: Float32Array) => Promise<Float32Array>;

/** Receives finished audio for one stem channel. `data` is only valid during the call; copy it if needed. */
export type StemSink = (stem: number, channel: number, startSample: number, data: Float32Array) => void;

export interface SeparateOptions {
  /** Planar input channels (mono or stereo), all the same length. */
  channels: readonly Float32Array[];
  segmentSamples: number;
  overlapSamples: number;
  stemCount: number;
  runSegment: SegmentRunner;
  emit: StemSink;
  onProgress?: (fraction: number, segmentsDone: number, segmentsTotal: number) => void;
  isCanceled?: () => boolean;
  /** Called between segments so the page stays responsive. Defaults to a macrotask yield. */
  yieldToEventLoop?: () => Promise<void>;
}

export class SeparationCanceledError extends Error {
  constructor() { super("Separation canceled."); this.name = "SeparationCanceledError"; }
}

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function separateSegmented(options: SeparateOptions): Promise<void> {
  const { channels, segmentSamples, overlapSamples, stemCount, runSegment, emit } = options;
  if (!channels.length) throw new Error("At least one audio channel is required.");
  if (!Number.isInteger(stemCount) || stemCount < 1) throw new Error("Stem count must be a positive whole number.");
  const total = channels[0]!.length;
  for (const channel of channels) if (channel.length !== total) throw new Error("All input channels must have the same length.");
  const plan = planSegments(total, segmentSamples, overlapSamples);
  if (!plan.length) return;
  const channelCount = channels.length;
  const stride = segmentSamples - overlapSamples;
  const rampDenominator = overlapSamples + 1;

  // Rolling accumulators: one array per stem channel, covering the current segment only.
  const accumulators: Float32Array[] = Array.from({ length: stemCount * channelCount }, () => new Float32Array(segmentSamples));
  const input = new Float32Array(channelCount * segmentSamples);
  const window = new Float32Array(segmentSamples);
  const yieldNow = options.yieldToEventLoop ?? defaultYield;

  for (const segment of plan) {
    if (options.isCanceled?.()) throw new SeparationCanceledError();
    // Build this segment's input, zero-padding past the end of the track.
    input.fill(0);
    for (let c = 0; c < channelCount; c++) input.set(channels[c]!.subarray(segment.start, segment.start + segment.length), c * segmentSamples);

    const output = await runSegment(input);
    const expected = stemCount * channelCount * segmentSamples;
    if (!output || output.length < expected) {
      throw new Error(`The separation model returned ${output ? output.length : 0} values but ${expected} were expected (${stemCount} stems x ${channelCount} channels x ${segmentSamples} samples). Separation stopped instead of exporting broken audio.`);
    }
    if (options.isCanceled?.()) throw new SeparationCanceledError();

    // Complementary linear ramps over the overlaps; the very start and end of the track are not ramped.
    window.fill(1);
    if (segment.rampIn) for (let i = 0; i < overlapSamples; i++) window[i] = (i + 1) / rampDenominator;
    if (segment.rampOut) for (let i = 0; i < overlapSamples; i++) window[segmentSamples - 1 - i] = (i + 1) / rampDenominator;

    for (let s = 0; s < stemCount; s++) {
      for (let c = 0; c < channelCount; c++) {
        const target = accumulators[s * channelCount + c]!;
        const base = (s * channelCount + c) * segmentSamples;
        for (let i = 0; i < segment.length; i++) target[i] = target[i]! + output[base + i]! * window[i]!;
      }
    }

    // Everything before the next segment starts is now final.
    const emitLength = segment.rampOut ? stride : segment.length;
    for (let s = 0; s < stemCount; s++) {
      for (let c = 0; c < channelCount; c++) emit(s, c, segment.start, accumulators[s * channelCount + c]!.subarray(0, emitLength));
    }
    if (segment.rampOut) {
      for (const accumulator of accumulators) {
        accumulator.copyWithin(0, stride);
        accumulator.fill(0, segmentSamples - stride);
      }
    }
    options.onProgress?.((segment.index + 1) / plan.length, segment.index + 1, plan.length);
    await yieldNow();
  }
}

/** Rough bytes of memory the engine itself holds, independent of track length. */
export function separatorWorkingSetBytes(segmentSamples: number, stemCount: number, channelCount = 2): number {
  return 4 * segmentSamples * (stemCount * channelCount + channelCount + 1);
}
