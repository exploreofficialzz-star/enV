/**
 * The "floorPlan" generator: rooms written as "Kitchen 4x3" (name, width by depth in metres) are packed into rows in the order
 * given, drawn with walls, a door between each room and the one before it (or above it), windows on outside walls, names,
 * sizes and the total floor area. This is a tidy diagram for a lesson or a story, not a drawing to build from: rooms keep their
 * real sizes and are lined up by their top and left edges, so a short room next to a tall one leaves open space.
 * Pure: the same rooms always give the same plan.
 */
import type { DrawOp } from "./generator-draw.ts";
import { clamp, easeOut, flagOf, stagger, textsOf } from "./generator-kit.ts";
import type { Recipe } from "./generator-kit.ts";

export interface Room {
  name: string;
  /** Width and depth in metres. */
  w: number;
  d: number;
}
export interface PlacedRoom extends Room {
  /** Top-left corner in metres. */
  x: number;
  y: number;
  row: number;
}

export const MAX_ROOMS = 16;
const ROOM_LINE = /^(.*?)[\s:,;-]*(\d+(?:[.,]\d+)?)\s*(?:x|×|by|\*)\s*(\d+(?:[.,]\d+)?)\s*(?:m|metres?|meters?)?$/i;

/** Reads the room lines; lines that do not have a size are returned in `bad`. */
export function parseRooms(lines: readonly string[]): { rooms: Room[]; bad: string[] } {
  const rooms: Room[] = [];
  const bad: string[] = [];
  for (const line of lines.slice(0, MAX_ROOMS)) {
    const m = ROOM_LINE.exec(line.trim());
    if (!m) {
      bad.push(line);
      continue;
    }
    const w = clamp(Number(m[2].replace(",", ".")), 0.5, 30);
    const d = clamp(Number(m[3].replace(",", ".")), 0.5, 30);
    rooms.push({ name: m[1].trim() === "" ? `Room ${rooms.length + 1}` : m[1].trim(), w, d });
  }
  return { rooms, bad };
}

/** Packs rooms into rows in the order given: a new row starts when the next room would pass a width that keeps the plan roughly square-ish. */
export function layoutRooms(rooms: readonly Room[]): { placed: PlacedRoom[]; width: number; height: number } {
  const total = rooms.reduce((s, r) => s + r.w * r.d, 0);
  const rowWidth = Math.max(Math.max(0, ...rooms.map((r) => r.w)), Math.sqrt(total) * 1.5);
  const placed: PlacedRoom[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  let row = 0;
  for (const r of rooms) {
    if (x > 0 && x + r.w > rowWidth + 1e-9) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
      row++;
    }
    placed.push({ ...r, x, y, row });
    x += r.w;
    rowHeight = Math.max(rowHeight, r.d);
  }
  return { placed, width: Math.max(0, ...placed.map((r) => r.x + r.w)), height: y + rowHeight };
}

/** How much of a wall two rooms share: the overlap of their sides in metres, 0 when they only touch at a corner or not at all. */
const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

const TINTS = ["#fdf6e3", "#e8f1f8", "#eef6e8", "#fbebf0", "#f1ecf8", "#fdf0e0"];
const fmt = (v: number) => String(Number(v.toFixed(2)));

