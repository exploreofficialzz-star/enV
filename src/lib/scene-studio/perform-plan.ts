/**
 * 3D: a character copies the movements of the person in a video (an object's `perform` field).
 *
 * The browser side (components/engines/scene-studio-perform.ts) reads moments of the video with an on-device pose detector, which gives
 * 33 points of the body in metres (hips in the middle) and the same points in the picture. This module turns those readings into a
 * smooth performance: at any moment, which way the trunk and head are turned, which way each arm and leg bone points, and where the
 * body has walked or jumped to. humanoid-retarget.ts then turns the model's bones that way.
 *
 * Measured with the library's own models rendered in 18 known poses and read back by the detector: directions seen flat in the picture
 * are about 3 degrees off (median), about 11 counting depth, and the lower leg is by far the worst in depth (hence SHIN_DEPTH).
 */
import { quatAxisAngle, quatFraction, quatFromAxes, quatFromTo, quatInv, quatMul, quatRotate } from "./humanoid-retarget.ts";
import type { BodyAims, Quat } from "./humanoid-retarget.ts";
import type { V3 } from "./generator-figure.ts";
import type { Scene, SceneObject } from "./types.ts";

/** Readings a second. The video is made at its own frame rate; the body is filled in between readings. */
export const PERFORM_RATE = 15;
export const PERFORM_MAX_SECONDS = 60;
/** Most readings taken from one video: a long video is read less often so a phone is not busy for many minutes. */
export const PERFORM_MAX_SAMPLES = 900;
export const PERFORM_MAX_SAMPLES_LOW = 450;
/** How much of the detector's depth is believed for the lower leg (measured: it leans the shins back by about 15 to 25 degrees). */
export const SHIN_DEPTH = 0.5;
/** A head drawn upright has its nose this far below the line of its ears, as the detector sees it (radians). */
export const NOSE_DROP = 0.26;

const POINTS = 33;
const NOSE = 0;
const EAR = [7, 8] as const;
const SHOULDER = [11, 12] as const;
const ELBOW = [13, 14] as const;
const WRIST = [15, 16] as const;
const HIP = [23, 24] as const;
const KNEE = [25, 26] as const;
const ANKLE = [27, 28] as const;
const HEEL = [29, 30] as const;
const TOE = [31, 32] as const;
/** The same point on the other side of the body (for a mirrored performance). */
const OTHER_SIDE = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];

/** One moment of the video as the detector read it. */
export interface PoseReading {
  /** Metres, hips in the middle: x to the right of the picture, y down, z away from the camera. */
  world: ReadonlyArray<{ x: number; y: number; z: number; visibility?: number }>;
  /** The same points in the picture, as shares of its width and height. */
  image: ReadonlyArray<{ x: number; y: number }>;
}

export interface PerformTrack {
  rate: number;
  count: number;
  /** count × 33 × 3, metres, in the character's space: +X its left, +Y up, +Z forward (towards the camera). */
  points: Float32Array;
  /** count × 33: how sure the detector is that it can see the point, 0..1. */
  seen: Float32Array;
  /** count × 3: walked sideways, height off the floor, walked towards the camera (metres). */
  moved: Float32Array;
  /** The person's leg (hip to knee to ankle), metres. */
  legLength: number;
}

/** How often to read a video of this many seconds, and how many readings that makes. */
export function sampleSchedule(seconds: number, lowMemory = false): { seconds: number; rate: number; count: number } {
  const length = Number.isFinite(seconds) ? Math.min(PERFORM_MAX_SECONDS, Math.max(0, seconds)) : 0;
  const most = lowMemory ? PERFORM_MAX_SAMPLES_LOW : PERFORM_MAX_SAMPLES;
  const rate = length > 0 ? Math.min(PERFORM_RATE, most / length) : PERFORM_RATE;
  return { seconds: length, rate, count: Math.max(1, Math.floor(length * rate + 1e-6)) };
}

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[sorted.length >> 1]!;
};
const percentile = (values: number[], share: number): number => {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!;
};
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Missing entries are filled from their neighbours in time; the ends hold the first and last found. */
function fillGaps(values: Float32Array, width: number, found: readonly boolean[]): void {
  const count = found.length;
  let previous = -1;
  for (let i = 0; i <= count; i++) {
    if (i < count && !found[i]) continue;
    for (let j = previous + 1; j < i; j++) {
      const before = previous >= 0 ? previous : i;
      const after = i < count ? i : previous;
      const t = previous >= 0 && i < count ? (j - previous) / (i - previous) : 0;
      for (let k = 0; k < width; k++) values[j * width + k] = values[before * width + k]! * (1 - t) + values[after * width + k]! * t;
    }
    previous = i;
  }
}

