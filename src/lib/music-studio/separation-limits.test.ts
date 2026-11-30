import test from "node:test";
import assert from "node:assert/strict";
import { browserSeparationLimitSeconds, estimateBrowserSeparationWorkingSetBytes } from "../engines/audio-studio.ts";
import { streamingBytesPerSample, streamingSeparationLimitSeconds, streamingSeparationWorkingSetBytes } from "./separation-limits.ts";

test("the streaming engine fits longer tracks in the same memory budget as the old policy", () => {
  assert.equal(streamingBytesPerSample(4), 48);
  assert.equal(streamingBytesPerSample(6), 64);
  for (const [memory, mobile] of [[undefined, true], [undefined, false], [4, true], [4, false], [8, true], [8, false], [16, false], [32, true], [32, false]] as const) {
    const older = browserSeparationLimitSeconds(memory, mobile);
    const newer = streamingSeparationLimitSeconds(memory, mobile);
    assert.ok(newer > older, `${memory}/${mobile}: ${newer} should exceed ${older}`);
    assert.equal(newer % 5, 0);
    // Same memory budget: the new working set at the new limit must not exceed the old working set at the old limit.
    const budget = estimateBrowserSeparationWorkingSetBytes(older) - 166_000_000;
    const used = streamingSeparationWorkingSetBytes(newer, 44100, 0, 4, 0) ;
    assert.ok(used <= budget * 1.001, `${memory}/${mobile}: uses ${used} of ${budget}`);
  }
  assert.deepEqual([streamingSeparationLimitSeconds(undefined, true), streamingSeparationLimitSeconds(undefined, false), streamingSeparationLimitSeconds(8, false), streamingSeparationLimitSeconds(32, false)], [95, 140, 190, 380]);
  assert.ok(streamingSeparationLimitSeconds(8, false, 6) < streamingSeparationLimitSeconds(8, false, 4), "more stems need more memory");
});

test("working-set estimate grows with duration, includes the model and rejects invalid input", () => {
  const short = streamingSeparationWorkingSetBytes(60), long = streamingSeparationWorkingSetBytes(120);
  assert.ok(short > 166_000_000 && long > short);
  assert.ok(long < estimateBrowserSeparationWorkingSetBytes(120), "streaming must need less than the old engine for the same track");
  assert.throws(() => streamingSeparationWorkingSetBytes(-1), /Duration/);
});
