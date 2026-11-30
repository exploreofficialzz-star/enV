import test from "node:test";
import assert from "node:assert/strict";
import { activeLyrics, hasTimestamps, parseLyrics, scheduleEvenly } from "./lyrics.ts";

test("LRC lines with several stamps are expanded, sorted and metadata ignored", () => {
  const lines = parseLyrics("[ar:Someone]\n[ti:Song]\n[00:12.50]Second line\n[00:05.00][00:30.00]Chorus\n[01:02]Last");
  assert.deepEqual(lines.map((line) => [line.time, line.text]), [[5, "Chorus"], [12.5, "Second line"], [30, "Chorus"], [62, "Last"]]);
  assert.equal(hasTimestamps(lines), true);
});

test("plain lyrics become untimed lines and can be scheduled evenly", () => {
  const lines = parseLyrics("Line one\r\n\r\nLine two\nLine three");
  assert.equal(lines.length, 3);
  assert.equal(hasTimestamps(lines), false);
  const scheduled = scheduleEvenly(lines, 4, 2);
  assert.deepEqual(scheduled.map((line) => line.time), [2, 6, 10]);
  assert.deepEqual(scheduleEvenly(lines, Number.NaN).map((line) => line.time), [0, 4, 8]);
  assert.equal(scheduleEvenly(lines, 0)[1]!.time, 0.5);
});

test("active line tracks the take clock with progress, previous and next", () => {
  const lines = scheduleEvenly(parseLyrics("A\nB\nC"), 4, 1);
  assert.equal(activeLyrics(lines, 0).current, "");
  assert.equal(activeLyrics(lines, 0).next, "A");
  const mid = activeLyrics(lines, 7);
  assert.equal(mid.index, 1);
  assert.equal(mid.previous, "A");
  assert.equal(mid.current, "B");
  assert.equal(mid.next, "C");
  assert.ok(Math.abs(mid.progress - 0.5) < 1e-9);
  assert.equal(activeLyrics(lines, 500).current, "C");
  assert.equal(activeLyrics([], 3).index, -1);
  assert.equal(activeLyrics(lines, Number.NaN).index, -1);
});

test("oversized lyric input is capped", () => {
  const huge = Array.from({ length: 5000 }, (_, i) => `line ${i}`).join("\n");
  assert.ok(parseLyrics(huge).length <= 400);
});