/** A weighted average over neighbouring readings (a bell curve `sigma` readings wide). */
function smooth(values: Float32Array, width: number, count: number, sigma: number, weight?: (frame: number, k: number) => number): Float32Array {
  const out = new Float32Array(values.length);
  const reach = Math.max(1, Math.ceil(sigma * 2));
  const bell = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < width; k++) {
      let sum = 0;
      let total = 0;
      for (let d = -reach; d <= reach; d++) {
        const j = i + d;
        if (j < 0 || j >= count) continue;
        const w = bell[d + reach]! * (weight ? weight(j, k) : 1);
        sum += values[j * width + k]! * w;
        total += w;
      }
      out[i * width + k] = total > 0 ? sum / total : values[i * width + k]!;
    }
  }
  return out;
}

/**
 * The performance in the readings of a video. Null when no person was found in any of them.
 * @param readings one per moment, null where nobody was found
 * @param size     the picture that was read, in pixels
 */
export function buildTrack(readings: ReadonlyArray<PoseReading | null>, size: { width: number; height: number }, rate: number, options: { mirror?: boolean; travel?: boolean } = {}): PerformTrack | null {
  const count = readings.length;
  const found = readings.map((r) => r !== null && r.world.length >= POINTS && r.image.length >= POINTS);
  if (!found.some(Boolean)) return null;
  const points = new Float32Array(count * POINTS * 3);
  const seen = new Float32Array(count * POINTS);
  readings.forEach((r, i) => {
    if (!found[i] || !r) return;
    for (let k = 0; k < POINTS; k++) {
      const from = options.mirror ? OTHER_SIDE[k]! : k;
      const p = r.world[from]!;
      // the person's left is on the picture's right, which is the character's +X; a mirrored one swaps the sides and flips X
      points[(i * POINTS + k) * 3] = options.mirror ? -p.x : p.x;
      points[(i * POINTS + k) * 3 + 1] = -p.y;
      points[(i * POINTS + k) * 3 + 2] = -p.z;
      seen[i * POINTS + k] = clamp(p.visibility ?? 1, 0, 1);
    }
  });
  fillGaps(points, POINTS * 3, found);
  fillGaps(seen, POINTS, found);
  const sigma = Math.max(0.6, rate / PERFORM_RATE);
  const smoothed = smooth(points, POINTS * 3, count, sigma, (j, k) => seen[j * POINTS + Math.floor(k / 3)]! + 0.05);

  const legs: number[] = [];
  readings.forEach((r, i) => {
    if (!found[i]) return;
    for (const side of [0, 1] as const) {
      const d = (a: number, b: number) => Math.hypot(...[0, 1, 2].map((c) => points[(i * POINTS + a) * 3 + c]! - points[(i * POINTS + b) * 3 + c]!));
      legs.push(d(HIP[side], KNEE[side]) + d(KNEE[side], ANKLE[side]));
    }
  });
  const legLength = clamp(median(legs) || 0.8, 0.3, 1.2);

  const { moved, bearing } = movement(readings, found, size, rate, options.mirror === true);
  // the detector reads a body as seen from the camera: someone off to one side is turned by the angle they are seen at
  for (let i = 0; i < count; i++) {
    const cos = Math.cos(bearing[i]!);
    const sin = Math.sin(bearing[i]!);
    for (let k = 0; k < POINTS; k++) {
      const at = (i * POINTS + k) * 3;
      const x = smoothed[at]!;
      const z = smoothed[at + 2]!;
      smoothed[at] = x * cos - z * sin;
      smoothed[at + 2] = x * sin + z * cos;
    }
  }
  return { rate, count, points: smoothed, seen, moved: options.travel === false ? new Float32Array(count * 3) : moved, legLength };
}

/**
 * The floor under the feet: how far below the camera's middle they are when standing, at each distance (a tilted camera sees it
 * rise or fall as the person walks away). Readings well off the line are jumps, and do not move it.
 */
