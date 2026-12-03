import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { parseFormula } from "./generator-expr.ts";
import { drawOps, ellipsePoints, PLAIN_STYLE, roundOps } from "./generator-draw.ts";
import type { DrawCtx, DrawOp } from "./generator-draw.ts";
import {
  CHART_PALETTE,
  curvePieces,
  DEFAULT_GENERATOR_SIZE,
  drawGenerator,
  formatNumber,
  generatorCanvasSize,
  niceRange,
  niceStep,
  progressOf,
  RECIPE_NAMES,
  ticksIn,
} from "./generators.ts";
import type { GeneratorContext } from "./generators.ts";
import { planObjects } from "./object-plan.ts";
import { BUILDER_TYPES, GENERATORS, checkAgainstRegistry, getGenerator, resolveGeneratorParams } from "./registry.ts";
import { validateScene } from "./validate.ts";
import type { ParamValue } from "./types.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const C: GeneratorContext = { width: 1280, height: 720, time: 10, seed: 7, ink: "#111111", line: 3 };
const draw = (name: string, params: Record<string, ParamValue> = {}, c: Partial<GeneratorContext> = {}) => drawGenerator(name, params, { ...C, ...c });

type Of<K extends DrawOp["op"]> = Extract<DrawOp, { op: K }>;
/** True when every number inside the value (however deep) is a finite number, so NaN and Infinity are caught. */
const allFinite = (v: unknown): boolean => (typeof v === "number" ? Number.isFinite(v) : Array.isArray(v) ? v.every(allFinite) : v !== null && typeof v === "object" ? Object.values(v).every(allFinite) : true);
const only = <K extends DrawOp["op"]>(ops: readonly DrawOp[], kind: K): Of<K>[] => ops.filter((o): o is Of<K> => o.op === kind);
const texts = (ops: readonly DrawOp[]) => only(ops, "text").map((t) => t.text);

// ---- a canvas stand-in that records what is drawn ------------------------------------------------------------

type Call = [string, ...unknown[]];
function recorder() {
  const calls: Call[] = [];
  const state: Record<string, unknown> = {};
  const record = (name: string) => (...args: unknown[]) => void calls.push([name, ...args, { ...state }]);
  const ctx = {
    save: record("save"),
    restore: record("restore"),
    beginPath: record("beginPath"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    closePath: record("closePath"),
    ellipse: record("ellipse"),
    fill: record("fill"),
    stroke: record("stroke"),
    fillText: record("fillText"),
    measureText: (text: string) => ({ width: text.length * Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10) * 0.55 }),
  } as unknown as Record<string, unknown>;
  for (const key of ["fillStyle", "strokeStyle", "lineWidth", "globalAlpha", "font", "textAlign", "textBaseline", "lineJoin", "lineCap"]) {
    Object.defineProperty(ctx, key, { get: () => state[key], set: (v) => void (state[key] = v), enumerable: true });
  }
  return { ctx: ctx as unknown as DrawCtx, calls, names: () => calls.map((c) => c[0]) };
}

// ---- the generators, one by one ---------------------------------------------------------------------------------

test("exactly the generators that have a recipe are marked as drawn, and each lists its start and draw settings", () => {
  assert.deepEqual([...RECIPE_NAMES].sort(), GENERATORS.filter((g) => g.ready).map((g) => g.name).sort());
  assert.deepEqual([...RECIPE_NAMES].sort(), ["axis", "caption", "chart", "diagram", "figure", "floorPlan", "graph", "graph3d", "lowerThird", "lsystem", "map", "molecule", "numberLine", "shaderArt", "solid", "title"]);
  assert.equal(GENERATORS.filter((g) => !g.ready).length, 0, "every listed generator is drawn now");
  for (const name of RECIPE_NAMES) {
    const names = getGenerator(name)!.params.map((p) => p.name);
    assert.ok(names.includes("start") && names.includes("draw"), name);
    assert.equal(new Set(names).size, names.length, `${name} lists a setting twice`);
  }
});

test("with its default settings every generator draws something sensible, inside its picture, with no warnings", () => {
  for (const name of RECIPE_NAMES) {
    const { ops, notes } = draw(name);
    assert.ok(ops.length > 0, name);
    assert.deepEqual(notes, [], name);
    for (const op of ops) {
      assert.ok(allFinite(op), `${name}: a number in ${op.op} is not finite`); // looks at real numbers only (a colour like #1e576f is not one)
      const spots = op.op === "path" ? op.points.map((v, i) => [i % 2 === 0 ? "x" : "y", v] as const) : op.op === "rect" ? [["x", op.x], ["y", op.y], ["x", op.x + op.w], ["y", op.y + op.h]] as const : op.op === "ellipse" ? [["x", op.cx], ["y", op.cy]] as const : [["x", op.x], ["y", op.y]] as const;
      for (const [axis, v] of spots) assert.ok(v >= -1 && v <= (axis === "x" ? C.width : C.height) + 1, `${name}: ${axis}=${v} in ${op.op}`);
    }
  }
});

test("the same settings, time and seed always give the same instructions", () => {
  for (const name of RECIPE_NAMES) {
    for (const time of [0, 0.4, 1.7, 10]) {
      const a = draw(name, { draw: 2 }, { time });
      const b = draw(name, { draw: 2 }, { time });
      assert.deepEqual(a, b, `${name} at ${time}`);
    }
  }
  // asking out of order changes nothing
  const forward = [0.2, 0.9, 1.5].map((time) => draw("chart", { draw: 2 }, { time }));
  const backward = [1.5, 0.9, 0.2].map((time) => draw("chart", { draw: 2 }, { time })).reverse();
  assert.deepEqual(forward, backward);
});

