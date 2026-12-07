import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { LOOK_PRESETS, LOOK_PRESET_DEFAULTS } from "./constants.ts";
import {
  drawingIndex,
  EDGES_SCALER_ORTHOGRAPHIC,
  EDGES_SCALER_PERSPECTIVE,
  edgesWidthFor,
  lineColourFor,
  lookIsOrthographic,
  luminance,
  orthoHeightFor,
  outlineWorldWidth,
  PAPER_COLOURS,
  planLook,
  REFERENCE_HEIGHT,
  WOBBLE_MAX_PX,
  wobbleOffset,
  wobblePhase,
  wobbleSeed,
} from "./look-plan.ts";
import type { SceneLook } from "./types.ts";

const lookOf = (preset: SceneLook["preset"], extra: Partial<SceneLook> = {}): SceneLook => {
  const d = LOOK_PRESET_DEFAULTS[preset];
  return { preset, dimension: d.dimension, lineWeight: d.lineWeight, paper: d.paper, wobble: d.wobble, onTwos: d.onTwos, ...extra };
};
const FRAME = { width: 1920, height: 1080 };
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("every look preset has a plan, and the plan follows the look", () => {
  for (const preset of LOOK_PRESETS) {
    const plan = planLook(lookOf(preset), FRAME, "#101820");
    assert.equal(plan.preset, preset);
    assert.equal(plan.dimension, LOOK_PRESET_DEFAULTS[preset].dimension);
    assert.equal(plan.orthographic, plan.dimension !== "3d", preset);
  }
});

test("the six looks differ in the way the build plan describes", () => {
  const p = (preset: SceneLook["preset"]) => planLook(lookOf(preset), FRAME, "#ffffff");
  // realistic: real materials, no lines
  assert.deepEqual([p("realistic").shading, p("realistic").lines.silhouette, p("realistic").tone], ["pbr", false, "colour"]);
  // cartoon: toon light in steps and bold outlines, colour kept
  assert.deepEqual([p("cartoon").shading, p("cartoon").bands, p("cartoon").lines.silhouette, p("cartoon").tone], ["toon", 3, true, "colour"]);
  // pencil: edges and creases, hatching for shade, paper and wobble on twos
  const pencil = p("pencil");
  assert.deepEqual([pencil.tone, pencil.lines.creases, pencil.hatch.strength > 0, pencil.paper, pencil.wobble.onTwos], ["graphite", true, true, true, true]);
  // ink: the same edges in solid black, little or no shading
  const ink = p("ink");
  assert.deepEqual([ink.tone, ink.hatch.strength, ink.lines.colour, ink.lines.taper > pencil.lines.taper], ["ink", 0, "#080808", true]);
  // flat: unlit colour, no wobble; line: only lines, no fill
  assert.deepEqual([p("flat").shading, p("flat").wobble.amplitudePx], ["flat", 0]);
  assert.deepEqual([p("line").shading, p("line").tone, p("line").dimension], ["none", "none", "1d"]);
});

test("line thickness scales with the frame height, and is never thinner than one pixel", () => {
  const look = lookOf("ink", { lineWeight: 4 });
  near(planLook(look, { width: 1920, height: 1080 }, "#fff").lines.widthPx, 4);
  near(planLook(look, { width: 3840, height: 2160 }, "#fff").lines.widthPx, 8);
  near(planLook(look, { width: 960, height: 540 }, "#fff").lines.widthPx, 2);
  assert.equal(planLook(lookOf("ink", { lineWeight: 0.5 }), { width: 128, height: 72 }, "#fff").lines.widthPx, 1);
  near(planLook(look, { width: 1080, height: REFERENCE_HEIGHT }, "#fff").hatch.spacingPx, 7);
});

test("paper replaces the background and brings grain; no paper keeps the scene's own background", () => {
  const cream = planLook(lookOf("pencil"), FRAME, "#112233");
  assert.equal(cream.background, PAPER_COLOURS.cream);
  assert.ok(cream.paper && cream.paperGrain > 0);
  const none = planLook(lookOf("cartoon"), FRAME, "#112233");
  assert.deepEqual([none.background, none.paper, none.paperGrain], ["#112233", false, 0]);
  const kraft = planLook(lookOf("ink", { paper: "kraft" }), FRAME, "#112233");
  assert.equal(kraft.background, PAPER_COLOURS.kraft);
  assert.ok(kraft.paperGrain > cream.paperGrain);
});