export const floorPlan: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const read = parseRooms(textsOf(params, "rooms"));
  for (const bad of read.bad) notes.push(`Could not read the room "${bad}". Write it like "Kitchen 4x3" (a name, then width by depth in metres).`);
  if (read.rooms.length === 0) {
    notes.push("The plan has no rooms to show.");
    return { ops: [], notes };
  }
  const e = easeOut(progress);
  const { placed, width: planW, height: planH } = layoutRooms(read.rooms);
  const showArea = flagOf(params, "area", true);
  const marginX = 0.06 * c.width;
  const top = 0.06 * c.height;
  const availW = c.width - 2 * marginX;
  const availH = c.height * (showArea ? 0.8 : 0.88);
  const s = Math.min(availW / planW, availH / planH);
  const ox = (c.width - planW * s) / 2;
  const oy = top + (availH - planH * s) / 2;
  const X = (m: number) => ox + m * s;
  const Y = (m: number) => oy + m * s;
  const wall = Math.max(c.line * 1.6, 0.011 * c.height);
  const paper = flagOf(params, "background", true) ? "#fbfaf6" : null;
  // on its own light paper the plan is drawn in dark ink whatever the scene's ink is; without the paper it takes the scene's ink
  const ink = paper && !c.outlineOnly ? "#101418" : c.ink;
  const ops: DrawOp[] = [];
  if (paper) ops.push({ op: "rect", x: 0, y: 0, w: c.width, h: c.height, fill: paper, alpha: e });

  const n = placed.length;
  placed.forEach((r, i) => {
    const a = stagger(progress, i, n);
    if (a > 0) ops.push({ op: "rect", x: X(r.x), y: Y(r.y), w: r.w * s, h: r.d * s, fill: TINTS[i % TINTS.length], stroke: ink, width: wall, alpha: a });
  });

  // doors: each room after the first has one on the wall it shares with the room before it in the row, else with a room above
  const doorWidth = 0.9;
  placed.forEach((r, i) => {
    const a = stagger(progress, i, n);
    if (i === 0 || a <= 0) return;
    const left = placed.slice(0, i).reverse().find((o) => near(o.x + o.w, r.x) && overlap(o.y, o.y + o.d, r.y, r.y + r.d) >= 1.2);
    const above = placed.slice(0, i).reverse().find((o) => near(o.y + o.d, r.y) && overlap(o.x, o.x + o.w, r.x, r.x + r.w) >= 1.2);
    const gapWidth = wall * 1.5;
    if (left) {
      const lo = Math.max(left.y, r.y);
      const hi = Math.min(left.y + left.d, r.y + r.d);
      const dw = Math.min(doorWidth, (hi - lo) * 0.7, r.w * 0.4);
      const hx = X(r.x);
      const hy = Y(Math.max(lo + 0.1, hi - dw - 0.25)); // by the far corner, clear of the room name in the middle
      if (paper) ops.push({ op: "rect", x: hx - gapWidth / 2, y: hy, w: gapWidth, h: dw * s, fill: paper, alpha: a });
      ops.push({ op: "path", points: [hx, hy, hx + dw * s, hy], stroke: ink, width: c.line, alpha: a });
      ops.push({ op: "ellipse", cx: hx, cy: hy, rx: dw * s, ry: dw * s, from: 0, to: Math.PI / 2, stroke: ink, width: c.line * 0.6, alpha: 0.7 * a });
    } else if (above) {
      const lo = Math.max(above.x, r.x);
      const hi = Math.min(above.x + above.w, r.x + r.w);
      const dw = Math.min(doorWidth, (hi - lo) * 0.7, r.d * 0.4);
      const hx = X(lo + 0.25);
      const hy = Y(r.y);
      if (paper) ops.push({ op: "rect", x: hx, y: hy - gapWidth / 2, w: dw * s, h: gapWidth, fill: paper, alpha: a });
      ops.push({ op: "path", points: [hx, hy, hx, hy + dw * s], stroke: ink, width: c.line, alpha: a });
      ops.push({ op: "ellipse", cx: hx, cy: hy, rx: dw * s, ry: dw * s, from: 0, to: Math.PI / 2, stroke: ink, width: c.line * 0.6, alpha: 0.7 * a });
    }
  });

  // windows on the walls that face outside
  const insideAny = (px: number, py: number) => placed.some((o) => px > o.x + 1e-6 && px < o.x + o.w - 1e-6 && py > o.y + 1e-6 && py < o.y + o.d - 1e-6);
  placed.forEach((r, i) => {
    const a = stagger(progress, i, n);
    if (a <= 0) return;
    const sides: Array<{ len: number; mx: number; my: number; out: [number, number]; horizontal: boolean }> = [
      { len: r.w, mx: r.x + r.w / 2, my: r.y, out: [0, -0.05], horizontal: true },
      { len: r.w, mx: r.x + r.w / 2, my: r.y + r.d, out: [0, 0.05], horizontal: true },
      { len: r.d, mx: r.x, my: r.y + r.d / 2, out: [-0.05, 0], horizontal: false },
      { len: r.d, mx: r.x + r.w, my: r.y + r.d / 2, out: [0.05, 0], horizontal: false },
    ];
    for (const side of sides) {
      if (side.len < 1.8 || insideAny(side.mx + side.out[0], side.my + side.out[1]) || placed.some((o) => o !== r && side.horizontal && near(o.y + (side.out[1] > 0 ? 0 : o.d), side.my) && overlap(o.x, o.x + o.w, side.mx - 0.1, side.mx + 0.1) > 0)) continue;
      const wl = Math.min(1.4, side.len * 0.45) * s;
      const thick = wall * 0.9;
      ops.push(side.horizontal
        ? { op: "rect", x: X(side.mx) - wl / 2, y: Y(side.my) - thick / 2, w: wl, h: thick, fill: "#bfe3f5", stroke: ink, width: c.line * 0.7, alpha: a }
        : { op: "rect", x: X(side.mx) - thick / 2, y: Y(side.my) - wl / 2, w: thick, h: wl, fill: "#bfe3f5", stroke: ink, width: c.line * 0.7, alpha: a });
    }
  });

  // names and sizes
  placed.forEach((r, i) => {
    const a = stagger(progress, i, n);
    if (a <= 0) return;
    const rw = r.w * s;
    const rh = r.d * s;
    const size = clamp(Math.min(rw * 0.28, rh * 0.22), 9, 0.06 * c.height);
    const cx = X(r.x + r.w / 2);
    const cy = Y(r.y + r.d / 2);
    const withSize = rh > size * 3.2 && rw > size * 4;
    ops.push({ op: "text", x: cx, y: withSize ? cy - size * 0.6 : cy, text: r.name, size, color: ink, font: "sans", align: "center", fit: { width: rw * 0.88, height: size * 1.6 }, alpha: a });
    if (withSize) ops.push({ op: "text", x: cx, y: cy + size * 0.8, text: `${fmt(r.w)} × ${fmt(r.d)} m`, size: size * 0.8, color: c.outlineOnly ? ink : "#4a5560", font: "sans", align: "center", fit: { width: rw * 0.88, height: size }, alpha: a });
  });

  if (showArea) {
    const area = placed.reduce((sum, r) => sum + r.w * r.d, 0);
    ops.push({ op: "text", x: c.width / 2, y: 0.93 * c.height, text: `Total floor area: ${fmt(area)} m²`, size: 0.05 * c.height, color: ink, font: "sans", align: "center", fit: { width: 0.9 * c.width, height: 0.08 * c.height }, alpha: e });
  }
  return { ops, notes };
};