test("start and draw: nothing before the start, a growing drawing while it draws, the full picture after", () => {
  for (const name of RECIPE_NAMES) {
    // the turning and drifting generators keep moving after they have drawn in, so they are held still to compare the finished picture
    const still: Record<string, ParamValue> = { solid: { spin: 0 }, molecule: { spin: 0 }, graph3d: { spin: 0 }, lsystem: { spin: 0 }, shaderArt: { speed: 0 } }[name] as Record<string, ParamValue> ?? {};
    const before = draw(name, { start: 1, draw: 2, ...still }, { time: 0.99 });
    assert.deepEqual(before.ops, [], name);
    const full = JSON.stringify(draw(name, { start: 1, draw: 2, ...still }, { time: 3 }).ops);
    assert.equal(full, JSON.stringify(draw(name, still, { time: 0 }).ops), `${name}: after the draw time it is the same as showing it all at once`);
    assert.notEqual(JSON.stringify(draw(name, { start: 1, draw: 2, ...still }, { time: 2 }).ops), full, `${name}: halfway it is not finished`);
  }
  near(progressOf({ start: 1, draw: 2 }, 0.5), 0);
  near(progressOf({ start: 1, draw: 2 }, 2), 0.5);
  near(progressOf({ start: 1, draw: 2 }, 9), 1);
  near(progressOf({ start: 1, draw: 0 }, 1), 1);
  near(progressOf({}, 0), 1);
});

test("notes about a bad setting are the same whatever the time, so they never flicker", () => {
  const early = draw("graph", { expression: "foo(x)", start: 5 }, { time: 0 });
  const late = draw("graph", { expression: "foo(x)", start: 5 }, { time: 9 });
  assert.deepEqual(early.notes, late.notes);
  assert.equal(early.notes.length, 1);
});

test("a generator that is not drawn yet, or does not exist, draws nothing and says so", () => {
  for (const name of ["teleporter", "constructor", "__proto__"]) {
    const out = draw(name);
    assert.deepEqual(out.ops, [], name);
    assert.match(out.notes[0], /not drawn yet/, name);
  }
});

// ---- numberLine ---------------------------------------------------------------------------------------------------

test("numberLine: a line, a tick for every step with the long one at zero, numbers, and dots for the marks", () => {
  const { ops, notes } = draw("numberLine", { from: -5, to: 5, step: 1, marks: [-2, 3] });
  assert.deepEqual(notes, []);
  const paths = only(ops, "path");
  const main = paths[0];
  assert.deepEqual([main.points[1], main.points[3]], [C.height / 2, C.height / 2]);
  const ticks = paths.filter((p) => p.points.length === 4 && p.points[0] === p.points[2] && p !== main);
  assert.equal(ticks.length, 11);
  const heightOf = (p: Of<"path">) => Math.abs(p.points[3] - p.points[1]);
  const zero = ticks.find((t) => Math.abs(t.points[0] - C.width / 2) < 1e-9)!;
  assert.ok(ticks.every((t) => t === zero || heightOf(t) < heightOf(zero)), "the tick at zero is the longest");
  assert.deepEqual(texts(ops).filter((t) => /^-?\d+$/.test(t)).slice(0, 3), ["-5", "-4", "-3"]);
  // the dots stand where the numbers are
  const dots = only(ops, "ellipse");
  assert.equal(dots.length, 2);
  const x0 = 0.07 * C.width;
  const x1 = C.width - x0;
  near(dots[0].cx, x0 + ((-2 + 5) / 10) * (x1 - x0));
  near(dots[1].cx, x0 + ((3 + 5) / 10) * (x1 - x0));
  assert.equal(dots[0].fill, "#e4572e");
  // with no names given the marks are labelled with their numbers; with names, with the names
  assert.ok(texts(ops).includes("-2") && texts(ops).includes("3"));
  const named = draw("numberLine", { marks: [-2, 3], labels: ["a", "b"] }).ops;
  assert.deepEqual(texts(named).filter((t) => t === "a" || t === "b"), ["a", "b"]);
});

test("numberLine: arrows and numbers can be switched off; a bad range or step is fixed with a note", () => {
  const plain = draw("numberLine", { arrows: false, numbers: false }).ops;
  assert.equal(only(plain, "path").filter((p) => p.closed).length, 0);
  assert.deepEqual(texts(plain), []);
  assert.equal(only(draw("numberLine").ops, "path").filter((p) => p.closed).length, 2);
  const backwards = draw("numberLine", { from: 5, to: -5 });
  assert.match(backwards.notes[0], /must run upwards/);
  const dense = draw("numberLine", { from: -1000, to: 1000, step: 0.01 });
  assert.match(dense.notes[0], /too many tick marks/);
  assert.ok(only(dense.ops, "path").length <= 210);
  const outside = draw("numberLine", { marks: [50] });
  assert.match(outside.notes[0], /outside the number line/);
  assert.equal(only(outside.ops, "ellipse").length, 0);
});

test("numberLine draws in from the left: the line grows and later ticks and dots appear", () => {
  const reach = (time: number) => draw("numberLine", { draw: 4, marks: [-4, 4] }, { time }).ops;
  const lineEnd = (ops: DrawOp[]) => only(ops, "path")[0].points[2];
  assert.ok(lineEnd(reach(1)) < lineEnd(reach(2)) && lineEnd(reach(2)) < lineEnd(reach(4)));
  assert.equal(only(reach(0.1), "ellipse").length, 0);
  assert.equal(only(reach(4), "ellipse").length, 2);
});

// ---- axis and graph ---------------------------------------------------------------------------------------------------

test("axis: both axes cross at zero, with ticks, numbers and grid; no grid or numbers when asked", () => {
  const { ops } = draw("axis", { xMin: -5, xMax: 5, yMin: -3, yMax: 3 });
  const paths = only(ops, "path");
  assert.equal(paths.filter((p) => p.alpha === 0.18).length, 10 + 6, "grid lines (the axes themselves are not repeated)");
  assert.ok(texts(ops).includes("5") && texts(ops).includes("-3") && texts(ops).includes("0"));
  const bare = draw("axis", { grid: false, numbers: false }).ops;
  assert.equal(only(bare, "path").filter((p) => p.alpha === 0.18).length, 0);
  assert.deepEqual(texts(bare), []);
});

test("axis: when zero is outside the range the axes sit on the edge; a bad range is fixed with a note", () => {
  const { ops } = draw("axis", { xMin: 2, xMax: 12, yMin: 10, yMax: 20 });
  const [xAxis, yAxis] = only(ops, "path").filter((p) => p.alpha === undefined && p.points.length === 4).slice(0, 2);
  near(xAxis.points[1], 0.87 * C.height); // the bottom edge
  near(yAxis.points[0], 0.11 * C.width); // the left edge
  const bad = draw("axis", { xMin: 3, xMax: 3 });
  assert.match(bad.notes[0], /horizontal axis must run upwards/);
});