test("lines turn light on a dark background so they can always be seen", () => {
  assert.equal(planLook(lookOf("line"), FRAME, "#101820").lines.colour, "#f2f2f2");
  assert.equal(planLook(lookOf("line"), FRAME, "#ffffff").lines.colour, "#111111");
  // paper wins over the scene background: ink on cream stays black even when the scene's background is dark
  assert.equal(planLook(lookOf("ink"), FRAME, "#000000").lines.colour, "#080808");
  assert.equal(lineColourFor("#ffffff", "#000000"), "#ffffff");
  assert.ok(luminance("#ffffff") > 0.99 && luminance("#000000") === 0);
  assert.ok(luminance("#00ff00") > luminance("#ff0000") && luminance("#ff0000") > luminance("#0000ff"));
});

test("low quality leaves out inner edges and hatching, and says so; medium and high keep them", () => {
  const pencil = lookOf("pencil");
  const low = planLook(pencil, FRAME, "#fff", "low");
  assert.deepEqual([low.lines.creases, low.hatch.strength], [false, 0]);
  assert.equal(low.notes.length, 2);
  for (const q of ["medium", "high"] as const) {
    const plan = planLook(pencil, FRAME, "#fff", q);
    assert.deepEqual([plan.lines.creases, plan.hatch.strength > 0, plan.notes], [true, true, []]);
  }
  // a look with neither has nothing to say on low
  assert.deepEqual(planLook(lookOf("cartoon"), FRAME, "#fff", "low").notes, []);
  // the silhouette is kept on low: it is the cheap part of the look
  assert.equal(low.lines.silhouette, true);
});

test("2d and 1d use an orthographic view that frames the scene like the perspective camera at the look-at distance", () => {
  assert.equal(lookIsOrthographic({ dimension: "3d" }), false);
  assert.equal(lookIsOrthographic({ dimension: "2d" }), true);
  assert.equal(lookIsOrthographic({ dimension: "1d" }), true);
  for (const preset of LOOK_PRESETS) {
    for (const dimension of ["1d", "2d", "3d"] as const) {
      const plan = planLook(lookOf(preset, { dimension }), FRAME, "#ffffff");
      assert.equal(plan.orthographic, dimension !== "3d", `${preset}/${dimension}`);
      if (dimension === "1d") {
        assert.deepEqual([plan.shading, plan.bands, plan.tone, plan.hatch.strength], ["none", 0, "none", 0], `${preset}/1d must be line-only`);
        assert.deepEqual([plan.lines.silhouette, plan.lines.creases], [true, true], `${preset}/1d must preserve contours`);
      }
    }
  }
  near(orthoHeightFor(90, 5), 10); // tan(45°) = 1
  near(orthoHeightFor(60, 4), 2 * 4 * Math.tan(Math.PI / 6));
  near(orthoHeightFor(45, 0), 0);
});

test("outline thickness in the world keeps a line the same on screen, or lets it taper with distance", () => {
  const base = { widthPx: 4, frameHeightPx: 1080, fovDegrees: 50, focusDistance: 8 };
  // taper 0: at every distance the line is exactly widthPx on screen, so its world width grows with distance
  const near1 = outlineWorldWidth({ ...base, distance: 4, taper: 0 });
  const far1 = outlineWorldWidth({ ...base, distance: 16, taper: 0 });
  near(far1 / near1, 4);
  near(near1 / (orthoHeightFor(50, 4) / 1080), 4); // = widthPx
  // taper 1: the same world width at every distance, equal to the width at the focus distance
  const a = outlineWorldWidth({ ...base, distance: 4, taper: 1 });
  const b = outlineWorldWidth({ ...base, distance: 16, taper: 1 });
  near(a, b);
  near(a, outlineWorldWidth({ ...base, distance: 8, taper: 0 }));
  // in between
  const mid = outlineWorldWidth({ ...base, distance: 16, taper: 0.5 });
  near(mid, (far1 + b) / 2);
  // an orthographic view has no distance: the visible height decides
  near(outlineWorldWidth({ ...base, distance: 3, taper: 0, orthoHeight: 5.4 }), 4 * (5.4 / 1080));
  // out-of-range taper is clamped; a distance of zero cannot divide by zero
  assert.equal(outlineWorldWidth({ ...base, distance: 4, taper: 7 }), outlineWorldWidth({ ...base, distance: 4, taper: 1 }));
  assert.ok(Number.isFinite(outlineWorldWidth({ ...base, distance: 0, taper: 0 })));
});

// ---- wobble ---------------------------------------------------------------------------------------------------------

test("on twos, frames 0 and 1 share one drawing, 2 and 3 the next, and so on", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((f) => drawingIndex(f, true)), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual([0, 1, 2, 3].map((f) => drawingIndex(f, false)), [0, 1, 2, 3]);
  assert.equal(wobbleSeed(7, 4, true), wobbleSeed(7, 5, true));
  assert.notEqual(wobbleSeed(7, 5, true), wobbleSeed(7, 6, true));
  assert.notEqual(wobbleSeed(7, 4, false), wobbleSeed(7, 5, false));
});

