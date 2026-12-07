/**
 * Looks as plain numbers (build plan, "Styles and rendering"). A look is a way of drawing the same scene: this file
 * turns the scene's `look` block into the exact settings the renderer applies (how solids are shaded, how thick the
 * lines are, what the paper is, how much the lines wobble), and holds the small pieces of arithmetic that must be the
 * same on every platform: line thickness in world units, the orthographic view for 2d and 1d, and the hand-drawn
 * wobble that is redrawn "on twos".
 *
 * Everything here is a pure function of the look, the frame size, the scene seed and the frame number, so scrubbing
 * and export stay exact. The numbers are design choices (not measurements): Kotlin and Swift must give the same
 * values, which apps/shared/scene-studio/look-vectors.json checks.
 */
import { valueNoise } from "./animation.ts";
import type { LookDimensionName, LookPresetName } from "./constants.ts";
import { hash01 } from "./particles.ts";
import { hexToRgb } from "./render-look.ts";
import type { Quality, SceneLook } from "./types.ts";

/** The frame height the look's `lineWeight` is written for. A taller or shorter frame scales the lines with it. */
export const REFERENCE_HEIGHT = 1080;

export const PAPER_COLOURS = { white: "#fbfaf6", cream: "#f2e8cf", grey: "#d8d8d4", kraft: "#c8a97e" } as const;
/** How much fibre grain each paper shows (0 none … 1 strong). */
export const PAPER_GRAIN = { white: 0.15, cream: 0.3, grey: 0.25, kraft: 0.5 } as const;

/** Wobble 1 moves a line by this many pixels (at the reference height) at most. */
export const WOBBLE_MAX_PX = 6;
/** Size of one wobble ripple, in pixels at the reference height. */
export const WOBBLE_WAVELENGTH_PX = 90;

export type Shading =
  /** Real materials and lights. */
  | "pbr"
  /** Lit, but the light comes in a few flat steps. */
  | "toon"
  /** Plain colours, no light at all (illustrations, plans and maps). */
  | "flat"
  /** Solids are the paper colour: only the lines show. */
  | "none";

/** What happens to colour after shading. */
export type Tone =
  | "colour"
  /** Grey pencil on paper: light and dark only, darker areas get hatching. */
  | "graphite"
  /** Solid black and paper only. */
  | "ink"
  /** No tone at all (line look). */
  | "none";

export interface LineStyle {
  /** Draw the outline around each shape. */
  silhouette: boolean;
  /** Draw inner edges where surfaces meet at a sharp angle. */
  creases: boolean;
  /** Thickness in pixels of the frame being drawn (never under 1). */
  widthPx: number;
  colour: string;
  /** 0 = every line is the same thickness on screen, 1 = lines get thinner as things move away (variable line weight). */
  taper: number;
  /** Cosine of the sharpest angle that still counts as flat when finding creases (the renderer's own unit). */
  creaseCosine: number;
}

export interface HatchStyle {
  /** 0 = no hatching, 1 = full. */
  strength: number;
  spacingPx: number;
  widthPx: number;
  angleDeg: number;
  /** Tones darker than this also get strokes in the crossing direction. */
  crossBelow: number;
}

export interface LookPlan {
  preset: LookPresetName;
  dimension: LookDimensionName;
  shading: Shading;
  /** Steps of light for toon shading (0 = smooth). */
  bands: number;
  tone: Tone;
  lines: LineStyle;
  hatch: HatchStyle;
  /** The paper (or scene background) colour the picture sits on. */
  background: string;
  paper: boolean;
  /** Fibre grain of the paper, 0..1. */
  paperGrain: number;
  wobble: { amplitudePx: number; wavelengthPx: number; onTwos: boolean };
  /** 2d and 1d are drawn with an orthographic camera. */
  orthographic: boolean;
  /** Plain-words things the person should know (a look that is lighter on a slow setting). */
  notes: string[];
}

interface PresetStyle {
  shading: Shading;
  bands: number;
  tone: Tone;
  silhouette: boolean;
  creases: boolean;
  taper: number;
  hatch: number;
  lineColour: string;
}