function floorLine(distances: readonly number[], lows: readonly number[]): (distance: number) => number {
  const middle = median(lows.slice());
  if (lows.length < 8 || percentile(distances.slice(), 0.9) - percentile(distances.slice(), 0.1) < 0.6) return () => middle;
  let use = lows.map((_, i) => i);
  let line = (_distance: number) => middle;
  for (let round = 0; round < 3 && use.length >= 8; round++) {
    const md = use.reduce((sum, i) => sum + distances[i]!, 0) / use.length;
    const ml = use.reduce((sum, i) => sum + lows[i]!, 0) / use.length;
    const spread = use.reduce((sum, i) => sum + (distances[i]! - md) ** 2, 0);
    // no camera is held more than about 20 degrees off level
    const slope = spread > 1e-6 ? clamp(use.reduce((sum, i) => sum + (distances[i]! - md) * (lows[i]! - ml), 0) / spread, -0.36, 0.36) : 0;
    line = (distance) => ml + slope * (distance - md);
    use = lows.map((_, i) => i).filter((i) => Math.abs(line(distances[i]!) - lows[i]!) <= 0.1);
  }
  return line;
}

/** Where the body is, frame by frame, from where it is in the picture and how big it looks. */
function movement(readings: ReadonlyArray<PoseReading | null>, found: readonly boolean[], size: { width: number; height: number }, rate: number, mirror: boolean): { moved: Float32Array; bearing: Float32Array } {
  const count = readings.length;
  const { width, height } = size;
  /** A phone camera sees about 60 degrees across its long side. */
  const focal = 0.87 * Math.max(width, height);
  const values = new Float32Array(count * 3); // sideways (m), distance (m), lowest foot below the camera's middle (m)
  const sized = new Array<boolean>(count).fill(false);
  const footed = new Array<boolean>(count).fill(false);
  readings.forEach((r, i) => {
    if (!found[i] || !r) return;
    const sure = (k: number) => (r.world[k]!.visibility ?? 1) >= 0.5;
    // pixels per metre: the same segments measured in the picture and, flat, in metres (both foreshorten alike)
    let pixels = 0;
    let metres = 0;
    for (const [a, b] of [[11, 12], [23, 24], [11, 23], [12, 24], [23, 25], [24, 26]] as const) {
      if (!sure(a) || !sure(b)) continue;
      pixels += Math.hypot((r.image[a]!.x - r.image[b]!.x) * width, (r.image[a]!.y - r.image[b]!.y) * height);
      metres += Math.hypot(r.world[a]!.x - r.world[b]!.x, r.world[a]!.y - r.world[b]!.y);
    }
    if (!(pixels > 8 && metres > 0.1)) return;
    const perMetre = pixels / metres;
    sized[i] = true;
    values[i * 3] = (((r.image[23]!.x + r.image[24]!.x) / 2) * width - width / 2) / perMetre;
    values[i * 3 + 1] = focal / perMetre;
    const feet = [...ANKLE, ...HEEL, ...TOE].filter((k) => sure(k) && r.image[k]!.y <= 1.02);
    if (feet.length >= 2) {
      footed[i] = true;
      // in metres at the foot's own distance: a foot put forward looks lower in the picture without being lower
      values[i * 3 + 2] = Math.max(...feet.map((k) => ((r.image[k]!.y * height - height / 2) * (focal / perMetre + r.world[k]!.z)) / focal));
    }
  });
  const out = new Float32Array(count * 3);
  const bearing = new Float32Array(count);
  if (!sized.some(Boolean)) return { moved: out, bearing };
  const column = (k: number, has: readonly boolean[]): Float32Array => {
    const c = new Float32Array(count);
    for (let i = 0; i < count; i++) c[i] = values[i * 3 + k]!;
    fillGaps(c, 1, has);
    return c;
  };
  const sideways = smooth(column(0, sized), 1, count, Math.max(1, rate * 0.2));
  const distance = smooth(column(1, sized), 1, count, Math.max(1, rate * 0.4));
  const first = median(Array.from(distance.subarray(0, Math.max(1, Math.round(rate)))));
  let lift: Float32Array | null = null;
  if (footed.filter(Boolean).length >= count / 2) {
    const low = smooth(column(2, footed), 1, count, 1);
    // the floor is where the feet usually are; both feet well above it are off the ground
    const floor = floorLine(Array.from(distance).filter((_, i) => footed[i]), Array.from(low).filter((_, i) => footed[i]));
    lift = low.map((v, i) => {
      const above = floor(distance[i]!) - v;
      return above > 0.12 ? Math.min(1, above - 0.04) : 0;
    });
  }
  for (let i = 0; i < count; i++) {
    out[i * 3] = clamp(sideways[i]!, -2.5, 2.5) * (mirror ? -1 : 1);
    out[i * 3 + 1] = lift ? lift[i]! : 0;
    out[i * 3 + 2] = clamp(first - distance[i]!, -1.5, 1);
    bearing[i] = Math.atan2(out[i * 3]!, Math.max(0.5, distance[i]!));
  }
  return { moved: out, bearing };
}

