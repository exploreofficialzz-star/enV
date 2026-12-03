/**
 * Built-in generators (build plan, "Generators and export formats"): recipes that turn a few settings into drawn
 * content. Every recipe is a pure function of its settings, the time and the scene seed, so it scrubs exactly and exports
 * identically. A recipe only makes drawing instructions (generator-draw.ts); it never touches a canvas, never reads a
 * clock and never runs code from the scene. Settings come from the registry (registry.ts), already filled in and clamped.
 *
 * Every drawn generator can start late and draw itself in: `start` is when it begins (seconds into the scene) and `draw`
 * how many seconds it takes (0 = all at once). Sizes are relative to the picture's height, so a recipe looks the same at any
 * resolution. These are the limits of this first set:
 *  - numberLine, axis, graph: one horizontal and one vertical axis; no logarithmic scale, no second formula.
 *  - chart: one series; no legends, stacking or axes titles. Pie slices below 0 count as 0.
 *  - title, caption, lowerThird: plain text that wraps and shrinks to fit; no styles inside the text.
 *  - diagram: a straight row or column of boxes (flowchart) or dots (timeline); no branches yet.
 * The later generators each live in their own file (generator-floorplan, -map, -lsystem, -molecule, -solid, -graph3d, -pattern) and
 * state their own limits there; the 3D ones (molecule, solid, graph3d, lsystem "turning") are pictures of a turning 3D model drawn on
 * the sheet, not objects in the scene's own 3D world (generator-3d.ts).
 */
import { parseFormula } from "./generator-expr.ts";
import type { DrawOp } from "./generator-draw.ts";
import { getGenerator, resolveGeneratorParams } from "./registry.ts";
import type { ParamList, ParamValue } from "./types.ts";
import { figure } from "./generator-figure.ts";
import { floorPlan } from "./generator-floorplan.ts";
import { graph3d } from "./generator-graph3d.ts";
import { lsystem } from "./generator-lsystem.ts";
import { map } from "./generator-map.ts";
import { molecule } from "./generator-molecule.ts";
import { shaderArt } from "./generator-pattern.ts";
import { solid } from "./generator-solid.ts";

export interface GeneratorContext {
  /** Size of the generator's own picture, in pixels. */
  width: number;
  height: number;
  /** Scene time in seconds. */
  time: number;
  /** The scene's seed (generators with randomness use it; these first ones have none). */
  seed: number;
  /** The colour for lines and text that contrasts with what is behind. */
  ink: string;
  /** The base line thickness in pixels. */
  line: number;
  /** True in the 1d line look, where every fill is skipped: a recipe that puts light text on a coloured shape should use `ink` instead. */
  outlineOnly?: boolean;
}

export interface GeneratorDrawing {
  ops: DrawOp[];
  /** Plain-words things the person should know (a formula that could not be read, a setting that was fixed). */
  notes: string[];
}

type Params = Record<string, ParamValue>;
type Recipe = (params: Params, c: GeneratorContext, progress: number) => GeneratorDrawing;

// ---- small helpers -----------------------------------------------------------------------------------------------------

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const easeOut = (u: number) => 1 - (1 - clamp01(u)) * (1 - clamp01(u));

const numberOf = (p: Params, key: string, fallback = 0): number => (typeof p[key] === "number" && Number.isFinite(p[key] as number) ? (p[key] as number) : fallback);
const textOf = (p: Params, key: string, fallback = ""): string => (typeof p[key] === "string" ? (p[key] as string) : typeof p[key] === "number" ? String(p[key]) : fallback);
const flagOf = (p: Params, key: string, fallback = false): boolean => (typeof p[key] === "boolean" ? (p[key] as boolean) : fallback);
const listOf = (p: Params, key: string): ParamList => (Array.isArray(p[key]) ? (p[key] as ParamList) : []);
const numbersOf = (p: Params, key: string): number[] => listOf(p, key).filter((x): x is number => typeof x === "number" && Number.isFinite(x));

/** A number as short text: no floating-point dust, no "-0". */
export function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return "";
  const text = String(Number(v.toFixed(6)));
  return text === "-0" ? "0" : text;
}

/** A 1-2-5 step that gives about `target` divisions of `range`. */
export function niceStep(range: number, target = 5): number {
  const raw = Math.max(range, 1e-12) / target;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / magnitude;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * magnitude;
}

/** A range widened to whole steps: [lo, hi] and the step between marks. */
export function niceRange(lo: number, hi: number, target = 5): { lo: number; hi: number; step: number } {
  if (!(hi > lo)) return { lo: lo - 1, hi: lo + 1, step: 1 };
  const step = niceStep(hi - lo, target);
  return { lo: Math.floor(lo / step + 1e-9) * step, hi: Math.ceil(hi / step - 1e-9) * step, step };
}