test("graph: the formula is plotted where it should be, and nowhere outside the axes", () => {
  const { ops, notes } = draw("graph", { expression: "x^2", xMin: -3, xMax: 3, yMin: -1, yMax: 5, grid: false });
  assert.deepEqual(notes, []);
  const curve = only(ops, "path").find((p) => p.stroke === "#e4572e")!;
  const area = { x0: 0.11 * C.width, x1: 0.95 * C.width, y0: 0.08 * C.height, y1: 0.87 * C.height };
  const X = (v: number) => area.x0 + ((v + 3) / 6) * (area.x1 - area.x0);
  const Y = (v: number) => area.y1 - ((v + 1) / 6) * (area.y1 - area.y0);
  // the point (2, 4) is on the curve
  let best = Infinity;
  for (let i = 0; i < curve.points.length; i += 2) best = Math.min(best, Math.hypot(curve.points[i] - X(2), curve.points[i + 1] - Y(4)));
  assert.ok(best < 5, `closest approach ${best}px`);
  for (let i = 0; i < curve.points.length; i += 2) {
    assert.ok(curve.points[i] >= area.x0 - 1e-6 && curve.points[i] <= area.x1 + 1e-6);
    assert.ok(curve.points[i + 1] >= area.y0 - 1e-6 && curve.points[i + 1] <= area.y1 + 1e-6, `y ${curve.points[i + 1]}`);
  }
});

test("graph: a bad formula is explained and draws no curve; an empty formula plots only the points", () => {
  const bad = draw("graph", { expression: "2 +* x" });
  assert.match(bad.notes[0], /The formula "2 \+\* x" could not be read/);
  assert.equal(only(bad.ops, "path").filter((p) => p.stroke === "#e4572e").length, 0);
  assert.ok(only(bad.ops, "path").length > 0, "the axes are still drawn");
  const points = draw("graph", { expression: "", points: [1, 2, 2, 4, 3, 9], yMax: 10 });
  assert.deepEqual(points.notes, []);
  assert.equal(only(points.ops, "ellipse").length, 3);
  assert.equal(only(points.ops, "path").filter((p) => p.stroke === "#e4572e").length, 1, "joined by a line");
  const dots = draw("graph", { expression: "", points: [1, 2, 2, 4], mode: "points" });
  assert.equal(only(dots.ops, "path").filter((p) => p.stroke === "#e4572e").length, 0);
  assert.match(draw("graph", { expression: "", points: [1, 2, 3] }).notes[0], /number left over/);
  assert.match(draw("graph", { expression: "", points: [1, 200] }).notes[0], /outside the axes/);
});

test("curvePieces cuts the curve at the edges of the picture and at asymptotes", () => {
  // y = x on [-10, 10] seen through y in [-2, 2]: one straight piece from (-2,-2) to (2,2)
  const line = curvePieces((x) => x, -10, 10, -2, 2, 200);
  assert.equal(line.length, 1);
  near(line[0][0][1], -2, 1e-6);
  near(line[0][line[0].length - 1][1], 2, 1e-6);
  // 1/x has a gap at zero: two pieces
  const reciprocal = curvePieces((x) => 1 / x, -2, 2, -5, 5, 400);
  assert.equal(reciprocal.length, 2);
  // tan(x) across 3 periods: pieces cut at every asymptote
  assert.ok(curvePieces(Math.tan, -5, 5, -4, 4, 600).length >= 3);
  // not-a-number gaps: sqrt(x) only exists for x >= 0
  const root = curvePieces(Math.sqrt, -4, 4, -1, 3, 200);
  assert.equal(root.length, 1);
  assert.ok(root[0].every(([x]) => x >= 0));
  // a curve entirely outside the picture gives nothing; one that crosses all of it gives a piece
  assert.deepEqual(curvePieces(() => 50, -1, 1, -2, 2, 50), []);
  assert.equal(curvePieces((x) => 100 * x, -1, 1, -2, 2, 50).length, 1);
});

test("graph draws in from the left", () => {
  const curveEnd = (time: number) => {
    const c = only(draw("graph", { expression: "x", draw: 4 }, { time }).ops, "path").find((p) => p.stroke === "#e4572e");
    return c ? c.points[c.points.length - 2] : 0;
  };
  assert.ok(curveEnd(1) < curveEnd(2) && curveEnd(2) < curveEnd(3.99));
});

// ---- chart ------------------------------------------------------------------------------------------------------------------

test("chart (bar): one bar per number, tall in proportion, with its number on top and its name below", () => {
  const { ops, notes } = draw("chart", { kind: "bar", values: [2, 4, 8], labels: ["a", "b", "c"], title: "Sales" });
  assert.deepEqual(notes, []);
  const bars = only(ops, "rect");
  assert.equal(bars.length, 3);
  near(bars[1].h / bars[0].h, 2, 1e-9);
  near(bars[2].h / bars[0].h, 4, 1e-9);
  assert.ok(bars.every((b, i) => i === 0 || Math.abs(b.y + b.h - (bars[0].y + bars[0].h)) < 1e-9), "all bars stand on the same line");
  const words = only(ops, "text");
  assert.ok(["Sales", "a", "b", "c"].every((t) => words.some((w) => w.text === t)));
  bars.forEach((bar, i) => {
    const centre = bar.x + bar.w / 2;
    const value = words.find((w) => Math.abs(w.x - centre) < 1e-9 && w.y < bar.y && w.text === String([2, 4, 8][i]));
    assert.ok(value, `the number ${[2, 4, 8][i]} stands above its bar`);
    assert.ok(words.some((w) => w.text === ["a", "b", "c"][i] && Math.abs(w.x - centre) < 1e-9 && w.y > bar.y + bar.h), "the name stands below");
  });
  assert.equal(bars[0].fill, "#e4572e");
});

test("chart (bar): negative numbers hang below the line", () => {
  const bars = only(draw("chart", { values: [3, -3] }).ops, "rect");
  near(bars[0].y + bars[0].h, bars[1].y, 1e-9); // the second starts where the first ends: at the zero line
  near(bars[0].h, bars[1].h, 1e-9);
});