const PRESET_STYLES: Record<LookPresetName, PresetStyle> = {
  realistic: { shading: "pbr", bands: 0, tone: "colour", silhouette: false, creases: false, taper: 0, hatch: 0, lineColour: "#111111" },
  cartoon: { shading: "toon", bands: 3, tone: "colour", silhouette: true, creases: false, taper: 0.3, hatch: 0, lineColour: "#141414" },
  pencil: { shading: "toon", bands: 5, tone: "graphite", silhouette: true, creases: true, taper: 0.2, hatch: 0.7, lineColour: "#3a3a3a" },
  ink: { shading: "toon", bands: 2, tone: "ink", silhouette: true, creases: true, taper: 0.7, hatch: 0, lineColour: "#080808" },
  flat: { shading: "flat", bands: 0, tone: "colour", silhouette: true, creases: true, taper: 0, hatch: 0, lineColour: "#1a1a1a" },
  line: { shading: "none", bands: 0, tone: "none", silhouette: true, creases: true, taper: 0, hatch: 0, lineColour: "#111111" },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Relative brightness 0..1 of a #rrggbb colour (Rec. 709 weights on the colour as written, which is enough to pick dark or light lines). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Lines are dark on a light background and light on a dark one, so they can always be seen. */
export const lineColourFor = (preferred: string, background: string): string => (luminance(background) < 0.3 && luminance(preferred) < 0.5 ? "#f2f2f2" : preferred);

/**
 * The settings for one look at one frame size. `look` is the validated look block of a scene, `background` the scene's
 * background colour (the paper replaces it when the look has paper).
 */
export function planLook(look: SceneLook, frame: { width: number; height: number }, background: string, quality: Quality = "medium"): LookPlan {
  const style = PRESET_STYLES[look.preset];
  const scale = frame.height / REFERENCE_HEIGHT;
  const paper = look.paper !== "none";
  const ground = paper ? PAPER_COLOURS[look.paper as keyof typeof PAPER_COLOURS] : background;
  const notes: string[] = [];

  const oneDimensional = look.dimension === "1d";
  let creases = oneDimensional || style.creases;
  let hatch = oneDimensional ? 0 : style.hatch;
  if (quality === "low" && (creases || hatch > 0)) {
    // the two heaviest passes: kept for medium and high
    if (creases) notes.push("Low quality leaves out the inner edges to keep the preview quick.");
    if (hatch > 0) notes.push("Low quality leaves out the shading strokes to keep the preview quick.");
    creases = false;
    hatch = 0;
  }

  return {
    preset: look.preset,
    dimension: look.dimension,
    shading: oneDimensional ? "none" : style.shading,
    bands: oneDimensional ? 0 : style.bands,
    tone: oneDimensional ? "none" : style.tone,
    lines: {
      silhouette: oneDimensional || style.silhouette,
      creases,
      widthPx: Math.max(1, look.lineWeight * scale),
      colour: lineColourFor(style.lineColour, ground),
      taper: style.taper,
      creaseCosine: 0.9,
    },
    hatch: { strength: hatch, spacingPx: Math.max(3, 7 * scale), widthPx: Math.max(1, 1.2 * scale), angleDeg: 45, crossBelow: 0.35 },
    background: ground,
    paper,
    paperGrain: paper ? PAPER_GRAIN[look.paper as keyof typeof PAPER_GRAIN] : 0,
    wobble: { amplitudePx: look.wobble * WOBBLE_MAX_PX * scale, wavelengthPx: WOBBLE_WAVELENGTH_PX * scale, onTwos: look.onTwos },
    orthographic: look.dimension !== "3d",
    notes,
  };
}

/** True when the look must be drawn with an orthographic camera (2d and 1d). */
export const lookIsOrthographic = (look: Pick<SceneLook, "dimension">): boolean => look.dimension !== "3d";

/** The visible height in metres of an orthographic view that frames the scene as a perspective camera would at the look-at distance. */
export const orthoHeightFor = (fovDegrees: number, distance: number): number => 2 * distance * Math.tan((fovDegrees * Math.PI) / 360);

/**
 * World-space thickness of an outline so it is `widthPx` thick on screen. `taper` 0 keeps it that thick at any distance;
 * `taper` 1 makes it the thickness it would have at `focusDistance` (so it grows thinner on screen as things move away,
 * and thicker as they come closer). Orthographic views have no distance effect.
 */
export function outlineWorldWidth(input: { widthPx: number; frameHeightPx: number; fovDegrees: number; distance: number; focusDistance: number; taper: number; orthoHeight?: number }): number {
  const perPixelAt = (d: number) => (input.orthoHeight !== undefined && input.orthoHeight > 0 ? input.orthoHeight : orthoHeightFor(input.fovDegrees, Math.max(d, 0.01))) / input.frameHeightPx;
  const constant = input.widthPx * perPixelAt(input.distance);
  const fixed = input.widthPx * perPixelAt(input.focusDistance);
  const t = clamp(input.taper, 0, 1);
  return constant + (fixed - constant) * t;
}

/**
 * Babylon's inner-edge lines (the creases) are sized in the engine's own unit: the width is divided by a scaler (50 for a
 * perspective camera, 1000 for an orthographic one, the engine's defaults) and then drawn in screen space, where the screen
 * is 2 units tall; a perspective line is further divided by the depth of what it is on. The numbers are the engine's, so
 * they are named here once, and `edgesWidthFor` is the inverse: the engine width that gives `widthPx` on screen.
 */
export const EDGES_SCALER_PERSPECTIVE = 50;
export const EDGES_SCALER_ORTHOGRAPHIC = 1000;

/**
 * The `edgesWidth` of a mesh that is `depth` metres in front of the camera so its inner edges are `widthPx` thick on screen.
 * `taper` works as for outlines: 0 = the same thickness at any depth, 1 = the thickness it has at `focusDistance`.
 */
export function edgesWidthFor(input: { widthPx: number; frameHeightPx: number; depth: number; focusDistance: number; taper: number; orthographic: boolean }): number {
  const height = Math.max(1, input.frameHeightPx);
  if (input.orthographic) return (input.widthPx * 2 * EDGES_SCALER_ORTHOGRAPHIC) / height;
  const depth = Math.max(input.depth, 0.01);
  const reference = depth + (Math.max(input.focusDistance, 0.01) - depth) * clamp(input.taper, 0, 1);
  return (input.widthPx * 2 * EDGES_SCALER_PERSPECTIVE * reference) / height;
}

// ---- hand-drawn wobble -----------------------------------------------------------------------------------------------

/**
 * Which hand-made drawing a frame shows. With `onTwos` every drawing is held for two frames (0 and 1 share one,
 * 2 and 3 the next), the way hand-drawn animation is shot; otherwise every frame is its own drawing.
 */
export const drawingIndex = (frame: number, onTwos: boolean): number => (onTwos ? Math.floor(frame / 2) : Math.floor(frame));

/**
 * The seed of one drawing: the same scene seed and drawing always give the same number (never the clock), and
 * neighbouring drawings are unrelated. An integer from 0 to 2^32 - 1.
 */
export function wobbleSeed(sceneSeed: number, frame: number, onTwos: boolean): number {
  return Math.floor(hash01(sceneSeed | 0, drawingIndex(frame, onTwos), 0x57) * 4294967296);
}

/**
 * How far a line is moved at one picture position, in pixels, for one drawing. A smooth ripple field (value noise), so
 * a line stays a connected wobbly line, not a scatter. `amplitudePx` is the most it moves along each axis.
 * Generators use this to draw their lines by hand; the picture's post effect uses the same idea on the GPU.
 */
export function wobbleOffset(seed: number, x: number, y: number, wavelengthPx: number, amplitudePx: number): [number, number] {
  if (!(amplitudePx > 0) || !(wavelengthPx > 0)) return [0, 0];
  const u = x / wavelengthPx;
  const v = y / wavelengthPx;
  return [amplitudePx * noise2(seed, u, v, 0), amplitudePx * noise2(seed, u, v, 1)];
}

/** Smooth 2D value noise in [-1, 1]: blends `valueNoise` rows with a smoothstep. */
function noise2(seed: number, u: number, v: number, channel: number): number {
  const j = Math.floor(v);
  const f = v - j;
  const s = f * f * (3 - 2 * f);
  // each lattice row is its own 1D noise, seeded from the row number
  const rowSeed = (k: number) => (seed ^ Math.imul(k | 0, 0x2545f491)) >>> 0;
  const a = valueNoise(rowSeed(j), u, channel);
  const b = valueNoise(rowSeed(j + 1), u, channel);
  return a + (b - a) * s;
}

/** The two phase offsets (in ripple units) the picture's wobble shader adds to its noise lookups for this frame. */
export function wobblePhase(sceneSeed: number, frame: number, onTwos: boolean): [number, number] {
  const seed = wobbleSeed(sceneSeed, frame, onTwos);
  return [hash01(seed | 0, 1, 0x11) * 256, hash01(seed | 0, 2, 0x12) * 256];
}
