/**
 * Small shared helpers for the newer generators (floorPlan, map, lsystem, molecule, solid, graph3d, shaderArt). They live in
 * their own file so the first generators (generators.ts) stay exactly as they were. Everything here is pure: the same
 * inputs always give the same output, and nothing reads a clock or the screen.
 */
import { seededRandom } from "./animation.ts";
import type { GeneratorContext, GeneratorDrawing } from "./generators.ts";
import type { ParamList, ParamValue } from "./types.ts";

export type Params = Record<string, ParamValue>;
/** One drawn generator: its settings (already filled in), the picture's size and time, and how far it has drawn in (0..1). */
export type Recipe = (params: Params, c: GeneratorContext, progress: number) => GeneratorDrawing;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const easeOut = (u: number) => 1 - (1 - clamp01(u)) * (1 - clamp01(u));
export const radians = (degrees: number) => (degrees * Math.PI) / 180;

export const numberOf = (p: Params, key: string, fallback = 0): number => (typeof p[key] === "number" && Number.isFinite(p[key] as number) ? (p[key] as number) : fallback);
export const textOf = (p: Params, key: string, fallback = ""): string => (typeof p[key] === "string" ? (p[key] as string) : typeof p[key] === "number" ? String(p[key]) : fallback);
export const flagOf = (p: Params, key: string, fallback = false): boolean => (typeof p[key] === "boolean" ? (p[key] as boolean) : fallback);
export const listOf = (p: Params, key: string): ParamList => (Array.isArray(p[key]) ? (p[key] as ParamList) : []);
export const numbersOf = (p: Params, key: string): number[] => listOf(p, key).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
export const textsOf = (p: Params, key: string): string[] => listOf(p, key).map((x) => String(x).trim()).filter((x) => x !== "");

/** A stand-in for the staggered appearance of a list of parts: part `i` of `n` starts after the ones before it. */
export const stagger = (progress: number, i: number, n: number): number => easeOut(progress * (1 + 0.5 * (n - 1)) - 0.5 * i);

/** Seeded randomness for one purpose: the same scene seed and the same `salt` always give the same sequence. */
export function randomFor(seed: number, salt: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < salt.length; i++) h = Math.imul(h ^ salt.charCodeAt(i), 16777619);
  return seededRandom((seed ^ h) >>> 0);
}

// ---- colour ------------------------------------------------------------------------------------------------------------------

export type Rgb = [number, number, number];

/** "#rrggbb" as three numbers 0..255 (anything else is mid grey, so a bad colour never breaks a drawing). */
export function parseHex(hex: string): Rgb {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return [128, 128, 128];
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function toHex([r, g, b]: Rgb): string {
  const part = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** Between two colours: t = 0 gives `a`, t = 1 gives `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  const u = clamp01(t);
  return toHex([x[0] + (y[0] - x[0]) * u, x[1] + (y[1] - x[1]) * u, x[2] + (y[2] - x[2]) * u]);
}

/** Lighter (k > 0, towards white) or darker (k < 0, towards black); k is -1..1. */
export const shadeHex = (hex: string, k: number): string => (k >= 0 ? mixHex(hex, "#ffffff", k) : mixHex(hex, "#000000", -k));

/** Dark text for a light colour and white text for a dark one. */
export function inkOn(hex: string): string {
  const [r, g, b] = parseHex(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#101418" : "#ffffff";
}