test("chart (bar): the bars grow one after another and all are full at the end", () => {
  const heights = (time: number) => only(draw("chart", { values: [5, 5, 5], draw: 3 }, { time }).ops, "rect").map((r) => r.h);
  const early = heights(0.6);
  const late = heights(3);
  assert.equal(late.length, 3);
  assert.ok(early.length >= 1 && early.length < 3 || early.some((h, i) => h < late[i] - 1e-9), "not finished yet");
  assert.ok(late.every((h) => Math.abs(h - late[0]) < 1e-9));
  assert.ok(heights(1.5).every((h, i) => h <= late[i] + 1e-9));
});

test("chart (line): points joined from left to right, one per number", () => {
  const { ops } = draw("chart", { kind: "line", values: [1, 3, 2, 5] });
  const joined = only(ops, "path").find((p) => p.stroke === "#e4572e")!;
  assert.equal(joined.points.length, 8);
  assert.ok(joined.points.every((v, i) => i % 2 === 1 || i === 0 || v > joined.points[i - 2]), "x increases");
  assert.equal(only(ops, "ellipse").length, 4);
});

test("chart (pie): the slices add up to a full circle, in proportion, starting at the top", () => {
  const { ops } = draw("chart", { kind: "pie", values: [1, 1, 2], labels: ["x", "y", "z"] });
  const slices = only(ops, "ellipse");
  assert.equal(slices.length, 3);
  const sweeps = slices.map((s) => s.to! - s.from!);
  near(sweeps[0] + sweeps[1] + sweeps[2], Math.PI * 2);
  near(sweeps[2] / sweeps[0], 2);
  near(slices[0].from!, -Math.PI / 2);
  assert.ok(slices.every((s) => s.pie === true));
  assert.deepEqual(slices.map((s) => s.fill), [("#e4572e"), CHART_PALETTE[1], CHART_PALETTE[2]]);
  assert.deepEqual(texts(ops), ["x 25%", "y 25%", "z 50%"]);
  // only a part of the circle is drawn part of the way through
  const half = only(draw("chart", { kind: "pie", values: [1, 1, 2], draw: 2 }, { time: 0.5 }).ops, "ellipse");
  assert.ok(half.reduce((sum, s) => sum + (s.to! - s.from!), 0) < Math.PI * 2 - 0.1);
  // negative numbers count as zero
  assert.equal(only(draw("chart", { kind: "pie", values: [-4, 2, 2] }).ops, "ellipse").length, 2);
});

test("chart (scatter): numbers are taken in pairs and drawn as dots inside the axes", () => {
  const { ops, notes } = draw("chart", { kind: "scatter", values: [1, 2, 3, 5, 4, 1] });
  assert.deepEqual(notes, []);
  assert.equal(only(ops, "ellipse").length, 3);
  assert.match(draw("chart", { kind: "scatter", values: [1] }).notes[0], /pairs/);
});

test("chart: no numbers, or only zeros in a pie, is explained", () => {
  assert.match(draw("chart", { values: [] }).notes[0], /no numbers/);
  assert.match(draw("chart", { kind: "pie", values: [0, -1] }).notes[0], /above zero/);
});

// ---- title, caption, lowerThird ----------------------------------------------------------------------------------------

test("title: the words fit a box inside the picture; a subtitle adds a second smaller line", () => {
  const one = draw("title", { text: "Hello" }).ops;
  assert.equal(one.length, 1);
  const t = only(one, "text")[0];
  assert.deepEqual([t.text, t.align, t.x], ["Hello", "center", C.width / 2]);
  assert.ok(t.fit!.width < C.width && t.fit!.height < C.height);
  const two = only(draw("title", { text: "Hello", subtitle: "World", align: "left" }).ops, "text");
  assert.equal(two.length, 2);
  assert.ok(two[1].size < two[0].size && two[1].y > two[0].y);
  assert.deepEqual(two.map((x) => x.align), ["left", "left"]);
  assert.ok(two[0].x < 0.1 * C.width);
  assert.equal(only(draw("title", { align: "right" }).ops, "text")[0].x > C.width / 2, true);
});

test("title fades and rises into place", () => {
  const at = (time: number) => only(draw("title", { draw: 2 }, { time }).ops, "text")[0];
  assert.ok(at(0.5).alpha! < at(1.5).alpha! && at(1.5).alpha! < 1 + 1e-9);
  assert.ok(at(0.5).y > at(2).y);
  assert.equal(at(2).alpha, 1);
});

test("caption: white words on a dark box by default, plain ink without the box", () => {
  const boxed = draw("caption", { text: "Look!" }).ops;
  assert.deepEqual([only(boxed, "rect").length, only(boxed, "text")[0].color], [1, "#ffffff"]);
  const plain = draw("caption", { text: "Look!", box: false }).ops;
  assert.deepEqual([only(plain, "rect").length, only(plain, "text")[0].color], [0, C.ink]);
});

test("lowerThird: a bar and a panel with the name, sliding in from the left", () => {
  const final = draw("lowerThird", { name: "Ada Lovelace", subtitle: "Mathematician", draw: 1 }, { time: 5 }).ops;
  assert.deepEqual(only(final, "text").map((t) => t.text), ["Ada Lovelace", "Mathematician"]);
  const rects = only(final, "rect");
  assert.deepEqual([rects[1].fill, rects[0].x, rects[0].x > 0], ["#e4572e", rects[1].x, true]);
  const mid = only(draw("lowerThird", { name: "Ada", draw: 1 }, { time: 0.4 }).ops, "rect")[0];
  assert.ok(mid.x < rects[0].x, "still sliding in");
  assert.equal(only(draw("lowerThird", { name: "Ada" }).ops, "text").length, 1);
});

// ---- diagram -----------------------------------------------------------------------------------------------------------------

test("diagram (flowchart): one box per item in a row, an arrow between each pair, the chosen one in the accent colour", () => {
  const { ops } = draw("diagram", { items: ["Plan", "Build", "Ship"], highlight: 1 });
  const boxes = only(ops, "rect");
  assert.equal(boxes.length, 3);
  assert.ok(boxes.every((b, i) => i === 0 || (b.x > boxes[i - 1].x + boxes[i - 1].w && b.y === boxes[0].y)));
  assert.deepEqual(boxes.map((b) => b.fill), ["#ffffff", "#e4572e", "#ffffff"]);
  assert.equal(only(ops, "path").filter((p) => p.closed).length, 2, "an arrow head between each pair");
  assert.deepEqual(texts(ops), ["Plan", "Build", "Ship"]);
  const down = only(draw("diagram", { items: ["a", "b", "c"], direction: "down" }).ops, "rect");
  assert.ok(down.every((b, i) => i === 0 || (b.y > down[i - 1].y + down[i - 1].h && b.x === down[0].x)));
});

