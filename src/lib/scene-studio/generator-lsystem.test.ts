import test from "node:test";
import assert from "node:assert/strict";
import { drawGenerator } from "./generators.ts";
import { growWord, LSYSTEM_PRESETS, LSYSTEM_PRESET_NAMES, MAX_RUNS, MAX_WORD_LENGTH, parseRules, walk } from "./generator-lsystem.ts";

const C = { width: 1280, height: 720, time: 10, seed: 7, ink: "#111111", line: 3 };
const draw = (params: Record<string, string | number | string[]> = {}, c = {}) => drawGenerator("lsystem", params, { ...C, ...c });
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("rewriting: every letter with a rule is replaced at once, the others stay", () => {
  assert.deepEqual(growWord("F", { F: "F+F--F+F" }, 1), { word: "F+F--F+F", rounds: 1 });
  assert.equal(growWord("A", { A: "AB", B: "A" }, 5).word, "ABAABABAABAAB", "Lindenmayer's algae: lengths 1, 2, 3, 5, 8, 13");
  assert.equal(growWord("F", {}, 4).word, "F");
  assert.equal(growWord("F", { F: "FF" }, 0).word, "F");
});

test("the classic curves have the right number of segments: Koch 4^n, dragon 2^n, Sierpinski 3^n", () => {
  const segments = (preset: string, n: number) => {
    const p = LSYSTEM_PRESETS[preset];
    return walk(growWord(p.axiom, p.rules, n).word, p.angle, p.heading, null, 0).segments;
  };
  for (const n of [0, 1, 2, 3]) assert.equal(segments("koch", n), 4 ** n);
  for (const n of [1, 4, 8]) assert.equal(segments("dragon", n), 2 ** n);
  // three sides, each rewritten into 3 times as many steps every round
  for (const n of [0, 1, 3, 5]) assert.equal(segments("sierpinski", n), 3 ** (n + 1), `sierpinski ${n}`);
  const p = LSYSTEM_PRESETS.sierpinski;
  const triangle = walk(growWord(p.axiom, p.rules, 3).word, p.angle, p.heading, null, 0).runs[0].points;
  const first = triangle[0];
  const last = triangle[triangle.length - 1];
  near(first[0], last[0], 1e-6);
  near(first[1], last[1], 1e-6);
});

test("the turtle: F walks one step, + turns left, [ ] branch and come back", () => {
  const w = walk("F+F", 90, 0, null, 0);
  assert.equal(w.runs.length, 1);
  const [a, b, c] = w.runs[0].points;
  near(a[0], 0); near(a[1], 0);
  near(b[0], 1); near(b[1], 0);
  near(c[0], 1, 1e-9); near(c[1], 1, 1e-9);
  const branching = walk("F[+F]F", 90, 0, null, 0);
  assert.equal(branching.runs.length, 3);
  assert.deepEqual(branching.runs.map((r) => r.depth), [0, 1, 0]);
  near(branching.runs[2].points[0][0], 1);
  near(branching.runs[2].points[0][1], 0);
  near(branching.runs[2].points[1][0], 2);
  const around = walk("F|F", 90, 0, null, 0).runs[0].points;
  near(around[2][0], 0, 1e-9);
  const rolled = walk("&F", 90, 0, null, 0).runs[0].points; // tipping down about the left axis points the turtle along the up/down axis
  assert.ok(Math.abs(rolled[1][2]) > 0.99, "a 3D turn moves the walk out of the flat picture");
});

test("rules are plain text: one letter, an equals sign and moves; anything else is named as unreadable", () => {
  const ok = parseRules(["F = FF+[+F-F-F]", "X=F[+X]", "G=GG"]);
  assert.deepEqual(ok.rules, { F: "FF+[+F-F-F]", X: "F[+X]", G: "GG" });
  assert.deepEqual(ok.bad, []);
  const bad = parseRules(["F", "FF=F", "F=alert(1)", "=F", "1=F", "F=" + "F".repeat(121), "F=F;rm"]);
  assert.deepEqual(bad.rules, {}, "nothing here is a rule");
  assert.equal(bad.bad.length, 7);
});

test("a word never grows past the limit: it stops early and says how far it got", () => {
  const big = growWord("F", { F: "FFFFFFFFFF" }, 9);
  assert.ok(big.word.length <= MAX_WORD_LENGTH && big.rounds < 9);
  const out = draw({ preset: "custom", axiom: "F", rules: ["F=FFFFFFFFFF"], iterations: 9 });
  assert.match(out.notes[0], /Grew \d of 9 rounds: more would be too long to draw/);
  assert.ok(out.ops.length <= MAX_RUNS + 5);
});

test("every preset draws without notes and inside the picture", () => {
  for (const preset of LSYSTEM_PRESET_NAMES.filter((n) => n !== "custom")) {
    const out = draw({ preset });
    assert.deepEqual(out.notes, [], preset);
    assert.ok(out.ops.length > 0, preset);
    for (const op of out.ops) if (op.op === "path") op.points.forEach((v, i) => assert.ok(v >= -1 && v <= (i % 2 === 0 ? 1281 : 721), `${preset} ${v}`));
  }
});

test("it grows in the turtle's walking order, never shrinks, and is the whole plant at the end", () => {
  const strokes = (progress: number) => draw({ preset: "tree", iterations: 3, draw: 4 }, { time: progress * 4 }).ops.reduce((n, o) => n + (o.op === "path" ? o.points.length / 2 - 1 : 0), 0);
  const counts = [0.25, 0.5, 0.75, 1].map(strokes);
  for (let i = 1; i < counts.length; i++) assert.ok(counts[i] >= counts[i - 1]);
  assert.ok(counts[0] > 0 && counts[0] < counts[3]);
  assert.equal(counts[3], growWord("F", LSYSTEM_PRESETS.tree.rules, 3).word.split("F").length - 1);
});

test("wander is seeded: the same scene grows the same plant, another seed grows another, none is exact", () => {
  const a = draw({ preset: "plant", wild: 0.6 }, { seed: 3 });
  assert.deepEqual(a, draw({ preset: "plant", wild: 0.6 }, { seed: 3 }));
  assert.notDeepEqual(a.ops, draw({ preset: "plant", wild: 0.6 }, { seed: 4 }).ops);
  assert.notDeepEqual(a.ops, draw({ preset: "plant", wild: 0 }, { seed: 3 }).ops);
});

test("the turning view is 3D: it changes with time, the flat one does not", () => {
  assert.notDeepEqual(draw({ preset: "tree", iterations: 3, view: "turning" }, { time: 1 }).ops, draw({ preset: "tree", iterations: 3, view: "turning" }, { time: 2 }).ops);
  assert.deepEqual(draw({ preset: "tree", iterations: 3 }, { time: 1 }).ops, draw({ preset: "tree", iterations: 3 }, { time: 2 }).ops);
});

test("bad input is explained and still draws something sensible", () => {
  assert.match(draw({ preset: "custom", rules: ["F=ok", "nonsense"] }).notes.join(" "), /Could not read the rule "nonsense"/);
  assert.match(draw({ preset: "custom", axiom: "F$$" }).notes.join(" "), /not moves/);
  const nothing = draw({ preset: "custom", axiom: "X", rules: [] });
  assert.deepEqual(nothing.ops, []);
  assert.match(nothing.notes[0], /draw nothing/);
  assert.deepEqual(draw({ preset: "koch", angle: 90, iterations: 1 }, {}).notes, []);
});
