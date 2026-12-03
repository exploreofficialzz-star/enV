/**
 * A person's body as simulated parts. Every part of the body that bends (pelvis, abdomen, chest, head, upper arms, forearms, hands,
 * thighs, shins, feet: sixteen rigid parts for a model with three spine bones) is a rigid box with its own mass in the rigid-body solver
 * (physics-solver.ts), joined to its neighbour by a joint with anatomical limits (physics-joints.ts). Fingers, toes, clavicles and spine
 * bones beyond the first two ride along with the part they hang from (they are not separate simulated parts).
 *
 * The parts are built from the skeleton of a downloaded model (humanoid-retarget.ts), so the same code simulates any rig the
 * retarget can drive. The simulation turns the parts; `pose()` turns those turns back into the turn of every bone of the model.
 *
 * Two ways to use it:
 *  - limp: no motors (strength 0), the pelvis released. The body falls and settles like a person who has fainted; the joint limits keep
 *    the elbows and knees from bending the wrong way.
 *  - active: each joint has a motor that turns it towards the pose the engine's clip asks for (`driveClip`), with a cap on its
 *    torque, so the body follows the animation but gives way to a push or a weight, and strength 0..1 fades between the two.
 *    The pelvis is held at the animated place by a kinematic anchor until `release()`.
 *
 * Units: the model's own, taken as metres, so gravity is 9.80665 m/s² and the masses are kilograms.
 * Deterministic like the solver it runs in: only + - * / sqrt and the solver's own routines, in a fixed order.
 *
 * What it is not: a muscle model, a balance controller or a mesh collider. The parts are boxes sized from the bone lengths (a person's
 * thigh is not really a box), the shoulder and hip are three-turn joints with simple box-shaped limits, and a standing body that is
 * released simply falls: nothing here tries to keep it upright.
 */
import { poseFor } from "./character-poses.ts";
import { poseFromChanges, poseHumanoid, quatAxisAngle, quatFromAxes, quatFromTo, quatInv, quatMul, quatNorm, quatRotate } from "./humanoid-retarget.ts";
import type { Humanoid, HumanoidPose, Quat } from "./humanoid-retarget.ts";
import type { V3 } from "./generator-figure.ts";
import { relativeTurn, swingTwist } from "./physics-joints.ts";
import type { Joint, Range } from "./physics-joints.ts";
import type { Body, PhysicsWorld } from "./physics-solver.ts";
import type { Vec3, Vec4 } from "./types.ts";

// ---- small maths ---------------------------------------------------------------------------------------------------------------------------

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
const v3 = (a: V3): Vec3 => [a[0], a[1], a[2]];
const q4 = (q: Quat): Vec4 => [q[0], q[1], q[2], q[3]];
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
/** A turn as its axis times its angle, the short way round (atan2 only measures the angle). */
export const turnVector = (q: Quat): V3 => {
  const s = q[3] < 0 ? -1 : 1;
  const v: V3 = [q[0] * s, q[1] * s, q[2] * s];
  const l = length(v);
  return l < 1e-12 ? [0, 0, 0] : scale(v, (2 * Math.atan2(l, q[3] * s)) / l);
};
const RAD = Math.PI / 180;
const degrees = (lo: number, hi: number): Range => [lo * RAD, hi * RAD];

// ---- what the body is made of ---------------------------------------------------------------------------------------------------------

export type Role = "pelvis" | "abdomen" | "chest" | "head" | "upperArm" | "foreArm" | "hand" | "thigh" | "shin" | "foot";

/** How one joint is built. The frame's X axis is the twist axis; Y and Z are the swing axes. Left-side axes are given; the right side mirrors them (see `frameAxes`). */
interface JointSpec {
  x: V3;
  y: V3;
  swingY: Range;
  swingZ: Range;
  twist: Range;
  /** The most the motor can push with at full strength (N·m), for a 70 kg person with 0.85 m legs. */
  torque: number;
  /** The joint's own resistance to turning (N·m): a few per cent of the motor's torque, enough that a limp body comes to rest. */
  friction: number;
}

const UP: V3 = [0, 1, 0];
const DOWN: V3 = [0, -1, 0];
const LEFT: V3 = [1, 0, 0];
const RIGHT_AXIS: V3 = [-1, 0, 0];

const spec = (x: V3, y: V3, swingY: [number, number], swingZ: [number, number], twist: [number, number], torque: number, friction: number): JointSpec => ({
  x, y, swingY: degrees(...swingY), swingZ: degrees(...swingZ), twist: degrees(...twist), torque, friction,
});

