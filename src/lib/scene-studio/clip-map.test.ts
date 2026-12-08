import test from "node:test";
import assert from "node:assert/strict";
import { CLIP_WORDS, builtInClip, clipCoverage, clipLabel, clipWords, pickClipName, pickRequestedClipName } from "./clip-map.ts";
import { CLIP_NAMES } from "./character-poses.ts";

const QUATERNIUS_STYLE = ["CharacterArmature|Idle", "CharacterArmature|Walk", "CharacterArmature|Run", "CharacterArmature|Wave", "CharacterArmature|Sit_Idle", "CharacterArmature|Death"];

test("names are split into words: armature prefix dropped, camelCase and digits separate", () => {
  assert.equal(clipLabel("CharacterArmature|Walk"), "Walk");
  assert.equal(clipLabel("Armature/Run"), "Run");
  assert.equal(clipLabel("rig:Idle_Neutral"), "Idle_Neutral");
  assert.equal(clipLabel("Plain"), "Plain");
  assert.deepEqual(clipWords("WalkCycle01"), ["walk", "cycle"]);
  assert.deepEqual(clipWords("Sit_Idle"), ["sit", "idle"]);
  assert.deepEqual(clipWords("HumanArmature|Run-Fast"), ["run", "fast"]);
  assert.deepEqual(clipWords("   "), []);
  assert.deepEqual(clipWords("123"), []);
});

test("the word lists cover exactly the eight clips and no word means two clips", () => {
  assert.deepEqual(Object.keys(CLIP_WORDS).sort(), [...CLIP_NAMES].sort());
  const owner = new Map<string, string>();
  for (const [clip, words] of Object.entries(CLIP_WORDS)) {
    assert.ok(words.includes(clip.toLowerCase()), `${clip} lists its own name`);
    for (const w of words) {
      assert.equal(w, w.toLowerCase());
      assert.equal(owner.get(w), undefined, `"${w}" is listed for both ${owner.get(w)} and ${clip}`);
      owner.set(w, clip);
    }
  }
});

test("builtInClip finds the engine's clip for any capitals or prefix", () => {
  assert.equal(builtInClip("walk"), "Walk");
  assert.equal(builtInClip("SIT"), "Sit");
  assert.equal(builtInClip("CharacterArmature|Run"), "Run");
  assert.equal(builtInClip("Dance"), undefined);
  assert.equal(builtInClip(""), undefined);
});

test("a pack's own spelling is found for each built-in clip request", () => {
  const pick = (w?: string) => pickClipName(QUATERNIUS_STYLE, w);
  assert.equal(pick("Idle"), "CharacterArmature|Idle");
  assert.equal(pick("walk"), "CharacterArmature|Walk");
  assert.equal(pick("RUN"), "CharacterArmature|Run");
  assert.equal(pick("Wave"), "CharacterArmature|Wave");
  assert.equal(pick("Sit"), "CharacterArmature|Sit_Idle", "Sit_Idle is the Sit clip");
  assert.equal(pick(undefined), "CharacterArmature|Idle");
  assert.equal(pick(""), "CharacterArmature|Idle");
  assert.equal(pick("  "), "CharacterArmature|Idle");
});

test("Sit_Idle is never mistaken for Idle, and a name made of words that mean two clips belongs to neither", () => {
  assert.equal(pickClipName(["Sit_Idle", "Wave"], "Idle"), undefined, "no real Idle: nothing, not the sitting clip");
  assert.equal(pickClipName(["Walk_Wave", "Idle"], "Walk"), "Idle", "ambiguous names are not matched by meaning; Walk falls back to Idle");
  assert.equal(pickClipName(["Walk_Wave", "Idle"], "Wave"), "Idle");
  assert.equal(pickClipName(["Walk_Wave", "Idle"], "Walk_Wave"), "Walk_Wave", "but asking for it by its full name finds it");
});

test("words, not letters: 'Position' is not a Sit clip and 'Rerun' is not a Run clip", () => {
  assert.equal(pickClipName(["Position_Idle", "Idle"], "Sit"), "Idle");
  assert.equal(pickClipName(["Rerun", "Idle"], "Run"), "Idle");
  assert.equal(pickClipName(["Standing_Up", "Walking_Forward"], "Walk"), "Walking_Forward");
});