/** The multiples of `step` inside [min, max]; the step is made larger when there would be more than `limit` marks. */
export function ticksIn(min: number, max: number, step: number, limit: number): { values: number[]; step: number } {
  let s = step;
  if ((max - min) / s > limit) s = s * Math.ceil((max - min) / s / limit);
  const first = Math.ceil(min / s - 1e-9);
  const last = Math.floor(max / s + 1e-9);
  const values: number[] = [];
  for (let k = first; k <= last; k++) values.push(Number((k * s).toFixed(9)));
  return { values, step: s };
}

const labelSize = (c: GeneratorContext, factor = 1) => Math.max(10, 0.055 * c.height * factor);

function arrowHead(x: number, y: number, dx: number, dy: number, size: number, ink: string): DrawOp {
  // the tip is at (x, y), pointing along (dx, dy) (a unit vector)
  const bx = x - dx * size;
  const by = y - dy * size;
  const nx = -dy * size * 0.45;
  const ny = dx * size * 0.45;
  return { op: "path", points: [x, y, bx + nx, by + ny, bx - nx, by - ny], closed: true, fill: ink, stroke: ink, width: 1 };
}

/** The standard drawing-in: 0 before it starts, 1 when it is done, eased in between. */
export function progressOf(params: Params, time: number): number {
  const start = numberOf(params, "start", 0);
  const draw = numberOf(params, "draw", 0);
  if (time < start) return 0;
  if (draw <= 0) return 1;
  return clamp01((time - start) / draw);
}

// ---- axes (shared by axis, graph and scatter charts) ---------------------------------------------------------------------

interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface Range {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xStep: number;
  yStep: number;
}

function fixRange(r: Range, notes: string[]): Range {
  const out = { ...r };
  if (!(out.xMax > out.xMin)) {
    notes.push(`The horizontal axis must run upwards (xMin ${out.xMin}, xMax ${out.xMax}), so it runs from ${out.xMin} to ${out.xMin + 10}.`);
    out.xMax = out.xMin + 10;
  }
  if (!(out.yMax > out.yMin)) {
    notes.push(`The vertical axis must run upwards (yMin ${out.yMin}, yMax ${out.yMax}), so it runs from ${out.yMin} to ${out.yMin + 10}.`);
    out.yMax = out.yMin + 10;
  }
  return out;
}

const plotArea = (c: GeneratorContext, top = 0.08): Area => ({ x0: 0.11 * c.width, y0: top * c.height, x1: 0.95 * c.width, y1: 0.87 * c.height });

function makeMap(area: Area, r: Range) {
  return {
    X: (v: number) => area.x0 + ((v - r.xMin) / (r.xMax - r.xMin)) * (area.x1 - area.x0),
    Y: (v: number) => area.y1 - ((v - r.yMin) / (r.yMax - r.yMin)) * (area.y1 - area.y0),
  };
}

