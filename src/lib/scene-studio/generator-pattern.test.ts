import test from "node:test";
import assert from "node:assert/strict";
import { drawGenerator } from "./generators.ts";
import { MAX_OPS, PATTERNS } from "./generator-pattern.ts";

const C = { width: 1280, height: 720, time: 10, seed: 7, ink: "#111111", line: 3 };
const draw = (params: Record<string, string | number> = {}, c = {}) => drawGenerator("shaderArt", params, { ...C, ...c });

test("every pattern draws a background and shapes, without notes, finite, and within the shape budget even at the largest scale", () => {
  for (const pattern of PATTERNS) {
    for (const scale of [2, 8, 30]) {
      const out = draw({ pattern, scale });
      assert.deepEqual(out.notes, [], `${pattern} ${scale}`);
      assert.ok(out.ops.length > 1 && out.ops.length <= MAX_OPS, `${pattern} ${scale}: ${out.ops.length}`);
      assert.equal(out.ops[0].op, "rect");
      assert.ok(JSON.stringify(out.ops).indexOf("null") === -1, `${pattern} ${scale}: a number is not finite`);
    }
  }
});

test("the same settings, time and seed give the same pattern; a different seed changes the random ones only", () => {
  for (const pattern of PATTERNS) assert.deepEqual(draw({ pattern }, { time: 3.3 }), draw({ pattern }, { time: 3.3 }), pattern);
  for (const pattern of ["bubbles", "confetti", "triangles"]) assert.notDeepEqual(draw({ pattern }, { seed: 1 }).ops, draw({ pattern }, { seed: 2 }).ops, pattern);
  for (const pattern of ["stripes", "checker", "rings", "grid", "waves", "dots"]) assert.deepEqual(draw({ pattern }, { seed: 1 }).ops, draw({ pattern }, { seed: 2 }).ops, `${pattern} does not use the seed`);
});

/** Same shapes, with every number equal to within rounding noise (a whole period later the arithmetic can differ in the last digits). */
function sameWithin(a: unknown, b: unknown, where: string): void {
  if (typeof a === "number" && typeof b === "number") {
    assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a)), `${where}: ${a} vs ${b}`);
  } else if (Array.isArray(a) && Array.isArray(b)) {
    assert.equal(a.length, b.length, `${where}: length`);
    a.forEach((v, i) => sameWithin(v, b[i], `${where}[${i}]`));
  } else if (a && b && typeof a === "object" && typeof b === "object") {
    assert.deepEqual(Object.keys(a), Object.keys(b), `${where}: keys`);
    for (const k of Object.keys(a)) sameWithin((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${where}.${k}`);
  } else {
    assert.equal(a, b, where);
  }
}

test("patterns whose colours repeat loop seamlessly, either direction: after a whole period they are exactly where they started", () => {
  for (const speed of [0.5, -0.5]) {
    for (const [pattern, period] of [["stripes", 5], ["checker", 2], ["rings", 14], ["grid", 4]] as const) {
      const seconds = period / Math.abs(speed);
      const before = draw({ pattern, speed, scale: 6 }, { time: 0.7 }).ops;
      const after = draw({ pattern, speed, scale: 6 }, { time: 0.7 + seconds }).ops;
      sameWithin(before, after, `${pattern} at speed ${speed}`);
    }
  }
});

test("at a speed it moves, at speed 0 nothing moves at all, in every pattern (checked after it has finished drawing in)", () => {
  const settled = { draw: 1, start: 0 };
  for (const pattern of PATTERNS) {
    const at = (speed: number, time: number) => draw({ pattern, speed, ...settled }, { time }).ops;
    assert.notDeepEqual(at(1, 3), at(1, 3.3), `${pattern} should move`);
    assert.deepEqual(at(0, 3), at(0, 8.7), `${pattern} should hold still at speed 0`);
  }
});

test("the usual speed (0.3) gives the same pictures as before the speed also governed the sway, glow and spin", () => {
  // at the default pace the pace factor is exactly 1, so these three patterns are numerically what they always were
  for (const pattern of ["dots", "bubbles", "confetti"]) assert.deepEqual(draw({ pattern, speed: 0.3 }, { time: 4.4 }), draw({ pattern }, { time: 4.4 }), pattern);
});

test("it fades in as it draws, and the colours are the ones asked for", () => {
  const half = draw({ draw: 2, start: 0 }, { time: 0.5 }).ops;
  assert.ok(half.every((o) => ((o as { alpha?: number }).alpha ?? 1) < 1));
  const out = draw({ pattern: "checker", colorA: "#010203", colorB: "#040506" });
  assert.equal((out.ops[0] as { fill: string }).fill, "#010203");
  assert.ok(out.ops.some((o) => (o as { fill?: string }).fill === "#040506"));
});
