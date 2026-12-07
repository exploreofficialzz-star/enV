import test from "node:test";
import assert from "node:assert/strict";
import { LOOK_PRESETS, LOOK_PRESET_DEFAULTS } from "./constants.ts";
import { GENERATOR_PIXELS_PER_METRE, generatorPixelSize, renderGenerator } from "./generator-style.ts";
import type { GeneratorRenderInput } from "./generator-style.ts";
import { planLook, wobbleSeed } from "./look-plan.ts";
import type { SceneLook } from "./types.ts";

const lookOf = (preset: SceneLook["preset"], extra: Partial<SceneLook> = {}): SceneLook => {
  const d = LOOK_PRESET_DEFAULTS[preset];
  return { preset, dimension: d.dimension, lineWeight: d.lineWeight, paper: d.paper, wobble: d.wobble, onTwos: d.onTwos, ...extra };
};
const input = (preset: SceneLook["preset"], extra: Partial<GeneratorRenderInput> = {}, look: Partial<SceneLook> = {}, background = "#ffffff"): GeneratorRenderInput => ({
  look: planLook(lookOf(preset, look), { width: 1280, height: 720 }, background),
  quality: "medium",
  frameHeight: 720,
  sceneSeed: 5,
  time: 10,
  fps: 30,
  ...extra,
});

test("a generator's picture is sharper on higher quality and keeps the shape of its size", () => {
  const sizes = (["low", "medium", "high"] as const).map((q) => generatorPixelSize([8, 4.5], q));
  assert.ok(sizes[0].width < sizes[1].width && sizes[1].width < sizes[2].width);
  assert.deepEqual(generatorPixelSize(undefined, "medium"), { width: 960, height: 540 });
  assert.deepEqual(generatorPixelSize([4, 2, 1], "low"), { width: 4 * GENERATOR_PIXELS_PER_METRE.low, height: 2 * GENERATOR_PIXELS_PER_METRE.low });
});

test("the line look and every 1D scene draw outlines only, regardless of art preset", () => {
  for (const preset of LOOK_PRESETS) {
    assert.equal(renderGenerator("chart", {}, input(preset)).style.outlineOnly, preset === "line", preset);
    for (const dimension of ["1d", "2d", "3d"] as const) {
      const expected = preset === "line" || dimension === "1d";
      assert.equal(renderGenerator("chart", {}, input(preset, {}, { dimension })).style.outlineOnly, expected, `${preset}/${dimension}`);
    }
  }
});

test("pencil and ink wobble, redrawn on twos; realistic, cartoon and flat draw straight lines", () => {
  const at = (preset: SceneLook["preset"], time: number) => renderGenerator("axis", {}, input(preset, { time })).style.wobble;
  assert.equal(at("realistic", 1), null);
  assert.equal(at("flat", 1), null);
  assert.equal(at("cartoon", 1), null);
  const a = at("pencil", 4 / 30)!;
  const b = at("pencil", 5 / 30)!;
  const c = at("pencil", 6 / 30)!;
  assert.deepEqual(a, b, "frames 4 and 5 share one drawing");
  assert.notEqual(a.seed, c.seed, "frame 6 is a new drawing");
  assert.equal(a.seed, wobbleSeed(5, 4, true));
  assert.ok(a.amplitudePx > 0 && a.wavelengthPx >= 8);
  // asking again gives the same
  assert.deepEqual(at("pencil", 4 / 30), a);
  // a look can switch wobble off, or ask for it on a flat look
  assert.equal(renderGenerator("axis", {}, input("pencil", {}, { wobble: 0 })).style.wobble, null);
  assert.notEqual(renderGenerator("axis", {}, input("flat", {}, { wobble: 0.5 })).style.wobble, null);
  // on ones, every frame is its own drawing
  const ones = (f: number) => renderGenerator("axis", {}, input("pencil", { time: f / 30 }, { onTwos: false })).style.wobble!.seed;
  assert.notEqual(ones(4), ones(5));
});

test("lines are dark on a light background, light on a dark one, and the object's own colour wins", () => {
  const ink = (extra: Partial<GeneratorRenderInput>, bg: string) => {
    const r = renderGenerator("axis", {}, input("flat", extra, {}, bg));
    return only(r.ops);
  };
  const only = (ops: ReturnType<typeof renderGenerator>["ops"]) => ops.find((o) => o.op === "path" && o.alpha === undefined) as { stroke?: string };
  assert.equal(ink({}, "#ffffff").stroke, "#1a1a1a");
  assert.equal(ink({}, "#101820").stroke, "#f2f2f2");
  assert.equal(ink({ objectColour: "#00aa55" }, "#101820").stroke, "#00aa55");
});

test("line thickness follows the look's line weight and the size of the picture", () => {
  const width = (frameHeight: number, weight: number) => {
    const r = renderGenerator("axis", {}, input("ink", { frameHeight }, { lineWeight: weight }));
    return (r.ops.find((o) => o.op === "path" && o.alpha === undefined) as { width: number }).width;
  };
  assert.ok(width(720, 8) > width(720, 2));
  assert.ok(width(720, 2) >= 1.3, "never thinner than one pixel after scaling");
});

test("notes pass through, and a generator that is not drawn gives nothing", () => {
  assert.match(renderGenerator("graph", { expression: "bad bad" }, input("flat")).notes[0], /could not be read/);
  const missing = renderGenerator("teleporter", {}, input("flat"));
  assert.deepEqual(missing.ops, []);
});

test("the same input always gives the same render", () => {
  for (const preset of LOOK_PRESETS) {
    const a = renderGenerator("chart", { draw: 2 }, input(preset, { time: 1.2 }));
    const b = renderGenerator("chart", { draw: 2 }, input(preset, { time: 1.2 }));
    assert.deepEqual(a, b, preset);
  }
});
