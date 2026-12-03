/**
 * Joints between two bodies, for the rigid-body solver (physics-solver.ts): a point both bodies share, limits on how far one may
 * turn against the other, a motor that turns it towards a target, and joint friction. A person's body is a tree of these.
 *
 * Each joint has a frame on each body (a turn given in the body's own coordinates). At the reference pose the two frames coincide, and
 * the limits are measured from there. The turn of body B's frame against body A's is split into a twist about the frame's X axis and
 * a swing of that axis (rotations about the frame's Y and Z axes). A hinge (a knee, an elbow) is a joint whose swing is locked.
 *
 * Like the rest of the solver: sequential impulses, fixed order, only + - * / sqrt and atan2 (atan2 only measures angles).
 * Nothing here changes a world that has no joints.
 */
import type { Body } from "./physics-solver.ts";
import type { Vec3, Vec4 } from "./types.ts";

type Mat3 = number[]; // row-major
export type Range = readonly [number, number];

export interface JointConfig {
  a: Body;
  b: Body;
  /** The point both bodies share, in the world, at the moment the joint is made. */
  worldAnchor: Vec3;
  /** The joint frame on each body, as a turn in the body's own coordinates. At the reference pose they point the same way in the world. */
  frameA: Vec4;
  frameB: Vec4;
  /** Allowed turns (radians) from the reference pose: about the frame's Y axis, about its Z axis, and the twist about its X axis. Missing = free; equal ends = locked. */
  swingY?: Range;
  swingZ?: Range;
  twist?: Range;
  /** The joint's own resistance to turning (a torque in N·m): it takes this much to make the joint move when no motor is set. */
  friction?: number;
}

export interface Motor {
  /** The turn of frame B against frame A the joint is driven towards (the same convention as `relativeTurn`). */
  orientation: Vec4;
  /** The most torque (N·m) the motor can push with. 0 turns it off. */
  maxTorque: number;
  /** Speed asked for per radian of error (1/s). */
  gain: number;
  /** The fastest the joint is asked to turn (rad/s). */
  maxSpeed: number;
}

// ---- tuning (fixed) ----------------------------------------------------------------------------------------------------

const POINT_BIAS = 0.2;
const LIMIT_BIAS = 0.2;
const MAX_LIMIT_SPEED = 6;
const ZERO3: Vec3 = [0, 0, 0];
const ZERO_MAT: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];

// ---- small maths (kept here so this file needs nothing from the solver at run time) ----------------------------------------------------------

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: Vec3): number => Math.sqrt(dot(a, a));
const mulMV = (m: Mat3, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const mulMTV = (m: Mat3, v: Vec3): Vec3 => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
const skew = (r: Vec3): Mat3 => [0, -r[2], r[1], r[2], 0, -r[0], -r[1], r[0], 0];
const matMul = (a: Mat3, b: Mat3): Mat3 => {
  const out: number[] = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return out;
};
function inv3(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) return null;
  const k = 1 / det;
  return [A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k, C * k, (b * g - a * h) * k, (a * e - b * d) * k];
}
const qMul = (a: Vec4, b: Vec4): Vec4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qConj = (q: Vec4): Vec4 => [-q[0], -q[1], -q[2], q[3]];
const qNorm = (q: Vec4): Vec4 => {
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
const qAxis = (q: Vec4, i: 0 | 1 | 2): Vec3 => {
  const [x, y, z, w] = q;
  return i === 0 ? [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)] : i === 1 ? [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)] : [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
};
/** The rotation vector (axis times angle) of a turn, the short way round. */
function rotationVector(q: Vec4): Vec3 {
  const s = q[3] < 0 ? -1 : 1;
  const v: Vec3 = [q[0] * s, q[1] * s, q[2] * s];
  const l = length(v);
  if (l < 1e-12) return ZERO3;
  return scl(v, (2 * Math.atan2(l, q[3] * s)) / l);
}
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The turn of body B's joint frame against body A's, in A's frame: what the limits and the motor are measured on. */
export function relativeTurn(qa: Vec4, frameA: Vec4, qb: Vec4, frameB: Vec4): Vec4 {
  const r = qNorm(qMul(qConj(qMul(qa, frameA)), qMul(qb, frameB)));
  return r[3] < 0 ? [-r[0], -r[1], -r[2], -r[3]] : r;
}