test("diagram (timeline): dots along a line, names above and below in turn", () => {
  const { ops } = draw("diagram", { kind: "timeline", items: ["1990", "2000", "2010", "2020"] });
  const dots = only(ops, "ellipse");
  assert.equal(dots.length, 4);
  assert.ok(dots.every((d, i) => i === 0 || d.cx > dots[i - 1].cx));
  const labels = only(ops, "text");
  assert.deepEqual(labels.map((t) => t.text), ["1990", "2000", "2010", "2020"]);
  assert.ok(labels[0].y < C.height / 2 && labels[1].y > C.height / 2 && labels[2].y < C.height / 2);
});

test("diagram: the items appear one after another and an empty list is explained", () => {
  const count = (time: number) => only(draw("diagram", { items: ["a", "b", "c", "d"], draw: 4 }, { time }).ops, "rect").length;
  assert.ok(count(0.5) < count(2) && count(2) < count(4));
  assert.equal(count(4), 4);
  assert.match(draw("diagram", { items: [] }).notes[0], /no items/);
});

// ---- settings ----------------------------------------------------------------------------------------------------------------

test("settings are filled in and fixed: text is cut to its limit, lists keep what fits, wrong types fall back to the default", () => {
  const r = resolveGeneratorParams("chart", { title: "x".repeat(500), values: [1, "two", 3, null as unknown as number, Number.NaN], labels: ["a", 2, true as unknown as string], kind: "donut", accent: "red", unknown: 1 });
  assert.equal((r.title as string).length, 80);
  assert.deepEqual(r.values, [1, 3]);
  assert.deepEqual(r.labels, ["a", 2]);
  assert.equal(r.kind, "bar");
  assert.equal(r.accent, "#e4572e");
  assert.equal("unknown" in r, false);
  assert.deepEqual(resolveGeneratorParams("chart", { values: new Array(200).fill(1) }).values, new Array(60).fill(1));
  assert.deepEqual(resolveGeneratorParams("numberLine", {}).marks, []);
  assert.deepEqual(resolveGeneratorParams("nothing", { a: 1 }), {});
});

// ---- helpers --------------------------------------------------------------------------------------------------------------------

test("numbers are written without floating-point dust", () => {
  assert.deepEqual([0.1 + 0.2, -0, 3, 1e-9, 12.3456789, 1000000].map(formatNumber), ["0.3", "0", "3", "0", "12.345679", "1000000"]);
  assert.equal(formatNumber(Number.NaN), "");
});

test("nice steps and ranges use 1, 2 and 5", () => {
  assert.deepEqual([niceStep(10), niceStep(7), niceStep(23), niceStep(0.9), niceStep(1000)], [2, 1, 5, 0.2, 200]);
  assert.deepEqual(niceRange(0, 8), { lo: 0, hi: 8, step: 2 });
  assert.deepEqual(niceRange(-3, 47), { lo: -10, hi: 50, step: 10 });
  assert.deepEqual(niceRange(2, 2), { lo: 1, hi: 3, step: 1 });
  const r = niceRange(0, 7.3);
  assert.ok(r.lo <= 0 && r.hi >= 7.3 && Math.abs(r.hi / r.step - Math.round(r.hi / r.step)) < 1e-9);
});

