/**
 * The "lsystem" generator: plants and fractal curves grown from rewriting rules (Lindenmayer systems), drawn with a turtle.
 * A start word and rules such as F = FF+[+F-F-F]-[-F+F+F] are applied a number of times, then the word is read as turtle
 * instructions:  F, G  walk forward and draw;  f, g  walk without drawing;  + -  turn left / right;  |  turn around;
 * [ ]  save / return to a place;  & ^  tip down / up;  \ /  roll;  every other letter is only a marker for the rules.
 * The classic named systems are presets (from "The Algorithmic Beauty of Plants"). Rules are plain text, never code, and a
 * size limit stops a word from growing too long to draw. The plant grows in the turtle's walking order as it draws in, and the
 * "turning" view is the same plant in 3D turning on the sheet. `wild` bends angles a little, seeded by the scene seed, so the
 * same scene always grows the same plant. Pure.
 */
import type { DrawOp } from "./generator-draw.ts";
import { add, cross, dot, normalize, place, scale, sub, turned, turntableFor } from "./generator-3d.ts";
import type { V3 } from "./generator-3d.ts";
import { clamp, mixHex, numberOf, radians, randomFor, textOf, textsOf } from "./generator-kit.ts";
import type { Recipe } from "./generator-kit.ts";

export interface Preset {
  axiom: string;
  rules: Record<string, string>;
  angle: number;
  iterations: number;
  /** Which way the turtle starts: degrees from "right", 90 is up. */
  heading: number;
}

export const LSYSTEM_PRESETS: Record<string, Preset> = {
  tree: { axiom: "F", rules: { F: "FF-[-F+F+F]+[+F-F-F]" }, angle: 22.5, iterations: 4, heading: 90 },
  fern: { axiom: "X", rules: { X: "F+[[X]-X]-F[-FX]+X", F: "FF" }, angle: 25, iterations: 6, heading: 90 },
  plant: { axiom: "X", rules: { X: "F-[[X]+X]+F[+FX]-X", F: "FF" }, angle: 22.5, iterations: 6, heading: 90 },
  koch: { axiom: "F", rules: { F: "F+F--F+F" }, angle: 60, iterations: 4, heading: 0 },
  snowflake: { axiom: "F++F++F", rules: { F: "F-F++F-F" }, angle: 60, iterations: 4, heading: 0 },
  sierpinski: { axiom: "F-G-G", rules: { F: "F-G+F+G-F", G: "GG" }, angle: 120, iterations: 6, heading: 0 },
  dragon: { axiom: "FX", rules: { X: "X+YF+", Y: "-FX-Y" }, angle: 90, iterations: 11, heading: 0 },
  hilbert: { axiom: "A", rules: { A: "-BF+AFA+FB-", B: "+AF-BFB-FA+" }, angle: 90, iterations: 5, heading: 0 },
};
export const LSYSTEM_PRESET_NAMES: readonly string[] = [...Object.keys(LSYSTEM_PRESETS), "custom"];

export const MAX_WORD_LENGTH = 60000;
export const MAX_RUNS = 6000;
const ALLOWED = /^[A-Za-z+\-[\]&^\\/|!]*$/;

/** Reads rules written as "F=FF+[+F-F-F]"; lines that are not a rule are named in `bad`. */
export function parseRules(lines: readonly string[]): { rules: Record<string, string>; bad: string[] } {
  const rules: Record<string, string> = {};
  const bad: string[] = [];
  for (const line of lines) {
    const compact = line.replace(/\s+/g, "");
    const at = compact.indexOf("=");
    const key = at === 1 ? compact[0] : "";
    const value = compact.slice(at + 1);
    if (key === "" || !/[A-Za-z]/.test(key) || at < 0 || value.length > 120 || !ALLOWED.test(value)) bad.push(line);
    else rules[key] = value;
  }
  return { rules, bad };
}

