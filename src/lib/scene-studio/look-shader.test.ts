import test from "node:test";
import assert from "node:assert/strict";
import { LOOK_PRESETS, LOOK_PRESET_DEFAULTS } from "./constants.ts";
import { PAPER_COLOURS, planLook, wobblePhase } from "./look-plan.ts";
import { LOOK_FRAGMENT_SHADER, LOOK_SHADER_UNIFORMS, lookNeedsPost, lookUniforms, paintsBackdrop, postForLook, TONE_CODES } from "./look-shader.ts";
import { planPost } from "./render-look.ts";
import type { SceneLook } from "./types.ts";

const lookOf = (preset: SceneLook["preset"], extra: Partial<SceneLook> = {}): SceneLook => {
  const d = LOOK_PRESET_DEFAULTS[preset];
  return { preset, dimension: d.dimension, lineWeight: d.lineWeight, paper: d.paper, wobble: d.wobble, onTwos: d.onTwos, ...extra };
};
const FRAME = { width: 1280, height: 720 };
const plan = (preset: SceneLook["preset"], extra: Partial<SceneLook> = {}) => planLook(lookOf(preset, extra), FRAME, "#203040");

test("every uniform the shader names is declared in the shader, and the shader declares no others", () => {
  const declared = [...LOOK_FRAGMENT_SHADER.matchAll(/^uniform\s+\w+\s+(\w+);/gm)].map((m) => m[1]).filter((n) => n !== "textureSampler");
  assert.deepEqual([...declared].sort(), [...LOOK_SHADER_UNIFORMS].sort());
});