/**
 * The joints. Angles are in degrees from the reference pose (the engine's Idle). Torques are what a trained adult's joint can push with. The trunk,
 * neck and shoulders are sized for the engine's Run: its legs are planted one foot at a time, which bobs the hips about 33 cm at up to 13 g, and the
 * trunk has to carry its own weight through that (a weaker trunk is thrown about and takes the head and arms with it). What each one means, for the left side:
 *  - trunk and neck (X up, Y left): swing Y = lean forward (+) or back; swing Z = lean sideways; twist = turn about the spine.
 *  - shoulder (X left, Y up): twist = the arm swinging forward (−) or back (+) about the shoulders' line (the engine's own swimming and running clips swing it back as far as 100°); swing Z = the arm out sideways (+);
 *    swing Y = the arm turning in or out. (The twist axis is not the arm's own so that raising the arm overhead is not a gimbal flip.)
 *  - elbow, knee (X along the limb, Y the hinge): swing Y = bend; swing Z locked; twist = the forearm / shin turning about its own length.
 *  - hip (X along the leg, Y = forward swing): swing Y = leg forward (+); swing Z = leg moving to the middle (+) or out; twist = leg turning in or out.
 *  - wrist, ankle (X left, Y up): twist = the hand or foot bending (forward for the hand, toes down for the foot: +); Y and Z the smaller turns.
 */
const SPECS = {
  lumbar: spec(UP, LEFT, [-20, 35], [-20, 20], [-25, 25], 300, 6),
  thoracic: spec(UP, LEFT, [-15, 25], [-15, 15], [-30, 30], 240, 5),
  trunk: spec(UP, LEFT, [-30, 55], [-30, 30], [-45, 45], 340, 7),
  neck: spec(UP, LEFT, [-55, 55], [-40, 40], [-75, 75], 50, 1),
  shoulder: spec(LEFT, UP, [-95, 95], [-40, 165], [-175, 100], 140, 3),
  elbow: spec(DOWN, RIGHT_AXIS, [-3, 150], [-6, 6], [-85, 85], 55, 2.4),
  wrist: spec(LEFT, UP, [-10, 10], [-25, 25], [-75, 70], 10, 0.5),
  hip: spec(DOWN, RIGHT_AXIS, [-65, 125], [-45, 30], [-45, 45], 180, 7),
  knee: spec(DOWN, LEFT, [-3, 150], [-6, 6], [-10, 10], 150, 6),
  ankle: spec(LEFT, UP, [-25, 25], [-25, 25], [-25, 50], 80, 3),
} as const satisfies Record<string, JointSpec>;

type JointKind = keyof typeof SPECS;

/** The frame's three axes for the left (side 0) or the right (side 1) of the body. The right side takes (x, −y, −z) of each left axis: the point-mirror image, so one table of limits fits both sides. */
function frameAxes(s: JointSpec, side: 0 | 1 | undefined): { x: V3; y: V3; z: V3 } {
  const mirror = (a: V3): V3 => (side === 1 ? [a[0], -a[1], -a[2]] : a);
  const x = mirror(s.x);
  const y = mirror(s.y);
  return { x, y, z: cross(x, y) };
}

/** Typical adult shares of the body's mass (after de Leva 1996, quoted from memory and rounded: the exact shares barely change how the body moves). */
const SHARE: Record<Role, number> = { pelvis: 0.14, abdomen: 0.14, chest: 0.155, head: 0.069, upperArm: 0.027, foreArm: 0.016, hand: 0.006, thigh: 0.142, shin: 0.043, foot: 0.014 };
const TRUNK: readonly Role[] = ["pelvis", "abdomen", "chest"];
const TRUNK_SHARE = 0.435;

// ---- tuning (fixed) ------------------------------------------------------------------------------------------------------------------------

const MOTOR_GAIN = 30;
const MOTOR_SPEED = 40;
const ROOT_TORQUE = 6000;
const ROOT_GAIN = 30;
const ROOT_SPEED = 40;
/** Two parts closer than this (in leg lengths) at the reference pose never collide with each other. */
const TOUCH = 0.004;

// ---- planning the parts ---------------------------------------------------------------------------------------------------------------

interface PartPlan {
  id: string;
  role: Role;
  side: 0 | 1 | undefined;
  /** The bone whose turn this part gives (the bones below it that have no part of their own follow it). */
  driver: number;
  parent: number;
  /** At the reference pose: where the box is, how it is turned, its half sizes. */
  centre: V3;
  axes: Quat;
  half: V3;
  mass: number;
  friction: number;
  /** The driver bone's place in the box's own axes, from its centre. */
  pivotLocal: V3;
  /** The turn from the driver bone's own axes to the box's (at the reference pose), so a bone's turn gives the box's and back. */
  boneToBox: Quat;
}

interface JointPlan {
  id: string;
  kind: JointKind;
  parent: number;
  child: number;
  anchor: V3;
  /** The joint frame in the world at the reference pose. */
  frame: Quat;
  spec: JointSpec;
}

export interface RagdollPlan {
  /** Leg length of the model (m): the yardstick every size is a share of. */
  legLength: number;
  parts: PartPlan[];
  joints: JointPlan[];
}

/** A box along the line from `from` to `to` (its Y axis runs along the line), `hx` and `hz` wide. */
function along(from: V3, to: V3, hx: number, hz: number): { centre: V3; axes: Quat; half: V3 } {
  const d = unit(sub(to, from));
  let x = sub([1, 0, 0], scale(d, d[0]));
  if (length(x) < 0.3) x = sub([0, 0, 1], scale(d, d[2]));
  x = unit(x);
  return { centre: scale(add(from, to), 0.5), axes: quatFromAxes(x, d, cross(x, d)), half: [hx, length(sub(to, from)) / 2, hz] };
}

