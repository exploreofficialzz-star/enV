/**
 * What a generator produces: a short list of plain drawing instructions ("a line through these points", "this text in this
 * box") and the one function that carries them out on a canvas. The recipes (generators.ts) only make instructions and
 * never touch a canvas, so what they make is tested and shared as data; `drawOps` runs them in the browser and in Node tests
 * with a recording stand-in, the same way compose2d.ts does.
 *
 * Coordinates are pixels of the generator's own picture, origin top-left, +y down (the 2D convention of the format).
 * A look changes how the instructions are drawn, not what they are:
 *  - the line look draws outlines only (no filled shapes), so a bar chart becomes an outline chart;
 *  - pencil and ink make every line a little wobbly, redrawn on twos like hand-drawn animation (look-plan.ts).
 */
import { cssFont } from "./compose2d.ts";
import { wrapWords } from "./captions.ts";
import { wobbleOffset } from "./look-plan.ts";

/** The part of a canvas 2D context the generators use. */
type DrawMembers =
  | "save" | "restore"
  | "fillStyle" | "strokeStyle" | "lineWidth" | "globalAlpha" | "font" | "textAlign" | "textBaseline" | "lineJoin" | "lineCap"
  | "beginPath" | "moveTo" | "lineTo" | "closePath" | "ellipse" | "fill" | "stroke" | "fillText" | "measureText";
export type DrawCtx = Pick<CanvasRenderingContext2D, DrawMembers>;

export interface Paint {
  fill?: string;
  stroke?: string;
  /** Stroke thickness in pixels. */
  width?: number;
  /** 0..1, default 1. */
  alpha?: number;
}

export type TextAlign = "left" | "center" | "right";

export type DrawOp =
  /** Straight pieces through the points [x0, y0, x1, y1, ...]. */
  | ({ op: "path"; points: readonly number[]; closed?: boolean } & Paint)
  | ({ op: "rect"; x: number; y: number; w: number; h: number } & Paint)
  /** An ellipse, or a part of one between two angles (radians from the +x axis, clockwise on screen); `pie` joins the part to the centre. */
  | ({ op: "ellipse"; cx: number; cy: number; rx: number; ry: number; from?: number; to?: number; pie?: boolean } & Paint)
  | {
      op: "text";
      /** The anchor: the left, centre or right of the text (by `align`) and its vertical middle (or its baseline). */
      x: number;
      y: number;
      text: string;
      size: number;
      color: string;
      font: string;
      align: TextAlign;
      baseline?: "middle" | "alphabetic";
      alpha?: number;
      /** Wrap the words to this width and shrink the letters until all of them fit in this height. `y` is then the middle of the box. */
      fit?: { width: number; height: number };
    };

/** How the instructions are carried out for the scene's look. */
export interface DrawStyle {
  /** Skip every fill: only lines are drawn (the 1d line look). */
  outlineOnly: boolean;
  /** Hand-drawn wobble for this drawing (look-plan.ts), or null for straight lines. */
  wobble: { seed: number; amplitudePx: number; wavelengthPx: number } | null;
}

export const PLAIN_STYLE: DrawStyle = { outlineOnly: false, wobble: null };

const SEGMENT_PX = 10; // a wobbly line is cut into pieces this long before it is moved
const MIN_FONT_PX = 8;
const LINE_HEIGHT = 1.2;

/** Splits a straight run of points into short pieces so the wobble can bend it. */
function subdivide(points: readonly number[], closed: boolean): number[] {
  const out: number[] = [];
  const count = points.length / 2;
  const last = closed ? count : count - 1;
  for (let i = 0; i < last; i++) {
    const x0 = points[2 * i];
    const y0 = points[2 * i + 1];
    const j = (i + 1) % count;
    const x1 = points[2 * j];
    const y1 = points[2 * j + 1];
    const pieces = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / SEGMENT_PX));
    for (let k = 0; k < pieces; k++) out.push(x0 + ((x1 - x0) * k) / pieces, y0 + ((y1 - y0) * k) / pieces);
  }
  if (!closed && count > 0) out.push(points[2 * (count - 1)], points[2 * (count - 1) + 1]);
  return out;
}

function moved(points: readonly number[], wobble: NonNullable<DrawStyle["wobble"]>): number[] {
  const out = new Array<number>(points.length);
  for (let i = 0; i < points.length; i += 2) {
    const [dx, dy] = wobbleOffset(wobble.seed, points[i], points[i + 1], wobble.wavelengthPx, wobble.amplitudePx);
    out[i] = points[i] + dx;
    out[i + 1] = points[i + 1] + dy;
  }
  return out;
}

/** An ellipse (or part of one) as points, for drawing it by hand. */
export function ellipsePoints(cx: number, cy: number, rx: number, ry: number, from: number, to: number, pie: boolean): number[] {
  const sweep = to - from;
  const steps = Math.min(160, Math.max(12, Math.ceil((Math.abs(sweep) * Math.max(rx, ry)) / 6)));
  const out: number[] = [];
  if (pie) out.push(cx, cy);
  for (let i = 0; i <= steps; i++) {
    const a = from + (sweep * i) / steps;
    out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  }
  return out;
}