test("other words that mean the same thing are found", () => {
  assert.equal(pickClipName(["Jogging", "Standing"], "Run"), "Jogging");
  assert.equal(pickClipName(["Sprint", "Breathing"], "Run"), "Sprint");
  assert.equal(pickClipName(["Greeting", "Neutral"], "Wave"), "Greeting");
  assert.equal(pickClipName(["Speaking", "Rest"], "Talk"), "Speaking");
  assert.equal(pickClipName(["Tread", "Rest"], "Swim"), "Tread");
  assert.equal(pickClipName(["Tumble", "Rest"], "Fall"), "Tumble");
  assert.equal(pickClipName(["Seated", "Rest"], "Sit"), "Seated");
});

test("strict requested clip lookup never substitutes Idle for a missing action", () => {
  assert.equal(pickRequestedClipName(["Armature|Idle"], "Run"), undefined);
  assert.equal(pickRequestedClipName(["Armature|Running"], "Run"), "Armature|Running");
  assert.equal(pickRequestedClipName(["Armature|Idle"], "Idle"), "Armature|Idle");
});

test("a clip the model lacks plays its Idle instead, never nothing and never a wrong clip", () => {
  assert.equal(pickClipName(["Walk", "Idle"], "Swim"), "Idle");
  assert.equal(pickClipName(["Walk", "Run"], "Swim"), undefined, "no Idle either");
  assert.equal(pickClipName(["Walk", "Run"], "Idle"), undefined, "asking for Idle does not play Walk");
  assert.equal(pickClipName([], "Walk"), undefined);
  assert.equal(pickClipName([], undefined), undefined);
  assert.equal(pickClipName(["animation0"], "Walk"), undefined, "a clip with no recognisable word is played only by its own name");
  assert.equal(pickClipName(["animation0"], "animation0"), "animation0");
});

test("clips that are not among the eight are found by their own words", () => {
  const names = ["Armature|Hip_Hop_Dance", "Armature|Idle", "Armature|Backflip"];
  assert.equal(pickClipName(names, "Dance"), "Armature|Hip_Hop_Dance");
  assert.equal(pickClipName(names, "hip hop"), "Armature|Hip_Hop_Dance");
  assert.equal(pickClipName(names, "Backflip"), "Armature|Backflip");
  assert.equal(pickClipName(names, "Cartwheel"), "Armature|Idle", "unknown clip falls back to Idle");
});

test("exact names win over meanings; fewer words win over more; the answer does not depend on list order", () => {
  const names = ["Walk_Gun_Shoot", "Walking", "Walk", "WalkBack", "Run", "Running_Fast", "Idle", "Idle_Gun"];
  assert.equal(pickClipName(names, "Walk"), "Walk");
  assert.equal(pickClipName(["Walk_Gun_Shoot", "Walking_Slowly"], "Walk"), "Walking_Slowly", "two words beat three");
  assert.equal(pickClipName(["Walking_B", "Walking_A"], "Walk"), "Walking_A", "equal words: text order");
  // every permutation of a small tricky list gives the same answer
  const tricky = ["Idle_Gun", "Sit_Idle", "Walking", "walk_slow", "Armature|Walk_Fast"];
  const perms = (a: string[]): string[][] => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
  for (const wanted of ["Idle", "Walk", "Sit", "Run", "Dance"]) {
    const answers = new Set(perms(tricky).map((p) => pickClipName(p, wanted)));
    assert.equal(answers.size, 1, `${wanted}: ${[...answers].join(" / ")}`);
  }
});

test("coverage lists what the model has, what it lacks and what is left over", () => {
  const c = clipCoverage(QUATERNIUS_STYLE);
  assert.deepEqual(c.found, { Idle: "CharacterArmature|Idle", Walk: "CharacterArmature|Walk", Run: "CharacterArmature|Run", Wave: "CharacterArmature|Wave", Sit: "CharacterArmature|Sit_Idle" });
  assert.deepEqual(c.missing, ["Talk", "Swim", "Fall"]);
  assert.deepEqual(c.extra, ["CharacterArmature|Death"]);
  const none = clipCoverage(["animation0"]);
  assert.deepEqual(none.found, {});
  assert.equal(none.missing.length, 8);
  assert.deepEqual(none.extra, ["animation0"]);
  const everything = clipCoverage(CLIP_NAMES);
  assert.deepEqual(everything.missing, []);
  assert.deepEqual(everything.extra, []);
  // what the coverage says is what a request plays
  for (const [clip, name] of Object.entries(c.found)) assert.equal(pickClipName(QUATERNIUS_STYLE, clip), name);
});