const IDENTITY: Quat = [0, 0, 0, 1];
const smooth = (x: number, lo: number, hi: number): number => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A turn of a joint's frame (as `relativeTurn` gives it) brought inside the joint's limits, piece by piece; the turn itself when it is already inside. */
export function limitTurn(r: Vec4, swingY: Range, swingZ: Range, twist: Range): Vec4 {
  const a = swingTwist(r);
  const sy = clamp(a.swingY, swingY[0], swingY[1]);
  const sz = clamp(a.swingZ, swingZ[0], swingZ[1]);
  const tw = clamp(a.twist, twist[0], twist[1]);
  if (sy === a.swingY && sz === a.swingZ && tw === a.twist) return r;
  const angle = Math.hypot(sy, sz);
  const swing: Quat = angle < 1e-12 ? IDENTITY : quatAxisAngle([0, sy, sz], angle);
  const out = quatNorm(quatMul(swing, quatAxisAngle([1, 0, 0], tw)));
  return out[3] < 0 ? [-out[0], -out[1], -out[2], -out[3]] : q4(out);
}

/** Works out the parts and joints of a model's body at a reference pose (the engine's Idle). Pure; builds nothing in a world. */
export function planRagdoll(h: Humanoid, ref: HumanoidPose, mass = 70, footFriction = 1): RagdollPlan {
  const m = h.map;
  const P = (i: number): V3 => ref.worldPosition[i] as V3;
  const dist = (a: number, b: number): number => length(sub(P(a), P(b)));
  const LL = (dist(m.upLeg[0], m.lowLeg[0]) + dist(m.lowLeg[0], m.foot[0]) + dist(m.upLeg[1], m.lowLeg[1]) + dist(m.lowLeg[1], m.foot[1])) / 2;
  const children = new Map<number, number[]>();
  h.bind.parents.forEach((p, i) => {
    if (p >= 0) children.set(p, [...(children.get(p) ?? []), i]);
  });
  const below = (i: number): number[] => {
    const out: number[] = [];
    const walk = (b: number): void => {
      for (const c of children.get(b) ?? []) {
        out.push(c);
        walk(c);
      }
    };
    walk(i);
    return out;
  };
  /** The bone below `i` farthest from it (a hand's longest finger), or undefined for a bone with nothing below. */
  const farthest = (i: number): V3 | undefined => {
    let best: V3 | undefined;
    let far = 1e-6;
    for (const b of below(i)) {
      const d = length(sub(P(b), P(i)));
      if (d > far) {
        far = d;
        best = P(b);
      }
    }
    return best;
  };

  const parts: PartPlan[] = [];
  const index = new Map<string, number>();
  const make = (id: string, role: Role, side: 0 | 1 | undefined, driver: number, parentId: string | undefined, shape: { centre: V3; axes: Quat; half: V3 }, friction = 0.6): void => {
    const pivot = P(driver);
    index.set(id, parts.length);
    parts.push({
      id, role, side, driver, parent: parentId === undefined ? -1 : (index.get(parentId) as number),
      centre: shape.centre, axes: shape.axes, half: shape.half, mass: 0, friction,
      pivotLocal: quatRotate(quatInv(shape.axes), sub(pivot, shape.centre)),
      boneToBox: quatMul(quatInv(ref.worldRotation[driver] as Quat), shape.axes),
    });
  };
  const sideName = (s: 0 | 1): string => (s === 0 ? "L" : "R");
  const hasAbdomen = m.spine.length >= 2;
  const hasChest = m.spine.length >= 1;

  // the trunk: the pelvis reaches from just below the hip joints up to the first spine bone (all the way to the neck on a rigid trunk)
  const hipsAt = P(m.hips);
  const topOfPelvis = P(m.spine[0] ?? m.neck ?? m.head);
  const low = Math.min(P(m.upLeg[0])[1], P(m.upLeg[1])[1]) - 0.04 * LL;
  const high = Math.max(topOfPelvis[1], low + 0.12 * LL);
  make("pelvis", "pelvis", undefined, m.hips, undefined, { centre: [hipsAt[0], (low + high) / 2, hipsAt[2]], axes: IDENTITY, half: [0.17 * LL, (high - low) / 2, 0.12 * LL] });
  const neckBase = P(m.neck ?? m.head);
  if (hasAbdomen) make("abdomen", "abdomen", undefined, m.spine[0] as number, "pelvis", along(P(m.spine[0] as number), P(m.spine[1] as number), 0.17 * LL, 0.115 * LL));
  const chestBone = hasAbdomen ? (m.spine[1] as number) : m.spine[0];
  if (hasChest && chestBone !== undefined) make("chest", "chest", undefined, chestBone, hasAbdomen ? "abdomen" : "pelvis", along(P(chestBone), neckBase, 0.19 * LL, 0.12 * LL));
  const upperTrunk = hasChest ? "chest" : "pelvis";
  // the head, with the neck: from the base of the neck to the top of the skull
  const headBone = m.neck ?? m.head;
  const skull = below(m.head).map(P).filter((p) => p[1] > P(m.head)[1] + 0.05 * LL).sort((a, b) => b[1] - a[1])[0];
  const top: V3 = skull ?? add(P(m.head), [0, 0.22 * LL, 0]);
  make("head", "head", undefined, headBone, upperTrunk, along(P(headBone), top, 0.1 * LL, 0.12 * LL));
  for (const s of [0, 1] as const) {
    const n = sideName(s);
    const ua = m.upperArm[s];
    const fa = m.foreArm[s];
    const hand = m.hand[s];
    make(`upperArm.${n}`, "upperArm", s, ua, upperTrunk, along(P(ua), P(fa), 0.05 * LL, 0.05 * LL));
    const wrist = hand !== undefined ? P(hand) : add(P(fa), scale(unit(sub(P(fa), P(ua))), 0.95 * dist(ua, fa)));
    make(`foreArm.${n}`, "foreArm", s, fa, `upperArm.${n}`, along(P(fa), wrist, 0.042 * LL, 0.042 * LL));
    if (hand !== undefined) {
      const tip = farthest(hand);
      const end = tip !== undefined ? add(P(hand), scale(sub(tip, P(hand)), 1.15)) : add(P(hand), scale(unit(sub(P(hand), P(fa))), 0.45 * dist(fa, hand)));
      make(`hand.${n}`, "hand", s, hand, `foreArm.${n}`, along(P(hand), end, 0.055 * LL, 0.025 * LL));
    }
    const ul = m.upLeg[s];
    const ll = m.lowLeg[s];
    const foot = m.foot[s];
    make(`thigh.${n}`, "thigh", s, ul, "pelvis", along(P(ul), P(ll), 0.085 * LL, 0.085 * LL));
    make(`shin.${n}`, "shin", s, ll, `thigh.${n}`, along(P(ll), P(foot), 0.06 * LL, 0.06 * LL));
    // the foot: a flat box from the sole (the floor) up to the ankle, from the heel to just past the toe joint
    const toe = m.toe[s];
    const ankle = P(foot);
    const ball = toe !== undefined ? P(toe) : add(ankle, [0, 0, 0.2 * LL]);
    const bottom = Math.min(ankle[1] - (h.soleOffset.get(foot) ?? ankle[1]), toe !== undefined ? ball[1] - (h.soleOffset.get(toe) ?? ball[1]) : Infinity);
    const topY = Math.max(ankle[1] + 0.01 * LL, bottom + 0.03 * LL);
    const front = Math.max(ball[2], ankle[2] + 0.1 * LL) + 0.09 * LL;
    const back = ankle[2] - 0.08 * LL;
    make(`foot.${n}`, "foot", s, foot, `shin.${n}`, { centre: [ankle[0], (topY + bottom) / 2, (front + back) / 2], axes: IDENTITY, half: [0.06 * LL, (topY - bottom) / 2, (front - back) / 2] }, footFriction);
  }

  // masses: the trunk's share is split between the trunk parts that exist
  const trunkParts = parts.filter((p) => TRUNK.includes(p.role));
  const trunkWeight = trunkParts.reduce((sum, p) => sum + SHARE[p.role], 0);
  for (const p of parts) p.mass = mass * (TRUNK.includes(p.role) ? (TRUNK_SHARE * SHARE[p.role]) / trunkWeight : SHARE[p.role]);

  // the joints
  const joints: JointPlan[] = [];
  const joint = (kind: JointKind, parent: string, child: string): void => {
    const c = parts[index.get(child) as number] as PartPlan;
    const s = SPECS[kind];
    const axes = frameAxes(s, c.side);
    joints.push({ id: `${parent}>${child}`, kind, parent: index.get(parent) as number, child: index.get(child) as number, anchor: P(c.driver), frame: quatFromAxes(axes.x, axes.y, axes.z), spec: s });
  };
  if (hasAbdomen) {
    joint("lumbar", "pelvis", "abdomen");
    joint("thoracic", "abdomen", "chest");
  } else if (hasChest) joint("trunk", "pelvis", "chest");
  joint("neck", upperTrunk, "head");
  for (const s of [0, 1] as const) {
    const n = sideName(s);
    joint("shoulder", upperTrunk, `upperArm.${n}`);
    joint("elbow", `upperArm.${n}`, `foreArm.${n}`);
    if (index.has(`hand.${n}`)) joint("wrist", `foreArm.${n}`, `hand.${n}`);
    joint("hip", "pelvis", `thigh.${n}`);
    joint("knee", `thigh.${n}`, `shin.${n}`);
    joint("ankle", `shin.${n}`, `foot.${n}`);
  }
  return { legLength: LL, parts, joints };
}