/** Splits a turn into the twist about X and the swing of X (rotation about Y and Z). Twist and swing angles are in radians. */
export function swingTwist(q: Vec4): { twist: number; swingY: number; swingZ: number } {
  const twist = 2 * Math.atan2(q[0], q[3]);
  const n = Math.sqrt(q[0] * q[0] + q[3] * q[3]);
  if (n < 1e-9) return { twist: 0, swingY: 0, swingZ: 0 };
  const t = qNorm([q[0], 0, 0, q[3]]);
  const s = qMul(q, qConj(t));
  const sign = s[3] < 0 ? -1 : 1;
  const l = Math.sqrt(s[1] * s[1] + s[2] * s[2]);
  if (l < 1e-12) return { twist, swingY: 0, swingZ: 0 };
  const angle = 2 * Math.atan2(l, s[3] * sign);
  return { twist, swingY: (angle * s[1] * sign) / l, swingZ: (angle * s[2] * sign) / l };
}

interface Row {
  n: Vec3;
  /** How far past the limit (signed), in radians. */
  c: number;
  lo: number;
  hi: number;
  mass: number;
  acc: number;
}

export class Joint {
  readonly a: Body;
  readonly b: Body;
  readonly localA: Vec3;
  readonly localB: Vec3;
  readonly frameA: Vec4;
  readonly frameB: Vec4;
  readonly swingY: Range | undefined;
  readonly swingZ: Range | undefined;
  readonly twist: Range | undefined;
  friction: number;
  motor: Motor | null = null;

  private ra: Vec3 = ZERO3;
  private rb: Vec3 = ZERO3;
  private c: Vec3 = ZERO3;
  private kInv: Mat3 | null = null;
  private rows: Row[] = [];
  private spinMass: Mat3 | null = null;
  private wanted: Vec3 = ZERO3;
  private spinLimit = 0;
  private spinAcc: Vec3 = ZERO3;
  private spinning = false;

  constructor(cfg: JointConfig) {
    this.a = cfg.a;
    this.b = cfg.b;
    this.frameA = qNorm(cfg.frameA);
    this.frameB = qNorm(cfg.frameB);
    this.localA = mulMTV(cfg.a.R, sub(cfg.worldAnchor, cfg.a.p));
    this.localB = mulMTV(cfg.b.R, sub(cfg.worldAnchor, cfg.b.p));
    this.swingY = cfg.swingY;
    this.swingZ = cfg.swingZ;
    this.twist = cfg.twist;
    this.friction = cfg.friction ?? 0;
  }

  /** Is a motor pushing? (A driven body does not fall asleep.) */
  get driven(): boolean {
    return this.motor !== null && this.motor.maxTorque > 0;
  }

  /** The turn of B's frame against A's now. */
  turn(): Vec4 {
    return relativeTurn(this.a.q, this.frameA, this.b.q, this.frameB);
  }

  /** Where the two sides of the joint are apart from each other now (a measure of drift). */
  separation(): number {
    const pa = add(this.a.p, mulMV(this.a.R, this.localA));
    const pb = add(this.b.p, mulMV(this.b.R, this.localB));
    return length(sub(pb, pa));
  }

  private invM = (x: Body) => (x.mobile ? x.invMass : 0);
  private invI = (x: Body): Mat3 => (x.mobile ? x.invIw : ZERO_MAT);