const cache = new Map<string, { word: string; rounds: number }>();
/** Applies the rules up to `iterations` times; stops early (and says how far it got) when the word would pass MAX_WORD_LENGTH. */
export function growWord(axiom: string, rules: Record<string, string>, iterations: number): { word: string; rounds: number } {
  const key = JSON.stringify([axiom, rules, iterations]);
  const hit = cache.get(key);
  if (hit) return hit;
  let word = axiom;
  let rounds = 0;
  while (rounds < iterations) {
    const parts: string[] = [];
    let size = 0;
    for (const ch of word) {
      const next = Object.prototype.hasOwnProperty.call(rules, ch) ? rules[ch] : ch;
      size += next.length;
      parts.push(next);
      if (size > MAX_WORD_LENGTH) break;
    }
    if (size > MAX_WORD_LENGTH) break;
    word = parts.join("");
    rounds++;
  }
  const out = { word, rounds };
  if (cache.size > 24) cache.clear();
  cache.set(key, out);
  return out;
}

export interface Run {
  points: V3[];
  /** How many branches deep the run starts. */
  depth: number;
}

const rotate = (v: V3, axis: V3, angle: number): V3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return normalize(add(add(scale(v, c), scale(cross(axis, v), s)), scale(axis, dot(axis, v) * (1 - c))));
};

/** Walks the turtle over a word. `jitter()` gives a number in -1..1 to bend each turn and step (0 for none). */
export function walk(word: string, angleDegrees: number, headingDegrees: number, jitter: (() => number) | null, wild: number): { runs: Run[]; truncated: boolean; segments: number } {
  const a = radians(angleDegrees);
  let pos: V3 = [0, 0, 0];
  let H: V3 = [Math.cos(radians(headingDegrees)), Math.sin(radians(headingDegrees)), 0];
  let U: V3 = [0, 0, 1];
  let L: V3 = cross(U, H);
  let depth = 0;
  const stack: Array<{ pos: V3; H: V3; U: V3; L: V3; depth: number }> = [];
  const runs: Run[] = [];
  let current: Run | null = null;
  let segments = 0;
  let truncated = false;
  const bend = () => (jitter && wild > 0 ? a * (1 + jitter() * wild * 0.35) : a);
  for (const ch of word) {
    if (ch === "F" || ch === "G" || ch === "f" || ch === "g") {
      const step = jitter && wild > 0 ? 1 + jitter() * wild * 0.15 : 1;
      pos = add(pos, scale(H, step));
      if (ch === "F" || ch === "G") {
        if (!current) {
          if (runs.length >= MAX_RUNS) {
            truncated = true;
            break;
          }
          current = { points: [sub(pos, scale(H, step)), pos], depth };
          runs.push(current);
        } else {
          current.points.push(pos);
        }
        segments++;
      } else {
        current = null;
      }
    } else if (ch === "+" || ch === "-") {
      const t = ch === "+" ? bend() : -bend();
      H = rotate(H, U, t);
      L = rotate(L, U, t);
    } else if (ch === "&" || ch === "^") {
      const t = ch === "&" ? bend() : -bend();
      H = rotate(H, L, t);
      U = rotate(U, L, t);
    } else if (ch === "\\" || ch === "/") {
      const t = ch === "\\" ? bend() : -bend();
      L = rotate(L, H, t);
      U = rotate(U, H, t);
    } else if (ch === "|") {
      H = rotate(H, U, Math.PI);
      L = rotate(L, U, Math.PI);
    } else if (ch === "[") {
      stack.push({ pos, H, U, L, depth });
      depth++;
      current = null;
    } else if (ch === "]") {
      const s = stack.pop();
      if (s) ({ pos, H, U, L, depth } = s);
      current = null;
    }
  }
  return { runs, truncated, segments };
}