test("tick marks sit on multiples of the step and are thinned out when there would be too many", () => {
  assert.deepEqual(ticksIn(-2, 2, 1, 50).values, [-2, -1, 0, 1, 2]);
  assert.deepEqual(ticksIn(0.5, 3.5, 1, 50).values, [1, 2, 3]);
  assert.deepEqual(ticksIn(0, 1, 0.1, 50).values, [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
  const thin = ticksIn(0, 1000, 1, 100);
  assert.ok(thin.values.length <= 101 && thin.step === 10);
});

test("a generator's picture is as sharp as asked, never tiny and never huge, in the shape of its size", () => {
  assert.deepEqual(generatorCanvasSize(DEFAULT_GENERATOR_SIZE, 160), { width: 1280, height: 720 });
  assert.deepEqual(generatorCanvasSize([8, 4.5], 1000), { width: 2048, height: 1152 });
  assert.deepEqual(generatorCanvasSize([0.1, 0.05], 100), { width: 128, height: 64 });
  assert.deepEqual(generatorCanvasSize([400, 1], 160), { width: 2048, height: 5 });
  const odd = generatorCanvasSize([3, 7], 100);
  near(odd.width / odd.height, 3 / 7, 0.01);
});

// ---- carrying out the instructions -------------------------------------------------------------------------------------------

test("drawOps draws a path, a rectangle and an ellipse with the colours and widths given, each on its own saved state", () => {
  const r = recorder();
  drawOps(r.ctx, [
    { op: "path", points: [0, 0, 10, 10, 20, 0], stroke: "#ff0000", width: 4 },
    { op: "rect", x: 1, y: 2, w: 3, h: 4, fill: "#00ff00", stroke: "#0000ff", width: 2, alpha: 0.5 },
    { op: "ellipse", cx: 5, cy: 5, rx: 3, ry: 2, fill: "#123456" },
  ]);
  const names = r.names();
  assert.equal(names.filter((n) => n === "save").length, 3);
  assert.equal(names.filter((n) => n === "restore").length, 3);
  assert.deepEqual(names.filter((n) => n === "moveTo").length, 2, "the path and the rectangle");
  const strokes = r.calls.filter((c) => c[0] === "stroke");
  const state = (c: Call) => c[c.length - 1] as Record<string, unknown>;
  assert.deepEqual([state(strokes[0]).strokeStyle, state(strokes[0]).lineWidth], ["#ff0000", 4]);
  assert.equal(state(strokes[1]).globalAlpha, 0.5);
  assert.equal(r.calls.filter((c) => c[0] === "ellipse").length, 1);
  assert.equal(r.calls.filter((c) => c[0] === "fill").length, 2);
});

test("the line look draws outlines only: no fills", () => {
  const r = recorder();
  const ops: DrawOp[] = [{ op: "rect", x: 0, y: 0, w: 5, h: 5, fill: "#ff0000", stroke: "#000000", width: 2 }, { op: "ellipse", cx: 3, cy: 3, rx: 2, ry: 2, fill: "#00ff00", stroke: "#000000", width: 2 }];
  drawOps(r.ctx, ops, { outlineOnly: true, wobble: null });
  assert.equal(r.calls.filter((c) => c[0] === "fill").length, 0);
  assert.equal(r.calls.filter((c) => c[0] === "stroke").length, 2);
});

test("a path with fewer than two points, or a stroke with no width, is not drawn", () => {
  const r = recorder();
  drawOps(r.ctx, [{ op: "path", points: [1, 1], stroke: "#000000" }, { op: "path", points: [1, 1, 2, 2], stroke: "#000000", width: 0 }]);
  assert.equal(r.calls.filter((c) => c[0] === "stroke").length, 0);
});

test("wobble bends lines the same way every time, and not at all when it is off", () => {
  const ops: DrawOp[] = [{ op: "path", points: [0, 100, 400, 100], stroke: "#000000", width: 2 }, { op: "rect", x: 20, y: 20, w: 100, h: 60, stroke: "#000000", width: 2 }];
  const run = (wobble: { seed: number; amplitudePx: number; wavelengthPx: number } | null) => {
    const r = recorder();
    drawOps(r.ctx, ops, { outlineOnly: false, wobble });
    return r.calls.filter((c) => c[0] === "lineTo" || c[0] === "moveTo").map((c) => [c[1], c[2]]);
  };
  const straight = run(null);
  assert.deepEqual(straight, [[0, 100], [400, 100], [20, 20], [120, 20], [120, 80], [20, 80]].map(([x, y], i) => (i < 2 ? [x, y] : [x, y])).slice(0, 2).concat([[20, 20], [120, 20], [120, 80], [20, 80]]));
  const a = run({ seed: 5, amplitudePx: 3, wavelengthPx: 90 });
  const b = run({ seed: 5, amplitudePx: 3, wavelengthPx: 90 });
  const other = run({ seed: 6, amplitudePx: 3, wavelengthPx: 90 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, other);
  assert.ok(a.length > straight.length, "the line is cut into short pieces so it can bend");
  // every point stays within the amplitude of where the straight line is
  const onTheLine = a.filter(([, y]) => Math.abs((y as number) - 100) < 10);
  assert.ok(onTheLine.every(([, y]) => Math.abs((y as number) - 100) <= 3 + 1e-9));
  assert.ok(a.some(([, y]) => Math.abs((y as number) - 100) > 0.2 && Math.abs((y as number) - 100) < 10), "it actually wobbles");
});

test("text that must fit is wrapped and shrunk until it does, and short text is left alone", () => {
  const r = recorder();
  drawOps(r.ctx, [{ op: "text", x: 100, y: 50, text: "A very long title that cannot fit on one line at this size", size: 60, color: "#000000", font: "sans", align: "center", fit: { width: 200, height: 100 } }]);
  const lines = r.calls.filter((c) => c[0] === "fillText");
  assert.ok(lines.length >= 2, "wrapped");
  const finalState = lines[0][lines[0].length - 1] as { font: string };
  const px = Number(/(\d+(?:\.\d+)?)px/.exec(finalState.font)![1]);
  assert.ok(px < 60, `shrunk to ${px}`);
  for (const c of lines) assert.ok(String(c[1]).length * px * 0.55 <= 200.5, `"${c[1]}" is too wide`);
  assert.ok(lines.length * px * 1.2 <= 100.5, "fits the height");
  const short = recorder();
  drawOps(short.ctx, [{ op: "text", x: 10, y: 10, text: "Hi", size: 40, color: "#000000", font: "sans", align: "left", fit: { width: 300, height: 100 } }]);
  const calls = short.calls.filter((c) => c[0] === "fillText");
  assert.equal(calls.length, 1);
  assert.match(String((calls[0][calls[0].length - 1] as { font: string }).font), /40px/);
});

test("text without a box is one line at its anchor, and empty text draws nothing", () => {
  const r = recorder();
  drawOps(r.ctx, [{ op: "text", x: 7, y: 9, text: "Go", size: 20, color: "#abcdef", font: "mono", align: "right" }, { op: "text", x: 1, y: 1, text: "", size: 20, color: "#000000", font: "sans", align: "left" }]);
  const calls = r.calls.filter((c) => c[0] === "fillText");
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0][1], calls[0][2], calls[0][3]], ["Go", 7, 9]);
  const state = calls[0][calls[0].length - 1] as Record<string, unknown>;
  assert.deepEqual([state.fillStyle, state.textAlign, state.textBaseline], ["#abcdef", "right", "middle"]);
});

test("ellipse points run around the whole shape, or a part of it, and a pie starts at its centre", () => {
  const whole = ellipsePoints(0, 0, 10, 5, 0, Math.PI * 2, false);
  near(whole[0], 10);
  near(whole[whole.length - 2], 10, 1e-9);
  const pie = ellipsePoints(3, 4, 10, 10, 0, Math.PI / 2, true);
  assert.deepEqual([pie[0], pie[1]], [3, 4]);
  near(pie[pie.length - 2], 3, 1e-9);
  near(pie[pie.length - 1], 14, 1e-9);
});

test("roundOps writes instructions as stable text", () => {
  assert.deepEqual(roundOps([{ op: "rect", x: 1 / 3, y: 0, w: 1, h: 1 }]), [{ op: "rect", x: 0.333333, y: 0, w: 1, h: 1 }]);
  assert.deepEqual(PLAIN_STYLE, { outlineOnly: false, wobble: null });
});

// ---- the shipped example scenes ------------------------------------------------------------------------------------------------

test("the generator example scenes load cleanly, every generator in them is drawn, and draws without warnings at every moment", () => {
  const root = new URL("../../../apps/shared/scene-studio/scenes/valid/", import.meta.url);
  for (const file of ["08-line-number-line", "11-flat-graph-lesson", "12-dark-chart-and-diagram"]) {
    const r = validateScene(JSON.parse(readFileSync(new URL(`${file}.json`, root), "utf8")), { knownTypes: BUILDER_TYPES });
    assert.ok(r.ok && r.scene, file);
    assert.deepEqual(r.issues, [], file);
    const scene = r.scene;
    assert.deepEqual(checkAgainstRegistry(scene, { statusOf: () => "unknown" }), [], file);
    const plans = planObjects(scene, { uploads: new Set() });
    for (const o of scene.objects) {
      const plan = plans.find((p) => p.id === o.id)!;
      assert.ok(!plan.standIn && plan.type === "generator", `${file}/${o.id} is drawn, not a stand-in`);
      for (const time of [0, 0.5, 1.5, 3, 6, scene.settings.duration]) {
        const out = drawGenerator(o.generator!, plan.params, { ...C, time });
        assert.deepEqual(out.notes, [], `${file}/${o.id} at ${time}`);
      }
      assert.ok(drawGenerator(o.generator!, plan.params, { ...C, time: scene.settings.duration }).ops.length > 0, `${file}/${o.id} shows something at the end`);
    }
  }
});

