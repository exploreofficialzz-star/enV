/**
 * Moves any downloaded humanoid model (a realistic person with a skeleton) with the engine's own clips (Idle, Walk, Run, Wave, Talk,
 * Swim, Fall, Sit), with no motion-capture files.
 *
 * The engine's clips are not recordings: `poseFor(clip, time)` gives about fifteen angles and `skeletonFor` turns them into the
 * positions of the joints of a simple body. This module aims the real model's bones at those same joint directions:
 *
 *   1. `mapHumanoid` finds the hips, spine, head, arms and legs by their names ("mixamorig:LeftUpLeg", "UpperArm.L", "leftUpperArm" ...).
 *   2. `prepareHumanoid` takes the model's own rest pose (any T-pose or A-pose, any bone axes: the bones' local axes are never
 *      assumed) and works out its size against the engine's body.
 *   3. `poseHumanoid` returns, for one moment of a clip, the turn of every bone and where the hips are, with the feet planted on the
 *      ground for standing clips.
 *
 * Because it aims bones at directions in the character's space (+X left, +Y up, +Z forward) instead of copying angles, it works
 * with every rig whose bones can be found by name, and the bones keep their lengths exactly (only turns, never stretches).
 * Pure and deterministic: the same model, clip and time give the same numbers on every platform.
 */
import { BODY, skeletonFor } from "./generator-figure.ts";
import { readContainer } from "./glb-inspect.ts";
import type { Skeleton, V3 } from "./generator-figure.ts";
import type { Pose } from "./character-poses.ts";

/** A turn as [x, y, z, w], the order glTF uses. */
export type Quat = readonly [number, number, number, number];

// ---- small vector and quaternion maths ----------------------------------------------------------------------------------------------

const ID: Quat = [0, 0, 0, 1];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const l = length(a);
  return l < 1e-12 ? [0, 1, 0] : [a[0] / l, a[1] / l, a[2] / l];
};

export function quatMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export const quatInv = (q: Quat): Quat => {
  const n = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3] || 1;
  return [-q[0] / n, -q[1] / n, -q[2] / n, q[3] / n];
};
export function quatNorm(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
export function quatRotate(q: Quat, v: V3): V3 {
  // v' = v + 2w(u x v) + 2 u x (u x v)
  const u: V3 = [q[0], q[1], q[2]];
  const t = scale(cross(u, v), 2);
  return add(add(v, scale(t, q[3])), cross(u, t));
}
export function quatAxisAngle(axis: V3, angle: number): Quat {
  const a = unit(axis);
  const s = Math.sin(angle / 2);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(angle / 2)];
}
/** The shortest turn taking direction `a` to direction `b` (any two directions; opposite ones turn half a circle about any axis across them). */
export function quatFromTo(a: V3, b: V3): Quat {
  const u = unit(a);
  const v = unit(b);
  const d = dot(u, v);
  if (d > 1 - 1e-12) return ID;
  if (d < -1 + 1e-9) {
    const across = Math.abs(u[0]) < 0.9 ? cross(u, [1, 0, 0]) : cross(u, [0, 1, 0]);
    return quatAxisAngle(across, Math.PI);
  }
  const c = cross(u, v);
  return quatNorm([c[0], c[1], c[2], 1 + d]);
}
/** The fraction `t` of a turn (0 = none, 1 = all of it), along the same axis. */
export function quatFraction(q: Quat, t: number): Quat {
  const w = Math.min(1, Math.max(-1, q[3]));
  const half = Math.acos(w);
  const s = Math.sin(half);
  if (s < 1e-9) return ID;
  return quatAxisAngle([q[0] / s, q[1] / s, q[2] / s], 2 * half * t);
}
/** The turn whose columns are the three given directions (they must be at right angles and of length 1, right-handed). */
export function quatFromAxes(x: V3, y: V3, z: V3): Quat {
  const m00 = x[0], m10 = x[1], m20 = x[2];
  const m01 = y[0], m11 = y[1], m21 = y[2];
  const m02 = z[0], m12 = z[1], m22 = z[2];
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    return quatNorm([(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]);
  }
  if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return quatNorm([0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]);
  }
  if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return quatNorm([(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]);
  }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return quatNorm([(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]);
}

// ---- finding the bones -------------------------------------------------------------------------------------------------------------------

/** The skeleton as the file stores it: for each joint its name, its parent (an index into the same lists, -1 for a root) and its own turn and place. */
export interface BindSkeleton {
  names: string[];
  parents: number[];
  translations: V3[];
  rotations: Quat[];
  /** The place and turn (and one size) of whatever the root joint hangs from in the file: an "Armature" or "human" node. Identity when there is none. */
  rootTranslation?: V3;
  rootRotation?: Quat;
  rootScale?: number;
}