/** Axes with grid, ticks and numbers, drawn in over `progress`. */
function axesOps(c: GeneratorContext, area: Area, r: Range, options: { grid: boolean; numbers: boolean; progress: number }, notes: string[]): DrawOp[] {
  const ops: DrawOp[] = [];
  const { X, Y } = makeMap(area, r);
  const e = easeOut(options.progress);
  const xAxisY = Y(clamp(0, r.yMin, r.yMax));
  const yAxisX = X(clamp(0, r.xMin, r.xMax));
  const xt = ticksIn(r.xMin, r.xMax, r.xStep, 40);
  const yt = ticksIn(r.yMin, r.yMax, r.yStep, 40);
  if (xt.step !== r.xStep) notes.push(`There would be too many marks on the horizontal axis, so they are ${formatNumber(xt.step)} apart.`);
  if (yt.step !== r.yStep) notes.push(`There would be too many marks on the vertical axis, so they are ${formatNumber(yt.step)} apart.`);
  const reachX = area.x0 + (area.x1 - area.x0) * e;
  const reachY = area.y1 - (area.y1 - area.y0) * e;
  const size = labelSize(c, 0.8);
  const tick = 0.012 * c.height;

  if (options.grid) {
    for (const v of xt.values) if (X(v) <= reachX && Math.abs(X(v) - yAxisX) > 0.5) ops.push({ op: "path", points: [X(v), area.y1, X(v), area.y0], stroke: c.ink, width: Math.max(1, c.line * 0.5), alpha: 0.18 });
    for (const v of yt.values) if (Y(v) >= reachY && Math.abs(Y(v) - xAxisY) > 0.5) ops.push({ op: "path", points: [area.x0, Y(v), area.x1, Y(v)], stroke: c.ink, width: Math.max(1, c.line * 0.5), alpha: 0.18 });
  }
  ops.push({ op: "path", points: [area.x0, xAxisY, reachX, xAxisY], stroke: c.ink, width: c.line * 1.3 });
  ops.push({ op: "path", points: [yAxisX, area.y1, yAxisX, reachY], stroke: c.ink, width: c.line * 1.3 });
  ops.push(arrowHead(reachX, xAxisY, 1, 0, 0.026 * c.height, c.ink));
  ops.push(arrowHead(yAxisX, reachY, 0, -1, 0.026 * c.height, c.ink));

  const everyX = Math.max(1, Math.ceil((size * 0.62 * Math.max(...xt.values.map((v) => formatNumber(v).length), 1) * 1.3) / Math.max(1, Math.abs(X(r.xMin + xt.step) - X(r.xMin)))));
  xt.values.forEach((v, i) => {
    const x = X(v);
    if (x > reachX + 0.5) return;
    ops.push({ op: "path", points: [x, xAxisY - tick, x, xAxisY + tick], stroke: c.ink, width: c.line });
    if (options.numbers && i % everyX === 0 && !(v === 0 && yAxisX === X(0))) ops.push({ op: "text", x, y: Math.min(xAxisY + 0.055 * c.height, c.height - size * 0.6), text: formatNumber(v), size, color: c.ink, font: "sans", align: "center" });
  });
  const everyY = Math.max(1, Math.ceil((size * 1.6) / Math.max(1, Math.abs(Y(r.yMin + yt.step) - Y(r.yMin)))));
  yt.values.forEach((v, i) => {
    const y = Y(v);
    if (y < reachY - 0.5) return;
    ops.push({ op: "path", points: [yAxisX - tick, y, yAxisX + tick, y], stroke: c.ink, width: c.line });
    if (options.numbers && i % everyY === 0 && !(v === 0 && xAxisY === Y(0))) ops.push({ op: "text", x: Math.max(yAxisX - 0.02 * c.height, size * 2.4), y, text: formatNumber(v), size, color: c.ink, font: "sans", align: "right" });
  });
  if (options.numbers && r.xMin <= 0 && r.xMax >= 0 && r.yMin <= 0 && r.yMax >= 0 && e > 0) ops.push({ op: "text", x: yAxisX - 0.02 * c.height, y: xAxisY + 0.05 * c.height, text: "0", size, color: c.ink, font: "sans", align: "right" });
  return ops;
}

// ---- numberLine ----------------------------------------------------------------------------------------------------------

const numberLine: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const from = numberOf(params, "from", -5);
  let to = numberOf(params, "to", 5);
  if (!(to > from)) {
    notes.push(`The number line must run upwards ("from" ${from}, "to" ${to}), so it runs from ${from} to ${from + 10}.`);
    to = from + 10;
  }
  const requested = numberOf(params, "step", 1);
  const ticks = ticksIn(from, to, requested, 200);
  if (ticks.step !== requested) notes.push(`There would be too many tick marks, so they are ${formatNumber(ticks.step)} apart.`);
  const ink = c.ink;
  const accent = textOf(params, "accent", "#e4572e");
  const margin = 0.07 * c.width;
  const x0 = margin;
  const x1 = c.width - margin;
  const y = c.height / 2;
  const X = (v: number) => x0 + ((v - from) / (to - from)) * (x1 - x0);
  const reach = x0 + (x1 - x0) * easeOut(progress);
  const size = labelSize(c);
  const ops: DrawOp[] = [{ op: "path", points: [x0, y, reach, y], stroke: ink, width: c.line * 1.4 }];
  if (flagOf(params, "arrows", true)) {
    ops.push(arrowHead(reach, y, 1, 0, 0.035 * c.height, ink));
    ops.push(arrowHead(x0, y, -1, 0, 0.035 * c.height, ink));
  }
  const spacing = Math.abs(X(from + ticks.step) - X(from));
  const widest = Math.max(1, ...ticks.values.map((v) => formatNumber(v).length));
  const every = Math.max(1, Math.ceil((size * 0.62 * widest * 1.4) / Math.max(1, spacing)));
  ticks.values.forEach((v, i) => {
    const x = X(v);
    if (x > reach + 0.5) return;
    const long = v === 0;
    const half = (long ? 0.045 : 0.027) * c.height;
    ops.push({ op: "path", points: [x, y - half, x, y + half], stroke: ink, width: c.line * (long ? 1.6 : 1) });
    if (flagOf(params, "numbers", true) && i % every === 0) ops.push({ op: "text", x, y: y + 0.1 * c.height, text: formatNumber(v), size, color: ink, font: "sans", align: "center" });
  });
  const marks = numbersOf(params, "marks");
  const names = listOf(params, "labels");
  marks.forEach((m, i) => {
    if (m < from || m > to) {
      if (progress >= 1) notes.push(`The mark ${formatNumber(m)} is outside the number line (${formatNumber(from)} to ${formatNumber(to)}), so it is left out.`);
      return;
    }
    const x = X(m);
    if (x > reach + 0.5) return;
    ops.push({ op: "ellipse", cx: x, cy: y, rx: 0.024 * c.height, ry: 0.024 * c.height, fill: accent, stroke: ink, width: c.line });
    const name = names[i] !== undefined ? String(names[i]) : formatNumber(m);
    ops.push({ op: "text", x, y: y - 0.11 * c.height, text: name, size: size * 1.2, color: accent, font: "sans", align: "center" });
  });
  return { ops, notes };
};

