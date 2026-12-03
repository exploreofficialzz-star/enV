/**
 * The "graph3d" generator: a surface z = f(x, y) (from the same safe formula reader as the 2D graph, with y allowed) and / or
 * a cloud of data points x, y, z, turning on its sheet with a floor outline and axes. Heights are coloured from a low colour to
 * the accent. The surface is drawn far-to-near (painter's order) as filled patches, or as a see-through wire frame.
 * It rises from flat as it draws in. Pure; see generator-3d.ts for the turntable.
 */
import type { DrawOp } from "./generator-draw.ts";
import { parseFormula } from "./generator-expr.ts";
import { cross, facesViewer, lit, normalize, place, sub, turned, turntableFor } from "./generator-3d.ts";
import type { V3 } from "./generator-3d.ts";
import { easeOut, flagOf, mixHex, numberOf, numbersOf, shadeHex, textOf } from "./generator-kit.ts";
import type { Recipe } from "./generator-kit.ts";

const HALF_WIDTH = 0.62; // the half size of the plot box along x and y, in model radii
const HALF_HEIGHT = 0.5; // and along z (up)
const BIG = 1e6;

export const graph3d: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const e = easeOut(progress);
  const xMin = numberOf(params, "xMin", -3);
  const xMax = Math.max(numberOf(params, "xMax", 3), xMin + 1e-6);
  const yMin = numberOf(params, "yMin", -3);
  const yMax = Math.max(numberOf(params, "yMax", 3), yMin + 1e-6);
  const detail = Math.round(numberOf(params, "detail", 22));
  const accent = textOf(params, "accent", "#e4572e");
  const low = textOf(params, "low", "#2e86ab");
  const wire = textOf(params, "style", "surface") === "wire";
  const expression = textOf(params, "expression", "");

  let surface: ((x: number, y: number) => number) | null = null;
  if (expression.trim() !== "") {
    const parsed = parseFormula(expression, true);
    if (parsed.ok) surface = (x, y) => parsed.evaluate(x, y);
    else notes.push(`The formula "${expression}" could not be read: ${parsed.reason}.`);
  }
  const given = numbersOf(params, "points");
  const points: Array<[number, number, number]> = [];
  for (let i = 0; i + 2 < given.length; i += 3) points.push([given[i], given[i + 1], given[i + 2]]);
  if (given.length % 3 !== 0) notes.push("The points are written as x, y, z, x, y, z, ... so the last one or two numbers were left out.");

  // the grid of heights
  const grid: number[][] = [];
  if (surface) {
    for (let i = 0; i <= detail; i++) {
      const row: number[] = [];
      for (let j = 0; j <= detail; j++) {
        const v = surface(xMin + ((xMax - xMin) * i) / detail, yMin + ((yMax - yMin) * j) / detail);
        row.push(Number.isFinite(v) && Math.abs(v) < BIG ? v : NaN);
      }
      grid.push(row);
    }
  }
  const heights = [...grid.flat().filter(Number.isFinite), ...points.map((p) => p[2])];
  if (heights.length === 0) {
    if (surface || points.length === 0) notes.push(surface ? "The formula gave no numbers inside this range, so nothing is drawn." : "There is no formula and no points to draw.");
    return { ops: [], notes };
  }
  let zLo = Math.min(...heights);
  let zHi = Math.max(...heights);
  if (zHi - zLo < 1e-9) {
    zLo -= 1;
    zHi += 1;
  }
  const tOf = (z: number) => (z - zLo) / (zHi - zLo);
  const toModel = (x: number, y: number, z: number): V3 => [((x - xMin) / (xMax - xMin) * 2 - 1) * HALF_WIDTH, (tOf(z) * 2 - 1) * HALF_HEIGHT * e, -((y - yMin) / (yMax - yMin) * 2 - 1) * HALF_WIDTH];

  const turn = turntableFor(c.width, c.height, c.time, numberOf(params, "spin", 20), numberOf(params, "tilt", 28));
  const at = (p: V3) => place(turned(p, turn), turn);
  const ops: DrawOp[] = [];

  // the floor outline and the three axes, behind everything
  const floor = (x: number, y: number) => at(toModel(x, y, zLo));
  const corners = [floor(xMin, yMin), floor(xMax, yMin), floor(xMax, yMax), floor(xMin, yMax)];
  ops.push({ op: "path", points: corners.flatMap((p) => [p.x, p.y]), closed: true, stroke: c.ink, width: c.line * 0.8, alpha: 0.45 * e });
  const origin = floor(xMin, yMin);
  const labelSize = Math.max(10, 0.05 * c.height);
  const axis = (end: { x: number; y: number }, name: string) => {
    ops.push({ op: "path", points: [origin.x, origin.y, end.x, end.y], stroke: c.ink, width: c.line * 1.2, alpha: e });
    const dx = end.x - origin.x;
    const dy = end.y - origin.y;
    const d = Math.hypot(dx, dy) || 1;
    ops.push({ op: "text", x: end.x + (dx / d) * labelSize, y: end.y + (dy / d) * labelSize, text: name, size: labelSize, color: c.ink, font: "sans", align: "center", alpha: e });
  };
  axis(floor(xMax, yMin), "x");
  axis(floor(xMin, yMax), "y");
  axis(at(toModel(xMin, yMin, zHi)), "z");

  type Item = { depth: number; draw: () => void };
  const items: Item[] = [];
  const cell = (i: number, j: number) => {
    const z = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
    if (!z.every(Number.isFinite)) return;
    const xs = [xMin + ((xMax - xMin) * i) / detail, xMin + ((xMax - xMin) * (i + 1)) / detail];
    const ys = [yMin + ((yMax - yMin) * j) / detail, yMin + ((yMax - yMin) * (j + 1)) / detail];
    const model: V3[] = [toModel(xs[0], ys[0], z[0]), toModel(xs[1], ys[0], z[1]), toModel(xs[1], ys[1], z[2]), toModel(xs[0], ys[1], z[3])];
    const moved = model.map((p) => turned(p, turn));
    const shown = moved.map((p) => place(p, turn));
    let normal = normalize(cross(sub(moved[2], moved[0]), sub(moved[3], moved[1])));
    if (!facesViewer(normal, moved[0], turn)) normal = [-normal[0], -normal[1], -normal[2]];
    const height = tOf((z[0] + z[1] + z[2] + z[3]) / 4);
    const base = mixHex(low, accent, height);
    const points2 = shown.flatMap((p) => [p.x, p.y]);
    items.push({
      depth: (moved[0][2] + moved[1][2] + moved[2][2] + moved[3][2]) / 4,
      draw: () => ops.push(wire
        ? { op: "path", points: points2, closed: true, stroke: base, width: c.line * 0.9, alpha: e }
        : { op: "path", points: points2, closed: true, fill: shadeHex(base, -0.3 + 0.6 * lit(normal)), stroke: shadeHex(base, -0.45), width: Math.max(0.5, c.line * 0.35), alpha: e }),
    });
  };
  for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < detail; j++) cell(i, j);
  for (const [x, y, z] of points) {
    const moved = turned(toModel(x, y, z), turn);
    const p = place(moved, turn);
    const r = Math.max(3, 0.022 * Math.min(c.width, c.height)) * p.k;
    items.push({ depth: moved[2] + 0.01, draw: () => ops.push({ op: "ellipse", cx: p.x, cy: p.y, rx: r, ry: r, fill: mixHex(low, accent, tOf(z)), stroke: c.ink, width: c.line, alpha: e }) });
  }
  items.sort((p, q) => p.depth - q.depth);
  for (const item of items) item.draw();

  if (flagOf(params, "label", true) && surface) {
    ops.push({ op: "text", x: c.width / 2, y: 0.94 * c.height, text: `z = ${expression.trim()}`, size: labelSize * 1.1, color: c.ink, font: "mono", align: "center", fit: { width: 0.94 * c.width, height: 0.09 * c.height }, alpha: e });
  }
  return { ops, notes };
};