function tracePath(ctx: DrawCtx, points: readonly number[], closed: boolean): void {
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 2) {
    if (i === 0) ctx.moveTo(points[0], points[1]);
    else ctx.lineTo(points[i], points[i + 1]);
  }
  if (closed) ctx.closePath();
}

function paint(ctx: DrawCtx, p: Paint, style: DrawStyle, closed: boolean): void {
  if (p.fill !== undefined && !style.outlineOnly && closed) {
    ctx.fillStyle = p.fill;
    ctx.fill();
  }
  if (p.stroke !== undefined && (p.width ?? 1) > 0) {
    ctx.strokeStyle = p.stroke;
    ctx.lineWidth = p.width ?? 1;
    ctx.stroke();
  }
}

/** Wraps `text` to `width` at `size`, returning the lines (never throws, an empty text gives no lines). */
function wrapText(ctx: DrawCtx, text: string, font: string, size: number, width: number): string[] {
  ctx.font = cssFont(font, size);
  const space = ctx.measureText(" ").width;
  const out: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) continue;
    const rows = wrapWords(words.map((w) => ctx.measureText(w).width), space, width);
    for (const row of rows) out.push(row.map((i) => words[i]).join(" "));
  }
  return out;
}

function drawText(ctx: DrawCtx, op: Extract<DrawOp, { op: "text" }>, style: DrawStyle): void {
  if (op.text === "") return;
  ctx.fillStyle = op.color;
  ctx.textAlign = op.align;
  ctx.lineJoin = "round";
  let x = op.x;
  let y = op.y;
  if (style.wobble) {
    const [dx, dy] = wobbleOffset(style.wobble.seed, x, y, style.wobble.wavelengthPx, style.wobble.amplitudePx * 0.5);
    x += dx;
    y += dy;
  }
  if (!op.fit) {
    ctx.font = cssFont(op.font, op.size);
    ctx.textBaseline = op.baseline ?? "middle";
    ctx.fillText(op.text, x, y);
    return;
  }
  // wrap and shrink until the words fit the box
  let size = op.size;
  let lines = wrapText(ctx, op.text, op.font, size, op.fit.width);
  for (let guard = 0; guard < 40 && size > MIN_FONT_PX; guard++) {
    ctx.font = cssFont(op.font, size);
    const widest = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
    if (widest <= op.fit.width + 0.5 && lines.length * size * LINE_HEIGHT <= op.fit.height + 0.5) break;
    size = Math.max(MIN_FONT_PX, size * 0.92);
    lines = wrapText(ctx, op.text, op.font, size, op.fit.width);
  }
  ctx.font = cssFont(op.font, size);
  ctx.textBaseline = "middle";
  const top = y - (lines.length * size * LINE_HEIGHT) / 2;
  lines.forEach((line, i) => ctx.fillText(line, x, top + size * LINE_HEIGHT * (i + 0.5)));
}

/** Carries out the instructions, in order, on a canvas that is `ctx`. */
export function drawOps(ctx: DrawCtx, ops: readonly DrawOp[], style: DrawStyle = PLAIN_STYLE): void {
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const op of ops) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, op.alpha ?? 1));
    if (op.op === "text") {
      drawText(ctx, op, style);
    } else if (op.op === "path") {
      if (op.points.length >= 4) {
        const closed = op.closed === true;
        const points = style.wobble ? moved(subdivide(op.points, closed), style.wobble) : op.points;
        tracePath(ctx, points, closed);
        paint(ctx, op, style, closed);
      }
    } else if (op.op === "rect") {
      const corners = [op.x, op.y, op.x + op.w, op.y, op.x + op.w, op.y + op.h, op.x, op.y + op.h];
      const points = style.wobble ? moved(subdivide(corners, true), style.wobble) : corners;
      tracePath(ctx, points, true);
      paint(ctx, op, style, true);
    } else {
      const from = op.from ?? 0;
      const to = op.to ?? Math.PI * 2;
      const whole = Math.abs(to - from) >= Math.PI * 2 - 1e-9;
      if (style.wobble) {
        const points = moved(subdivide(ellipsePoints(op.cx, op.cy, op.rx, op.ry, from, to, op.pie === true), whole || op.pie === true), style.wobble);
        tracePath(ctx, points, whole || op.pie === true);
        paint(ctx, op, style, whole || op.pie === true);
      } else {
        ctx.beginPath();
        if (op.pie && !whole) ctx.moveTo(op.cx, op.cy);
        ctx.ellipse(op.cx, op.cy, Math.abs(op.rx), Math.abs(op.ry), 0, from, to);
        if (op.pie && !whole) ctx.closePath();
        paint(ctx, op, style, whole || op.pie === true);
      }
    }
    ctx.restore();
  }
}

/** Rounds every number in the instructions to 6 decimals, so they can be compared and stored as stable text. */
export const roundOps = (ops: readonly DrawOp[]): unknown => JSON.parse(JSON.stringify(ops, (_k, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v)));
