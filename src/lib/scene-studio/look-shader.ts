/**
 * The picture-wide effect behind the pencil, ink and cartoon looks: one pass over the finished 3D picture that
 * (1) steps the light into a few bands, (2) turns colour into graphite shading, hatching or solid ink, (3) paints the paper
 * with its grain, and (4) wobbles the whole picture a little, redrawn on twos. The numbers it needs are worked out here
 * (pure, tested); the shader text is applied by babylon-looks.ts, which needs WebGL and so cannot run in the Node tests.
 *
 * The lines themselves (outlines and inner edges) are drawn by Babylon's outline and edge renderers in 3D, before this pass.
 * The GPU wobble uses a different noise function from the one generators use on the CPU (look-plan.ts `wobbleOffset`), so
 * they look alike but do not match pixel for pixel; both depend only on the scene seed and the frame number.
 */
import type { Tone } from "./look-plan.ts";
import { wobblePhase } from "./look-plan.ts";
import type { LookPlan } from "./look-plan.ts";
import { hexToRgb } from "./render-look.ts";
import type { PostPlan } from "./render-look.ts";

export const LOOK_SHADER_NAME = "sceneStudioLookEffect";

/** The number the shader reads `tone` as. */
export const TONE_CODES: Record<Tone, number> = { colour: 0, graphite: 1, ink: 2, none: 3 };

export const LOOK_SHADER_UNIFORMS = ["screenSize", "bands", "tone", "paperColour", "paperOn", "grain", "hatch", "hatchParams", "lineColour", "wobble", "phase", "seeThrough"] as const;

export interface LookUniforms {
  screenSize: [number, number];
  bands: number;
  tone: number;
  paperColour: [number, number, number];
  paperOn: number;
  grain: number;
  hatch: number;
  /** Spacing in pixels, stroke width in pixels, angle in radians, and the tone below which strokes cross. */
  hatchParams: [number, number, number, number];
  lineColour: [number, number, number];
  /** Most it moves a pixel, and the size of one ripple, both in pixels. */
  wobble: [number, number];
  phase: [number, number];
  seeThrough: number;
}

/**
 * True when the pass paints the backdrop itself (the paper, or the scene's background colour) instead of leaving it to the
 * 3D engine's clear colour, which tone mapping and colour-space conversion would shift. Only a realistic picture without
 * paper keeps the old behaviour, and nothing is painted over layers drawn behind the 3D picture.
 */
export const paintsBackdrop = (plan: LookPlan, seeThrough: boolean): boolean => !seeThrough && (plan.paper || plan.preset !== "realistic");

/** True when the picture needs this pass at all (a plain realistic picture does not). */
export function lookNeedsPost(plan: LookPlan, seeThrough: boolean): boolean {
  return plan.bands > 0 || plan.tone === "graphite" || plan.tone === "ink" || plan.wobble.amplitudePx > 0 || paintsBackdrop(plan, seeThrough);
}

/**
 * The post effects a look leaves on. Glow, background blur, vignette, film grain and tone mapping suit a photograph, but they
 * muddy lines, flat colour and paper, so every look except the realistic one turns them off (and says so in plain words).
 */
export function postForLook(post: PostPlan, plan: LookPlan): { post: PostPlan; notes: string[] } {
  const lineOnly = plan.dimension === "1d";
  if (plan.preset === "realistic" && !lineOnly) return { post, notes: [] };
  const named: string[] = [];
  if (post.bloom) named.push("glow");
  if (post.depthOfField) named.push("background blur");
  if (post.vignette) named.push("the dark corners");
  if (post.grain) named.push("film grain");
  const lookName = lineOnly ? "1D" : plan.preset;
  const notes = named.length > 0 ? [`The ${lookName} look keeps the picture clean, so ${named.join(", ")} ${named.length === 1 ? "is" : "are"} turned off.`] : [];
  return { post: { ...post, bloom: false, depthOfField: false, vignette: false, grain: false, toneMapping: "none", exposure: 1, contrast: 1, saturation: 1 }, notes };
}