test("the wobble depends only on the scene seed and the frame: same inputs, same numbers, every time", () => {
  const run = () => {
    const out: number[] = [];
    for (let f = 0; f < 12; f++) {
      const seed = wobbleSeed(42, f, true);
      out.push(seed, ...wobbleOffset(seed, 130.5, 77.25, 90, 3), ...wobblePhase(42, f, true));
    }
    return out;
  };
  assert.deepEqual(run(), run());
  assert.notDeepEqual(
    [wobbleSeed(1, 10, true), wobbleOffset(wobbleSeed(1, 10, true), 50, 50, 90, 3)],
    [wobbleSeed(2, 10, true), wobbleOffset(wobbleSeed(2, 10, true), 50, 50, 90, 3)],
  );
});

test("the wobble stays within its amplitude, is smooth along a line, and is zero when switched off", () => {
  const seed = wobbleSeed(9, 3, true);
  let maxSeen = 0;
  let maxStep = 0;
  let previous = wobbleOffset(seed, 0, 40, 90, 4);
  for (let x = 1; x <= 2000; x++) {
    const o = wobbleOffset(seed, x, 40, 90, 4);
    maxSeen = Math.max(maxSeen, Math.abs(o[0]), Math.abs(o[1]));
    maxStep = Math.max(maxStep, Math.abs(o[0] - previous[0]), Math.abs(o[1] - previous[1]));
    previous = o;
  }
  assert.ok(maxSeen <= 4 + 1e-9, `${maxSeen}`);
  assert.ok(maxSeen > 1.5, "it should actually move");
  assert.ok(maxStep < 0.4, `a one-pixel step moved the line by ${maxStep}`); // connected, not a scatter
  assert.deepEqual(wobbleOffset(seed, 10, 10, 90, 0), [0, 0]);
  assert.deepEqual(wobbleOffset(seed, 10, 10, 0, 4), [0, 0]);
  // different drawings move the same spot differently
  assert.notDeepEqual(wobbleOffset(wobbleSeed(9, 3, true), 200, 200, 90, 4), wobbleOffset(wobbleSeed(9, 5, true), 200, 200, 90, 4));
});

test("wobble amplitude comes from the look and the frame size", () => {
  near(planLook(lookOf("pencil", { wobble: 1 }), FRAME, "#fff").wobble.amplitudePx, WOBBLE_MAX_PX);
  near(planLook(lookOf("pencil", { wobble: 0.5 }), { width: 960, height: 540 }, "#fff").wobble.amplitudePx, WOBBLE_MAX_PX * 0.25);
  assert.equal(planLook(lookOf("pencil", { wobble: 0 }), FRAME, "#fff").wobble.amplitudePx, 0);
  assert.equal(planLook(lookOf("cartoon", { onTwos: true }), FRAME, "#fff").wobble.onTwos, true);
});

test("the phase offsets stay in range", () => {
  for (let f = 0; f < 50; f++) {
    const [a, b] = wobblePhase(5, f, false);
    assert.ok(a >= 0 && a < 256 && b >= 0 && b < 256);
  }
});

// ---- vectors for Kotlin and Swift --------------------------------------------------------------------------------------

const VECTOR_FILE = new URL("../../../apps/shared/scene-studio/look-vectors.json", import.meta.url);
const r9 = (n: number) => Math.round(n * 1e9) / 1e9;