// ---- axis and graph --------------------------------------------------------------------------------------------------------

const rangeOf = (params: Params): Range => ({
  xMin: numberOf(params, "xMin", -5),
  xMax: numberOf(params, "xMax", 5),
  yMin: numberOf(params, "yMin", -5),
  yMax: numberOf(params, "yMax", 5),
  xStep: numberOf(params, "xStep", 1),
  yStep: numberOf(params, "yStep", 1),
});

const axis: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const r = fixRange(rangeOf(params), notes);
  return { ops: axesOps(c, plotArea(c), r, { grid: flagOf(params, "grid", true), numbers: flagOf(params, "numbers", true), progress }, notes), notes };
};

type Point = [number, number];

/** The pieces of the curve y = f(x) that lie inside the picture's y range, cut where they cross its edges and at jumps (asymptotes). */
export function curvePieces(f: (x: number) => number, xMin: number, xMax: number, yMin: number, yMax: number, samples: number): Point[][] {
  const pieces: Point[][] = [];
  let current: Point[] = [];
  const flush = () => {
    if (current.length >= 2) pieces.push(current);
    current = [];
  };
  const span = yMax - yMin;
  const inside = (y: number) => y >= yMin && y <= yMax;
  const edge = (a: Point, b: Point, y: number): Point => [a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), y];
  let prev: Point | null = null;
  for (let i = 0; i <= samples; i++) {
    const x = xMin + ((xMax - xMin) * i) / samples;
    const y = f(x);
    if (!Number.isFinite(y)) {
      flush();
      prev = null;
      continue;
    }
    const here: Point = [x, y];
    if (prev && Math.abs(y - prev[1]) > 4 * span && Math.sign(y) !== Math.sign(prev[1])) {
      flush(); // a jump across the picture: an asymptote, not a line
    } else if (prev) {
      const a = prev;
      if (inside(a[1]) && inside(y)) {
        if (current.length === 0) current.push(a);
        current.push(here);
      } else if (inside(a[1]) && !inside(y)) {
        if (current.length === 0) current.push(a);
        current.push(edge(a, here, y > yMax ? yMax : yMin));
        flush();
      } else if (!inside(a[1]) && inside(y)) {
        flush();
        current.push(edge(a, here, a[1] > yMax ? yMax : yMin), here);
      } else if ((a[1] < yMin && y > yMax) || (a[1] > yMax && y < yMin)) {
        flush();
        current.push(edge(a, here, a[1] < yMin ? yMin : yMax), edge(a, here, a[1] < yMin ? yMax : yMin));
        flush();
      }
    } else if (inside(y)) {
      current.push(here);
    }
    prev = here;
  }
  flush();
  return pieces;
}

const graph: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const r = fixRange(rangeOf(params), notes);
  const area = plotArea(c);
  const ops = axesOps(c, area, r, { grid: flagOf(params, "grid", true), numbers: flagOf(params, "numbers", true), progress: Math.min(1, progress * 2) }, notes);
  const { X, Y } = makeMap(area, r);
  const accent = textOf(params, "accent", "#e4572e");
  const e = easeOut(progress);
  const line = c.line * 1.8;

  const expression = textOf(params, "expression", "x").trim();
  if (expression !== "") {
    const parsed = parseFormula(expression);
    if (!parsed.ok) {
      notes.push(`The formula "${expression}" could not be read: ${parsed.reason}.`);
    } else {
      const upTo = r.xMin + (r.xMax - r.xMin) * e;
      if (upTo > r.xMin) {
        for (const piece of curvePieces(parsed.evaluate, r.xMin, upTo, r.yMin, r.yMax, 320)) {
          ops.push({ op: "path", points: piece.flatMap(([x, y]) => [X(x), Y(y)]), stroke: accent, width: line });
        }
      }
    }
  }

  const flat = numbersOf(params, "points");
  const pairs: Point[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pairs.push([flat[i], flat[i + 1]]);
  if (flat.length % 2 === 1) notes.push("The list of points has a number left over: points are given as x, y, x, y, ..., so the last one is ignored.");
  const visible = pairs.slice(0, Math.ceil(pairs.length * e - 1e-9));
  const within = (p: Point) => p[0] >= r.xMin && p[0] <= r.xMax && p[1] >= r.yMin && p[1] <= r.yMax;
  if (progress >= 1 && pairs.some((p) => !within(p))) notes.push("Some points are outside the axes, so they are left out.");
  const shown = visible.filter(within);
  if (textOf(params, "mode", "line") === "line" && shown.length >= 2) ops.push({ op: "path", points: shown.flatMap(([x, y]) => [X(x), Y(y)]), stroke: accent, width: line });
  for (const [x, y] of shown) ops.push({ op: "ellipse", cx: X(x), cy: Y(y), rx: 0.016 * c.height, ry: 0.016 * c.height, fill: accent, stroke: c.ink, width: c.line * 0.8 });
  return { ops, notes };
};