/** What to give the shader for one frame. `seeThrough` is true when something is drawn behind the 3D picture. */
export function lookUniforms(plan: LookPlan, frame: { width: number; height: number }, frameNumber: number, sceneSeed: number, seeThrough: boolean): LookUniforms {
  return {
    screenSize: [frame.width, frame.height],
    bands: plan.shading === "toon" ? plan.bands : 0,
    tone: TONE_CODES[plan.tone],
    paperColour: hexToRgb(plan.background),
    paperOn: paintsBackdrop(plan, seeThrough) ? 1 : 0,
    grain: plan.paper ? plan.paperGrain : 0,
    hatch: seeThrough ? 0 : plan.hatch.strength,
    hatchParams: [plan.hatch.spacingPx, plan.hatch.widthPx, (plan.hatch.angleDeg * Math.PI) / 180, plan.hatch.crossBelow],
    lineColour: hexToRgb(plan.lines.colour),
    wobble: [plan.wobble.amplitudePx, plan.wobble.wavelengthPx],
    phase: wobblePhase(sceneSeed, frameNumber, plan.wobble.onTwos),
    seeThrough: seeThrough ? 1 : 0,
  };
}

export const LOOK_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 screenSize;
uniform float bands;
uniform float tone;
uniform vec3 paperColour;
uniform float paperOn;
uniform float grain;
uniform float hatch;
uniform vec4 hatchParams;
uniform vec3 lineColour;
uniform vec2 wobble;
uniform vec2 phase;
uniform float seeThrough;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y) * 2.0 - 1.0;
}

float stripes(vec2 px, float angle, float spacing, float width) {
  float t = dot(px, vec2(cos(angle), sin(angle))) / spacing;
  float d = min(fract(t), 1.0 - fract(t)) * spacing;
  return 1.0 - smoothstep(width * 0.5, width * 0.5 + 1.0, d);
}

void main(void) {
  vec2 px = vUV * screenSize;
  vec2 uv = vUV;
  if (wobble.x > 0.0) {
    vec2 q = px / max(wobble.y, 1.0) + phase;
    uv += vec2(vnoise(q), vnoise(q + vec2(31.7, 17.3))) * wobble.x / screenSize;
  }
  vec4 src = texture2D(textureSampler, uv);
  vec3 rgb = src.rgb;
  float alpha = src.a;
  float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  if (bands > 0.5) {
    float stepped = floor(lum * bands + 0.5) / bands;
    rgb = rgb * (stepped / max(lum, 0.02));
    lum = stepped;
  }
  float paperLum = max(dot(paperColour, vec3(0.2126, 0.7152, 0.0722)), 0.05);
  float rel = clamp(lum / paperLum, 0.0, 1.0);
  float darkness = 1.0 - rel;
  vec3 outc = rgb;
  if (tone > 0.5 && tone < 1.5) {
    float lineAmount = 1.0 - smoothstep(0.2, 0.4, rel);
    if (seeThrough > 0.5) {
      outc = mix(vec3(lum), lineColour, lineAmount);
    } else {
      float h1 = stripes(px, hatchParams.z, hatchParams.x, hatchParams.y);
      float h2 = stripes(px, hatchParams.z + 1.5708, hatchParams.x, hatchParams.y) * step(rel, hatchParams.w);
      float mark = max(h1, h2) * smoothstep(0.12, 0.5, darkness) * hatch;
      vec3 base = mix(paperColour, lineColour, darkness * 0.5 * (1.0 - 0.6 * hatch));
      outc = mix(base, lineColour, max(mark, lineAmount));
    }
  } else if (tone > 1.5 && tone < 2.5) {
    float ink = 1.0 - smoothstep(0.34, 0.42, rel);
    outc = mix(seeThrough > 0.5 ? vec3(1.0) : paperColour, lineColour, ink);
  }
  if (paperOn > 0.5) {
    float g = (hash21(floor(px / 1.5)) - 0.5) * grain * 0.14;
    vec3 paper = clamp(paperColour + g, 0.0, 1.0);
    outc = mix(paper, outc, alpha);
    alpha = 1.0;
  }
  gl_FragColor = vec4(outc, alpha);
}
`;