test("the shader text is well formed: balanced brackets, a main function, and it writes the picture", () => {
  const code = LOOK_FRAGMENT_SHADER.replace(/\/\/.*$/gm, "");
  for (const [open, close] of [["(", ")"], ["{", "}"], ["[", "]"]]) assert.equal(code.split(open).length, code.split(close).length, `${open}${close}`);
  assert.match(code, /void main\(void\)\s*{/);
  assert.match(code, /gl_FragColor\s*=/);
  assert.match(code, /precision highp float;/);
  // no feature the oldest GL ES 1.0 devices lack
  assert.doesNotMatch(code, /\buint\b|\bswitch\b|#version|texelFetch|\bin\s+vec|\bout\s+vec/);
  // every statement ends properly
  for (const line of code.split("\n").map((l) => l.trim()).filter((l) => l && !/[{};]$/.test(l) && !l.startsWith("precision") && !l.startsWith("#"))) assert.fail(`line without an ending: ${line}`);
});

test("which looks need the picture-wide pass", () => {
  assert.equal(lookNeedsPost(plan("realistic"), false), false, "plain realistic: nothing to do");
  assert.equal(lookNeedsPost(plan("cartoon"), false), true, "bands");
  assert.equal(lookNeedsPost(plan("pencil"), false), true);
  assert.equal(lookNeedsPost(plan("ink"), false), true);
  assert.equal(lookNeedsPost(plan("flat"), false), true, "the backdrop is painted by the pass");
  assert.equal(lookNeedsPost(plan("flat"), true), false, "flat over layers behind the picture: nothing to paint");
  assert.equal(lookNeedsPost(plan("flat", { paper: "cream" }), true), false, "paper is not painted over layers behind the picture");
  assert.equal(lookNeedsPost(plan("flat", { wobble: 0.4 }), true), true, "wobble");
  assert.equal(lookNeedsPost(plan("line"), false), true);
  assert.equal(lookNeedsPost(plan("realistic", { paper: "kraft" }), false), true);
  assert.equal(lookNeedsPost(plan("realistic", { paper: "kraft" }), true), false);
});

test("the backdrop is painted by the pass for every look but a plain realistic one", () => {
  assert.equal(paintsBackdrop(plan("realistic"), false), false);
  assert.equal(paintsBackdrop(plan("realistic", { paper: "white" }), false), true);
  for (const preset of ["cartoon", "pencil", "ink", "flat", "line"] as const) {
    assert.equal(paintsBackdrop(plan(preset), false), true, preset);
    assert.equal(paintsBackdrop(plan(preset), true), false, `${preset} over layers`);
  }
});

test("every look but the realistic one turns off the photographic effects, and says so", () => {
  const busy = planPost({ bloom: 0.6, bloomThreshold: 0.8, vignette: 0.3, grain: 0.2, depthOfField: 0.4, focusDistance: 6, toneMapping: "aces", exposure: 1.4, contrast: 1.2, saturation: 1.3 } as never);
  const same = postForLook(busy, plan("realistic"));
  assert.deepEqual(same.post, busy);
  assert.deepEqual(same.notes, []);
  const oneDRealistic = postForLook(busy, plan("realistic", { dimension: "1d" }));
  assert.deepEqual([oneDRealistic.post.bloom, oneDRealistic.post.depthOfField, oneDRealistic.post.vignette, oneDRealistic.post.grain], [false, false, false, false]);
  assert.equal(oneDRealistic.post.toneMapping, "none");
  assert.match(oneDRealistic.notes[0] ?? "", /1D look/);
  const pencil = postForLook(busy, plan("pencil"));
  assert.deepEqual([pencil.post.bloom, pencil.post.depthOfField, pencil.post.vignette, pencil.post.grain], [false, false, false, false]);
  assert.deepEqual([pencil.post.toneMapping, pencil.post.exposure, pencil.post.contrast, pencil.post.saturation], ["none", 1, 1, 1]);
  assert.equal(pencil.notes.length, 1);
  assert.match(pencil.notes[0], /pencil look/);
  assert.match(pencil.notes[0], /glow, background blur, the dark corners, film grain are turned off/);
  const quiet = planPost({ bloom: 0, bloomThreshold: 1, vignette: 0, grain: 0, depthOfField: 0, focusDistance: 6, toneMapping: "aces", exposure: 1, contrast: 1, saturation: 1 } as never);
  const clean = postForLook(quiet, plan("ink"));
  assert.deepEqual(clean.notes, [], "nothing was on, so nothing to say");
  assert.equal(clean.post.toneMapping, "none");
});

test("the numbers the shader gets follow the look", () => {
  const u = lookUniforms(plan("pencil"), FRAME, 4, 9, false);
  assert.deepEqual(u.screenSize, [1280, 720]);
  assert.deepEqual([u.bands, u.tone, u.paperOn], [5, TONE_CODES.graphite, 1]);
  assert.ok(u.grain > 0 && u.hatch > 0 && u.wobble[0] > 0);
  assert.deepEqual(u.paperColour.map((v) => Math.round(v * 255)), [0xf2, 0xe8, 0xcf]);
  assert.equal(PAPER_COLOURS.cream, "#f2e8cf");
  assert.deepEqual(u.phase, wobblePhase(9, 4, true));
  assert.ok(Math.abs(u.hatchParams[2] - Math.PI / 4) < 1e-12);
  const ink = lookUniforms(plan("ink"), FRAME, 0, 9, false);
  assert.deepEqual([ink.tone, ink.bands, ink.hatch], [TONE_CODES.ink, 2, 0]);
  const real = lookUniforms(plan("realistic"), FRAME, 0, 9, false);
  assert.deepEqual([real.bands, real.paperOn, real.grain, real.wobble[0]], [0, 0, 0, 0]);
  // bands only apply to toon shading
  assert.equal(lookUniforms(plan("flat"), FRAME, 0, 9, false).bands, 0);
});

test("with something drawn behind the picture, no paper or hatching is painted over it", () => {
  const u = lookUniforms(plan("pencil"), FRAME, 4, 9, true);
  assert.deepEqual([u.paperOn, u.hatch, u.seeThrough], [0, 0, 1]);
});

test("on twos the wobble phase is the same for frames 2k and 2k+1 and changes between pairs", () => {
  const phase = (f: number) => lookUniforms(plan("pencil"), FRAME, f, 3, false).phase;
  assert.deepEqual(phase(4), phase(5));
  assert.notDeepEqual(phase(5), phase(6));
  const ones = (f: number) => lookUniforms(plan("pencil", { onTwos: false }), FRAME, f, 3, false).phase;
  assert.notDeepEqual(ones(4), ones(5));
});

test("every look gives finite numbers", () => {
  for (const preset of LOOK_PRESETS) {
    const u = lookUniforms(plan(preset), FRAME, 7, 1, false);
    for (const v of Object.values(u).flat()) assert.ok(Number.isFinite(v), preset);
  }
});