// ---- chart -------------------------------------------------------------------------------------------------------------------

export const CHART_PALETTE = ["#e4572e", "#2e86ab", "#f2b134", "#5aa469", "#8e6c8a", "#4f5d75", "#d1495b", "#7d8491"] as const;

const chart: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const kind = textOf(params, "kind", "bar");
  const accent = textOf(params, "accent", "#e4572e");
  const title = textOf(params, "title", "");
  const values = numbersOf(params, "values");
  const names = listOf(params, "labels");
  const ops: DrawOp[] = [];
  const size = labelSize(c, 0.85);
  const top = title !== "" ? 0.2 : 0.08;
  if (title !== "") ops.push({ op: "text", x: c.width / 2, y: 0.09 * c.height, text: title, size: 0.075 * c.height, color: c.ink, font: "sans", align: "center", fit: { width: 0.9 * c.width, height: 0.13 * c.height }, alpha: easeOut(progress * 3) });
  if (values.length === 0) {
    notes.push("The chart has no numbers to show.");
    return { ops, notes };
  }
  const nameOf = (i: number): string => (names[i] !== undefined ? String(names[i]) : kind === "pie" ? "" : String(i + 1));

  if (kind === "pie") {
    const positive = values.map((v) => Math.max(0, v));
    const total = positive.reduce((a, b) => a + b, 0);
    if (total <= 0) {
      notes.push("A pie chart needs at least one number above zero.");
      return { ops, notes };
    }
    const cx = c.width / 2;
    const cy = (top + 0.93) * 0.5 * c.height;
    const r = Math.min(c.width * 0.3, (0.93 - top) * 0.5 * c.height * 0.85);
    const swept = Math.PI * 2 * easeOut(progress);
    let a = -Math.PI / 2;
    positive.forEach((v, i) => {
      const sweep = (v / total) * Math.PI * 2;
      const from = a;
      const to = Math.min(a + sweep, -Math.PI / 2 + swept);
      a += sweep;
      if (v <= 0 || to <= from + 1e-6) return;
      const colour = i === 0 ? accent : CHART_PALETTE[i % CHART_PALETTE.length];
      ops.push({ op: "ellipse", cx, cy, rx: r, ry: r, from, to, pie: true, fill: colour, stroke: c.ink, width: c.line });
      if (to >= from + sweep - 1e-6) {
        const mid = from + sweep / 2;
        const percent = `${Math.round((v / total) * 100)}%`;
        const name = nameOf(i);
        const right = Math.cos(mid) >= 0;
        ops.push({ op: "text", x: cx + Math.cos(mid) * r * 1.12, y: cy + Math.sin(mid) * r * 1.12, text: name === "" ? percent : `${name} ${percent}`, size, color: c.ink, font: "sans", align: right ? "left" : "right" });
      }
    });
    return { ops, notes };
  }

  const area = plotArea(c, top);
  if (kind === "scatter") {
    const pairs: Point[] = [];
    for (let i = 0; i + 1 < values.length; i += 2) pairs.push([values[i], values[i + 1]]);
    if (pairs.length === 0) {
      notes.push("A scatter chart needs the numbers in pairs: x, y, x, y, ...");
      return { ops, notes };
    }
    const rx = niceRange(Math.min(0, ...pairs.map((p) => p[0])), Math.max(0, ...pairs.map((p) => p[0])));
    const ry = niceRange(Math.min(0, ...pairs.map((p) => p[1])), Math.max(0, ...pairs.map((p) => p[1])));
    const range: Range = { xMin: rx.lo, xMax: rx.hi, yMin: ry.lo, yMax: ry.hi, xStep: rx.step, yStep: ry.step };
    ops.push(...axesOps(c, area, range, { grid: true, numbers: true, progress: Math.min(1, progress * 2) }, notes));
    const { X, Y } = makeMap(area, range);
    const count = Math.ceil(pairs.length * easeOut(progress) - 1e-9);
    pairs.slice(0, count).forEach(([x, y]) => ops.push({ op: "ellipse", cx: X(x), cy: Y(y), rx: 0.018 * c.height, ry: 0.018 * c.height, fill: accent, stroke: c.ink, width: c.line * 0.8 }));
    return { ops, notes };
  }

  // bar and line charts: one value per slot along the bottom
  const ry = niceRange(Math.min(0, ...values), Math.max(0, ...values));
  const range: Range = { xMin: 0, xMax: values.length, yMin: ry.lo, yMax: ry.hi, xStep: 1, yStep: ry.step };
  const { X, Y } = makeMap(area, range);
  const baseline = Y(clamp(0, range.yMin, range.yMax));
  const yt = ticksIn(range.yMin, range.yMax, range.yStep, 12);
  yt.values.forEach((v) => {
    ops.push({ op: "path", points: [area.x0, Y(v), area.x1, Y(v)], stroke: c.ink, width: Math.max(1, c.line * 0.5), alpha: 0.18 });
    ops.push({ op: "text", x: area.x0 - 0.015 * c.height, y: Y(v), text: formatNumber(v), size, color: c.ink, font: "sans", align: "right", alpha: easeOut(progress * 3) });
  });
  ops.push({ op: "path", points: [area.x0, baseline, area.x1, baseline], stroke: c.ink, width: c.line * 1.3 });
  const n = values.length;
  const slot = (area.x1 - area.x0) / n;
  const stagger = 1 + 0.5 * (n - 1);
  const wantNames = Math.max(1, Math.ceil((size * 0.62 * Math.max(...values.map((_v, i) => nameOf(i).length), 1) * 1.2) / slot));
  const points: number[] = [];
  values.forEach((v, i) => {
    const grow = easeOut(progress * stagger - 0.5 * i);
    const cx = area.x0 + slot * (i + 0.5);
    if (kind === "line") {
      if (grow > 0) points.push(cx, baseline + (Y(v) - baseline) * grow);
    } else if (grow > 0) {
      const top = baseline + (Y(v) - baseline) * grow;
      ops.push({ op: "rect", x: cx - slot * 0.3, y: Math.min(top, baseline), w: slot * 0.6, h: Math.abs(baseline - top), fill: accent, stroke: c.ink, width: c.line });
      if (grow >= 1) ops.push({ op: "text", x: cx, y: v >= 0 ? top - size * 0.8 : top + size * 0.8, text: formatNumber(v), size, color: c.ink, font: "sans", align: "center" });
    }
    if (i % wantNames === 0 && grow > 0) ops.push({ op: "text", x: cx, y: Math.min(area.y1 + 0.07 * c.height, c.height - size * 0.7), text: nameOf(i), size, color: c.ink, font: "sans", align: "center" });
  });
  if (kind === "line" && points.length >= 4) ops.push({ op: "path", points, stroke: accent, width: c.line * 1.8 });
  if (kind === "line") for (let i = 0; i < points.length; i += 2) ops.push({ op: "ellipse", cx: points[i], cy: points[i + 1], rx: 0.016 * c.height, ry: 0.016 * c.height, fill: accent, stroke: c.ink, width: c.line * 0.8 });
  return { ops, notes };
};