/** The roles the engine moves. Each is a bone index, or undefined when the model has no such bone. Left and right are the character's own sides. */
export interface HumanoidMap {
  hips: number;
  /** From just above the hips up to just below the neck (can be empty for a model with a rigid trunk). */
  spine: number[];
  neck: number | undefined;
  head: number;
  upperArm: [number, number];
  foreArm: [number, number];
  hand: [number | undefined, number | undefined];
  upLeg: [number, number];
  lowLeg: [number, number];
  foot: [number, number];
  toe: [number | undefined, number | undefined];
}

type Part = "hips" | "spine" | "neck" | "head" | "shoulder" | "upperArm" | "foreArm" | "hand" | "upLeg" | "lowLeg" | "foot" | "toe";

const FINGER = /(thumb|index|middle|ring|pinky|little|finger)/;
const ID_PREFIX = /^.*[:|]/;

/** Splits a bone name into lower-case words: "mixamorig:LeftUpLeg" -> left, up, leg; "UpperArm.L" -> upper, arm, l; "J_Bip_L_Hand" -> j, bip, l, hand. */
export function boneWords(name: string): string[] {
  return name
    .replace(ID_PREFIX, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** Which body part and side a bone name means, or undefined for fingers, twist helpers, props and anything unknown. */
export function classifyBone(name: string): { part: Part; side: 0 | 1 | undefined } | undefined {
  const w = boneWords(name);
  if (w.length === 0) return undefined;
  const joined = w.join("");
  if (FINGER.test(joined) || w.some((x) => ["twist", "roll", "ik", "pole", "helper", "end", "top", "jaw", "eye", "eyes", "tongue", "teeth", "breast", "bust"].includes(x))) return undefined;
  const has = (...words: string[]) => words.some((x) => w.includes(x));
  // the side: a word, or a one-letter word at either end ("UpperArm.L", "L_Hand", "Arm_R")
  const left = has("left") || w[0] === "l" || w[w.length - 1] === "l" || w.includes("l");
  const right = has("right") || w[0] === "r" || w[w.length - 1] === "r" || w.includes("r");
  const side = left && !right ? 0 : right && !left ? 1 : undefined;
  if (has("hips", "hip", "pelvis") && !has("leg", "upleg", "thigh")) return { part: "hips", side: undefined };
  if (has("spine", "chest", "torso", "abdomen", "waist") && !has("neck")) return { part: "spine", side: undefined };
  if (has("neck")) return { part: "neck", side: undefined };
  if (has("head")) return { part: "head", side: undefined };
  if (has("shoulder", "clavicle", "collar")) return { part: "shoulder", side };
  if (has("forearm", "lowerarm", "elbow") || (has("lower", "fore") && has("arm"))) return { part: "foreArm", side };
  if (has("hand", "wrist", "fist") && !has("arm")) return { part: "hand", side };
  if (has("upperarm") || (has("upper") && has("arm")) || (w.includes("arm") && !has("lower", "fore"))) return { part: "upperArm", side };
  if (has("upleg", "upperleg", "thigh") || ((has("upper") || has("up")) && has("leg"))) return { part: "upLeg", side };
  if (has("calf", "shin", "lowerleg") || (has("lower") && has("leg")) || (has("leg") && !has("up", "upper"))) return { part: "lowLeg", side };
  if (has("foot", "ankle")) return { part: "foot", side };
  if (has("toe", "toes", "toebase", "ball")) return { part: "toe", side };
  return undefined;
}

/** Roles this module needs to move a model; the list names what is missing when a rig cannot be driven. */
export function mapHumanoid(bind: Pick<BindSkeleton, "names" | "parents">): { ok: true; map: HumanoidMap } | { ok: false; missing: string[] } {
  const found = new Map<string, number[]>();
  bind.names.forEach((n, i) => {
    const c = classifyBone(n);
    if (!c) return;
    const key = `${c.part}:${c.side ?? "-"}`;
    const list = found.get(key) ?? [];
    list.push(i);
    found.set(key, list);
  });
  const depth = (i: number): number => (bind.parents[i] === undefined || (bind.parents[i] as number) < 0 ? 0 : 1 + depth(bind.parents[i] as number));
  /** The bone closest to the root among the candidates (a rig's "UpperArm" is above its "LowerArm" and both could say "arm"). */
  const first = (key: string): number | undefined => (found.get(key) ?? []).slice().sort((a, b) => depth(a) - depth(b) || a - b)[0];
  const missing: string[] = [];
  const need = (key: string, label: string): number => {
    const v = first(key);
    if (v === undefined) missing.push(label);
    return v ?? -1;
  };
  const hips = need("hips:-", "hips");
  const head = need("head:-", "head");
  const sides = (part: string, label: string): [number, number] => [need(`${part}:0`, `left ${label}`), need(`${part}:1`, `right ${label}`)];
  const upperArm = sides("upperArm", "upper arm");
  const foreArm = sides("foreArm", "forearm");
  const upLeg = sides("upLeg", "upper leg");
  const lowLeg = sides("lowLeg", "lower leg");
  const foot = sides("foot", "foot");
  if (missing.length > 0) return { ok: false, missing };
  // the spine is every "spine"-like bone on the way from the hips to the head, closest to the hips first
  const onPath = (i: number): boolean => {
    for (let b = bind.parents[head] as number; b >= 0; b = bind.parents[b] as number) if (b === i) return true;
    return false;
  };
  const spine = (found.get("spine:-") ?? []).filter((i) => i !== hips && onPath(i)).sort((a, b) => depth(a) - depth(b));
  const neckBone = first("neck:-");
  return {
    ok: true,
    map: {
      hips, spine, neck: neckBone, head, upperArm, foreArm,
      hand: [first("hand:0"), first("hand:1")], upLeg, lowLeg, foot, toe: [first("toe:0"), first("toe:1")],
    },
  };
}

// ---- the model's rest pose ---------------------------------------------------------------------------------------------------------------

export interface Humanoid {
  bind: BindSkeleton;
  map: HumanoidMap;
  /** Bone order with every parent before its children. */
  order: number[];
  /** The rest pose in the world: each bone's place and turn, with the root's own transform folded in. */
  worldPosition: V3[];
  worldRotation: Quat[];
  /** How many of the model's metres one unit of the engine's body is (the model's legs against the engine's legs). */
  size: number;
  /** Height above the floor of the ankle and toe joints at rest: the model stands on the floor in its rest pose, so these are how far its soles sit below them. */
  soleOffset: Map<number, number>;
}

const rootOf = (b: BindSkeleton) => ({ t: b.rootTranslation ?? ([0, 0, 0] as V3), r: b.rootRotation ?? ID, s: b.rootScale ?? 1 });

/** Checks a skeleton and gets it ready to pose. Returns the reason when the model cannot be driven. */
export function prepareHumanoid(bind: BindSkeleton): { ok: true; humanoid: Humanoid } | { ok: false; reason: string } {
  const n = bind.names.length;
  if (bind.parents.length !== n || bind.translations.length !== n || bind.rotations.length !== n) return { ok: false, reason: "The skeleton's lists differ in length." };
  for (let i = 0; i < n; i++) {
    const p = bind.parents[i] as number;
    if (!Number.isInteger(p) || p < -1 || p >= n || p === i) return { ok: false, reason: `Bone ${i} (${bind.names[i]}) has an invalid parent.` };
  }
  const order: number[] = [];
  const state = new Array<number>(n).fill(0);
  const visit = (i: number): boolean => {
    if (state[i] === 2) return true;
    if (state[i] === 1) return false;
    state[i] = 1;
    const p = bind.parents[i] as number;
    if (p >= 0 && !visit(p)) return false;
    state[i] = 2;
    order.push(i);
    return true;
  };
  for (let i = 0; i < n; i++) if (!visit(i)) return { ok: false, reason: "The skeleton's bones form a loop." };
  const mapped = mapHumanoid(bind);
  if (!mapped.ok) return { ok: false, reason: `This skeleton cannot be driven: no ${mapped.missing.join(", ")} found by name.` };
  const root = rootOf(bind);
  const worldRotation = new Array<Quat>(n);
  const worldPosition = new Array<V3>(n);
  for (const i of order) {
    const p = bind.parents[i] as number;
    const pr = p < 0 ? root.r : (worldRotation[p] as Quat);
    const pp = p < 0 ? root.t : (worldPosition[p] as V3);
    const ps = root.s;
    worldRotation[i] = quatNorm(quatMul(pr, bind.rotations[i] as Quat));
    worldPosition[i] = add(pp, scale(quatRotate(pr, bind.translations[i] as V3), ps));
  }
  const m = mapped.map;
  const dist = (a: number, b: number) => length(sub(worldPosition[a] as V3, worldPosition[b] as V3));
  const modelLeg = (dist(m.upLeg[0], m.lowLeg[0]) + dist(m.lowLeg[0], m.foot[0]) + dist(m.upLeg[1], m.lowLeg[1]) + dist(m.lowLeg[1], m.foot[1])) / 2;
  if (!(modelLeg > 1e-6)) return { ok: false, reason: "The legs have no length." };
  const soleOffset = new Map<number, number>();
  for (const b of [m.foot[0], m.foot[1], m.toe[0], m.toe[1]]) if (b !== undefined) soleOffset.set(b, (worldPosition[b] as V3)[1]);
  return { ok: true, humanoid: { bind, map: m, order, worldPosition, worldRotation, size: modelLeg / (BODY.thigh + BODY.shin), soleOffset } };
}

// ---- posing ----------------------------------------------------------------------------------------------------------------------------------

export interface HumanoidPose {
  /** Each bone's own turn (what the model's bone node must be given), in the order of `bind.names`. */
  rotations: Quat[];
  /** Where the hips go, as the hips bone's own translation (the same space as `bind.translations`). */
  hipsTranslation: V3;
  /** The bones' places and turns in the world after posing (what an animator or a physics body follows). */
  worldPosition: V3[];
  worldRotation: Quat[];
}

export interface PoseOptions {
  /** Size of the head against the real one (the engine's cartoon figure has bigger heads). Only the head's direction is used, so this has no effect on a real model. */
  headScale?: number;
  /** Put the lowest sole on the floor. Standing clips do, swimming and falling do not. Default: true except for Swim and Fall. */
  plant?: boolean;
}

/**
 * The model at one moment of a clip.
 * @param clip      the clip name (decides whether the feet are planted)
 * @param pose      `poseFor(clip, time)`
 */
export function poseHumanoid(h: Humanoid, clip: string, pose: Pose, options: PoseOptions = {}): HumanoidPose {
  const { bind, map: m } = h;
  const n = bind.names.length;
  const S: Skeleton = skeletonFor(pose, options.headScale ?? 1);
  const root = rootOf(bind);
  const worldRotation = new Array<Quat>(n);
  const worldPosition = new Array<V3>(n);

  // where the aims point, in the character's space (the same axes as the model's world: +X left, +Y up, +Z forward)
  const target = new Map<number, V3>();
  for (const side of [0, 1] as const) {
    target.set(m.upperArm[side], unit(sub(S.arms[side].mid, S.arms[side].root)));
    target.set(m.foreArm[side], unit(sub(S.arms[side].end, S.arms[side].mid)));
    target.set(m.upLeg[side], unit(sub(S.legs[side].mid, S.legs[side].root)));
    target.set(m.lowLeg[side], unit(sub(S.legs[side].end, S.legs[side].mid)));
  }
  // the pelvis turns with the whole body (about X only: swimming and falling lean the body); the head takes the engine head's turn
  const pelvis = quatAxisAngle([1, 0, 0], pose.bodyPitch);
  const o = S.head([0, 0, 0]);
  const headTurn = quatFromAxes(unit(sub(S.head([1, 0, 0]), o)), unit(sub(S.head([0, 1, 0]), o)), unit(sub(S.head([0, 0, 1]), o)));
  // the trunk turns as one piece, to the engine's hips-to-neck direction
  const spineDirection = unit(sub(S.neckBase, S.hips));
  const spineBones = new Set(m.spine);
  const chainEnd = m.neck ?? m.head;

  // the hips go where the engine's hips go, scaled to this model; the planting below corrects the height
  const restHips: V3 = [0, BODY.hips, 0];
  const hipsWorld = add(h.worldPosition[m.hips] as V3, scale(sub(S.hips, restHips), h.size));

  for (const i of h.order) {
    const p = bind.parents[i] as number;
    // what the parent's change does to this bone before it is aimed
    const parentChange: Quat = p < 0 ? ID : quatMul(worldRotation[p] as Quat, quatInv(h.worldRotation[p] as Quat));
    // the hips go where the body goes; any other root bone (a rig's "Root" above the hips) stays where the file puts it
    worldPosition[i] = i === m.hips ? hipsWorld : p < 0 ? (h.worldPosition[i] as V3) : add(worldPosition[p] as V3, quatRotate(parentChange, sub(h.worldPosition[i] as V3, h.worldPosition[p] as V3)));
    const inherited = quatMul(parentChange, h.worldRotation[i] as Quat);
    let turned: Quat = inherited;
    if (i === m.hips) {
      turned = quatMul(pelvis, h.worldRotation[i] as Quat);
      // a model with no spine bones has a rigid trunk: the lean is the pelvis's too, pivoting at the hips exactly as the engine's does
      if (m.spine.length === 0) {
        const now = unit(quatRotate(pelvis, sub(h.worldPosition[chainEnd] as V3, h.worldPosition[m.hips] as V3)));
        turned = quatMul(quatFromTo(now, spineDirection), turned);
      }
    }
    else if (i === m.head) turned = quatMul(headTurn, h.worldRotation[i] as Quat);
    else if (spineBones.has(i)) {
      // the trunk is one piece in the engine's body (hips to neck is a straight line), so the whole lean is given to the first spine
      // bone and the bones above it follow rigidly. That bone pivots a little above the hips, so its turn is chosen to make the line
      // from the hips to the neck point the engine's way (a plain turn from the old direction to the new one would miss by a few degrees).
      if (i === m.spine[0]) {
        const lower = quatRotate(parentChange, sub(h.worldPosition[i] as V3, h.worldPosition[m.hips] as V3));
        const upper = quatRotate(parentChange, sub(h.worldPosition[chainEnd] as V3, h.worldPosition[i] as V3));
        turned = quatMul(leanAbout(lower, upper, spineDirection), inherited);
      }
    } else {
      const want = target.get(i);
      if (want) {
        const child = firstChild(bind, i, m);
        if (child !== undefined) {
          const now = unit(quatRotate(parentChange, sub(h.worldPosition[child] as V3, h.worldPosition[i] as V3)));
          turned = quatMul(quatFromTo(now, want), inherited);
        }
      }
    }
    worldRotation[i] = quatNorm(turned);
  }
  // the spine bones above the first have already inherited the first's turn, so they add nothing of their own

  // plant the lowest sole on the floor (standing clips)
  let lift = 0;
  const plant = options.plant ?? (clip !== "Swim" && clip !== "Fall");
  if (plant) {
    let lowest = Infinity;
    for (const [bone, rest] of h.soleOffset) lowest = Math.min(lowest, (worldPosition[bone] as V3)[1] - rest);
    if (Number.isFinite(lowest)) lift = -lowest;
  }
  raise(h, worldPosition, lift);

  return { ...toLocal(h, worldRotation, worldPosition), worldPosition, worldRotation };
}

/** Moves the hips and everything below them up by `lift`; bones above the hips (a rig's "Root") stay where the file put them. */
function raise(h: Humanoid, worldPosition: V3[], lift: number): void {
  const { bind, map: m } = h;
  const underHips = (i: number): boolean => {
    for (let b = i; b >= 0; b = bind.parents[b] as number) if (b === m.hips) return true;
    return false;
  };
  if (lift !== 0) for (const i of h.order) if (underHips(i)) worldPosition[i] = add(worldPosition[i] as V3, [0, lift, 0]);
}

/** A body at one moment, as directions and turns in the character's space (+X left, +Y up, +Z forward): what a video is read into (perform-plan.ts). */
export interface BodyAims {
  /** The turns of the hips, the chest and the head away from standing upright facing forward. */
  pelvis: Quat;
  chest: Quat;
  head: Quat;
  /** Which way each limb bone points, [left, right]. */
  upperArm: [V3, V3];
  foreArm: [V3, V3];
  upLeg: [V3, V3];
  lowLeg: [V3, V3];
  /** Which way each foot points over the floor: radians about +Y, 0 = forward. */
  footYaw: [number, number];
  /** How far the body has walked sideways and forward, and how high off the floor it is: metres of a person with `legLength` legs. */
  travel: [number, number];
  lift: number;
}

/**
 * The model with its body as `aims` says (a performance copied from a video). The lowest part rests on the floor, plus how high the
 * person had jumped.
 * @param legLength the legs (hip to knee to ankle) of the person the aims came from, in metres: their steps are scaled to the model's legs
 */
export function poseFromAims(h: Humanoid, aims: BodyAims, legLength: number): HumanoidPose {
  const { bind, map: m } = h;
  const n = bind.names.length;
  const worldRotation = new Array<Quat>(n);
  const worldPosition = new Array<V3>(n);
  const between = (a: Quat, b: Quat, t: number): Quat => {
    let turn = quatMul(b, quatInv(a));
    if (turn[3] < 0) turn = [-turn[0], -turn[1], -turn[2], -turn[3]];
    return quatMul(quatFraction(turn, t), a);
  };

  const target = new Map<number, V3>();
  for (const side of [0, 1] as const) {
    target.set(m.upperArm[side], unit(aims.upperArm[side]));
    target.set(m.foreArm[side], unit(aims.foreArm[side]));
    target.set(m.upLeg[side], unit(aims.upLeg[side]));
    target.set(m.lowLeg[side], unit(aims.lowLeg[side]));
  }
  const perMetre = (h.size * (BODY.thigh + BODY.shin)) / Math.max(0.1, legLength);
  const hipsRest = h.worldPosition[m.hips] as V3;
  const hipsWorld: V3 = [hipsRest[0] + aims.travel[0] * perMetre, hipsRest[1], hipsRest[2] + aims.travel[1] * perMetre];

  for (const i of h.order) {
    const p = bind.parents[i] as number;
    const parentChange: Quat = p < 0 ? ID : quatMul(worldRotation[p] as Quat, quatInv(h.worldRotation[p] as Quat));
    worldPosition[i] = i === m.hips ? hipsWorld : p < 0 ? (h.worldPosition[i] as V3) : add(worldPosition[p] as V3, quatRotate(parentChange, sub(h.worldPosition[i] as V3, h.worldPosition[p] as V3)));
    const rest = h.worldRotation[i] as Quat;
    const inherited = quatMul(parentChange, rest);
    const spineAt = m.spine.indexOf(i);
    const footAt = m.foot.indexOf(i);
    let turned: Quat = inherited;
    // a rigid trunk (no spine bones) leans with the chest
    if (i === m.hips) turned = quatMul(m.spine.length === 0 ? aims.chest : aims.pelvis, rest);
    else if (spineAt >= 0) turned = quatMul(between(aims.pelvis, aims.chest, (spineAt + 1) / m.spine.length), rest);
    else if (i === m.neck) turned = quatMul(between(aims.chest, aims.head, 0.5), rest);
    else if (i === m.head) turned = quatMul(aims.head, rest);
    else if (footAt >= 0) turned = quatMul(quatAxisAngle([0, 1, 0], aims.footYaw[footAt as 0 | 1]), rest);
    else {
      const want = target.get(i);
      const child = want ? firstChild(bind, i, m) : undefined;
      if (want && child !== undefined) {
        const now = unit(quatRotate(parentChange, sub(h.worldPosition[child] as V3, h.worldPosition[i] as V3)));
        turned = quatMul(quatFromTo(now, want), inherited);
      }
    }
    worldRotation[i] = quatNorm(turned);
  }

  // the lowest sole, knee, hand or hip rests on the floor, so a body that crouches or lies down does not sink into it
  let lowest = Infinity;
  for (const [bone, rested] of h.soleOffset) lowest = Math.min(lowest, (worldPosition[bone] as V3)[1] - rested);
  const flesh = 0.12 * h.size;
  for (const bone of [m.hips, m.head, m.lowLeg[0], m.lowLeg[1], m.hand[0], m.hand[1]]) {
    if (bone !== undefined) lowest = Math.min(lowest, (worldPosition[bone] as V3)[1] - flesh);
  }
  raise(h, worldPosition, (Number.isFinite(lowest) ? -lowest : 0) + aims.lift * perMetre);

  return { ...toLocal(h, worldRotation, worldPosition), worldPosition, worldRotation };
}

/** Each bone's own turn against its parent, and the hips' place in the root's space: what a file's bone nodes hold. */
function toLocal(h: Humanoid, worldRotation: readonly Quat[], worldPosition: readonly V3[]): { rotations: Quat[]; hipsTranslation: V3 } {
  const { bind, map: m } = h;
  const root = rootOf(bind);
  const rotations = new Array<Quat>(bind.names.length);
  for (const i of h.order) {
    const p = bind.parents[i] as number;
    rotations[i] = quatNorm(quatMul(quatInv(p < 0 ? root.r : (worldRotation[p] as Quat)), worldRotation[i] as Quat));
  }
  const hipsParent = bind.parents[m.hips] as number;
  const parentRotation = hipsParent < 0 ? root.r : (worldRotation[hipsParent] as Quat);
  const parentPosition = hipsParent < 0 ? root.t : (worldPosition[hipsParent] as V3);
  const hipsTranslation = scale(quatRotate(quatInv(parentRotation), sub(worldPosition[m.hips] as V3, parentPosition)), 1 / root.s);
  return { rotations, hipsTranslation };
}

/**
 * The model with some bones turned by a world-space turn from their rest (`changes`, by bone) and the hips at `hipsWorld`. A bone with no
 * entry follows its parent's turn, so a finger or a twist helper moves with the hand it hangs from. This is how a simulated body (physics-ragdoll.ts)
 * becomes a pose of the model: the simulation turns the bodies, and the bones follow.
 */
export function poseFromChanges(h: Humanoid, changes: ReadonlyMap<number, Quat>, hipsWorld: V3): HumanoidPose {
  const { bind, map: m } = h;
  const n = bind.names.length;
  const worldRotation = new Array<Quat>(n);
  const worldPosition = new Array<V3>(n);
  const change = new Array<Quat>(n);
  for (const i of h.order) {
    const p = bind.parents[i] as number;
    const parentChange: Quat = p < 0 ? ID : (change[p] as Quat);
    change[i] = changes.get(i) ?? parentChange;
    worldRotation[i] = quatNorm(quatMul(change[i] as Quat, h.worldRotation[i] as Quat));
    worldPosition[i] = i === m.hips ? hipsWorld : p < 0 ? (h.worldPosition[i] as V3) : add(worldPosition[p] as V3, quatRotate(parentChange, sub(h.worldPosition[i] as V3, h.worldPosition[p] as V3)));
  }
  return { ...toLocal(h, worldRotation, worldPosition), worldPosition, worldRotation };
}

/**
 * The turn of a pivot that makes a two-part line point at `wanted`. The line runs from the hips to the pivot (`lower`, which does not
 * turn) and on from the pivot to the end (`upper`, which does). Turning about the axis across the old and the wanted direction by the
 * plain angle between them is nearly right; Newton's method on the signed angle of the whole line then makes it exact.
 */
export function leanAbout(lower: V3, upper: V3, wanted: V3): Quat {
  const now = unit(add(lower, upper));
  const w = unit(wanted);
  const axis = cross(now, w);
  const sin = length(axis);
  const theta = Math.atan2(sin, dot(now, w));
  if (sin < 1e-12) return quatFromTo(now, w);
  const n = scale(axis, 1 / sin);
  /** How far the line is from the wanted direction after turning by `phi`, as a signed angle about `n`. */
  const miss = (phi: number): number => {
    const v = add(lower, quatRotate(quatAxisAngle(n, phi), upper));
    return Math.atan2(dot(cross(now, v), n), dot(now, v)) - theta;
  };
  let phi = theta;
  for (let k = 0; k < 12; k++) {
    const f = miss(phi);
    if (Math.abs(f) < 1e-13) break;
    const slope = (miss(phi + 1e-6) - f) / 1e-6;
    if (!(Math.abs(slope) > 1e-6)) return quatAxisAngle(n, theta);
    const next = phi - f / slope;
    if (!Number.isFinite(next) || Math.abs(next) > 2 * Math.PI) return quatAxisAngle(n, theta);
    phi = next;
  }
  return Math.abs(miss(phi)) < 1e-9 ? quatAxisAngle(n, phi) : quatAxisAngle(n, theta);
}

/** The bone this one points at: the mapped bone below it on the body (a thigh points at the knee, a forearm at the hand). */
function firstChild(bind: BindSkeleton, bone: number, m: HumanoidMap): number | undefined {
  const next = new Map<number, number | undefined>();
  for (const side of [0, 1] as const) {
    next.set(m.upperArm[side], m.foreArm[side]);
    next.set(m.foreArm[side], m.hand[side] ?? firstDirectChild(bind, m.foreArm[side]));
    next.set(m.upLeg[side], m.lowLeg[side]);
    next.set(m.lowLeg[side], m.foot[side]);
  }
  return next.get(bone);
}

function firstDirectChild(bind: BindSkeleton, bone: number): number | undefined {
  const i = bind.parents.indexOf(bone);
  return i >= 0 ? i : undefined;
}

// ---- reading the skeleton out of a .glb --------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const vec = (v: unknown, n: number): number[] | undefined => (Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x)) ? (v as number[]) : undefined);

/** A node's own place, turn and size, from its translation / rotation / scale or its matrix (a matrix without shear). */
function nodeTransform(node: Json): { t: V3; r: Quat; s: V3 } {
  const m = vec(node.matrix, 16);
  if (m) {
    const sx = Math.hypot(m[0] as number, m[1] as number, m[2] as number) || 1;
    const sy = Math.hypot(m[4] as number, m[5] as number, m[6] as number) || 1;
    const sz = Math.hypot(m[8] as number, m[9] as number, m[10] as number) || 1;
    const r = quatFromAxes([(m[0] as number) / sx, (m[1] as number) / sx, (m[2] as number) / sx], [(m[4] as number) / sy, (m[5] as number) / sy, (m[6] as number) / sy], [(m[8] as number) / sz, (m[9] as number) / sz, (m[10] as number) / sz]);
    return { t: [m[12] as number, m[13] as number, m[14] as number], r, s: [sx, sy, sz] };
  }
  const t = vec(node.translation, 3) ?? [0, 0, 0];
  const r = vec(node.rotation, 4) ?? [0, 0, 0, 1];
  const s = vec(node.scale, 3) ?? [1, 1, 1];
  return { t: [t[0] as number, t[1] as number, t[2] as number], r: quatNorm([r[0] as number, r[1] as number, r[2] as number, r[3] as number]), s: [s[0] as number, s[1] as number, s[2] as number] };
}

/**
 * The first skin's skeleton of a .glb, as `BindSkeleton`. What hangs above the root joint (an "Armature" or "human" node) is folded
 * into the root fields, as long as it is one even size. Returns the reason when the file cannot be read this way.
 */
export function bindSkeletonFromGlb(data: Uint8Array, skinIndex = 0): { ok: true; bind: BindSkeleton } | { ok: false; reason: string } {
  const container = readContainer(data);
  if (typeof container === "string") return { ok: false, reason: container };
  const doc = container.doc;
  const nodes = Array.isArray(doc.nodes) ? doc.nodes.filter(isObj) : [];
  const skin = Array.isArray(doc.skins) ? doc.skins[skinIndex] : undefined;
  if (!isObj(skin) || !Array.isArray(skin.joints) || skin.joints.length === 0) return { ok: false, reason: "The file has no skeleton (no skin with joints)." };
  const joints = skin.joints.filter((j): j is number => typeof j === "number" && Number.isInteger(j) && j >= 0 && j < nodes.length);
  if (joints.length !== skin.joints.length) return { ok: false, reason: "The skin lists a joint that is not in the file." };
  if (new Set(joints).size !== joints.length) return { ok: false, reason: "The skin lists the same joint twice." };
  const parentNode = new Map<number, number>();
  nodes.forEach((n, i) => {
    for (const c of Array.isArray(n.children) ? n.children : []) if (typeof c === "number") parentNode.set(c, i);
  });
  const jointIndex = new Map(joints.map((node, k) => [node, k]));
  const nameOf = (node: number) => (typeof (nodes[node] as Json).name === "string" ? ((nodes[node] as Json).name as string) : `node${node}`);
  /** The nodes above a node, nearest first; undefined when they loop. */
  const above = (node: number): number[] | undefined => {
    const out: number[] = [];
    for (let p = parentNode.get(node); p !== undefined; p = parentNode.get(p)) {
      out.push(p);
      if (out.length > nodes.length) return undefined;
    }
    return out;
  };
  const names: string[] = [];
  const parents: number[] = [];
  const translations: V3[] = [];
  const rotations: Quat[] = [];
  for (const node of joints) {
    const tr = nodeTransform(nodes[node] as Json);
    if (Math.max(Math.abs(tr.s[0] - 1), Math.abs(tr.s[1] - 1), Math.abs(tr.s[2] - 1)) > 1e-4) return { ok: false, reason: `The joint "${nameOf(node)}" is scaled; export the model with scale applied.` };
    const ancestors = above(node);
    if (!ancestors) return { ok: false, reason: `The nodes above "${nameOf(node)}" form a loop.` };
    const nearest = ancestors.findIndex((a) => jointIndex.has(a));
    if (nearest > 0) return { ok: false, reason: `The node "${nameOf(ancestors[0] as number)}" sits between the joints "${nameOf(node)}" and "${nameOf(ancestors[nearest] as number)}" without being one; export with every bone of the skeleton as a joint.` };
    names.push(nameOf(node));
    parents.push(nearest === 0 ? (jointIndex.get(ancestors[0] as number) as number) : -1);
    translations.push(tr.t);
    rotations.push(tr.r);
  }
  // what hangs above the root joint(s): every root must hang from the same place
  const firstRoot = parents.indexOf(-1);
  if (firstRoot < 0) return { ok: false, reason: "The skeleton has no root joint." };
  const top = parentNode.get(joints[firstRoot] as number);
  for (let i = 0; i < joints.length; i++) {
    if (parents[i] === -1 && parentNode.get(joints[i] as number) !== top) return { ok: false, reason: `The root joints "${names[firstRoot]}" and "${names[i]}" hang from different places in the file.` };
  }
  const chain = (above(joints[firstRoot] as number) ?? []).reverse();
  let rootT: V3 = [0, 0, 0];
  let rootR: Quat = ID;
  let rootS = 1;
  for (const node of chain) {
    const tr = nodeTransform(nodes[node] as Json);
    if (Math.abs(tr.s[0] - tr.s[1]) > 1e-4 * Math.abs(tr.s[0]) || Math.abs(tr.s[0] - tr.s[2]) > 1e-4 * Math.abs(tr.s[0])) return { ok: false, reason: `The node "${nameOf(node)}" above the skeleton is scaled unevenly.` };
    rootT = add(rootT, scale(quatRotate(rootR, tr.t), rootS));
    rootR = quatNorm(quatMul(rootR, tr.r));
    rootS *= tr.s[0];
  }
  return { ok: true, bind: { names, parents, translations, rotations, rootTranslation: rootT, rootRotation: rootR, rootScale: rootS } };
}