function buildVectors() {
  const frames = [{ width: 1920, height: 1080 }, { width: 640, height: 360 }];
  const plans = LOOK_PRESETS.flatMap((preset) =>
    frames.map((frame) => {
      const look = lookOf(preset);
      const plan = planLook(look, frame, "#202830");
      return { look, frame, background: "#202830", plan: JSON.parse(JSON.stringify(plan, (_k, v) => (typeof v === "number" ? r9(v) : v))) };
    }),
  );
  const lowQuality = planLook(lookOf("pencil"), frames[0], "#202830", "low");
  const outlines = [
    { widthPx: 4, frameHeightPx: 1080, fovDegrees: 50, distance: 4, focusDistance: 8, taper: 0 },
    { widthPx: 4, frameHeightPx: 1080, fovDegrees: 50, distance: 16, focusDistance: 8, taper: 1 },
    { widthPx: 2, frameHeightPx: 360, fovDegrees: 35, distance: 10, focusDistance: 6, taper: 0.5 },
    { widthPx: 3, frameHeightPx: 720, fovDegrees: 50, distance: 3, focusDistance: 6, taper: 0, orthoHeight: 7.2 },
  ].map((input) => ({ input, worldWidth: r9(outlineWorldWidth(input)) }));
  const ortho = [[90, 5], [45, 10], [60, 4], [30, 7.5]].map(([fov, distance]) => ({ fovDegrees: fov, distance, orthoHeight: r9(orthoHeightFor(fov, distance)) }));
  const seeds = [0, 1, 42, 123456789, 4294967295].flatMap((sceneSeed) =>
    [0, 1, 2, 3, 10, 11, 600].flatMap((frame) =>
      [true, false].map((onTwos) => {
        const seed = wobbleSeed(sceneSeed, frame, onTwos);
        return { sceneSeed, frame, onTwos, drawing: drawingIndex(frame, onTwos), seed, phase: wobblePhase(sceneSeed, frame, onTwos).map(r9), offsets: [[0, 0], [37.5, 12], [300.25, 811.5]].map(([x, y]) => ({ x, y, offset: wobbleOffset(seed, x, y, 90, 3).map(r9) })) };
      }),
    ),
  );
  return {
    description: "Look vectors: what each look preset turns into at two frame sizes, outline thickness in the world, the orthographic height for 2d and 1d, and the hand-drawn wobble (seed, phase and offsets) per scene seed and frame. Kotlin and Swift must reproduce every number within `tolerance`; seeds and drawing indexes exactly. The picture's GPU wobble shader is not part of these vectors (it uses the phase). Regenerate with UPDATE_SCENE_STUDIO_VECTORS=1 only when a rule deliberately changes.",
    tolerance: 1e-6,
    constants: { referenceHeight: REFERENCE_HEIGHT, wobbleMaxPx: WOBBLE_MAX_PX, paper: PAPER_COLOURS },
    plans,
    lowQualityPencil: JSON.parse(JSON.stringify(lowQuality, (_k, v) => (typeof v === "number" ? r9(v) : v))),
    outlines,
    ortho,
    wobble: seeds,
  };
}

test("look vectors match the stored file", () => {
  const fresh = buildVectors();
  if (process.env.UPDATE_SCENE_STUDIO_VECTORS === "1") writeFileSync(VECTOR_FILE, `${JSON.stringify(fresh, null, 2)}\n`);
  const stored = JSON.parse(readFileSync(VECTOR_FILE, "utf8"));
  assert.deepEqual(stored, JSON.parse(JSON.stringify(fresh)), "the look rules changed: regenerate with UPDATE_SCENE_STUDIO_VECTORS=1 if that is intended");
});

test("inner-edge width: the engine width that gives the wanted thickness on screen", () => {
  // orthographic: screen is 2 units tall, the width is divided by 1000 → pixels = width / 1000 × height / 2
  const ortho = edgesWidthFor({ widthPx: 3, frameHeightPx: 1080, depth: 7, focusDistance: 7, taper: 0, orthographic: true });
  assert.ok(Math.abs(ortho - (3 * 2000) / 1080) < 1e-12);
  assert.ok(Math.abs(((ortho / EDGES_SCALER_ORTHOGRAPHIC) * 1080) / 2 - 3) < 1e-9);
  // perspective, taper 0: the line is 3 px wherever the thing is (width / 50 / depth × height / 2 = 3 px)
  for (const depth of [1, 4, 20]) {
    const w = edgesWidthFor({ widthPx: 3, frameHeightPx: 720, depth, focusDistance: 6, taper: 0, orthographic: false });
    assert.ok(Math.abs(((w / EDGES_SCALER_PERSPECTIVE / depth) * 720) / 2 - 3) < 1e-9, `depth ${depth}`);
  }
  // taper 1: the engine width stays the same, so on screen the line thins as the thing moves away
  const near = edgesWidthFor({ widthPx: 3, frameHeightPx: 720, depth: 2, focusDistance: 6, taper: 1, orthographic: false });
  const far = edgesWidthFor({ widthPx: 3, frameHeightPx: 720, depth: 12, focusDistance: 6, taper: 1, orthographic: false });
  assert.equal(near, far);
  assert.ok(Math.abs(((near / EDGES_SCALER_PERSPECTIVE / 6) * 720) / 2 - 3) < 1e-9, "3 px at the focus distance");
  assert.ok(((far / EDGES_SCALER_PERSPECTIVE / 12) * 720) / 2 < 3, "thinner than that farther away");
  // never zero or negative, even with silly input
  assert.ok(edgesWidthFor({ widthPx: 1, frameHeightPx: 0, depth: -5, focusDistance: 0, taper: 9, orthographic: false }) > 0);
});