// ---- text generators --------------------------------------------------------------------------------------------------------

const alignX = (c: GeneratorContext, align: string, margin: number) => (align === "left" ? margin : align === "right" ? c.width - margin : c.width / 2);
type Align = "left" | "center" | "right";
const alignOf = (params: Params): Align => (params.align === "left" || params.align === "right" ? params.align : "center");

const title: Recipe = (params, c, progress) => {
  const e = easeOut(progress);
  const align = alignOf(params);
  const font = textOf(params, "font", "sans");
  const margin = 0.06 * c.width;
  const subtitle = textOf(params, "subtitle", "");
  const x = alignX(c, align, margin);
  const width = c.width - 2 * margin;
  const rise = (1 - e) * 0.04 * c.height;
  const ops: DrawOp[] = [];
  const main = textOf(params, "text", "Title");
  if (subtitle === "") {
    ops.push({ op: "text", x, y: c.height / 2 + rise, text: main, size: 0.5 * c.height, color: c.ink, font, align, fit: { width, height: 0.8 * c.height }, alpha: e });
  } else {
    ops.push({ op: "text", x, y: 0.4 * c.height + rise, text: main, size: 0.4 * c.height, color: c.ink, font, align, fit: { width, height: 0.55 * c.height }, alpha: e });
    ops.push({ op: "text", x, y: 0.78 * c.height + rise, text: subtitle, size: 0.14 * c.height, color: c.ink, font, align, fit: { width, height: 0.3 * c.height }, alpha: easeOut(progress * 1.5 - 0.3) });
  }
  return { ops, notes: [] };
};

