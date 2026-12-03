/**
 * The "shaderArt" generator: procedural patterns and moving backgrounds (stripes, checker, dots, waves, rings, low-poly
 * triangles, bubbles, confetti, grid). Despite the name these are NOT GPU shaders: each pattern is made of plain shapes
 * (generator-draw.ts) so it takes the scene's look (outline-only, pencil, ink), scrubs exactly and exports identically on every
 * device. Everything that moves is a function of the time (looping smoothly) and the scene seed. At most MAX_OPS shapes are made.
 * Pure.
 */
import type { DrawOp } from "./generator-draw.ts";
import { clamp, easeOut, mixHex, numberOf, randomFor, textOf } from "./generator-kit.ts";
import type { Recipe } from "./generator-kit.ts";

export const PATTERNS = ["waves", "stripes", "checker", "dots", "rings", "triangles", "bubbles", "confetti", "grid"] as const;
export const MAX_OPS = 4000;

/** The part of x after dividing by `period`, always in [0, period). */
const wrap = (x: number, period: number) => ((x % period) + period) % period;

export const shaderArt: Recipe = (params, c, progress) => {
  const e = easeOut(progress);
  const pattern = textOf(params, "pattern", "waves");
  const A = textOf(params, "colorA", "#1b2a41");
  const B = textOf(params, "colorB", "#324a5f");
  const accent = textOf(params, "accent", "#e4572e");
  const cells = Math.round(clamp(numberOf(params, "scale", 8), 2, 30));
  const speed = numberOf(params, "speed", 0.3);
  const cell = c.width / cells;
  const rand = randomFor(c.seed, `pattern:${pattern}`);
  const ops: DrawOp[] = [{ op: "rect", x: 0, y: 0, w: c.width, h: c.height, fill: A, alpha: e }];
  const add = (op: DrawOp) => {
    if (ops.length < MAX_OPS) ops.push({ ...op, alpha: (op.alpha ?? 1) * e } as DrawOp);
  };
  const drift = wrap(speed * c.time, 1); // 0..1: a pattern with no colour rule can drift one cell and look the same
  // the motion that is not a drift (the glow on dots, the sway of bubbles, the sway and spin of confetti) runs at a pace set by
  // `speed` too, 0.3 being the usual pace (so the default look is unchanged) and 0 holding the whole picture still
  const pace = speed / 0.3;
  // a pattern whose colours repeat every `period` cells has to drift the whole period before it repeats, or the colours would jump:
  // `whole` is how many whole cells it has moved (shift the colour rule by it) and `part` the rest of a cell (shift the shapes by it)
  const phase = (period: number) => {
    const s = wrap(speed * c.time, period);
    const whole = Math.floor(s);
    return { whole, part: s - whole };
  };
  const rows = Math.ceil(c.height / cell) + 2;

  switch (pattern) {
    case "stripes": {
      const count = Math.ceil((c.width + c.height) / (2 * cell)) + 3;
      const { whole, part } = phase(5);
      for (let i = -1; i < count; i++) {
        const x = (i + part) * 2 * cell - c.height;
        add({ op: "path", points: [x, 0, x + cell, 0, x + cell + c.height, c.height, x + c.height, c.height], closed: true, fill: wrap(i - whole, 5) === 4 ? accent : B });
      }
      break;
    }
    case "checker": {
      const { whole, part } = phase(2);
      for (let r = -1; r < rows; r++) {
        for (let k = -1; k <= cells + 1; k++) {
          if (wrap(r + k - whole, 2) !== 0) continue;
          add({ op: "rect", x: (k + part) * cell, y: r * cell, w: cell, h: cell, fill: wrap(r * 7 + k - whole, 19) === 0 ? accent : B });
        }
      }
      break;
    }
    case "dots": {
      for (let r = -1; r < rows; r++) {
        for (let k = -1; k <= cells + 1; k++) {
          const x = (k + drift + (wrap(r, 2) === 0 ? 0 : 0.5)) * cell;
          const y = r * cell * 0.9;
          const g = 0.5 + 0.5 * Math.sin(2 * Math.PI * (x / c.width * 0.8 + y / c.height * 0.5 - c.time * pace * 0.12));
          const radius = cell * 0.46 * (0.12 + 0.88 * g);
          add({ op: "ellipse", cx: x, cy: y, rx: radius, ry: radius, fill: g > 0.82 ? accent : B });
        }
      }
      break;
    }
    case "waves": {
      const layers = Math.round(clamp(cells / 2, 3, 14));
      const steps = 48;
      for (let i = 0; i < layers; i++) {
        const base = c.height * (0.2 + (0.8 * i) / layers);
        const amp = c.height * (0.04 + 0.03 * (i % 3));
        const wavelength = c.width * (0.45 + 0.12 * (i % 4));
        const phase = c.time * speed * 0.6 * (i % 2 === 0 ? 1 : -1) + i * 0.17;
        const points: number[] = [];
        for (let s = 0; s <= steps; s++) {
          const x = (c.width * s) / steps;
          points.push(x, base + amp * Math.sin(2 * Math.PI * (x / wavelength + phase)));
        }
        points.push(c.width, c.height, 0, c.height);
        add({ op: "path", points, closed: true, fill: i === layers - 1 ? accent : mixHex(A, B, layers === 1 ? 1 : i / (layers - 1)), stroke: mixHex(A, "#ffffff", 0.25), width: c.line * 0.7 });
      }
      break;
    }
    case "rings": {
      const cx = c.width / 2;
      const cy = c.height / 2;
      const reach = Math.hypot(cx, cy);
      const count = Math.ceil(reach / (cell * 0.5)) + 2;
      const { whole, part } = phase(14);
      for (let k = count; k >= 0; k--) {
        const radius = (k + part) * cell * 0.5;
        if (radius <= 0) continue;
        add({ op: "ellipse", cx, cy, rx: radius, ry: radius, fill: wrap(k - whole, 7) === 0 ? accent : wrap(k - whole, 2) === 0 ? B : A, stroke: mixHex(A, "#ffffff", 0.2), width: c.line * 0.6 });
      }
      break;
    }
    case "triangles": {
      const cols = cells;
      const rowCount = Math.max(2, Math.round(cells * c.height / c.width));
      const w = c.width / cols;
      const h = c.height / rowCount;
      const jitter = (i: number, j: number, axis: number): number => {
        const r = randomFor(c.seed, `tri:${i}:${j}:${axis}`)();
        return Math.sin(c.time * speed * 2 + r * 12.56) * 0.28 * (axis === 0 ? w : h) * (i === 0 || j === 0 || i === cols || j === rowCount ? 0 : 1);
      };
      const point = (i: number, j: number): [number, number] => [i * w + jitter(i, j, 0), j * h + jitter(i, j, 1)];
      for (let j = 0; j < rowCount; j++) {
        for (let i = 0; i < cols; i++) {
          const p00 = point(i, j);
          const p10 = point(i + 1, j);
          const p01 = point(i, j + 1);
          const p11 = point(i + 1, j + 1);
          const shade = (a: number, b: number) => randomFor(c.seed, `tri-colour:${i}:${j}:${a}:${b}`)();
          const pick = (t: number) => (t > 0.93 ? accent : mixHex(A, B, t));
          add({ op: "path", points: [...p00, ...p10, ...p01], closed: true, fill: pick(shade(0, 0)), stroke: mixHex(A, "#ffffff", 0.12), width: c.line * 0.5 });
          add({ op: "path", points: [...p10, ...p11, ...p01], closed: true, fill: pick(shade(1, 1)), stroke: mixHex(A, "#ffffff", 0.12), width: c.line * 0.5 });
        }
      }
      break;
    }
    case "bubbles": {
      const count = Math.min(90, cells * 3);
      for (let i = 0; i < count; i++) {
        const x0 = rand() * c.width;
        const radius = cell * (0.15 + 0.5 * rand());
        const rise = 0.25 + 0.75 * rand();
        const phase = rand();
        const sway = rand() * 6.28;
        const travel = c.height + 2 * radius;
        const y = c.height + radius - wrap(phase * travel + Math.abs(speed) * c.time * cell * 1.2 * rise, travel);
        const x = x0 + Math.sin(c.time * Math.abs(pace) * 0.8 + sway) * cell * 0.25;
        add({ op: "ellipse", cx: x, cy: y, rx: radius, ry: radius, fill: i % 9 === 0 ? accent : B, stroke: mixHex(B, "#ffffff", 0.45), width: c.line * 0.7, alpha: 0.7 });
        add({ op: "ellipse", cx: x - radius * 0.3, cy: y - radius * 0.3, rx: radius * 0.25, ry: radius * 0.2, fill: "#ffffff", alpha: 0.4 });
      }
      break;
    }
    case "confetti": {
      const count = Math.min(150, cells * 5);
      const colours = [accent, B, "#f2b134", "#5aa469", "#ffffff"];
      for (let i = 0; i < count; i++) {
        const x0 = rand() * c.width;
        const size = cell * (0.1 + 0.18 * rand());
        const fall = 0.3 + 0.7 * rand();
        const phase = rand();
        const spin = (rand() - 0.5) * 6;
        const angle0 = rand() * 6.28;
        const colour = colours[Math.floor(rand() * colours.length)];
        const travel = c.height + 4 * size;
        const y = wrap(phase * travel + Math.abs(speed) * c.time * cell * 1.5 * fall, travel) - 2 * size;
        const x = x0 + Math.sin(c.time * Math.abs(pace) * 1.3 + angle0) * cell * 0.2;
        const a = angle0 + c.time * Math.abs(pace) * spin;
        const corners: number[] = [];
        for (const [dx, dy] of [[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]]) corners.push(x + (dx * Math.cos(a) - dy * Math.sin(a)) * size, y + (dx * Math.sin(a) + dy * Math.cos(a)) * size);
        add({ op: "path", points: corners, closed: true, fill: colour });
      }
      break;
    }
    default: {
      // grid
      const major = 4;
      const { whole, part } = phase(major);
      for (let k = -1; k <= cells + 1; k++) {
        const x = (k + part) * cell;
        const heavy = wrap(k - whole, major) === 0;
        add({ op: "path", points: [x, 0, x, c.height], stroke: heavy ? accent : B, width: c.line * (heavy ? 1.4 : 0.7) });
      }
      for (let r = -1; r < rows; r++) {
        const y = (r + part) * cell;
        const heavy = wrap(r - whole, major) === 0;
        add({ op: "path", points: [0, y, c.width, y], stroke: heavy ? accent : B, width: c.line * (heavy ? 1.4 : 0.7) });
      }
      break;
    }
  }
  return { ops, notes: ops.length >= MAX_OPS ? ["The pattern was cut short so it can still be drawn: use a smaller scale."] : [] };
};
