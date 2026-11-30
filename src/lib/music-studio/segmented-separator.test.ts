import test from "node:test";
import assert from "node:assert/strict";
import { SeparationCanceledError, planSegments, separateSegmented, separatorWorkingSetBytes, type SegmentRunner } from "./segmented-separator.ts";

function rng(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 - 0.5; }; }
const noYield = async () => undefined;

/** A stand-in "model": stem 0 = the mix, stem 1 = half the mix, stem 2 = the left channel into both, per segment. */
function fakeModel(segment: number, channels: number, stems: number, perSegment?: (input: Float32Array, out: Float32Array) => void): SegmentRunner {
  return async (input) => {
    const out = new Float32Array(stems * channels * segment);
    for (let s = 0; s < stems; s++) for (let c = 0; c < channels; c++) for (let i = 0; i < segment; i++) out[(s * channels + c) * segment + i] = input[c * segment + i]! * (s === 1 ? 0.5 : 1);
    perSegment?.(input, out);
    return out;
  };
}

async function run(total: number, segment: number, overlap: number, channelCount = 2, stems = 3, runner?: SegmentRunner) {
  const r = rng(total + segment);
  const channels = Array.from({ length: channelCount }, () => Float32Array.from({ length: total }, () => r()));
  const results = Array.from({ length: stems }, () => Array.from({ length: channelCount }, () => new Float32Array(total).fill(Number.NaN)));
  const writes = Array.from({ length: stems }, () => Array.from({ length: channelCount }, () => new Uint8Array(total)));
  await separateSegmented({
    channels, segmentSamples: segment, overlapSamples: overlap, stemCount: stems, yieldToEventLoop: noYield,
    runSegment: runner ?? fakeModel(segment, channelCount, stems),
    emit: (stem, channel, start, data) => { results[stem]![channel]!.set(data, start); for (let i = 0; i < data.length; i++) writes[stem]![channel]![start + i]!++; },
  });
  return { channels, results, writes };
}

test("segment plan covers the track once, ends exactly at the end and ramps only inside", () => {
  for (const [total, segment, overlap] of [[100, 40, 10], [95, 40, 10], [93, 40, 10], [40, 40, 10], [39, 40, 10], [1, 40, 10], [1000, 64, 16], [343980, 343980, 85995], [1_000_000, 343980, 85995]]) {
    const plan = planSegments(total, segment, overlap);
    assert.ok(plan.length >= 1);
    assert.equal(plan[0]!.start, 0);
    assert.equal(plan[0]!.rampIn, false);
    assert.equal(plan.at(-1)!.rampOut, false);
    assert.equal(plan.at(-1)!.start + plan.at(-1)!.length, total);
    for (let i = 1; i < plan.length; i++) {
      assert.equal(plan[i]!.start - plan[i - 1]!.start, segment - overlap);
      assert.ok(plan[i]!.start < total && plan[i - 1]!.start + segment > plan[i]!.start, "segments must overlap");
    }
  }
  assert.deepEqual(planSegments(0, 40, 10), []);
  assert.throws(() => planSegments(10, 2, 0), /at least 4/);
  assert.throws(() => planSegments(10, 40, 25), /Overlap/);
  assert.throws(() => planSegments(-1, 40, 10), /non-negative/);
});

test("a stand-in model is reconstructed exactly for awkward track lengths, mono and stereo", async () => {
  for (const [total, segment, overlap] of [[100, 40, 10], [95, 40, 10], [37, 40, 10], [40, 40, 10], [1, 40, 10], [999, 64, 16], [5000, 128, 32], [1234, 100, 0]]) {
    for (const channelCount of [1, 2]) {
      const { channels, results, writes } = await run(total, segment, overlap, channelCount);
      for (let c = 0; c < channelCount; c++) {
        for (let i = 0; i < total; i++) {
          assert.ok(Math.abs(results[0]![c]![i]! - channels[c]![i]!) < 1e-6, `stem 0 mismatch at ${i} (${total}/${segment}/${overlap})`);
          assert.ok(Math.abs(results[1]![c]![i]! - channels[c]![i]! * 0.5) < 1e-6, `stem 1 mismatch at ${i}`);
        }
      }
      for (const stem of writes) for (const channel of stem) assert.ok(channel.every((count) => count === 1), `every sample must be emitted exactly once (${total}/${segment}/${overlap})`);
    }
  }
});

