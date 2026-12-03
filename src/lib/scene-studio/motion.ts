/**
 * Motion presets (v1.1): named animation principles an object can carry in `motion`, so a person (or a small model)
 * does not have to write dozens of keyframes. They are worked out here as a small change on top of the object's own
 * position and scale at any time, so they scrub exactly and export identically (no clock, no state between frames).
 *
 *  - bounce:     hops up and down in place, flattening on landing and stretching in the air (the classic ball).
 *  - squash:     flattens for a moment whenever it hits something (a sudden change of its movement), then recovers.
 *                It reacts to movement, so an object that never moves is not squashed. Works on baked physics too.
 *  - stretch:    gets taller and thinner while it moves fast up or down (a jump, a fall), and recovers when it slows.
 *  - anticipate: winds up before its first move: it crouches or leans back for a moment, then launches. It needs a
 *                moment of standing still before the move (a move that starts at time 0 has no time to wind up).
 *
 * Squash and stretch scale the object along its own up axis and keep its volume (it gets wider as it gets flatter) and
 * keep its lowest point where it was. They are meant for things that stay upright (balls, crates, characters); an
 * object that is tumbling would be squashed along its own axis, not the world's. Numbers are design choices.
 */
import { MOTION_PRESETS } from "./constants.ts";
import { physicsShapeFor } from "./physics-shapes.ts";
import type { SceneObject, Vec3 } from "./types.ts";

export type MotionPreset = (typeof MOTION_PRESETS)[number];

/** What a preset changes at one moment: a shift of the object's position, and a factor on its scale. */
export interface MotionPose {
  offset: Vec3;
  scale: Vec3;
}

/** The extent of the object that motion needs, in metres with the object's scale applied. */
export interface MotionBody {
  /** Top to bottom. */
  height: number;
  /** Where the lowest point is, relative to the object's origin (negative when the origin is in the middle). */
  bottom: number;
}

export interface MotionTiming {
  fps: number;
  /** Seconds. Only the search for the first move uses it. */
  duration: number;
}

// ---- the numbers ---------------------------------------------------------------------------------------------------

export const HOP_HEIGHT_FRACTION = 0.3; // bounce: how high it hops, as a fraction of its own height
export const HOP_PERIOD = 0.7; // bounce: seconds from one landing to the next
const LANDING_WINDOW = 0.09; // bounce: seconds either side of a landing spent squashing
const HOP_STRETCH = 0.15; // bounce: tallest stretch, just before landing
const HOP_SQUASH = 0.25; // bounce: flattest squash, at the landing

const IMPACT_MIN = 1.0; // squash: smallest sudden change of speed (m/s) that counts as a hit
const IMPACT_FULL = 10; // squash: the change of speed (m/s) that squashes as far as it goes
const SQUASH_MAX = 0.3; // squash: flattest, as a fraction of its height
const SQUASH_RECOVER = 0.25; // squash: seconds to recover

const STRETCH_MAX = 0.3; // stretch: tallest, as a fraction of its height
const STRETCH_SPEED = 6; // stretch: the speed (m/s) at which half the stretch is reached

const WINDUP_SECONDS = 0.3; // anticipate: how long the wind-up lasts
const LAUNCH_SECONDS = 0.12; // anticipate: how long it takes to catch up with the move afterwards
const WINDUP_FRACTION = 0.15; // anticipate: how far it pulls back, as a fraction of the move
const WINDUP_MAX = 0.5; // anticipate: furthest pull-back in metres
const WINDUP_CROUCH = 0.1; // anticipate: how much it crouches while winding up
const STILL_DISTANCE = 0.01; // anticipate: how far it must have moved to count as moving
const MIN_MOVE = 0.05; // anticipate: moves shorter than this get no wind-up

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (u: number) => u * u * (3 - 2 * u);
const easeInOut = (u: number) => (u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) * (-2 * u + 2)) / 2);

/** A pose that changes nothing. */
export const NO_MOTION: MotionPose = { offset: [0, 0, 0], scale: [1, 1, 1] };

/** Height scale factor `sy` for the object, widened sideways so its volume stays the same, and its lowest point kept planted. */
function squashPose(sy: number, body: MotionBody, lift = 0): MotionPose {
  const s = Math.max(0.2, sy);
  const wide = 1 / Math.sqrt(s);
  return { offset: [0, body.bottom * (1 - s) + lift, 0], scale: [wide, s, wide] };
}

/** The measurements motion needs for an object (see `MotionBody`). */
export function motionBodyOf(o: Pick<SceneObject, "type" | "size" | "scale" | "params">): MotionBody {
  const sy = Math.abs(o.scale[1]);
  if (o.type === "character") {
    const h = typeof o.params.height === "number" && o.params.height > 0 ? o.params.height : 1.75;
    return { height: h * sy, bottom: 0 }; // a character's origin is at its feet
  }
  if (o.type === "tree") {
    const h = typeof o.params.height === "number" && o.params.height > 0 ? o.params.height : 5;
    return { height: h * sy, bottom: 0 };
  }
  const shape = physicsShapeFor(o, "dynamic");
  if (shape.ok) {
    const half = shape.shape.type === "box" ? shape.shape.half[1] : shape.shape.radius;
    return { height: half * 2, bottom: shape.offset[1] - half };
  }
  const h = Math.max(0.01, (o.size?.[1] ?? 1) * sy);
  return { height: h, bottom: -h / 2 };
}

// ---- presets -----------------------------------------------------------------------------------------------------------

