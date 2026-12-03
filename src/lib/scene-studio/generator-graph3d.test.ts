import test from "node:test";
import assert from "node:assert/strict";
import { drawGenerator } from "./generators.ts";
import { parseFormula } from "./generator-expr.ts";

const C = { width: 1280, height: 720, time: 10, seed: 7, ink: "#111111", line: 3 };
const draw = (params: Record<string, string | number | boolean | number[]> = {}, c = {}) => drawGenerator("graph3d", params, { ...C, ...c });
// the surface's cells: closed four-corner paths, not counting the floor outline, which is always the first one drawn
type PathOp = Extract<ReturnType<typeof draw>["ops"][number], { op: "path" }>;
const patches = (ops: ReturnType<typeof draw>["ops"]): PathOp[] => ops.filter((o): o is PathOp => o.op === "path" && o.closed === true && o.points.length === 8).slice(1);

test("formulas in x and y: y is only known when asked for, and x-only formulas read exactly as before", () => {
  const f = parseFormula("x^2 - y^2", true);
  assert.ok(f.ok);
  if (f.ok) {
    assert.equal(f.evaluate(3, 2), 5);
    assert.equal(f.evaluate(0, 0), 0);
  }
  const g = parseFormula("sin(x)*cos(y) + x/y", true);
  assert.ok(g.ok);
  const noY = parseFormula("x + y");
  assert.equal(noY.ok, false);
  if (!noY.ok) assert.match(noY.reason, /"y" is not known \(the names are x, pi/);
  const withY = parseFormula("x + z", true);
  if (!withY.ok) assert.match(withY.reason, /the names are x, y, pi/);
  const plain = parseFormula("2x + 1");
  assert.ok(plain.ok && plain.evaluate(3) === 7);
  const safe = parseFormula("constructor(x)", true);
  assert.equal(safe.ok, false, "no way to run code from a formula");
});

test("the surface is one patch per cell: detail x detail of them, all inside the picture", () => {
  const out = draw({ expression: "x*y", detail: 8 });
  assert.deepEqual(out.notes, []);
  assert.equal(patches(out.ops).length, 64);
  for (const op of out.ops) if (op.op === "path") op.points.forEach((v, i) => assert.ok(v >= 0 && v <= (i % 2 === 0 ? 1280 : 720), `${v}`));
});

test("height is mapped from the data's own lowest and highest values, and it rises from flat while it draws in", () => {
  const top = (params: Record<string, number | string>, time: number) => Math.min(...patches(draw({ expression: "x^2", yMin: 0, yMax: 1, xMin: -2, xMax: 2, detail: 4, tilt: 0, spin: 0, ...params }, { time }).ops).flatMap((p) => p.points.filter((_, i) => i % 2 === 1)));
  const flat = top({ draw: 4, start: 0 }, 0.01);
  const full = top({ draw: 4, start: 0 }, 4);
  assert.ok(full < flat - 20, `the surface rises (${flat} -> ${full}): its top gets higher on the sheet`);
});

test("points are x, y, z triples; leftovers are mentioned; points can be drawn with or without a surface", () => {
  const out = draw({ expression: "", points: [0, 0, 0, 1, 1, 1, 5, 5] });
  assert.equal(out.ops.filter((o) => o.op === "ellipse").length, 2);
  assert.match(out.notes[0], /last one or two numbers were left out/);
  const both = draw({ expression: "x", detail: 4, points: [1, 1, 1] });
  assert.equal(both.ops.filter((o) => o.op === "ellipse").length, 1);
  assert.equal(patches(both.ops).length, 16);
});

test("things that cannot be drawn are explained, never thrown", () => {
  assert.match(draw({ expression: "2 +* x" }).notes[0], /could not be read/);
  assert.match(draw({ expression: "" }).notes[0], /no formula and no points/);
  const holes = draw({ expression: "ln(x)", xMin: -3, xMax: -1, detail: 4 });
  assert.deepEqual(holes.ops, []);
  assert.match(holes.notes[0], /no numbers inside this range/);
  const partly = draw({ expression: "ln(x)", xMin: -1, xMax: 3, detail: 8 });
  assert.ok(patches(partly.ops).length > 0 && patches(partly.ops).length < 64, "cells where the formula has no value are left as holes");
  assert.ok(draw({ expression: "1/(x*y)", detail: 10 }).ops.length >= 0);
});

test("it turns with time, is the same for the same input, and the wire style has no fills", () => {
  assert.notDeepEqual(draw({ detail: 6 }, { time: 1 }).ops, draw({ detail: 6 }, { time: 2 }).ops);
  assert.deepEqual(draw({ detail: 6 }, { time: 1 }), draw({ detail: 6 }, { time: 1 }));
  assert.ok(patches(draw({ detail: 6, style: "surface" }).ops).every((p) => (p as { fill?: string }).fill !== undefined));
  assert.ok(patches(draw({ detail: 6, style: "wire" }).ops).every((p) => (p as { fill?: string }).fill === undefined));
});