test("model errors at segment edges are blended away instead of producing clicks", async () => {
  const segment = 400, overlap = 100, total = 3000;
  // The model "forgets" the outer 20 samples of every segment (a typical edge artefact).
  const lossy = fakeModel(segment, 1, 1, (_input, out) => { for (let i = 0; i < 20; i++) { out[i] = 0; out[segment - 1 - i] = 0; } });
  const { channels, results } = await run(total, segment, overlap, 1, 1, lossy);
  let worstError = 0;
  // Inside the track the lost 20 samples fall in ramps of at most 20/101 weight, so the error is bounded by that share of the signal.
  for (let i = 20; i < total - 20; i++) worstError = Math.max(worstError, Math.abs(results[0]![0]![i]! - channels[0]![i]!));
  assert.ok(worstError <= (20 / 101) * 0.5 + 1e-6, `edge damage ${worstError} exceeds the ramp-weight bound`);
  // Without blending (hard concatenation) the same model would lose whole 20-sample stretches (error up to 0.5).
  let hardWorst = 0;
  for (let i = 20; i < total - 20; i++) { const inEdge = (i % (segment - overlap)) < 20; if (inEdge) hardWorst = Math.max(hardWorst, Math.abs(channels[0]![i]!)); }
  assert.ok(hardWorst > worstError * 2, "blending should be clearly better than hard concatenation");
});

test("progress is monotonic, cancel stops the run and bad model output is rejected", async () => {
  const total = 1000, segment = 100, overlap = 20;
  const channels = [new Float32Array(total).fill(0.1)];
  const progress: number[] = [];
  await separateSegmented({ channels, segmentSamples: segment, overlapSamples: overlap, stemCount: 1, yieldToEventLoop: noYield, runSegment: fakeModel(segment, 1, 1), emit: () => undefined, onProgress: (f) => progress.push(f) });
  assert.ok(progress.length > 5);
  for (let i = 1; i < progress.length; i++) assert.ok(progress[i]! > progress[i - 1]!);
  assert.equal(progress.at(-1), 1);

  let calls = 0, cancel = false;
  await assert.rejects(separateSegmented({
    channels, segmentSamples: segment, overlapSamples: overlap, stemCount: 1, yieldToEventLoop: noYield, emit: () => undefined,
    runSegment: async (input) => { calls++; if (calls === 3) cancel = true; return fakeModel(segment, 1, 1)(input); }, isCanceled: () => cancel,
  }), SeparationCanceledError);
  assert.ok(calls <= 4);

  await assert.rejects(separateSegmented({ channels, segmentSamples: segment, overlapSamples: overlap, stemCount: 2, yieldToEventLoop: noYield, emit: () => undefined, runSegment: async () => new Float32Array(10) }), /returned 10 values but 200 were expected/);
  await assert.rejects(separateSegmented({ channels: [new Float32Array(5), new Float32Array(6)], segmentSamples: 40, overlapSamples: 10, stemCount: 1, runSegment: async () => new Float32Array(80), emit: () => undefined }), /same length/);
  await separateSegmented({ channels: [new Float32Array(0)], segmentSamples: 40, overlapSamples: 10, stemCount: 1, runSegment: async () => { throw new Error("must not run"); }, emit: () => undefined });
});

test("memory use does not grow with track length", async () => {
  const segment = 2048, overlap = 512;
  assert.equal(separatorWorkingSetBytes(segment, 4, 2), 4 * segment * (4 * 2 + 2 + 1));
  assert.equal(separatorWorkingSetBytes(343980, 4, 2), 4 * 343980 * 11, "about 15 MB for the real model, independent of length");
  // Count the largest array the engine hands to the model: it is always one segment, never the whole track.
  let largestInput = 0;
  const total = 400_000;
  await separateSegmented({
    channels: [new Float32Array(total), new Float32Array(total)], segmentSamples: segment, overlapSamples: overlap, stemCount: 2, yieldToEventLoop: noYield, emit: () => undefined,
    runSegment: async (input) => { largestInput = Math.max(largestInput, input.length); return new Float32Array(2 * 2 * segment); },
  });
  assert.equal(largestInput, 2 * segment);
});