// ---- boxes that overlap ---------------------------------------------------------------------------------------------------------------

/** Do two boxes overlap, or come within `margin` of each other? (Separating-axis test on the fifteen candidate axes.) */
export function boxesTouch(ca: V3, qa: Quat, ha: V3, cb: V3, qb: Quat, hb: V3, margin: number): boolean {
  const axesOf = (q: Quat): V3[] => [quatRotate(q, [1, 0, 0]), quatRotate(q, [0, 1, 0]), quatRotate(q, [0, 0, 1])];
  const A = axesOf(qa);
  const B = axesOf(qb);
  const t = sub(cb, ca);
  const candidates: V3[] = [...A, ...B];
  for (const a of A) for (const b of B) {
    const c = cross(a, b);
    if (length(c) > 1e-6) candidates.push(unit(c));
  }
  for (const axis of candidates) {
    let ra = 0;
    let rb = 0;
    for (let k = 0; k < 3; k++) {
      ra += (ha[k] as number) * Math.abs(dot(A[k] as V3, axis));
      rb += (hb[k] as number) * Math.abs(dot(B[k] as V3, axis));
    }
    if (Math.abs(dot(t, axis)) > ra + rb + margin) return false;
  }
  return true;
}

// ---- the simulated body ---------------------------------------------------------------------------------------------------------------

