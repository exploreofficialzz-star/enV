/**
 * The "map" generator: a schematic map of named regions. Each region gets a town placed by the scene's seed (well spread out),
 * the regions are the areas nearest each town (a Voronoi diagram, found by cutting the map's rectangle with half-planes), the
 * borders between them wobble like hand-drawn borders (the same wobble on both sides of a border, so regions never gap or
 * overlap), roads join the towns along the shortest connections, and numbers can shade the regions from pale to the accent.
 * It is a diagram of regions, NOT geography: it draws no real coastlines. Real outlines need a data pack (public-domain Natural
 * Earth is the planned source, see the training source policy). Pure: the same words and seed always make the same map.
 */
import type { DrawOp } from "./generator-draw.ts";
import { wobbleOffset } from "./look-plan.ts";
import { clamp, easeOut, flagOf, inkOn, mixHex, numbersOf, randomFor, stagger, textOf, textsOf } from "./generator-kit.ts";
import type { Recipe } from "./generator-kit.ts";

type Pt = [number, number];
export const MAX_REGIONS = 24;
const PASTELS = ["#f6d8c8", "#d4e6c3", "#cfe0ef", "#f1e3b5", "#e3d3ea", "#f4cfd8", "#c9e8e3", "#e9dcc3"];
const fmt = (v: number) => String(Number(v.toFixed(2)));

/** Cuts a convex polygon down to the side of the line through `mid` that is nearer to `a` than to `b`. */
export function clipNearer(polygon: readonly Pt[], a: Pt, b: Pt): Pt[] {
  const nx = b[0] - a[0];
  const ny = b[1] - a[1];
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const side = (p: Pt) => (p[0] - mx) * nx + (p[1] - my) * ny; // <= 0 is on a's side
  const out: Pt[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    const q = polygon[(i + 1) % polygon.length];
    const sp = side(p);
    const sq = side(q);
    if (sp <= 0) out.push(p);
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/** Well-spread points in a box: each new point is the one of 24 random tries that is farthest from the points so far. */
export function spreadPoints(count: number, x0: number, y0: number, x1: number, y1: number, rand: () => number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < count; i++) {
    let best: Pt = [x0 + rand() * (x1 - x0), y0 + rand() * (y1 - y0)];
    if (i > 0) {
      let bestGap = -1;
      for (let k = 0; k < 24; k++) {
        const cand: Pt = [x0 + rand() * (x1 - x0), y0 + rand() * (y1 - y0)];
        const gap = Math.min(...pts.map((p) => Math.hypot(p[0] - cand[0], p[1] - cand[1])));
        if (gap > bestGap) {
          bestGap = gap;
          best = cand;
        }
      }
    }
    pts.push(best);
  }
  return pts;
}

/** Joins every point to the others by the shortest total length of road (Prim's method). */
export function shortestRoads(points: readonly Pt[]): Array<[number, number]> {
  const edges: Array<[number, number]> = [];
  if (points.length < 2) return edges;
  const inTree = new Set<number>([0]);
  while (inTree.size < points.length) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (const i of inTree) {
      for (let j = 0; j < points.length; j++) {
        if (inTree.has(j)) continue;
        const d = Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]);
        if (d < bestD) {
          bestD = d;
          best = [i, j];
        }
      }
    }
    if (!best) break;
    edges.push(best);
    inTree.add(best[1]);
  }
  return edges;
}