const caption: Recipe = (params, c, progress) => {
  const e = easeOut(progress);
  const align = alignOf(params);
  const boxed = flagOf(params, "box", true);
  // the line look draws no fills: the box becomes an outline and the words take the scene's ink (white words would vanish on the paper)
  const lined = c.outlineOnly === true;
  const margin = 0.04 * c.width;
  const ops: DrawOp[] = [];
  if (boxed) ops.push({ op: "rect", x: 0.01 * c.width, y: 0.06 * c.height, w: 0.98 * c.width, h: 0.88 * c.height, fill: "#000000", alpha: 0.62 * e, ...(lined ? { stroke: c.ink, width: c.line } : {}) });
  ops.push({ op: "text", x: alignX(c, align, margin), y: c.height / 2, text: textOf(params, "text", "Caption"), size: 0.45 * c.height, color: boxed && !lined ? "#ffffff" : c.ink, font: textOf(params, "font", "sans"), align, fit: { width: c.width - 2 * margin, height: 0.8 * c.height }, alpha: e });
  return { ops, notes: [] };
};

const lowerThird: Recipe = (params, c, progress) => {
  const e = easeOut(progress);
  const slide = (1 - e) * -0.7 * c.width;
  const accent = textOf(params, "accent", "#e4572e");
  const font = textOf(params, "font", "sans");
  const subtitle = textOf(params, "subtitle", "");
  const top = 0.58 * c.height;
  const height = 0.34 * c.height;
  const left = 0.04 * c.width + slide;
  const width = 0.62 * c.width;
  const bar = 0.012 * c.width;
  // in the line look (no fills) the bar is outlined and the words take the scene's ink
  const lined = c.outlineOnly === true;
  const ops: DrawOp[] = [
    { op: "rect", x: left, y: top, w: width, h: height, fill: "#101418", alpha: 0.85, ...(lined ? { stroke: c.ink, width: c.line } : {}) },
    { op: "rect", x: left, y: top, w: bar, h: height, fill: accent, ...(lined ? { stroke: accent, width: c.line } : {}) },
  ];
  const text = left + bar + 0.025 * c.width;
  const inner = width - bar - 0.045 * c.width;
  if (subtitle === "") {
    ops.push({ op: "text", x: text, y: top + height / 2, text: textOf(params, "name", "Name"), size: 0.2 * c.height, color: lined ? c.ink : "#ffffff", font, align: "left", fit: { width: inner, height: height * 0.8 } });
  } else {
    ops.push({ op: "text", x: text, y: top + height * 0.36, text: textOf(params, "name", "Name"), size: 0.15 * c.height, color: lined ? c.ink : "#ffffff", font, align: "left", fit: { width: inner, height: height * 0.5 } });
    ops.push({ op: "text", x: text, y: top + height * 0.75, text: subtitle, size: 0.09 * c.height, color: lined ? c.ink : "#d6dbe1", font, align: "left", fit: { width: inner, height: height * 0.32 } });
  }
  return { ops, notes: [] };
};

// ---- diagram ---------------------------------------------------------------------------------------------------------------