export interface RagdollOptions {
  /** The person's mass in kilograms (default 70). */
  mass?: number;
  /** The pose the joints' limits are measured from (default: the engine's Idle on this model). */
  reference?: HumanoidPose;
  /** Start with the pelvis released (the body falls at once). Default: held. */
  released?: boolean;
  /**
   * Friction of the soles on whatever they stand on (default 1, like rubber on a floor). The engine's Walk and Run are cycles in place, so
   * the foot on the ground slides back along it, and a grippy sole holds the leg back; with root motion at the walking speed (or a lower
   * value here) the legs follow the cycle.
   */
  footFriction?: number;
}

export interface RagdollPart {
  readonly id: string;
  readonly role: Role;
  readonly side: 0 | 1 | undefined;
  readonly body: Body;
  readonly driver: number;
  readonly parent: RagdollPart | undefined;
  readonly mass: number;
  readonly half: V3;
}

export interface RagdollJoint {
  readonly id: string;
  readonly kind: string;
  readonly joint: Joint;
  readonly parent: RagdollPart;
  readonly child: RagdollPart;
  /** The torque the motor can push with at full strength (N·m), already scaled to this body. */
  readonly torque: number;
  readonly swingY: Range;
  readonly swingZ: Range;
  readonly twist: Range;
}

export class Ragdoll {
  readonly parts: RagdollPart[] = [];
  readonly joints: RagdollJoint[] = [];
  readonly mass: number;
  readonly plan: RagdollPlan;
  /** The kinematic body that holds the pelvis (it follows the animation); null once released. */
  readonly anchor: Body;
  private rootJoint: Joint | null = null;
  private readonly world: PhysicsWorld;
  private readonly humanoid: Humanoid;
  private readonly boneToBox: Quat[] = [];
  private readonly pivotLocal: V3[] = [];
  private readonly frames: { a: Quat; b: Quat }[] = [];
  /** For each part, the index of the joint that holds it to its parent (undefined for the pelvis). */
  private readonly jointOfPart: (number | undefined)[] = [];