export const map: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const names = textsOf(params, "regions").slice(0, MAX_REGIONS);
  if (names.length === 0) {
    notes.push("The map has no regions to show: list their names.");
    return { ops: [], notes };
  }
  const values = numbersOf(params, "values");
  if (values.length > 0 && values.length < names.length) notes.push(`Only ${values.length} of the ${names.length} regions have a number, so the rest keep their own colours.`);
  const accent = textOf(params, "accent", "#e4572e");
  const title = textOf(params, "title", "");
  const e = easeOut(progress);
  const x0 = 0.06 * c.width;
  const x1 = 0.94 * c.width;
  const y0 = (title === "" ? 0.06 : 0.16) * c.height;
  const y1 = (values.length > 0 ? 0.86 : 0.94) * c.height;
  const ink = c.outlineOnly ? c.ink : "#101418";
  const n = names.length;
  const roadsOn = flagOf(params, "roads", true) && n > 1;
  const rand = randomFor(c.seed, `map:${n}`);
  const insetX = 0.08 * (x1 - x0);
  const insetY = 0.08 * (y1 - y0);
  const towns = spreadPoints(n, x0 + insetX, y0 + insetY, x1 - insetX, y1 - insetY, rand);

  const rectangle: Pt[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const cells = towns.map((t, i) => {
    let poly = rectangle;
    for (let j = 0; j < n && poly.length >= 3; j++) if (j !== i) poly = clipNearer(poly, t, towns[j]);
    return poly;
  });

  // borders: the same wobble at the same place for both regions that share it
  const wavelength = 0.2 * c.height;
  const amplitude = 0.014 * c.height;
  const onBorder = (p: Pt) => p[0] < x0 + 1e-6 || p[0] > x1 - 1e-6 || p[1] < y0 + 1e-6 || p[1] > y1 - 1e-6;
  const moved = (p: Pt): Pt => {
    if (onBorder(p)) return p;
    const [dx, dy] = wobbleOffset(c.seed, p[0], p[1], wavelength, amplitude);
    return [p[0] + dx, p[1] + dy];
  };
  const edge = (a: Pt, b: Pt): Pt[] => {
    const swap = a[0] > b[0] + 1e-9 || (Math.abs(a[0] - b[0]) <= 1e-9 && a[1] > b[1]);
    const p = swap ? b : a;
    const q = swap ? a : b;
    const pieces = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (0.03 * c.height)));
    const line: Pt[] = [];
    for (let k = 0; k <= pieces; k++) line.push(moved([p[0] + ((q[0] - p[0]) * k) / pieces, p[1] + ((q[1] - p[1]) * k) / pieces]));
    if (swap) line.reverse();
    return line.slice(0, -1);
  };
  const outline = (poly: readonly Pt[]): number[] => poly.flatMap((p, i) => edge(p, poly[(i + 1) % poly.length]).flatMap((q) => q));

  const lo = values.length > 0 ? Math.min(...values) : 0;
  const hi = values.length > 0 ? Math.max(...values) : 1;
  const ops: DrawOp[] = [];
  const fills: string[] = names.map((_, i) => (i < values.length ? mixHex("#f4efe1", accent, 0.12 + 0.88 * (hi > lo ? (values[i] - lo) / (hi - lo) : 0.5)) : PASTELS[i % PASTELS.length]));
  cells.forEach((poly, i) => {
    const a = stagger(progress, i, n);
    if (a > 0 && poly.length >= 3) ops.push({ op: "path", points: outline(poly), closed: true, fill: fills[i], stroke: ink, width: Math.max(c.line, 0.006 * c.height), alpha: a });
  });

  if (roadsOn) {
    const a = easeOut((progress - 0.5) * 2);
    if (a > 0) for (const [i, j] of shortestRoads(towns)) ops.push({ op: "path", points: [...towns[i], ...towns[j]], stroke: ink, width: c.line * 0.8, alpha: 0.65 * a });
  }
  const showLabels = flagOf(params, "labels", true);
  const size = Math.max(10, 0.045 * c.height);
  towns.forEach((t, i) => {
    const a = stagger(progress, i, n);
    if (a <= 0) return;
    ops.push({ op: "ellipse", cx: t[0], cy: t[1], rx: 0.009 * c.height + c.line * 0.4, ry: 0.009 * c.height + c.line * 0.4, fill: ink, alpha: a });
    if (!showLabels) return;
    const nearest = n > 1 ? Math.min(...towns.filter((_, j) => j !== i).map((o) => Math.hypot(o[0] - t[0], o[1] - t[1]))) : x1 - x0;
    const fit = { width: clamp(nearest * 0.95, 0.12 * c.width, 0.4 * c.width), height: 0.07 * c.height };
    // a halo in the region's own colour keeps the name readable where a road runs under it
    if (roadsOn && !c.outlineOnly) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) ops.push({ op: "text", x: t[0] + dx * 0.004 * c.height, y: t[1] + 0.045 * c.height + dy * 0.004 * c.height, text: names[i], size, color: fills[i], font: "sans", align: "center", fit, alpha: a });
    ops.push({ op: "text", x: t[0], y: t[1] + 0.045 * c.height, text: names[i], size, color: c.outlineOnly ? c.ink : inkOn(fills[i]), font: "sans", align: "center", fit, alpha: a });
  });

  if (title !== "") ops.push({ op: "text", x: c.width / 2, y: 0.09 * c.height, text: title, size: 0.08 * c.height, color: c.ink, font: "sans", align: "center", fit: { width: 0.9 * c.width, height: 0.11 * c.height }, alpha: e });
  if (flagOf(params, "compass", true)) {
    const cx = x1 - 0.045 * c.height - 0.02 * c.width;
    const cy = y0 + 0.07 * c.height;
    const r = 0.04 * c.height;
    ops.push({ op: "path", points: [cx, cy - r, cx + r * 0.45, cy + r * 0.6, cx, cy + r * 0.25, cx - r * 0.45, cy + r * 0.6], closed: true, fill: ink, stroke: ink, width: 1, alpha: 0.8 * e });
    ops.push({ op: "text", x: cx, y: cy - r - 0.025 * c.height, text: "N", size: 0.035 * c.height, color: ink, font: "sans", align: "center", alpha: 0.8 * e });
  }
  if (values.length > 0) {
    const steps = 5;
    const bw = 0.05 * c.width;
    const bx = c.width / 2 - (steps * bw) / 2;
    const by = 0.9 * c.height;
    for (let k = 0; k < steps; k++) ops.push({ op: "rect", x: bx + k * bw, y: by, w: bw, h: 0.03 * c.height, fill: mixHex("#f4efe1", accent, 0.12 + (0.88 * k) / (steps - 1)), stroke: c.ink, width: c.line * 0.6, alpha: e });
    ops.push({ op: "text", x: bx - 0.01 * c.width, y: by + 0.015 * c.height, text: fmt(lo), size: 0.035 * c.height, color: c.ink, font: "sans", align: "right", alpha: e });
    ops.push({ op: "text", x: bx + steps * bw + 0.01 * c.width, y: by + 0.015 * c.height, text: fmt(hi), size: 0.035 * c.height, color: c.ink, font: "sans", align: "left", alpha: e });
  }
  return { ops, notes };
};
