import test from "node:test";
import assert from "node:assert/strict";
import { compareBriefs, evaluateDirector, evaluateHandWritten, FIELDS, HAND_WRITTEN, missingObjects } from "./director-eval.ts";
import { generateExamples } from "./director-data.ts";
import { directScene } from "./director.ts";
import type { DirectResult } from "./director.ts";
import { emptyBrief } from "./director-brief.ts";
import { parseBrief } from "./director-parse.ts";

test("the built-in rules read back what generated sentences were written from, and every scene passes", async () => {
  const ex = generateExamples(200, { seed: 21 });
  const r = await evaluateDirector((p) => directScene(p), ex);
  assert.equal(r.total, 200);
  assert.equal(r.valid, 1);
  assert.equal(r.validFirstTry, 1);
  assert.equal(r.physicsCalm, 1);
  assert.ok(r.brief >= 0.97, `brief ${r.brief}: ${JSON.stringify(r.failures)}`);
  assert.ok(r.objects >= 0.99, `objects ${r.objects}: ${JSON.stringify(r.failures)}`);
  for (const f of FIELDS) assert.ok(r.fields[f] >= 0.97, `${f} ${r.fields[f]}`);
  assert.ok(r.meanMs < 200, `${r.meanMs} ms per description`);
});

test("the hand-written descriptions all come out right", async () => {
  const r = await evaluateHandWritten((p) => directScene(p));
  assert.deepEqual(r.failures, []);
  assert.equal(r.right, HAND_WRITTEN.length);
  assert.ok(HAND_WRITTEN.length >= 10);
});

test("a Director that ignores the words scores low, and the report says where it went wrong", async () => {
  const ex = generateExamples(60, { seed: 4, check: false });
  const lazy = (p: string): DirectResult => ({ ...directScene("a person"), brief: { ...parseBrief("a person") }, notes: [p] });
  const r = await evaluateDirector(lazy, ex, { keep: 3 });
  assert.ok(r.brief < 0.1);
  assert.ok(r.objects < 0.5);
  assert.ok(r.failures.length === 3 && r.failures[0].wrong.length > 0);
  const hand = await evaluateHandWritten(lazy);
  assert.ok(hand.right <= 2);
});

test("compareBriefs compares only what it is asked to, and treats order as unimportant", () => {
  const a = parseBrief("a girl walks and a dog runs in a park, pencil");
  const b = { ...a, subjects: [...a.subjects].reverse() };
  const all = compareBriefs(a, b);
  assert.ok(FIELDS.every((f) => all[f]));
  const changed = compareBriefs(a, { ...a, look: "ink", weather: ["rain"] });
  assert.equal(changed.look, false);
  assert.equal(changed.weather, false);
  assert.equal(changed.subjects, true);
  assert.equal(compareBriefs(a, { ...a, look: "ink" }, ["subjects"]).look, true, "look is not compared when not asked");
  assert.equal(compareBriefs({ ...emptyBrief(), duration: 5 }, emptyBrief()).duration, false);
});

test("missingObjects counts named things and quantities, and ignores extra scenery", () => {
  const brief = parseBrief("Mia and two dogs walk in a park");
  assert.deepEqual(missingObjects(brief, directScene("Mia and two dogs walk in a park")), []);
  const without = directScene("Mia walks in a park");
  const missing = missingObjects(brief, without);
  assert.ok(missing.some((m) => m.includes("dog")));
  assert.deepEqual(missingObjects(brief, { ...without, scene: null }), ["no scene"]);
});