  constructor(world: PhysicsWorld, h: Humanoid, start: HumanoidPose, options: RagdollOptions = {}) {
    this.world = world;
    this.humanoid = h;
    this.mass = options.mass ?? 70;
    const reference = options.reference ?? poseHumanoid(h, "Idle", poseFor("Idle", 0));
    const plan = planRagdoll(h, reference, this.mass, options.footFriction ?? 1);
    this.plan = plan;
    const torqueScale = (this.mass / 70) * (plan.legLength / 0.85);

    plan.parts.forEach((p) => {
      this.boneToBox.push(p.boneToBox);
      this.pivotLocal.push(p.pivotLocal);
    });
    plan.joints.forEach((j, k) => {
      this.frames.push({ a: quatMul(quatInv((plan.parts[j.parent] as PartPlan).axes), j.frame), b: quatMul(quatInv((plan.parts[j.child] as PartPlan).axes), j.frame) });
      this.jointOfPart[j.child] = k;
    });

    // The body starts in the pose, made to fit the joints (a foot lying flat, a shoulder inside its limits). Each part's place is worked out
    // from its parent's, so every joint's point is exactly shared and the bones keep their lengths.
    const turns = this.targets(start);
    const pivots: V3[] = [];
    plan.parts.forEach((p, i) => {
      const q = turns[i] as Quat;
      let pivot: V3;
      if (p.parent < 0) pivot = start.worldPosition[p.driver] as V3;
      else {
        const parent = plan.parts[p.parent] as PartPlan;
        const parentQ = turns[p.parent] as Quat;
        const parentCentre = sub(pivots[p.parent] as V3, quatRotate(parentQ, parent.pivotLocal));
        const referencePivot = add(p.centre, quatRotate(p.axes, p.pivotLocal));
        pivot = add(parentCentre, quatRotate(parentQ, quatRotate(quatInv(parent.axes), sub(referencePivot, parent.centre))));
      }
      pivots.push(pivot);
      const centre = sub(pivot, quatRotate(q, p.pivotLocal));
      const volume = 8 * p.half[0] * p.half[1] * p.half[2];
      const body = world.addBody({
        id: p.id, kind: "dynamic", shape: { type: "box", half: v3(p.half) }, position: v3(centre), quaternion: q4(q),
        density: p.mass / volume, friction: p.friction, restitution: 0, drag: 1,
      });
      this.parts.push({ id: p.id, role: p.role, side: p.side, body, driver: p.driver, parent: p.parent < 0 ? undefined : (this.parts[p.parent] as RagdollPart), mass: p.mass, half: p.half });
    });
    plan.joints.forEach((j, k) => {
      const parent = this.parts[j.parent] as RagdollPart;
      const child = this.parts[j.child] as RagdollPart;
      const f = this.frames[k] as { a: Quat; b: Quat };
      const joint = world.addJoint({
        a: parent.body, b: child.body, worldAnchor: v3(pivots[j.child] as V3), frameA: q4(f.a), frameB: q4(f.b),
        swingY: j.spec.swingY, swingZ: j.spec.swingZ, twist: j.spec.twist, friction: j.spec.friction * torqueScale,
      });
      this.joints.push({ id: j.id, kind: j.kind, joint, parent, child, torque: j.spec.torque * torqueScale, swingY: j.spec.swingY, swingZ: j.spec.swingZ, twist: j.spec.twist });
    });
    // parts that overlap at the reference pose by design (a hand against a thigh) never collide with each other
    for (let i = 0; i < plan.parts.length; i++) for (let k = i + 1; k < plan.parts.length; k++) {
      const a = plan.parts[i] as PartPlan;
      const b = plan.parts[k] as PartPlan;
      if (boxesTouch(a.centre, a.axes, a.half, b.centre, b.axes, b.half, TOUCH * plan.legLength)) world.ignoreCollision((this.parts[i] as RagdollPart).body, (this.parts[k] as RagdollPart).body);
    }
    // the anchor that holds the pelvis
    const pelvis = this.parts[0] as RagdollPart;
    const hipsAt = start.worldPosition[h.map.hips] as V3;
    this.anchor = world.addBody({ id: "pelvis-anchor", kind: "kinematic", shape: { type: "box", half: [0.01, 0.01, 0.01] }, position: v3(hipsAt), quaternion: [...pelvis.body.q] as Vec4, density: 1, friction: 0, restitution: 0, drag: 0 });
    for (const p of this.parts) world.ignoreCollision(this.anchor, p.body);
    this.rootJoint = world.addJoint({ a: this.anchor, b: pelvis.body, worldAnchor: v3(hipsAt), frameA: [0, 0, 0, 1], frameB: [0, 0, 0, 1] });
    this.rootJoint.motor = { orientation: [0, 0, 0, 1], maxTorque: ROOT_TORQUE * torqueScale, gain: ROOT_GAIN, maxSpeed: ROOT_SPEED };
    if (options.released) this.release();
  }

  get held(): boolean {
    return this.rootJoint !== null;
  }

  /** Lets go of the pelvis: from now on the whole body is simulated, and the animation only reaches it through the joint motors. */
  release(): void {
    if (this.rootJoint === null) return;
    this.world.removeJoint(this.rootJoint);
    this.rootJoint = null;
    this.anchor.target = null;
  }

  /**
   * The turn each part's box should have for the model to be in `pose`, made to fit the body:
   *  1. the arms and legs are bent as hinges: the upper bone is turned about its own length until the elbow's (or knee's) hinge axis is
   *     square to the plane the two bones lie in, so the limb reaches the engine's directions with a hinge that only bends one way;
   *  2. the feet stay flat on the ground (unless `levelFeet` is false: swimming, falling), the hands follow their forearms;
   *  3. going down from the pelvis, each part's turn against its parent is brought inside the joint's limits (an ankle cannot lie
   *     flat when the shin swings 90°).
   */
  targets(pose: HumanoidPose, levelFeet = true): Quat[] {
    const h = this.humanoid;
    const parts = this.plan.parts;
    const wanted: Quat[] = [];
    // the way the body faces, for turning the flat feet with it
    const forward = quatRotate(pose.worldRotation[h.map.hips] as Quat, [0, 0, 1]);
    const yaw = quatAxisAngle([0, 1, 0], Math.atan2(forward[0], forward[2]));
    parts.forEach((p, i) => {
      const bone = levelFeet && p.role === "foot" ? quatMul(yaw, this.referenceRotation(p)) : (pose.worldRotation[p.driver] as Quat);
      wanted.push(quatMul(bone, this.boneToBox[i] as Quat));
    });
    const original = wanted.slice();
    for (const s of [0, 1] as const) {
      const n = s === 0 ? "L" : "R";
      this.hinge(`upperArm.${n}`, `foreArm.${n}`, wanted);
      this.hinge(`thigh.${n}`, `shin.${n}`, wanted);
    }
    const out: Quat[] = [];
    parts.forEach((p, i) => {
      if (p.parent < 0) {
        out.push(wanted[i] as Quat);
        return;
      }
      const jointIndex = this.jointOfPart[i] as number;
      const j = (this.plan.joints[jointIndex] as JointPlan).spec;
      const f = this.frames[jointIndex] as { a: Quat; b: Quat };
      const parent = out[p.parent] as Quat;
      let want = wanted[i] as Quat;
      if (p.role === "hand") {
        // a hand keeps the turn against its forearm that the pose gave it
        const rel = relativeTurn(q4(original[p.parent] as Quat), q4(f.a), q4(original[i] as Quat), q4(f.b));
        want = quatMul(quatMul(parent, f.a), quatMul(rel, quatInv(f.b)));
      }
      const turn = relativeTurn(q4(parent), q4(f.a), q4(want), q4(f.b));
      const limited = limitTurn(turn, j.swingY, j.swingZ, j.twist);
      out.push(limited === turn ? want : quatNorm(quatMul(quatMul(parent, f.a), quatMul(limited, quatInv(f.b)))));
    });
    return out;
  }

