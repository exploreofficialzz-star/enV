/**
 * A small turntable for the generators that show something three-dimensional on their flat sheet (solid, molecule, graph3d,
 * and the "turning" view of lsystem). The model turns about the vertical axis as time passes, is tipped a little toward the
 * viewer, and is drawn with simple perspective and painter's-order (far parts first). This is a picture of a 3D model drawn
 * on the generator's sheet, not an object in the scene's own 3D world, so it takes the scene's look like every other generator.
 *
 * Model space: +x right, +y up, +z toward the viewer, a model fits inside a sphere of radius 1. Pure functions only.
 */
import { radians } from "./generator-kit.ts";

export type V3 = [number, number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export function normalize(a: V3): V3 {
  const l = length(a);
  return l < 1e-12 ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
}
export const mean = (points: readonly V3[]): V3 => {
  if (points.length === 0) return [0, 0, 0];
  const s: V3 = [0, 0, 0];
  for (const p of points) {
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
  }
  return [s[0] / points.length, s[1] / points.length, s[2] / points.length];
};

/** Turns a point about the vertical axis by `yaw`, then tips it by `pitch` (positive shows the top). Radians. */
export function rotateYawPitch(p: V3, yaw: number, pitch: number): V3 {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = p[0] * cy + p[2] * sy;
  const z1 = -p[0] * sy + p[2] * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return [x1, p[1] * cp - z1 * sp, p[1] * sp + z1 * cp];
}

export interface Turntable {
  /** Where the model's middle is on the sheet, in pixels. */
  cx: number;
  cy: number;
  /** Pixels for a model radius of 1. */
  pixels: number;
  /** How far the viewer is from the middle, in model radii (bigger = flatter perspective). */
  distance: number;
  yaw: number;
  pitch: number;
}

export interface Placed {
  x: number;
  y: number;
  /** Larger is nearer the viewer. */
  depth: number;
  /** The perspective factor at this point (1 at the middle, bigger when near). */
  k: number;
}

/** The view for a sheet of this size at this time: it spins `spinDegreesPerSecond`, starts at `startDegrees` and is tipped `tiltDegrees`. */
export function turntableFor(width: number, height: number, time: number, spinDegreesPerSecond: number, tiltDegrees: number, startDegrees = 30): Turntable {
  return { cx: width / 2, cy: height / 2, pixels: 0.34 * Math.min(width, height), distance: 4, yaw: radians(startDegrees + spinDegreesPerSecond * time), pitch: radians(tiltDegrees) };
}

/** A model-space point after turning and tipping, before perspective. */
export const turned = (p: V3, t: Turntable): V3 => rotateYawPitch(p, t.yaw, t.pitch);

/** Where a (turned) point lands on the sheet. */
export function place(p: V3, t: Turntable): Placed {
  const k = t.distance / (t.distance - p[2]);
  return { x: t.cx + t.pixels * p[0] * k, y: t.cy - t.pixels * p[1] * k, depth: p[2], k };
}

/** True when a flat part with this (turned) outward normal and a point on it faces the viewer. */
export const facesViewer = (normal: V3, point: V3, t: Turntable): boolean => dot(normal, sub([0, 0, t.distance], point)) > 1e-9;

/** Light from the upper left, a little toward the viewer: how brightly a (turned) normal is lit, 0..1. */
export const LIGHT: V3 = normalize([-0.45, 0.65, 0.62]);
export const lit = (normal: V3): number => Math.max(0, dot(normal, LIGHT));