function bounce(t: number, body: MotionBody): MotionPose {
  const T = HOP_PERIOD;
  const H = HOP_HEIGHT_FRACTION * body.height;
  const phase = ((t % T) + T) % T / T;
  const lift = H * 4 * phase * (1 - phase);
  // seconds to the nearest landing
  const d = Math.min(phase, 1 - phase) * T;
  const sy = d < LANDING_WINDOW ? 1 - HOP_SQUASH + (HOP_SQUASH + HOP_STRETCH) * (d / LANDING_WINDOW) ** 2 : 1 + HOP_STRETCH * (1 - (d - LANDING_WINDOW) / (T / 2 - LANDING_WINDOW));
  const pose = squashPose(sy, body, lift);
  return pose;
}

type PositionAt = (t: number) => Vec3;

const dist = (a: Vec3, b: Vec3) => {
  const x = a[0] - b[0];
  const y = a[1] - b[1];
  const z = a[2] - b[2];
  return Math.sqrt(x * x + y * y + z * z);
};

/** How the object's velocity changes at the frame boundary `i`, in metres per second. */
function makeImpactMeter(positionAt: PositionAt, fps: number): (i: number) => number {
  const cache = new Map<number, number>();
  const velocity = (i: number): Vec3 => {
    const a = positionAt(i / fps);
    const b = positionAt((i + 1) / fps);
    return [(b[0] - a[0]) * fps, (b[1] - a[1]) * fps, (b[2] - a[2]) * fps];
  };
  return (i) => {
    const hit = cache.get(i);
    if (hit !== undefined) return hit;
    const before = velocity(i - 1);
    const after = velocity(i);
    const change = dist(after, before);
    cache.set(i, change);
    return change;
  };
}

function makeSquash(positionAt: PositionAt, body: MotionBody, fps: number): (t: number) => MotionPose {
  const impact = makeImpactMeter(positionAt, fps);
  return (t) => {
    let worst = 0;
    const last = Math.floor(t * fps + 1e-9);
    const first = Math.max(1, Math.ceil((t - SQUASH_RECOVER) * fps - 1e-9));
    for (let i = first; i <= last; i++) {
      const change = impact(i);
      if (change < IMPACT_MIN) continue;
      const since = t - i / fps;
      if (since < 0 || since > SQUASH_RECOVER) continue;
      const amount = SQUASH_MAX * clamp01(change / IMPACT_FULL) * (1 - since / SQUASH_RECOVER) ** 2;
      if (amount > worst) worst = amount;
    }
    return worst === 0 ? NO_MOTION : squashPose(1 - worst, body);
  };
}

function makeStretch(positionAt: PositionAt, body: MotionBody, fps: number): (t: number) => MotionPose {
  return (t) => {
    const a = positionAt(t - 0.5 / fps);
    const b = positionAt(t + 0.5 / fps);
    const vy = Math.abs(b[1] - a[1]) * fps;
    const amount = (STRETCH_MAX * vy) / (vy + STRETCH_SPEED);
    return amount < 1e-6 ? NO_MOTION : squashPose(1 + amount, body);
  };
}

/** When the object first moves, which way, and how far (null when it never moves or has no time to wind up). */
export function findFirstMove(positionAt: PositionAt, timing: MotionTiming): { start: number; direction: Vec3; travel: number } | null {
  const origin = positionAt(0);
  const frames = Math.max(1, Math.round(timing.fps * timing.duration));
  for (let i = 1; i <= frames; i++) {
    if (dist(positionAt(i / timing.fps), origin) <= STILL_DISTANCE) continue;
    const start = (i - 1) / timing.fps;
    if (start <= 0) return null; // moving from the very first moment
    const from = positionAt(start);
    const to = positionAt(Math.min(timing.duration, start + 1));
    const travel = dist(to, from);
    if (travel < MIN_MOVE) return null;
    return { start, direction: [(to[0] - from[0]) / travel, (to[1] - from[1]) / travel, (to[2] - from[2]) / travel], travel };
  }
  return null;
}

function makeAnticipate(positionAt: PositionAt, body: MotionBody, timing: MotionTiming): (t: number) => MotionPose {
  const move = findFirstMove(positionAt, timing);
  if (!move) return () => NO_MOTION;
  const wind = Math.min(WINDUP_SECONDS, move.start);
  const pull = Math.min(WINDUP_MAX, WINDUP_FRACTION * move.travel);
  const end = move.start + LAUNCH_SECONDS;
  return (t) => {
    let amount: number;
    if (t < move.start - wind || t >= end) return NO_MOTION;
    if (t <= move.start) amount = easeInOut(clamp01((t - (move.start - wind)) / wind));
    else amount = 1 - smooth(clamp01((t - move.start) / LAUNCH_SECONDS));
    const crouch = squashPose(1 - WINDUP_CROUCH * amount, body);
    return { offset: [-move.direction[0] * pull * amount, -move.direction[1] * pull * amount + crouch.offset[1], -move.direction[2] * pull * amount], scale: crouch.scale };
  };
}

/**
 * Prepare one object's motion. `positionAt` gives the object's own position at any time (its animation, or its baked
 * physics), without the motion on top. The result is a function of time alone.
 */
export function createMotion(preset: MotionPreset, body: MotionBody, positionAt: PositionAt, timing: MotionTiming): (t: number) => MotionPose {
  switch (preset) {
    case "bounce":
      return (t) => bounce(t, body);
    case "squash":
      return makeSquash(positionAt, body, timing.fps);
    case "stretch":
      return makeStretch(positionAt, body, timing.fps);
    case "anticipate":
      return makeAnticipate(positionAt, body, timing);
  }
}
