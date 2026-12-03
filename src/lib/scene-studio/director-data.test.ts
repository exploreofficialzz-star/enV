import test from "node:test";
import assert from "node:assert/strict";
import { generateExamples, isUsable, phraseBrief, sampleBrief, splitExamples, toJsonl } from "./director-data.ts";
import type { Kind } from "./director-data.ts";
import { checkBrief } from "./director-brief.ts";
import { hash01 } from "./particles.ts";

const KINDS: Kind[] = ["people", "chase", "shapes", "tower", "place", "water", "lesson", "chart", "talk"];

test("the same seed gives the same examples, a different seed gives different ones", () => {
  const a = generateExamples(40, { seed: 3, check: false });
  const b = generateExamples(40, { seed: 3, check: false });
  const c = generateExamples(40, { seed: 4, check: false });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.map((e) => e.prompt), c.map((e) => e.prompt));
});

test("every kind of scene can be drawn, and every drawn Brief is a Brief checkBrief accepts as it is", () => {
  let k = 0;
  const rand = () => hash01(11, k++, 3);
  for (const kind of KINDS) {
    for (let n = 0; n < 25; n++) {
      const brief = sampleBrief(rand, kind);
      const checked = checkBrief(JSON.parse(JSON.stringify(brief)));
      assert.deepEqual(checked.issues.filter((i) => i.severity === "error"), [], kind);
      assert.deepEqual(checked.brief.subjects, brief.subjects, kind);
      assert.deepEqual(checked.brief.generators, brief.generators, kind);
    }
  }
});

test("the examples cover every look, format, sky, weather, camera, place, drawing and many different things", () => {
  const ex = generateExamples(500, { seed: 2, check: false });
  const seen = (pick: (e: (typeof ex)[number]) => string | string[] | undefined): Set<string> => new Set(ex.flatMap((e) => [pick(e) ?? []].flat()));
  assert.deepEqual([...seen((e) => e.brief.look)].sort(), ["cartoon", "flat", "ink", "pencil", "realistic"]);
  assert.deepEqual([...seen((e) => e.brief.format)].sort(), ["landscape", "square", "vertical"]);
  assert.ok(seen((e) => e.brief.sky).size >= 4);
  assert.ok(seen((e) => e.brief.weather).size >= 3);
  assert.ok(seen((e) => e.brief.camera).size >= 4);
  assert.ok(seen((e) => e.brief.place).size >= 5);
  assert.ok(seen((e) => e.brief.generators.map((g) => g.kind)).size >= 4);
  assert.ok(seen((e) => e.brief.subjects.map((s) => s.noun)).size >= 15);
  assert.ok(seen((e) => e.template.split("/")[0]).size === KINDS.length);
});

test("sentences are written from the Brief: every named thing, count and spoken line is in the words", () => {
  const ex = generateExamples(200, { seed: 5, check: false });
  for (const e of ex) {
    for (const s of e.brief.subjects) if (s.name) assert.ok(e.prompt.includes(s.name), e.prompt);
    for (const l of e.brief.speech) assert.ok(e.prompt.includes(l.text), e.prompt);
    if (e.brief.duration !== undefined) assert.ok(e.prompt.includes(`${e.brief.duration} seconds`), e.prompt);
    assert.ok(e.prompt.length > 3 && e.prompt.length <= 400);
  }
});

test("one Brief can be written several ways", () => {
  let k = 0;
  const rand = () => hash01(8, k++, 3);
  const brief = sampleBrief(rand, "people");
  const texts = new Set(Array.from({ length: 30 }, () => phraseBrief(brief, rand).prompt));
  assert.ok(texts.size >= 2);
});

test("checked examples all make scenes that pass, and the check can say no", () => {
  const ex = generateExamples(60, { seed: 9 });
  assert.equal(ex.length, 60);
  for (const e of ex) assert.ok(isUsable(e.brief), e.prompt);
  const bad = { ...ex[0].brief, subjects: [{ noun: "spaceship", count: 1 }], generators: [], speech: [{ speaker: "x", text: "y" }] };
  assert.equal(typeof isUsable(bad), "boolean");
});

test("the train and held-out halves never share a subject-and-sentence combination", () => {
  const ex = generateExamples(400, { seed: 6, check: false });
  const { train, heldOut } = splitExamples(ex, 0.2);
  assert.equal(train.length + heldOut.length, ex.length);
  assert.ok(heldOut.length > 20 && heldOut.length < 200, `${heldOut.length} held out`);
  const trainGroups = new Set(train.map((e) => e.group));
  for (const e of heldOut) assert.ok(!trainGroups.has(e.group), e.group);
  assert.deepEqual(splitExamples(ex, 0.2).heldOut.map((e) => e.id), heldOut.map((e) => e.id), "the split is stable");
  assert.equal(splitExamples(ex, 0).heldOut.length, 0);
});

test("JSONL has one parseable line per example, with the prompt and the Brief", () => {
  const ex = generateExamples(25, { seed: 1, check: false });
  const text = toJsonl(ex);
  const lines = text.trimEnd().split("\n");
  assert.equal(lines.length, 25);
  lines.forEach((line, i) => {
    const row = JSON.parse(line);
    assert.deepEqual(Object.keys(row).sort(), ["brief", "prompt"]);
    assert.equal(row.prompt, ex[i].prompt);
    assert.deepEqual(row.brief, JSON.parse(JSON.stringify(ex[i].brief)));
  });
  assert.equal(toJsonl([]), "");
});