  /** Once per step, after the forces: measure the joint and set up what the passes below use. */
  prepare(dt: number): void {
    const { a, b } = this;
    this.ra = mulMV(a.R, this.localA);
    this.rb = mulMV(b.R, this.localB);
    this.c = sub(add(b.p, this.rb), add(a.p, this.ra));
    const Ia = this.invI(a);
    const Ib = this.invI(b);
    const Sa = skew(this.ra);
    const Sb = skew(this.rb);
    const SIa = matMul(Sa, matMul(Ia, Sa));
    const SIb = matMul(Sb, matMul(Ib, Sb));
    const m = this.invM(a) + this.invM(b);
    const K: Mat3 = [];
    for (let i = 0; i < 9; i++) K.push((i % 4 === 0 ? m : 0) - SIa[i] - SIb[i]);
    this.kInv = inv3(K);

    // limits: only the ones that are crossed this step become rows
    this.rows = [];
    if (this.swingY || this.swingZ || this.twist) {
      const qa = qMul(a.q, this.frameA);
      const q = this.turn();
      const angles = swingTwist(q);
      const axes: Vec3[] = [qAxis(qa, 1), qAxis(qa, 2), qAxis(qa, 0)];
      const specs: [Range | undefined, number, Vec3][] = [[this.swingY, angles.swingY, axes[0] as Vec3], [this.swingZ, angles.swingZ, axes[1] as Vec3], [this.twist, angles.twist, axes[2] as Vec3]];
      for (const [range, value, n] of specs) {
        if (!range) continue;
        const sum = Ia.map((x, i) => x + Ib[i]!);
        const k = dot(n, mulMV(sum, n));
        if (!(k > 0)) continue;
        if (range[0] === range[1]) this.rows.push({ n, c: value - range[0], lo: -Infinity, hi: Infinity, mass: 1 / k, acc: 0 });
        else if (value > range[1]) this.rows.push({ n, c: value - range[1], lo: -Infinity, hi: 0, mass: 1 / k, acc: 0 });
        else if (value < range[0]) this.rows.push({ n, c: value - range[0], lo: 0, hi: Infinity, mass: 1 / k, acc: 0 });
      }
    }

    // motor (or friction): drive the relative spin towards a wanted spin, with a cap on the push
    const motor = this.driven ? this.motor : null;
    this.spinning = motor !== null || this.friction > 0;
    this.spinAcc = ZERO3;
    if (this.spinning) {
      const sum = Ia.map((x, i) => x + Ib[i]!);
      this.spinMass = inv3(sum);
      if (motor) {
        const target = qMul(qMul(a.q, this.frameA), motor.orientation);
        const error = qMul(target, qConj(qMul(b.q, this.frameB)));
        const e = rotationVector(qNorm(error));
        const speed = length(e) * motor.gain;
        this.wanted = speed > motor.maxSpeed ? scl(e, motor.maxSpeed / length(e)) : scl(e, motor.gain);
        this.spinLimit = motor.maxTorque * dt;
      } else {
        this.wanted = ZERO3;
        this.spinLimit = this.friction * dt;
      }
    }
  }

  /** One pass of the joint's rows. */
  solve(dt: number): void {
    const { a, b } = this;
    const ma = this.invM(a);
    const mb = this.invM(b);
    const Ia = this.invI(a);
    const Ib = this.invI(b);
    // the shared point
    if (this.kInv && (a.mobile || b.mobile)) {
      const va = add(a.v, cross(a.w, this.ra));
      const vb = add(b.v, cross(b.w, this.rb));
      const rhs = scl(add(sub(vb, va), scl(this.c, POINT_BIAS / dt)), -1);
      const P = mulMV(this.kInv, rhs);
      if (a.mobile) {
        a.v = sub(a.v, scl(P, ma));
        a.w = sub(a.w, mulMV(Ia, cross(this.ra, P)));
      }
      if (b.mobile) {
        b.v = add(b.v, scl(P, mb));
        b.w = add(b.w, mulMV(Ib, cross(this.rb, P)));
      }
    }
    // the motor (or friction)
    if (this.spinning && this.spinMass && (a.mobile || b.mobile)) {
      const rel = sub(b.w, a.w);
      const L = mulMV(this.spinMass, sub(this.wanted, rel));
      let next = add(this.spinAcc, L);
      const size = length(next);
      if (size > this.spinLimit) next = scl(next, this.spinLimit / size);
      const d = sub(next, this.spinAcc);
      this.spinAcc = next;
      if (a.mobile) a.w = sub(a.w, mulMV(Ia, d));
      if (b.mobile) b.w = add(b.w, mulMV(Ib, d));
    }
    // the limits, last, so they have the final say over the motor
    for (const row of this.rows) {
      const vc = dot(row.n, sub(b.w, a.w));
      const bias = clamp((LIMIT_BIAS / dt) * row.c, -MAX_LIMIT_SPEED, MAX_LIMIT_SPEED);
      const next = clamp(row.acc - (vc + bias) * row.mass, row.lo, row.hi);
      const d = next - row.acc;
      row.acc = next;
      if (d === 0) continue;
      const L = scl(row.n, d);
      if (a.mobile) a.w = sub(a.w, mulMV(Ia, L));
      if (b.mobile) b.w = add(b.w, mulMV(Ib, L));
    }
  }
}