/** The same performance with its walking from side to side made to fit inside `halfWidth` metres either way (the picture's edge). */
export function fitTravel(track: PerformTrack, halfWidth: number): PerformTrack {
  let widest = 0;
  for (let i = 0; i < track.count; i++) widest = Math.max(widest, Math.abs(track.moved[i * 3]!));
  if (widest <= Math.max(0, halfWidth)) return track;
  const scale = Math.max(0, halfWidth) / widest;
  const moved = track.moved.slice();
  for (let i = 0; i < track.count; i++) moved[i * 3] = moved[i * 3]! * scale;
  return { ...track, moved };
}

/**
 * How far to each side a character may walk and stay in the camera's view, in the metres of the person in the video. Null when the
 * camera is not an ordinary one (an orthographic view keeps the movements as they are).
 */
export function travelRoom(scene: Pick<Scene, "camera" | "settings">, object: Pick<SceneObject, "position" | "scale" | "params">, legLength: number): number | null {
  const { camera, settings } = scene;
  if (camera.type !== "perspective") return null;
  const distance = Math.hypot(camera.position[0] - object.position[0], camera.position[2] - object.position[2]);
  const halfWidth = distance * Math.tan((camera.fov * Math.PI) / 360) * (settings.width / settings.height);
  const height = typeof object.params.height === "number" ? object.params.height : 1.7;
  // metres in the scene for each metre the person moved: the model's legs against theirs
  const perMetre = ((0.47 * height) / Math.max(0.3, legLength)) * Math.max(0.05, Math.abs(object.scale[0]));
  // half a metre for the body itself
  return Math.max(0, halfWidth - 0.45 * Math.abs(object.scale[0]) - Math.abs(object.position[0] - camera.lookAt[0])) / perMetre;
}

// ---- one moment -------------------------------------------------------------------------------------------------------------------

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3, or: V3 = [0, 1, 0]): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-6 ? or : [a[0] / l, a[1] / l, a[2] / l];
};
const UP: V3 = [0, 1, 0];
const DOWN: V3 = [0, -1, 0];
const STILL: Quat = [0, 0, 0, 1];

/** How far to believe a point the detector says it can see this surely. */
const trust = (seen: number): number => clamp((seen - 0.3) / 0.4, 0, 1);
/** The direction a share `t` of the way from `a` to `b`. */
const toward = (a: V3, b: V3, t: number): V3 => quatRotate(quatFraction(quatFromTo(a, b), t), a);
/** `quatFraction` for any turn: the short way round. */
const share = (q: Quat, t: number): Quat => quatFraction(q[3] < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q, t);
/** The turn a share `t` of the way from `a` to `b`. */
export const quatBetween = (a: Quat, b: Quat, t: number): Quat => quatMul(share(quatMul(b, quatInv(a)), t), a);

/** The turn that carries the X axis to `across` and keeps Y as near `up` as it can. */
function frame(across: V3, up: V3): Quat {
  const x0 = unit(across, [1, 0, 0]);
  const forward = cross(x0, unit(up));
  if (Math.hypot(forward[0], forward[1], forward[2]) < 1e-4) return STILL;
  const z = unit(forward);
  const y = unit(up);
  const x = cross(y, z);
  return quatFromAxes(unit(x), y, z);
}