// ---- vectors for Kotlin and Swift --------------------------------------------------------------------------------------------

const VECTOR_FILE = new URL("../../../apps/shared/scene-studio/generator-vectors.json", import.meta.url);

function buildVectors() {
  const canvas = { width: 1280, height: 720, ink: "#111111", line: 3, seed: 7 };
  const cases: { name: string; generator: string; params: Record<string, ParamValue>; time: number }[] = [
    { name: "number line with two named marks", generator: "numberLine", params: { from: -5, to: 5, marks: [-2, 3], labels: ["a", "b"] }, time: 10 },
    { name: "number line half drawn", generator: "numberLine", params: { from: 0, to: 20, step: 5, marks: [7], draw: 4 }, time: 1 },
    { name: "axes with the origin off to one side", generator: "axis", params: { xMin: 2, xMax: 12, yMin: -4, yMax: 6, xStep: 2 }, time: 10 },
    { name: "graph of x squared", generator: "graph", params: { expression: "x^2 - 3", xMin: -4, xMax: 4, yMin: -4, yMax: 10, yStep: 2 }, time: 10 },
    { name: "graph of tan, cut at its jumps", generator: "graph", params: { expression: "tan(x)", xMin: -6, xMax: 6, yMin: -4, yMax: 4 }, time: 10 },
    { name: "graph of data points", generator: "graph", params: { expression: "", points: [1, 2, 2, 4, 3, 9], yMax: 10, mode: "line" }, time: 10 },
    { name: "bar chart with a title", generator: "chart", params: { kind: "bar", values: [2, 4, 8, -3], labels: ["a", "b", "c", "d"], title: "Sales" }, time: 10 },
    { name: "line chart", generator: "chart", params: { kind: "line", values: [1, 3, 2, 5, 4] }, time: 10 },
    { name: "pie chart, half drawn", generator: "chart", params: { kind: "pie", values: [1, 1, 2], labels: ["x", "y", "z"], draw: 2 }, time: 1 },
    { name: "scatter chart", generator: "chart", params: { kind: "scatter", values: [1, 2, 3, 5, 4, 1, 6, 6] }, time: 10 },
    { name: "title with subtitle", generator: "title", params: { text: "Fractions", subtitle: "Part one", align: "left" }, time: 10 },
    { name: "caption with box", generator: "caption", params: { text: "Look closely" }, time: 10 },
    { name: "lower third sliding in", generator: "lowerThird", params: { name: "Ada Lovelace", subtitle: "Mathematician", draw: 1 }, time: 0.5 },
    { name: "flowchart with a highlight", generator: "diagram", params: { items: ["Plan", "Build", "Ship"], highlight: 1 }, time: 10 },
    { name: "timeline", generator: "diagram", params: { kind: "timeline", items: ["1990", "2000", "2010", "2020"] }, time: 10 },
    { name: "a formula that cannot be read", generator: "graph", params: { expression: "2 +* x" }, time: 10 },
    { name: "floor plan with a room it cannot read", generator: "floorPlan", params: { rooms: ["Living room 5x4", "Kitchen 3x4", "Bedroom 4x3.5", "Bathroom 2.5x2", "Big hall"] }, time: 10 },
    { name: "floor plan half drawn", generator: "floorPlan", params: { draw: 4 }, time: 1.5 },
    { name: "map shaded by numbers", generator: "map", params: { regions: ["North", "East", "South", "West"], values: [3, 9, 4, 7], title: "Sales" }, time: 10 },
    { name: "map with no roads or compass", generator: "map", params: { regions: ["A", "B", "C"], roads: false, compass: false, labels: false }, time: 10 },
    { name: "koch curve", generator: "lsystem", params: { preset: "koch", iterations: 2 }, time: 10 },
    { name: "tree grown half way", generator: "lsystem", params: { preset: "tree", iterations: 2, draw: 4 }, time: 2 },
    { name: "custom rules turning in 3D with wander", generator: "lsystem", params: { preset: "custom", axiom: "F", rules: ["F=F[+F]F[-F]F"], angle: 30, iterations: 2, view: "turning", wild: 0.5 }, time: 3 },
    { name: "water molecule", generator: "molecule", params: { molecule: "water" }, time: 2 },
    { name: "ethanol from its formula, turning", generator: "molecule", params: { molecule: "C2H5OH", spin: 40, tilt: 25 }, time: 3.5 },
    { name: "a molecule from its own atoms, with a line it cannot read", generator: "molecule", params: { atoms: ["Na 0 0 0", "Cl 2.36 0 0", "oops"] }, time: 1 },
    { name: "cube", generator: "solid", params: { shape: "cube" }, time: 1.5 },
    { name: "dodecahedron as a wire frame", generator: "solid", params: { shape: "dodecahedron", style: "wire", spin: 20 }, time: 4 },
    { name: "cone", generator: "solid", params: { shape: "cone", facts: false }, time: 2 },
    { name: "surface of x squared minus y squared", generator: "graph3d", params: { expression: "x^2 - y^2", xMin: -2, xMax: 2, yMin: -2, yMax: 2, detail: 6 }, time: 3 },
    { name: "3D points as a wire frame next to a surface", generator: "graph3d", params: { expression: "x*y", detail: 4, style: "wire", points: [1, 1, 1, -2, 2, -4] }, time: 1 },
    { name: "pattern: stripes", generator: "shaderArt", params: { pattern: "stripes", scale: 4 }, time: 1.3 },
    { name: "pattern: checker", generator: "shaderArt", params: { pattern: "checker", scale: 3 }, time: 1.3 },
    { name: "pattern: dots", generator: "shaderArt", params: { pattern: "dots", scale: 3 }, time: 1.3 },
    { name: "pattern: waves", generator: "shaderArt", params: { pattern: "waves", scale: 6 }, time: 1.3 },
    { name: "pattern: rings", generator: "shaderArt", params: { pattern: "rings", scale: 3 }, time: 1.3 },
    { name: "pattern: triangles", generator: "shaderArt", params: { pattern: "triangles", scale: 3 }, time: 1.3 },
    { name: "pattern: bubbles", generator: "shaderArt", params: { pattern: "bubbles", scale: 3 }, time: 1.3 },
    { name: "pattern: confetti", generator: "shaderArt", params: { pattern: "confetti", scale: 3 }, time: 1.3 },
    { name: "pattern: grid", generator: "shaderArt", params: { pattern: "grid", scale: 3 }, time: 1.3 },
    { name: "figure walking, seen from the side", generator: "figure", params: { clip: "Walk" }, time: 0.3 },
    { name: "figure talking, three-quarter view, long hair", generator: "figure", params: { clip: "Talk", view: "three-quarter", hair: "long", hairColor: "#7a3b1e", mouth: "talking" }, time: 0.7 },
    { name: "figure waving, afro, facing left", generator: "figure", params: { clip: "Wave", hair: "afro", facing: "left", skin: "#8d5a3b", shirt: "#d94f3f" }, time: 0.4 },
    { name: "figure running, cap", generator: "figure", params: { clip: "Run", hair: "cap", shirt: "#2e9c6a" }, time: 0.2 },
    { name: "figure sitting on its chair", generator: "figure", params: { clip: "Sit", view: "side" }, time: 1 },
    { name: "figure swimming", generator: "figure", params: { clip: "Swim", ground: false }, time: 0.5 },
    { name: "figure falling", generator: "figure", params: { clip: "Fall", ground: false, hair: "bun" }, time: 0.6 },
    { name: "stick figure walking, half drawn", generator: "figure", params: { clip: "Walk", style: "stick", draw: 3 }, time: 1.2 },
  ];
  const formulas = ["x^2 - 3", "2(x + 1)", "sin(x) / x", "-2^2", "2^3^2", "sqrt(x) + abs(x - 4)", "ln(x) + log(100)", "1/2x", "pi * x", "(x + 1)(x - 1)"];
  const xs = [-2.5, -1, 0, 0.5, 3, 7.25];
  const xys = [[-1, 2], [0, 0], [1.5, -0.5], [2, 3], [-2.5, -2.5]];
  return {
    description:
      "Generator vectors: the drawing instructions (generator-draw.ts) each generator makes for given settings and time, on a 1280 x 720 picture with ink #111111 and base line width 3, numbers rounded to 6 decimals; and the values of formulas (generator-expr.ts). Kotlin and Swift must make the same instructions: same kinds, same order, numbers within `tolerance`, text and colours exactly. `notes` are the plain-words messages (compared exactly). Settings are given as a scene would give them: fill in defaults and clamp as the registry does before drawing. Regenerate with UPDATE_SCENE_STUDIO_VECTORS=1 only when a recipe deliberately changes.",
    tolerance: 1e-5,
    canvas,
    cases: cases.map((c) => {
      const out = drawGenerator(c.generator, c.params, { ...canvas, time: c.time });
      return { ...c, ops: roundOps(out.ops), notes: out.notes };
    }),
    formulas: formulas.map((text) => {
      const parsed = parseFormula(text);
      return { text, values: xs.map((x) => (parsed.ok ? Math.round(parsed.evaluate(x) * 1e9) / 1e9 : null)).map((v) => (v === null || Number.isFinite(v) ? v : String(v))) };
    }),
    formulaXs: xs,
    // formulas of x and y (the 3D graph): each is read with y allowed and evaluated at these (x, y) pairs
    formulasXY: ["x^2 - y^2", "sin(x)*cos(y)", "sqrt(x^2 + y^2)", "x*y + 1", "-y^2"].map((text) => {
      const parsed = parseFormula(text, true);
      return { text, values: xys.map(([x, y]) => (parsed.ok ? Math.round(parsed.evaluate(x, y) * 1e9) / 1e9 : null)) };
    }),
    formulaXYs: xys,
  };
}