export const lsystem: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  const name = textOf(params, "preset", "tree");
  const accent = textOf(params, "accent", "#5aa469");
  let base: Preset;
  if (name === "custom" || !Object.prototype.hasOwnProperty.call(LSYSTEM_PRESETS, name)) {
    const parsed = parseRules(textsOf(params, "rules"));
    for (const bad of parsed.bad) notes.push(`Could not read the rule "${bad}". Write it like "F=FF+[+F-F-F]" (one letter, an equals sign, then moves).`);
    const axiom = textOf(params, "axiom", "F").replace(/\s+/g, "");
    base = { axiom: ALLOWED.test(axiom) && axiom !== "" ? axiom : "F", rules: parsed.rules, angle: 25, iterations: 4, heading: 90 };
    if (!ALLOWED.test(axiom)) notes.push(`The start word "${axiom}" has characters that are not moves, so "F" is used.`);
  } else {
    base = LSYSTEM_PRESETS[name];
  }
  const angle = numberOf(params, "angle", 0) > 0 ? numberOf(params, "angle", 0) : base.angle;
  const wanted = numberOf(params, "iterations", -1) >= 0 ? Math.round(numberOf(params, "iterations", -1)) : base.iterations;
  const grown = growWord(base.axiom, base.rules, wanted);
  if (grown.rounds < wanted) notes.push(`Grew ${grown.rounds} of ${wanted} rounds: more would be too long to draw.`);
  const wild = clamp(numberOf(params, "wild", 0), 0, 1);
  const rand = randomFor(c.seed, `lsystem:${name}`);
  const turning = textOf(params, "view", "flat") === "turning";
  const walked = walk(grown.word, angle, base.heading, wild > 0 ? () => rand() * 2 - 1 : null, wild);
  if (walked.truncated) notes.push(`Stopped after ${MAX_RUNS} branches so it can still be drawn.`);
  if (walked.runs.length === 0) {
    notes.push("The rules draw nothing: use F to walk forward and draw a line.");
    return { ops: [], notes };
  }

  // where everything goes on the sheet (the size is worked out from the whole plant so it does not jump as it grows)
  const all = walked.runs.flatMap((r) => r.points);
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of all) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], p[k]);
    hi[k] = Math.max(hi[k], p[k]);
  }
  const middle: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  let project: (p: V3) => { x: number; y: number; depth: number };
  if (turning) {
    const reach = Math.max(1e-9, ...all.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2])));
    const turn = turntableFor(c.width, c.height, c.time, numberOf(params, "spin", 20), 12);
    turn.pixels *= 1.15;
    project = (p) => {
      const moved = turned(scale(sub(p, middle), 1 / reach), turn);
      const placed = place(moved, turn);
      return { x: placed.x, y: placed.y, depth: moved[2] };
    };
  } else {
    const fit = Math.min((0.9 * c.width) / Math.max(hi[0] - lo[0], 1e-9), (0.9 * c.height) / Math.max(hi[1] - lo[1], 1e-9));
    project = (p) => ({ x: c.width / 2 + (p[0] - middle[0]) * fit, y: c.height / 2 - (p[1] - middle[1]) * fit, depth: p[2] });
  }

  const maxDepth = Math.max(...walked.runs.map((r) => r.depth));
  const shown = Math.ceil(walked.segments * progress);
  const ops: DrawOp[] = [];
  let used = 0;
  const drawn: Array<{ depth: number; op: DrawOp }> = [];
  for (const run of walked.runs) {
    if (used >= shown) break;
    const take = Math.min(run.points.length - 1, shown - used);
    used += take;
    const placed = run.points.slice(0, take + 1).map(project);
    const t = maxDepth === 0 ? 0 : run.depth / maxDepth;
    const width = maxDepth === 0 ? c.line * 1.4 : Math.max(c.line * 0.6, c.line * 2.6 * Math.pow(0.78, run.depth));
    drawn.push({ depth: placed.reduce((s, p) => s + p.depth, 0) / placed.length, op: { op: "path", points: placed.flatMap((p) => [p.x, p.y]), stroke: maxDepth === 0 ? c.ink : mixHex("#6b4a2b", accent, t), width } });
  }
  if (turning) drawn.sort((p, q) => p.depth - q.depth);
  for (const d of drawn) ops.push(d.op);
  return { ops, notes };
};