/** How the body stands `time` seconds into the performance. */
export function aimsAt(track: PerformTrack, time: number): BodyAims {
  const at = clamp((Number.isFinite(time) ? time : 0) * track.rate, 0, track.count - 1);
  const a = Math.floor(at);
  const b = Math.min(track.count - 1, a + 1);
  const f = at - a;
  const point = (k: number): V3 => [0, 1, 2].map((c) => track.points[(a * POINTS + k) * 3 + c]! * (1 - f) + track.points[(b * POINTS + k) * 3 + c]! * f) as unknown as V3;
  const sure = (k: number): number => trust(track.seen[a * POINTS + k]! * (1 - f) + track.seen[b * POINTS + k]! * f);
  const mid = (i: number, j: number): V3 => mul(add(point(i), point(j)), 0.5);

  // ---- the trunk: a person seen only from the waist up stands upright, turned as the shoulders are
  const shoulders = Math.min(sure(SHOULDER[0]), sure(SHOULDER[1]));
  const hips = Math.min(sure(HIP[0]), sure(HIP[1]));
  const spine = toward(UP, unit(sub(mid(...SHOULDER), mid(...HIP))), Math.min(shoulders, hips));
  const shoulderLine = unit(sub(point(SHOULDER[0]), point(SHOULDER[1])), [1, 0, 0]);
  const chest = quatBetween(STILL, frame(shoulderLine, spine), shoulders);
  const flat = unit([shoulderLine[0], 0, shoulderLine[2]], [1, 0, 0]);
  const hipLine = toward(flat, unit(sub(point(HIP[0]), point(HIP[1])), flat), hips);
  const pelvisUp = toward(UP, spine, 0.4);
  const pelvis = frame(hipLine, pelvisUp);

  // ---- the head: from its ears and nose, never turned further from the chest than a neck turns
  let head = chest;
  const face = Math.min(sure(NOSE), Math.max(sure(EAR[0]), sure(EAR[1])));
  if (face > 0) {
    const across = unit(sub(point(EAR[0]), point(EAR[1])), [1, 0, 0]);
    const out = sub(point(NOSE), mid(...EAR));
    const forward = unit(sub(out, mul(across, dot(out, across))), [0, 0, 1]);
    const looking = quatMul(quatFromAxes(across, cross(forward, across), forward), quatAxisAngle([1, 0, 0], -NOSE_DROP));
    let turn = quatMul(quatInv(chest), looking);
    if (turn[3] < 0) turn = [-turn[0], -turn[1], -turn[2], -turn[3]];
    const angle = 2 * Math.acos(Math.min(1, turn[3]));
    const most = Math.PI / 3;
    head = quatBetween(chest, quatMul(chest, angle > most ? quatFraction(turn, most / angle) : turn), face);
  }

  // ---- arms and legs: what cannot be seen rests
  const arm = (side: 0 | 1): { upper: V3; fore: V3 } => {
    const rest = quatRotate(chest, unit([side === 0 ? 0.15 : -0.15, -1, 0]));
    const upper = toward(rest, unit(sub(point(ELBOW[side]), point(SHOULDER[side])), rest), sure(ELBOW[side]));
    const fore = toward(upper, unit(sub(point(WRIST[side]), point(ELBOW[side])), upper), sure(WRIST[side]));
    return { upper, fore };
  };
  const leg = (side: 0 | 1): { upper: V3; lower: V3 } => {
    const upper = toward(DOWN, unit(sub(point(KNEE[side]), point(HIP[side])), DOWN), sure(KNEE[side]));
    const shin = sub(point(ANKLE[side]), point(KNEE[side]));
    const lower = toward(upper, unit([shin[0], shin[1], shin[2] * SHIN_DEPTH], upper), sure(ANKLE[side]));
    return { upper, lower };
  };
  const ahead = quatRotate(pelvis, [0, 0, 1]);
  const facing = Math.atan2(ahead[0], ahead[2]);
  const foot = (side: 0 | 1): number => {
    const d = sub(point(TOE[side]), point(HEEL[side]));
    const seen = Math.min(sure(TOE[side]), sure(HEEL[side]));
    if (Math.hypot(d[0], d[2]) < 0.03 || seen === 0) return facing;
    // the short way from where the body faces, and no further than an ankle and hip turn
    let turn = Math.atan2(d[0], d[2]) - facing;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    return facing + clamp(turn, -1.2, 1.2) * seen;
  };
  const left = arm(0), right = arm(1), legLeft = leg(0), legRight = leg(1);
  const moved = (c: number): number => track.moved[a * 3 + c]! * (1 - f) + track.moved[b * 3 + c]! * f;
  return {
    pelvis,
    chest,
    head,
    upperArm: [left.upper, right.upper],
    foreArm: [left.fore, right.fore],
    upLeg: [legLeft.upper, legRight.upper],
    lowLeg: [legLeft.lower, legRight.lower],
    footYaw: [foot(0), foot(1)],
    travel: [moved(0), moved(2)],
    lift: moved(1),
  };
}

/** What the renderer asks a performance for. */
export interface Performance {
  /** The person's leg in metres, to scale their walking to the model's size. */
  legLength: number;
  /** The body at this moment of the scene. */
  at(sceneTime: number): BodyAims;
}

export function performanceOf(track: PerformTrack, speed = 1): Performance {
  return { legLength: track.legLength, at: (time) => aimsAt(track, time * speed) };
}