  /**
   * Bends a limb at its hinge. `wanted` has the turns of the upper and lower part that aim their boxes along the engine's two bones; the
   * aim stays, but the upper part is turned about its own length so that its hinge axis lies square to the plane of the two bones, and the
   * lower part is the upper one bent about that axis. A nearly straight limb has no plane, so the axis fades to the one the plain aim gave.
   */
  private hinge(upper: string, lower: string, wanted: Quat[]): void {
    const iu = this.plan.parts.findIndex((p) => p.id === upper);
    const il = this.plan.parts.findIndex((p) => p.id === lower);
    if (iu < 0 || il < 0) return;
    const jp = this.plan.joints.find((j) => j.parent === iu && j.child === il);
    if (!jp) return;
    const pu = this.plan.parts[iu] as PartPlan;
    const pl = this.plan.parts[il] as PartPlan;
    const Y: V3 = [0, 1, 0];
    // the hinge axis in the upper box's own axes (made square to its length)
    const hingeWorld = quatRotate(jp.frame, Y);
    const local = quatRotate(quatInv(pu.axes), hingeWorld);
    const hinge = unit(sub(local, scale(Y, dot(local, Y))));
    const u = quatRotate(wanted[iu] as Quat, Y);
    const f = quatRotate(wanted[il] as Quat, Y);
    const plain = unit(sub(quatRotate(wanted[iu] as Quat, hinge), scale(u, dot(quatRotate(wanted[iu] as Quat, hinge), u))));
    const raw = cross(u, f);
    const bend = Math.atan2(length(raw), dot(u, f));
    const w = smooth(bend, 2 * RAD, 12 * RAD);
    const n = unit(add(scale(unit(raw), w), scale(plain, 1 - w)));
    const upperTurn = quatMul(quatFromAxes(u, n, cross(u, n)), quatInv(quatFromAxes(Y, hinge, cross(Y, hinge))));
    // the lower part: the upper one, with the bend it has at the reference pose, bent about the hinge until it points along the lower bone
    const base = quatMul(upperTurn, quatMul(quatInv(pu.axes), pl.axes));
    const a = quatRotate(base, Y);
    // bent about the hinge, then the little that is left (the reference bend may not lie exactly in the hinge's plane) taken up by the shortest turn
    const bent = quatMul(quatAxisAngle(n, Math.atan2(dot(cross(a, f), n), dot(a, f))), base);
    wanted[iu] = quatNorm(upperTurn);
    wanted[il] = quatNorm(quatMul(quatFromTo(quatRotate(bent, Y), f), bent));
  }

  /** The reference pose's turn of a part's driver bone (box axes undone). */
  private referenceRotation(p: PartPlan): Quat {
    return quatMul(p.axes, quatInv(p.boneToBox));
  }

  /** Points every joint's motor at `pose`, with `strength` from 0 (limp) to 1 (full), and moves the pelvis's hold to where the pose has the hips. */
  drive(pose: HumanoidPose, strength: number, options: { levelFeet?: boolean } = {}): void {
    const target = this.targets(pose, options.levelFeet ?? true);
    const s = clamp(strength, 0, 1);
    this.joints.forEach((j, i) => {
      const f = this.frames[i] as { a: Quat; b: Quat };
      const parent = target[this.parts.indexOf(j.parent)] as Quat;
      const child = target[this.parts.indexOf(j.child)] as Quat;
      j.joint.motor = { orientation: relativeTurn(q4(parent), q4(f.a), q4(child), q4(f.b)), maxTorque: s * j.torque, gain: MOTOR_GAIN, maxSpeed: MOTOR_SPEED };
    });
    if (this.rootJoint !== null) this.anchor.target = { p: v3(this.held_(pose, target)), q: q4(target[0] as Quat) };
  }