test("generator vectors match the stored file", () => {
  const fresh = buildVectors();
  if (process.env.UPDATE_SCENE_STUDIO_VECTORS === "1") writeFileSync(VECTOR_FILE, `${JSON.stringify(fresh, null, 2)}\n`);
  const stored = JSON.parse(readFileSync(VECTOR_FILE, "utf8"));
  assert.deepEqual(stored, JSON.parse(JSON.stringify(fresh)), "a generator changed: regenerate with UPDATE_SCENE_STUDIO_VECTORS=1 if that is intended");
  // every generator that is drawn appears in the vectors, so native readers cannot forget one
  assert.deepEqual([...new Set(fresh.cases.map((c) => c.generator))].sort(), [...RECIPE_NAMES].sort());
});

test("in the line look the caption and the lower third are outlined and written in the scene's ink, never in white on the paper", () => {
  const inks = (name: string, params: Record<string, ParamValue>, outlineOnly: boolean) => {
    const out = drawGenerator(name, params, { ...C, ink: "#223344", outlineOnly });
    return { texts: out.ops.filter((o) => o.op === "text").map((o) => (o as { color: string }).color), outlined: out.ops.filter((o) => o.op === "rect").every((o) => (o as { stroke?: string }).stroke !== undefined) };
  };
  for (const [name, params] of [["caption", { text: "Look" }], ["lowerThird", { name: "Ada", subtitle: "Maths" }], ["lowerThird", { name: "Ada" }]] as const) {
    const lined = inks(name, params, true);
    assert.ok(lined.texts.length > 0 && lined.texts.every((c) => c === "#223344"), `${name}: ${lined.texts}`);
    assert.ok(lined.outlined, `${name}: a box with no outline would disappear`);
    // everywhere else it is as before: light words on a dark box
    assert.ok(inks(name, params, false).texts.every((c) => c === "#ffffff" || c === "#d6dbe1"), name);
    assert.equal(inks(name, params, false).outlined, false);
  }
  assert.deepEqual(drawGenerator("caption", { text: "A" }, { ...C, outlineOnly: false }), drawGenerator("caption", { text: "A" }, C), "unset means the plain look");
});