const diagram: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const items = listOf(params, "items").map(String);
  const kind = textOf(params, "kind", "flowchart");
  const accent = textOf(params, "accent", "#e4572e");
  const highlight = Math.round(numberOf(params, "highlight", -1));
  const ops: DrawOp[] = [];
  if (items.length === 0) {
    notes.push("The diagram has no items to show.");
    return { ops, notes };
  }
  const n = items.length;
  const appear = (i: number) => easeOut(progress * (1 + 0.5 * (n - 1)) - 0.5 * i);
  const size = labelSize(c);

  if (kind === "timeline") {
    const margin = 0.08 * c.width;
    const y = c.height / 2;
    const x0 = margin;
    const x1 = c.width - margin;
    const reach = x0 + (x1 - x0) * easeOut(Math.min(1, progress * 1.4));
    ops.push({ op: "path", points: [x0, y, reach, y], stroke: c.ink, width: c.line * 1.6 });
    const slot = n === 1 ? 0 : (x1 - x0) / (n - 1);
    const fitWidth = Math.max(0.1 * c.width, (n === 1 ? x1 - x0 : slot * 1.7));
    items.forEach((text, i) => {
      const x = n === 1 ? c.width / 2 : x0 + slot * i;
      const a = appear(i);
      if (a <= 0) return;
      const hot = i === highlight;
      ops.push({ op: "ellipse", cx: x, cy: y, rx: (hot ? 0.034 : 0.026) * c.height, ry: (hot ? 0.034 : 0.026) * c.height, fill: hot ? accent : "#ffffff", stroke: c.ink, width: c.line * 1.2, alpha: a });
      const above = i % 2 === 0;
      ops.push({ op: "path", points: [x, y + (above ? -0.04 : 0.04) * c.height, x, y + (above ? -0.13 : 0.13) * c.height], stroke: c.ink, width: c.line * 0.8, alpha: a });
      ops.push({ op: "text", x, y: y + (above ? -0.22 : 0.22) * c.height, text, size: size * 1.1, color: hot ? accent : c.ink, font: "sans", align: "center", fit: { width: fitWidth, height: 0.2 * c.height }, alpha: a });
    });
    return { ops, notes };
  }

  // flowchart: a straight row or column of boxes joined by arrows
  const down = textOf(params, "direction", "right") === "down";
  const margin = 0.06 * Math.min(c.width, c.height);
  const gapFraction = 0.35;
  const along = (down ? c.height : c.width) - 2 * margin;
  const boxAlong = along / (n + (n - 1) * gapFraction);
  const gap = boxAlong * gapFraction;
  const across = down ? Math.min(c.width - 2 * margin, boxAlong * 3) : Math.min(c.height - 2 * margin, c.height * 0.4);
  items.forEach((text, i) => {
    const a = appear(i);
    const start = margin + (boxAlong + gap) * i;
    const w = down ? across : boxAlong;
    const h = down ? boxAlong : across;
    const x = down ? (c.width - across) / 2 : start;
    const y = down ? start : (c.height - across) / 2;
    if (i > 0 && a > 0) {
      const sx = down ? c.width / 2 : start - gap;
      const sy = down ? start - gap : c.height / 2;
      const ex = down ? c.width / 2 : start - 0.06 * gap;
      const ey = down ? start - 0.06 * gap : c.height / 2;
      ops.push({ op: "path", points: [sx, sy, ex, ey], stroke: c.ink, width: c.line * 1.3, alpha: a });
      ops.push(Object.assign(arrowHead(ex, ey, down ? 0 : 1, down ? 1 : 0, Math.min(gap * 0.5, 0.03 * c.height), c.ink), { alpha: a }));
    }
    if (a <= 0) return;
    const hot = i === highlight;
    ops.push({ op: "rect", x, y, w, h, fill: hot ? accent : "#ffffff", stroke: c.ink, width: c.line * 1.3, alpha: a });
    ops.push({ op: "text", x: x + w / 2, y: y + h / 2, text, size: size * 1.2, color: hot ? "#ffffff" : "#101418", font: "sans", align: "center", fit: { width: w * 0.86, height: h * 0.7 }, alpha: a });
  });
  return { ops, notes };
};

// ---- the registry of recipes -------------------------------------------------------------------------------------------------

const RECIPES: Record<string, Recipe> = { numberLine, axis, graph, chart, title, caption, lowerThird, diagram, floorPlan, map, lsystem, molecule, solid, graph3d, shaderArt, figure };

/** The generators that have a recipe. The registry marks exactly these as drawn (a test keeps the two lists equal). */
export const RECIPE_NAMES: readonly string[] = Object.keys(RECIPES);

/**
 * Draws one generator at one moment: the instructions and the notes. `given` are the object's own settings, which are
 * filled in and clamped here, so this can be called straight with what a scene says. A name that is not drawn gives nothing.
 */
export function drawGenerator(name: string, given: Params, c: GeneratorContext): GeneratorDrawing {
  const spec = getGenerator(name);
  const recipe = Object.prototype.hasOwnProperty.call(RECIPES, name) ? RECIPES[name] : undefined;
  if (!spec || !spec.ready || !recipe) return { ops: [], notes: [`The generator "${name}" is not drawn yet.`] };
  const params = resolveGeneratorParams(name, given);
  const progress = progressOf(params, c.time);
  const out = recipe(params, c, progress);
  return progress <= 0 ? { ops: [], notes: out.notes } : out;
}

/**
 * The size in pixels of a generator's own picture: `sizeMetres` is its width and height in the world, `pixelsPerMetre` how
 * sharp it is (more for high quality). Never under 64 or over 2048 pixels on a side, with the shape kept.
 */
export function generatorCanvasSize(sizeMetres: readonly [number, number], pixelsPerMetre: number): { width: number; height: number } {
  const w = Math.max(0.01, Math.abs(sizeMetres[0]));
  const h = Math.max(0.01, Math.abs(sizeMetres[1]));
  // sharp enough that the short side has 64 pixels, but never more than 2048 on the long side (that limit wins when both cannot hold)
  const scale = Math.min(Math.max(pixelsPerMetre, 64 / Math.min(w, h)), 2048 / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** The size generators have when a scene gives none, in metres: wide, like a screen. */
export const DEFAULT_GENERATOR_SIZE: readonly [number, number] = [8, 4.5];
