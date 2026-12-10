import test from "node:test";
import assert from "node:assert/strict";
import { assertCompleteSpeechAudio, assertRequiredAudioMix, MAX_SCENE_SPEECH_BUDGET_MS, speechBudgetForLines } from "./voice.ts";

const line = (text: string) => ({ speaker: "narrator", text, start: 0, end: 1 });

test("scene speech budget does not cancel a valid long single-line synthesis at 60 seconds", () => {
  const budget = speechBudgetForLines([line("x".repeat(120))]);
  assert.ok(budget > 60_000);
  assert.ok(budget >= 60_000 + 120 * 120);
});

test("scene speech budget scales for multiple lines and has a hard ceiling", () => {
  const one = speechBudgetForLines([line("Hello.")]);
  const thirteen = speechBudgetForLines(Array.from({ length: 13 }, () => line("A spoken dialogue line.")));
  const huge = speechBudgetForLines(Array.from({ length: 100 }, () => line("x".repeat(5000))));
  assert.ok(thirteen > one);
  assert.equal(huge, MAX_SCENE_SPEECH_BUDGET_MS);
});

test("the final audio mix cannot be empty when dialogue or sound was requested", () => {
  assert.doesNotThrow(() => assertRequiredAudioMix(false, false));
  assert.doesNotThrow(() => assertRequiredAudioMix(true, true));
  assert.throws(() => assertRequiredAudioMix(true, false), /final audio mix contains no audible samples.*No mute video was exported/i);
});

test("voice-enabled video export rejects every missing or silent dialogue line", () => {
  assert.doesNotThrow(() => assertCompleteSpeechAudio(13, 13));
  assert.throws(() => assertCompleteSpeechAudio(13, 0, [], "the worker did not finish"), /failed for 13 of 13.*No video was exported.*worker did not finish/i);
  assert.throws(() => assertCompleteSpeechAudio(13, 13, [2, 8]), /failed for 2 of 13/i);
  assert.throws(() => assertCompleteSpeechAudio(13, 11, [2]), /failed for 3 of 13/i);
});
