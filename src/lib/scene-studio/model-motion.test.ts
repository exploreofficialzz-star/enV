import test from "node:test";
import assert from "node:assert/strict";
import { chooseModelMotion } from "./model-motion.ts";

test("a model's matching authored clip is preferred", () => {
  assert.deepEqual(chooseModelMotion(["Armature|Idle", "Armature|Walk"], "Walk", true), {
    source: "model-clip", clipName: "Armature|Walk",
  });
});

test("when a requested clip is missing, a compatible rig uses the shared pose path", () => {
  assert.deepEqual(chooseModelMotion(["Dance"], "Run", true), { source: "shared-pose" });
});

test("when no retargeter is possible, a model with unrelated clips never stays frozen", () => {
  assert.deepEqual(chooseModelMotion(["Dance", "Jump"], "Run", false), {
    source: "model-clip-fallback", clipName: "Dance",
  });
});

test("a rig with no clips and no compatible driver goes to the built-in character", () => {
  assert.deepEqual(chooseModelMotion([], "Walk", false), { source: "built-in" });
});

test("a compatible humanoid prefers the requested shared action over an unrelated idle clip", () => {
  assert.deepEqual(chooseModelMotion(["Idle_Neutral", "Dance"], "Run", true), {
    source: "shared-pose",
  });
});

test("without a compatible rig, a real idle clip is the model-safe fallback", () => {
  assert.deepEqual(chooseModelMotion(["Idle_Neutral", "Dance"], "Run", false), {
    source: "model-clip-fallback", clipName: "Idle_Neutral",
  });
});