  /**
   * Where the hold puts the hips for `pose`: where the pose has them, raised by however far the feet (as boxes, lying flat) would sink
   * below the floor, since the pose's own planting was worked out for the model's tilted feet, not these. Never lowered: a foot the
   * clip lifts stays lifted.
   */
  private held_(pose: HumanoidPose, target: readonly Quat[]): V3 {
    const hips = pose.worldPosition[this.humanoid.map.hips] as V3;
    let lowest = Infinity;
    this.plan.parts.forEach((p, i) => {
      if (p.role !== "foot") return;
      const q = target[i] as Quat;
      const centre = sub(pose.worldPosition[p.driver] as V3, quatRotate(q, p.pivotLocal));
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        lowest = Math.min(lowest, centre[1] + quatRotate(q, [sx * p.half[0], sy * p.half[1], sz * p.half[2]])[1]);
      }
    });
    return lowest < 0 ? add(hips, [0, -lowest, 0]) : hips;
  }

  /**
   * `drive` with what the engine's clip asks for at `time`. A motor that turns a joint at a speed proportional to its error always lags
   * a moving target by about 1/gain seconds, so the pose asked for is the one `lead` seconds ahead (default: that lag), which puts the
   * joint where the clip is at `time`. The pelvis's hold has no lag and is moved to where the clip has the hips at `time`.
   */
  driveClip(clip: string, time: number, strength: number, options: { headScale?: number; lead?: number } = {}): void {
    const headScale = options.headScale ?? 1;
    const levelFeet = clip !== "Swim" && clip !== "Fall";
    const lead = options.lead ?? 1 / MOTOR_GAIN;
    const ahead = poseHumanoid(this.humanoid, clip, poseFor(clip, time + lead), { headScale });
    this.drive(ahead, strength, { levelFeet });
    if (this.rootJoint !== null && lead !== 0) {
      const now = poseHumanoid(this.humanoid, clip, poseFor(clip, time), { headScale });
      const here = this.targets(now, levelFeet);
      this.anchor.target = { p: v3(this.held_(now, here)), q: q4(here[0] as Quat) };
    }
  }

  /**
   * Gives every part the speed the clip has at `time`, so a body that starts in the middle of a fast cycle is already moving with it. Started
   * at rest, the Run tears its legs 10 cm out of their joints in the first tenth of a second while the motors catch up. Call it once, before
   * the first step; it changes nothing but the parts' speeds (a still pose gives them none).
   */
  launch(clip: string, time: number, options: { headScale?: number } = {}): void {
    const dt = 1 / 240;
    const headScale = options.headScale ?? 1;
    const levelFeet = clip !== "Swim" && clip !== "Fall";
    const now = poseHumanoid(this.humanoid, clip, poseFor(clip, time), { headScale });
    const next = poseHumanoid(this.humanoid, clip, poseFor(clip, time + dt), { headScale });
    const from = this.targets(now, levelFeet);
    const to = this.targets(next, levelFeet);
    this.parts.forEach((part, i) => {
      const pivot = this.pivotLocal[i] as V3;
      const before = sub(now.worldPosition[part.driver] as V3, quatRotate(from[i] as Quat, pivot));
      const after = sub(next.worldPosition[part.driver] as V3, quatRotate(to[i] as Quat, pivot));
      part.body.v = v3(scale(sub(after, before), 1 / dt));
      part.body.w = v3(scale(turnVector(quatMul(to[i] as Quat, quatInv(from[i] as Quat))), 1 / dt));
      part.body.asleep = false;
    });
  }

  /** The model's pose as the simulation has it now: the turn of every bone, and where the hips are. */
  pose(): HumanoidPose {
    const h = this.humanoid;
    const changes = new Map<number, Quat>();
    this.parts.forEach((part, i) => {
      const body = part.body;
      const bone = quatMul(body.q, quatInv(this.boneToBox[i] as Quat));
      changes.set(part.driver, quatMul(bone, quatInv(h.worldRotation[part.driver] as Quat)));
    });
    const pelvis = this.parts[0] as RagdollPart;
    const hips = add(pelvis.body.p, quatRotate(pelvis.body.q, this.pivotLocal[0] as V3));
    return poseFromChanges(h, changes, hips);
  }

  /** How far each joint is turned now: swing about the two swing axes and twist, in radians, from the reference pose. */
  jointAngles(): { id: string; swingY: number; swingZ: number; twist: number }[] {
    return this.joints.map((j) => ({ id: j.id, ...swingTwist(j.joint.turn()) }));
  }

  /** Where the body's centre of mass is. */
  centreOfMass(): V3 {
    let sum: V3 = [0, 0, 0];
    for (const p of this.parts) sum = add(sum, scale(p.body.p, p.mass));
    return scale(sum, 1 / this.mass);
  }

  /** Every part's centre of mass speed squared times its mass, halved (a measure of how much the body is still moving). */
  kineticEnergy(): number {
    let e = 0;
    for (const p of this.parts) e += 0.5 * p.mass * dot(p.body.v, p.body.v);
    return e;
  }
}
