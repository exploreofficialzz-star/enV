/**
 * A small deterministic rigid-body solver: spheres and boxes, Coulomb friction, restitution, sleeping, a pin joint, joints between bodies
 * and buoyancy in water. It runs once when a scene is baked (physics-bake.ts); playback only reads the baked file.
 *
 * Why this exists instead of Rapier (the build plan's choice): Rapier's WebAssembly build cannot be fetched and pinned
 * in the environment this was written in. The baked file format (sim-file.ts) does not depend on the solver, so Rapier
 * can replace this file later without changing the format, the scene fields or any platform's replay code.
 *
 * Rules that keep it repeatable:
 *  - fixed time step, fixed iteration counts, fixed order of everything; no clock and no random numbers;
 *  - only + - * / and sqrt in the contact maths (all exactly rounded), so the same inputs give the same bytes
 *    on the same machine. (Different JavaScript engines may differ in the last bit of sin and cos; those are used
 *    only to build the starting pose. The baked file, not a re-run, is what other platforms replay.)
 *
 * Method: semi-implicit Euler for motion; contacts and the pin joint are solved with sequential impulses (12 passes,
 * warm-started from the previous step); friction uses the Coulomb cone; penetration is removed with a gentle
 * position push that adds no velocity. Contacts: sphere–sphere, sphere–box, and box–box by testing each box's
 * corners against the other (edge-on-edge crossings with no corner inside are not detected).
 */
import { quatMultiply } from "./frame-state.ts";
import { Joint } from "./physics-joints.ts";
import type { JointConfig } from "./physics-joints.ts";
import type { Vec3, Vec4 } from "./types.ts";

type Mat3 = number[]; // row-major 3 × 3

export type ShapeSpec = { type: "sphere"; radius: number } | { type: "box"; half: Vec3 };
export type BodyKind = "dynamic" | "static" | "kinematic";

export interface BodyConfig {
  id: string;
  kind: BodyKind;
  shape: ShapeSpec;
  /** Position of the shape's centre. */
  position: Vec3;
  quaternion: Vec4;
  velocity?: Vec3;
  angularVelocity?: Vec3;
  density: number;
  friction: number;
  restitution: number;
  /** Drag coefficient in a fluid. */
  drag: number;
}

export interface Fluid {
  density: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height of the surface at a point and time. */
  surface(x: number, z: number, time: number): number;
  /** The largest the surface can rise above its level (the wave height), for quick rejection. */
  maxWave: number;
}

export interface WorldOptions {
  gravity?: Vec3;
  fluids?: readonly Fluid[];
}

// ---- tuning (fixed: they are part of what makes a bake repeatable) ----------------------------------------------------

const ITERATIONS = 12;
const SLOP = 0.0005;
const PUSH = 0.2;
const MAX_PUSH = 0.2;
const RESTITUTION_THRESHOLD = 0.5;
const SLEEP_LINEAR = 0.05;
const SLEEP_ANGULAR = 0.1;
const SLEEP_SECONDS = 0.5;
const WAKE_LINEAR = 0.2;
const WAKE_ANGULAR = 0.5;
const MAX_SPEED = 400;
const PIN_BIAS = 0.2;
const BOX_SAMPLES: Vec3 = [5, 24, 5];
/** How many times the joints are solved in each of the ITERATIONS (a chain of joints needs more passes than a single contact). */
const JOINT_PASSES = 4;

// ---- small maths -------------------------------------------------------------------------------------------------------

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: Vec3): number => Math.sqrt(dot(a, a));
const ZERO: Vec3 = [0, 0, 0];
const ZERO_MAT: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];

export function quatToMat(q: Vec4): Mat3 {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy), 2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx), 2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy)];
}
const mulMV = (m: Mat3, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const mulMTV = (m: Mat3, v: Vec3): Vec3 => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
/** R · diag(d) · Rᵀ */
function sandwich(r: Mat3, d: Vec3): Mat3 {
  const out: number[] = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = r[i * 3] * d[0] * r[j * 3] + r[i * 3 + 1] * d[1] * r[j * 3 + 1] + r[i * 3 + 2] * d[2] * r[j * 3 + 2];
  return out;
}
const normalizeQ = (q: Vec4): Vec4 => {
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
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

// ---- bodies ----------------------------------------------------------------------------------------------------------

export class Body {
  readonly id: string;
  readonly index: number;
  readonly kind: BodyKind;
  readonly shape: ShapeSpec;
  readonly friction: number;
  readonly restitution: number;
  readonly drag: number;
  readonly density: number;
  readonly mass: number;
  readonly volume: number;
  readonly invMass: number;
  readonly invInertia: Vec3;
  readonly radius: number;
  p: Vec3;
  q: Vec4;
  v: Vec3;
  w: Vec3;
  R: Mat3;
  invIw: Mat3 = ZERO_MAT;
  /** The velocity this body had when the step began (before gravity), used to judge how hard an impact was. */
  vPre: Vec3 = [0, 0, 0];
  wPre: Vec3 = [0, 0, 0];
  asleep = false;
  sleepTime = 0;
  /** True while the body is moved by the solver this step. */
  mobile = false;
  pinned = false;
  inFluid = false;
  /** Where a kinematic body must be at the end of the next step. */
  target: { p: Vec3; q: Vec4 } | null = null;
  private samples: { local: Vec3; weight: number }[] = [];
  private sampleCell: Vec3 = [0, 0, 0];

  constructor(cfg: BodyConfig, index: number) {
    this.id = cfg.id;
    this.index = index;
    this.kind = cfg.kind;
    this.shape = cfg.shape;
    this.friction = cfg.friction;
    this.restitution = cfg.restitution;
    this.drag = cfg.drag;
    this.density = cfg.density;
    const s = cfg.shape;
    this.volume = s.type === "sphere" ? (4 / 3) * Math.PI * s.radius * s.radius * s.radius : 8 * s.half[0] * s.half[1] * s.half[2];
    this.radius = s.type === "sphere" ? s.radius : Math.sqrt(dot(s.half, s.half));
    this.mass = this.volume * cfg.density;
    const dynamic = cfg.kind === "dynamic" && this.mass > 0;
    this.invMass = dynamic ? 1 / this.mass : 0;
    if (!dynamic) this.invInertia = [0, 0, 0];
    else if (s.type === "sphere") {
      const i = 0.4 * this.mass * s.radius * s.radius;
      this.invInertia = [1 / i, 1 / i, 1 / i];
    } else {
      const [hx, hy, hz] = s.half;
      this.invInertia = [3 / (this.mass * (hy * hy + hz * hz)), 3 / (this.mass * (hx * hx + hz * hz)), 3 / (this.mass * (hx * hx + hy * hy))];
    }
    this.p = [...cfg.position] as Vec3;
    this.q = normalizeQ(cfg.quaternion);
    this.v = cfg.kind === "static" ? [0, 0, 0] : ([...(cfg.velocity ?? ZERO)] as Vec3);
    this.w = cfg.kind === "static" ? [0, 0, 0] : ([...(cfg.angularVelocity ?? ZERO)] as Vec3);
    this.R = quatToMat(this.q);
    this.refresh();
    if (s.type === "box" && cfg.kind === "dynamic") {
      const [nx, ny, nz] = BOX_SAMPLES;
      const cell: Vec3 = [(2 * s.half[0]) / nx, (2 * s.half[1]) / ny, (2 * s.half[2]) / nz];
      this.sampleCell = cell;
      const weight = this.volume / (nx * ny * nz);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) this.samples.push({ local: [-s.half[0] + (i + 0.5) * cell[0], -s.half[1] + (j + 0.5) * cell[1], -s.half[2] + (k + 0.5) * cell[2]], weight });
    }
  }

  /** Rebuild what depends on the orientation. */
  refresh(): void {
    this.R = quatToMat(this.q);
    this.invIw = this.invMass > 0 ? sandwich(this.R, this.invInertia) : ZERO_MAT;
  }

  /** The body's own centre-of-mass velocity of the point `r` from the centre. */
  pointVelocity(r: Vec3): Vec3 {
    return add(this.v, cross(this.w, r));
  }

  /** Buoyancy samples: world positions with the volume each stands for (boxes only). */
  get boxSamples(): readonly { local: Vec3; weight: number }[] {
    return this.samples;
  }
  get cell(): Vec3 {
    return this.sampleCell;
  }
}

// ---- contacts and joints -------------------------------------------------------------------------------------------------

interface Contact {
  a: Body;
  b: Body;
  /** Unit normal from a toward b. */
  n: Vec3;
  point: Vec3;
  depth: number;
  key: string;
  ra: Vec3;
  rb: Vec3;
  t1: Vec3;
  t2: Vec3;
  mn: number;
  m1: number;
  m2: number;
  rest: number;
  /** How far a fresh bounce must move the bodies apart to land where an exact bounce would have put them (-1: not a fresh bounce). */
  shift: number;
  mu: number;
  jn: number;
  j1: number;
  j2: number;
}

export interface PinConfig {
  body: Body;
  /** The fixed point in the world the body is pinned to. */
  worldAnchor: Vec3;
}
interface Pin {
  body: Body;
  localAnchor: Vec3;
  worldAnchor: Vec3;
}

const col = (R: Mat3, i: number): Vec3 => [R[i], R[3 + i], R[6 + i]];

/** Sutherland–Hodgman: keep the part of a convex polygon where dot(p, m) <= o. */
function clipPolygon(poly: Vec3[], m: Vec3, o: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = dot(p, m) - o;
    const dq = dot(q, m) - o;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) out.push(add(p, scl(sub(q, p), dp / (dp - dq))));
  }
  return out;
}

// ---- the world ---------------------------------------------------------------------------------------------------------

export class PhysicsWorld {
  readonly bodies: Body[] = [];
  /** Things worth telling the person (a body that blew up and was frozen, for example). */
  readonly notes: string[] = [];
  gravity: Vec3;
  private readonly fluids: readonly Fluid[];
  private pins: Pin[] = [];
  private joints: Joint[] = [];
  /** Pairs of bodies that never touch each other (a joint's two bodies, and any added with ignoreCollision). Empty in a world with no joints. */
  private ignored = new Set<number>();
  private warm = new Map<string, Vec3>();
  /** How many contacts the last step solved (for tests and statistics). */
  lastContactCount = 0;

  constructor(options: WorldOptions = {}) {
    this.gravity = options.gravity ?? [0, -9.80665, 0];
    this.fluids = options.fluids ?? [];
  }

  addBody(cfg: BodyConfig): Body {
    const body = new Body(cfg, this.bodies.length);
    this.bodies.push(body);
    return body;
  }

  /** Pins the point of `body` that is at `worldAnchor` right now, so the body can only swing about it. */
  addPin(cfg: PinConfig): void {
    const body = cfg.body;
    body.pinned = true;
    this.pins.push({ body, localAnchor: mulMTV(body.R, sub(cfg.worldAnchor, body.p)), worldAnchor: [...cfg.worldAnchor] as Vec3 });
  }

  /** Joins two bodies (see physics-joints.ts). The two bodies no longer collide with each other. */
  addJoint(cfg: JointConfig): Joint {
    const joint = new Joint(cfg);
    this.joints.push(joint);
    this.ignoreCollision(cfg.a, cfg.b);
    return joint;
  }

  /** Takes a joint out of the world (a hold that lets go). The two bodies it joined still ignore each other. */
  removeJoint(joint: Joint): void {
    const at = this.joints.indexOf(joint);
    if (at >= 0) this.joints.splice(at, 1);
  }

  get jointList(): readonly Joint[] {
    return this.joints;
  }

  /** Two bodies that overlap by design (neighbouring parts of a body) and must not push each other apart. */
  ignoreCollision(a: Body, b: Body): void {
    this.ignored.add(a.index < b.index ? a.index * 65536 + b.index : b.index * 65536 + a.index);
  }

  /** Advance by `dt` seconds; `time` is the scene time at the start of the step (water moves with it). */
  step(dt: number, time: number): void {
    const bodies = this.bodies;
    // 1. kinematic bodies move to where their animation says they will be
    for (const b of bodies) {
      if (b.kind !== "kinematic" || !b.target) continue;
      b.v = scl(sub(b.target.p, b.p), 1 / dt);
      const d = quatMultiply(b.target.q, [-b.q[0], -b.q[1], -b.q[2], b.q[3]]);
      const s = d[3] < 0 ? -1 : 1;
      const sinHalf = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
      if (sinHalf < 1e-12) b.w = [0, 0, 0];
      else {
        const angle = 2 * Math.atan2(sinHalf, d[3] * s);
        b.w = scl([d[0] * s, d[1] * s, d[2] * s], angle / sinHalf / dt);
      }
    }
    // the parts of a jointed body sleep and wake together
    for (const j of this.joints) {
      if (j.a.asleep !== j.b.asleep && j.a.kind === "dynamic" && j.b.kind === "dynamic") {
        this.wake(j.a);
        this.wake(j.b);
      }
    }
    for (const b of bodies) {
      b.mobile = b.kind === "dynamic" && !b.asleep && b.invMass > 0;
      b.vPre = b.v;
      b.wPre = b.w;
    }

    // 2. forces: gravity, buoyancy and drag
    for (const b of bodies) {
      if (!b.mobile) continue;
      b.v = add(b.v, scl(this.gravity, dt));
      b.inFluid = false;
      for (const f of this.fluids) this.applyFluid(b, f, time, dt);
    }

    // 3. contacts (a sleeping body is woken by something that arrives at it)
    const contacts = this.collide();
    for (const c of contacts) {
      const [a, b] = [c.a, c.b];
      if (a.asleep && this.arrives(b)) this.wake(a);
      else if (b.asleep && this.arrives(a)) this.wake(b);
    }
    for (const b of bodies) b.mobile = b.kind === "dynamic" && !b.asleep && b.invMass > 0;
    const live = contacts.filter((c) => c.a.mobile || c.b.mobile);
    this.lastContactCount = live.length;

    // 4. set up the solver, with warm starting
    const invM = (b: Body) => (b.mobile ? b.invMass : 0);
    const invI = (b: Body) => (b.mobile ? b.invIw : ZERO_MAT);
    const kDir = (c: Contact, d: Vec3): number => {
      const { a, b } = c;
      const wa = mulMV(invI(a), cross(c.ra, d));
      const wb = mulMV(invI(b), cross(c.rb, d));
      return invM(a) + invM(b) + dot(cross(wa, c.ra), d) + dot(cross(wb, c.rb), d);
    };
    const nextWarm = new Map<string, Vec3>();
    for (const c of live) {
      c.ra = sub(c.point, c.a.p);
      c.rb = sub(c.point, c.b.p);
      const axis: Vec3 = Math.abs(c.n[0]) < 0.57735 ? [1, 0, 0] : Math.abs(c.n[1]) < 0.57735 ? [0, 1, 0] : [0, 0, 1];
      const t1 = cross(c.n, axis);
      const l1 = length(t1);
      c.t1 = scl(t1, 1 / l1);
      c.t2 = cross(c.n, c.t1);
      c.mn = 1 / kDir(c, c.n);
      c.m1 = 1 / kDir(c, c.t1);
      c.m2 = 1 / kDir(c, c.t2);
      // How hard was the impact? The step moves a body with its end-of-step speed, so the speed it really had at the spot
      // it now occupies is half a step's gravity different (the integrator's "shadow" trajectory). From that exact
      // approach speed, wind back to the instant the surfaces met: the bodies overlap by `depth` only because they kept
      // moving for depth/speed seconds after touching. Done naively, a bouncing ball gains or loses a step's worth of
      // speed on every bounce.
      const pre = (body: Body, r: Vec3): Vec3 => add(body.vPre, cross(body.wPre, r));
      const accel = dot(sub(c.b.mobile ? this.gravity : ZERO, c.a.mobile ? this.gravity : ZERO), c.n);
      const approach = dot(sub(pre(c.b, c.rb), pre(c.a, c.ra)), c.n) + 0.5 * accel * dt;
      const sinceTouch = approach < -1e-9 ? Math.min(dt, c.depth / -approach) : 0;
      const atImpact = approach - accel * sinceTouch;
      c.rest = atImpact < -RESTITUTION_THRESHOLD ? -c.rest * atImpact : 0;
      const prior = this.warm.get(c.key);
      if (c.rest > 0 && !prior) {
        // The bounce happened `sinceTouch` before the step began, so by the end of the step gravity has acted on the
        // bounced body for that long plus one step. Ask the solver for the speed that leaves it with (on the shadow
        // trajectory), and afterwards move the bodies to where an exact bounce would have put them.
        const T = dt + sinceTouch;
        const speed = c.rest + accel * T - 0.5 * accel * dt;
        c.shift = c.rest * T + 0.5 * accel * T * T + c.depth - speed * dt;
        c.rest = Math.max(0, speed);
      }
      if (prior) {
        c.jn = Math.max(0, dot(prior, c.n));
        c.j1 = dot(prior, c.t1);
        c.j2 = dot(prior, c.t2);
        const max = c.mu * c.jn;
        const mag = Math.sqrt(c.j1 * c.j1 + c.j2 * c.j2);
        if (mag > max) {
          const k = mag > 0 ? max / mag : 0;
          c.j1 *= k;
          c.j2 *= k;
        }
        this.impulse(c, add(add(scl(c.n, c.jn), scl(c.t1, c.j1)), scl(c.t2, c.j2)));
      }
    }
    const pinData = this.pins.map((p) => this.preparePin(p));
    for (const j of this.joints) j.prepare(dt);

    // 5. solve
    for (let it = 0; it < ITERATIONS; it++) {
      for (let i = 0; i < pinData.length; i++) this.solvePin(this.pins[i], pinData[i], dt);
      for (let k = 0; k < JOINT_PASSES; k++) for (const j of this.joints) j.solve(dt);
      for (const c of live) {
        // friction first, limited by the normal impulse found so far; the normal is solved last so it has the final say
        const vr = sub(c.b.pointVelocity(c.rb), c.a.pointVelocity(c.ra));
        let n1 = c.j1 - dot(vr, c.t1) * c.m1;
        let n2 = c.j2 - dot(vr, c.t2) * c.m2;
        const max = c.mu * c.jn;
        const mag = Math.sqrt(n1 * n1 + n2 * n2);
        if (mag > max) {
          const k = mag > 0 ? max / mag : 0;
          n1 *= k;
          n2 *= k;
        }
        const d1 = n1 - c.j1;
        const d2 = n2 - c.j2;
        c.j1 = n1;
        c.j2 = n2;
        if (d1 !== 0 || d2 !== 0) this.impulse(c, add(scl(c.t1, d1), scl(c.t2, d2)));
        const vn = dot(sub(c.b.pointVelocity(c.rb), c.a.pointVelocity(c.ra)), c.n);
        const next = Math.max(0, c.jn + (c.rest - vn) * c.mn);
        const dn = next - c.jn;
        c.jn = next;
        if (dn !== 0) this.impulse(c, scl(c.n, dn));
      }
    }
    for (const c of live) nextWarm.set(c.key, add(add(scl(c.n, c.jn), scl(c.t1, c.j1)), scl(c.t2, c.j2)));
    this.warm = nextWarm;

    // 6. move
    for (const b of bodies) {
      if (b.kind === "static") continue;
      if (b.kind === "dynamic" && !b.mobile) continue;
      const speed = length(b.v);
      if (speed > MAX_SPEED) b.v = scl(b.v, MAX_SPEED / speed);
      const before = { p: b.p, q: b.q, v: b.v, w: b.w };
      b.p = add(b.p, scl(b.v, dt));
      const dq = quatMultiply([b.w[0], b.w[1], b.w[2], 0], b.q);
      b.q = normalizeQ([b.q[0] + 0.5 * dt * dq[0], b.q[1] + 0.5 * dt * dq[1], b.q[2] + 0.5 * dt * dq[2], b.q[3] + 0.5 * dt * dq[3]]);
      if (![...b.p, ...b.q, ...b.v, ...b.w].every(Number.isFinite)) {
        this.notes.push(`"${b.id}" became unstable and was held still.`);
        b.p = before.p;
        b.q = before.q;
        b.v = [0, 0, 0];
        b.w = [0, 0, 0];
        b.asleep = true;
      }
      b.refresh();
    }
    // 7a. a fresh bounce: put the bodies where an exact bounce would have left them (one correction per pair)
    const bounced = new Map<string, number>();
    for (const c of live) {
      if (c.shift < 0) continue;
      const pair = `${c.a.index}:${c.b.index}`;
      bounced.set(pair, Math.max(bounced.get(pair) ?? 0, c.shift));
    }
    for (const c of live) {
      const shift = bounced.get(`${c.a.index}:${c.b.index}`);
      if (shift === undefined || c.shift < 0) continue;
      bounced.delete(`${c.a.index}:${c.b.index}`);
      const ma = invM(c.a);
      const mb = invM(c.b);
      const total = ma + mb;
      const distance = Math.min(MAX_PUSH, shift);
      if (total > 0) {
        if (ma > 0) c.a.p = sub(c.a.p, scl(c.n, (distance * ma) / total));
        if (mb > 0) c.b.p = add(c.b.p, scl(c.n, (distance * mb) / total));
      }
    }
    for (const c of live) if (c.shift >= 0) c.depth = 0;

    // 7. remove overlap with a push that adds no speed
    for (const c of live) {
      const push = Math.min(MAX_PUSH, Math.max(0, c.depth - SLOP) * PUSH);
      if (push <= 0) continue;
      const ma = invM(c.a);
      const mb = invM(c.b);
      const total = ma + mb;
      if (total <= 0) continue;
      if (ma > 0) c.a.p = sub(c.a.p, scl(c.n, (push * ma) / total));
      if (mb > 0) c.b.p = add(c.b.p, scl(c.n, (push * mb) / total));
    }

    // 8. sleep
    this.updateSleep(live, dt);
  }

  /** Is this body moving enough to wake a sleeper it touches? A mover that is carried by its own animation wakes at any speed. */
  private arrives(b: Body): boolean {
    if (b.kind === "kinematic") return dot(b.v, b.v) > 1e-8 || dot(b.w, b.w) > 1e-8;
    return b.mobile && this.moving(b);
  }

  private moving(b: Body): boolean {
    return dot(b.v, b.v) > WAKE_LINEAR * WAKE_LINEAR || dot(b.w, b.w) > WAKE_ANGULAR * WAKE_ANGULAR;
  }

  private wake(b: Body): void {
    b.asleep = false;
    b.sleepTime = 0;
  }

  private impulse(c: Contact, P: Vec3): void {
    const { a, b } = c;
    if (a.mobile) {
      a.v = sub(a.v, scl(P, a.invMass));
      a.w = sub(a.w, mulMV(a.invIw, cross(c.ra, P)));
    }
    if (b.mobile) {
      b.v = add(b.v, scl(P, b.invMass));
      b.w = add(b.w, mulMV(b.invIw, cross(c.rb, P)));
    }
  }

  // ---- narrow phase --------------------------------------------------------------------------------------------------------

  private collide(): Contact[] {
    const bodies = this.bodies;
    const order = bodies.map((b) => b.index).sort((i, j) => bodies[i].p[0] - bodies[i].radius - (bodies[j].p[0] - bodies[j].radius) || i - j);
    const out: Contact[] = [];
    for (let oi = 0; oi < order.length; oi++) {
      const A = bodies[order[oi]];
      for (let oj = oi + 1; oj < order.length; oj++) {
        const B = bodies[order[oj]];
        if (B.p[0] - B.radius > A.p[0] + A.radius) break;
        const [a, b] = A.index < B.index ? [A, B] : [B, A];
        if (a.kind !== "dynamic" && b.kind !== "dynamic") continue; // two things that cannot be pushed never matter
        if (this.ignored.size > 0 && this.ignored.has(a.index * 65536 + b.index)) continue;
        // a pair matters only if one of them is awake, or a kinematic body that is moving (it can wake the other)
        const active = (x: Body) => (x.kind === "dynamic" && !x.asleep) || (x.kind === "kinematic" && this.arrives(x));
        if (!active(a) && !active(b)) continue;
        const d = sub(b.p, a.p);
        const reach = a.radius + b.radius;
        if (dot(d, d) >= reach * reach) continue;
        this.narrow(a, b, out);
      }
    }
    return out;
  }

  private make(a: Body, b: Body, n: Vec3, point: Vec3, depth: number, key: string): Contact {
    const mixed = Math.sqrt(a.friction * b.friction);
    return { a, b, n, point, depth, key: `${a.index}:${b.index}:${key}`, ra: ZERO, rb: ZERO, t1: ZERO, t2: ZERO, mn: 0, m1: 0, m2: 0, rest: Math.max(a.restitution, b.restitution), shift: -1, mu: mixed, jn: 0, j1: 0, j2: 0 };
  }

  private narrow(a: Body, b: Body, out: Contact[]): void {
    const sa = a.shape;
    const sb = b.shape;
    if (sa.type === "sphere" && sb.type === "sphere") {
      const d = sub(b.p, a.p);
      const dist = length(d);
      const depth = sa.radius + sb.radius - dist;
      if (depth <= 0) return;
      const n: Vec3 = dist > 1e-9 ? scl(d, 1 / dist) : [0, 1, 0];
      out.push(this.make(a, b, n, add(a.p, scl(n, sa.radius - depth / 2)), depth, "s"));
    } else if (sa.type === "sphere" && sb.type === "box") {
      const hit = this.sphereBox(a, b);
      if (hit) out.push(this.make(a, b, scl(hit.nFromBox, -1), hit.point, hit.depth, "s"));
    } else if (sa.type === "box" && sb.type === "sphere") {
      const hit = this.sphereBox(b, a);
      if (hit) out.push(this.make(a, b, hit.nFromBox, hit.point, hit.depth, "s"));
    } else {
      this.boxBox(a, b, out);
    }
  }

  /**
   * Box against box by the separating-axis test: the axis with the least overlap decides the contact. A face axis gives a
   * flat patch (the other box's nearest face clipped to this face, up to eight points); an edge crossing gives one point.
   * `a` and `b` are in body order and the normals point from `a` to `b`.
   */
  private boxBox(a: Body, b: Body, out: Contact[]): void {
    const ha = (a.shape as { half: Vec3 }).half;
    const hb = (b.shape as { half: Vec3 }).half;
    const A = [col(a.R, 0), col(a.R, 1), col(a.R, 2)];
    const B = [col(b.R, 0), col(b.R, 1), col(b.R, 2)];
    const d = sub(b.p, a.p);
    /** Overlap along a unit axis; zero or less means the boxes are apart there. */
    const overlap = (L: Vec3): number =>
      ha[0] * Math.abs(dot(A[0], L)) + ha[1] * Math.abs(dot(A[1], L)) + ha[2] * Math.abs(dot(A[2], L)) + hb[0] * Math.abs(dot(B[0], L)) + hb[1] * Math.abs(dot(B[1], L)) + hb[2] * Math.abs(dot(B[2], L)) - Math.abs(dot(d, L));

    let facePen = Infinity;
    let faceAxis = -1;
    for (let i = 0; i < 6; i++) {
      const pen = overlap(i < 3 ? A[i] : B[i - 3]);
      if (pen <= 0) return;
      if (pen < facePen) {
        facePen = pen;
        faceAxis = i;
      }
    }
    let edgePen = Infinity;
    let edgeI = -1;
    let edgeJ = -1;
    let edgeN: Vec3 = ZERO;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const c = cross(A[i], B[j]);
        const len = length(c);
        if (len < 1e-6) continue; // parallel edges: the face axes already cover this
        const L = scl(c, 1 / len);
        const pen = overlap(L);
        if (pen <= 0) return;
        if (pen < edgePen) {
          edgePen = pen;
          edgeI = i;
          edgeJ = j;
          edgeN = L;
        }
      }
    }

    // faces win unless an edge crossing is clearly the shallower way out (this keeps resting contacts steady)
    if (edgeI >= 0 && edgePen < 0.95 * facePen - 0.0005) {
      const n = dot(edgeN, d) < 0 ? scl(edgeN, -1) : edgeN;
      let pa = a.p;
      let pb = b.p;
      for (let m = 0; m < 3; m++) {
        if (m !== edgeI) pa = add(pa, scl(A[m], (dot(A[m], n) > 0 ? 1 : -1) * ha[m]));
        if (m !== edgeJ) pb = add(pb, scl(B[m], (dot(B[m], n) < 0 ? 1 : -1) * hb[m]));
      }
      const ea = A[edgeI];
      const eb = B[edgeJ];
      const r = sub(pa, pb);
      const bb = dot(ea, eb);
      const den = 1 - bb * bb;
      const s = (bb * dot(eb, r) - dot(ea, r)) / den;
      const t = (dot(eb, r) - bb * dot(ea, r)) / den;
      const point = scl(add(add(pa, scl(ea, s)), add(pb, scl(eb, t))), 0.5);
      out.push(this.make(a, b, n, point, edgePen, `e${edgeI}${edgeJ}`));
      return;
    }

    const refIsA = faceAxis < 3;
    const ref = refIsA ? a : b;
    const inc = refIsA ? b : a;
    const refAxes = refIsA ? A : B;
    const incAxes = refIsA ? B : A;
    const refHalf = refIsA ? ha : hb;
    const incHalf = refIsA ? hb : ha;
    const ri = refIsA ? faceAxis : faceAxis - 3;
    let nRef = refAxes[ri];
    if (dot(nRef, sub(inc.p, ref.p)) < 0) nRef = scl(nRef, -1); // out of the reference box, toward the other
    // the other box's face that looks most directly back at the reference face
    let best = 0;
    let bestDot = 0;
    for (let k = 0; k < 3; k++) {
      const dk = dot(incAxes[k], nRef);
      if (Math.abs(dk) > Math.abs(bestDot)) {
        best = k;
        bestDot = dk;
      }
    }
    const centre = add(inc.p, scl(incAxes[best], (bestDot > 0 ? -1 : 1) * incHalf[best]));
    const j = (best + 1) % 3;
    const k = (best + 2) % 3;
    const u = scl(incAxes[j], incHalf[j]);
    const v = scl(incAxes[k], incHalf[k]);
    let poly: Vec3[] = [add(add(centre, u), v), add(sub(centre, u), v), sub(sub(centre, u), v), sub(add(centre, u), v)];
    for (let m = 0; m < 3 && poly.length > 0; m++) {
      if (m === ri) continue;
      for (const sign of [1, -1]) {
        const plane = scl(refAxes[m], sign);
        poly = clipPolygon(poly, plane, refHalf[m] + dot(ref.p, plane));
      }
    }
    const faceCentre = add(ref.p, scl(nRef, refHalf[ri]));
    const n = refIsA ? nRef : scl(nRef, -1);
    poly.forEach((p, idx) => {
      const depth = -dot(sub(p, faceCentre), nRef);
      if (depth > 0) out.push(this.make(a, b, n, add(p, scl(nRef, depth / 2)), depth, `f${faceAxis}.${best}.${idx}`));
    });
  }

  /** Sphere against box. `nFromBox` points from the box toward the sphere. */
  private sphereBox(sphere: Body, box: Body): { nFromBox: Vec3; point: Vec3; depth: number } | null {
    const r = (sphere.shape as { radius: number }).radius;
    const h = (box.shape as { half: Vec3 }).half;
    const c = mulMTV(box.R, sub(sphere.p, box.p));
    const closest: Vec3 = [Math.max(-h[0], Math.min(h[0], c[0])), Math.max(-h[1], Math.min(h[1], c[1])), Math.max(-h[2], Math.min(h[2], c[2]))];
    const diff = sub(c, closest);
    const d2 = dot(diff, diff);
    if (d2 > r * r) return null;
    if (d2 > 1e-18) {
      const dist = Math.sqrt(d2);
      return { nFromBox: mulMV(box.R, scl(diff, 1 / dist)), point: add(box.p, mulMV(box.R, closest)), depth: r - dist };
    }
    // the centre is inside the box: leave by the nearest face
    const d: Vec3 = [h[0] - Math.abs(c[0]), h[1] - Math.abs(c[1]), h[2] - Math.abs(c[2])];
    let axis = 0;
    if (d[1] < d[axis]) axis = 1;
    if (d[2] < d[axis]) axis = 2;
    const nl: Vec3 = [0, 0, 0];
    nl[axis] = c[axis] < 0 ? -1 : 1;
    const onFace: Vec3 = [...c] as Vec3;
    onFace[axis] = nl[axis] * h[axis];
    return { nFromBox: mulMV(box.R, nl), point: add(box.p, mulMV(box.R, onFace)), depth: r + d[axis] };
  }

  // ---- water -------------------------------------------------------------------------------------------------------------

  private applyFluid(b: Body, f: Fluid, time: number, dt: number): void {
    const p = b.p;
    if (p[0] + b.radius < f.minX || p[0] - b.radius > f.maxX || p[2] + b.radius < f.minZ || p[2] - b.radius > f.maxZ) return;
    const g = -this.gravity[1];
    const centreSurface = f.surface(p[0], p[2], time);
    if (p[1] - b.radius > centreSurface + f.maxWave) return;
    let submerged = 0;
    let force: Vec3 = [0, 0, 0];
    let torque: Vec3 = [0, 0, 0];
    if (b.shape.type === "sphere") {
      const r = b.shape.radius;
      const inside = p[0] >= f.minX && p[0] <= f.maxX && p[2] >= f.minZ && p[2] <= f.maxZ;
      const depth = inside ? Math.max(0, Math.min(2 * r, centreSurface - (p[1] - r))) : 0;
      submerged = (Math.PI * depth * depth * (3 * r - depth)) / 3;
      force = [0, f.density * g * submerged, 0];
    } else {
      const cell = b.cell;
      // how tall one sample cell is along the world's up direction, so a tilted box still ramps in smoothly
      const cellUp = Math.abs(b.R[3]) * cell[0] + Math.abs(b.R[4]) * cell[1] + Math.abs(b.R[5]) * cell[2];
      for (const s of b.boxSamples) {
        const rel = mulMV(b.R, s.local);
        const x = p[0] + rel[0];
        const z = p[2] + rel[2];
        if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
        const y = p[1] + rel[1];
        const fraction = Math.max(0, Math.min(1, (f.surface(x, z, time) - (y - cellUp / 2)) / cellUp));
        if (fraction <= 0) continue;
        const volume = s.weight * fraction;
        submerged += volume;
        const fs: Vec3 = [0, f.density * g * volume, 0];
        force = add(force, fs);
        torque = add(torque, cross(rel, fs));
      }
    }
    if (submerged <= 0) return;
    b.inFluid = true;
    b.sleepTime = 0;
    const share = Math.min(1, submerged / b.volume);
    // drag opposes motion through the fluid; it is limited so one step can never reverse the motion
    const area = b.shape.type === "sphere" ? Math.PI * b.shape.radius * b.shape.radius : (4 * (b.shape.half[1] * b.shape.half[2] + b.shape.half[0] * b.shape.half[2] + b.shape.half[0] * b.shape.half[1])) / 3;
    const speed = length(b.v);
    let dragDv: Vec3 = [0, 0, 0];
    if (speed > 1e-9) {
      const decel = (0.5 * f.density * b.drag * area * share * speed * speed) / b.mass;
      dragDv = scl(b.v, -Math.min(decel * dt, speed) / speed);
    }
    b.v = add(add(b.v, scl(force, dt / b.mass)), dragDv);
    // A body that pierces the surface makes waves, and that carries away the energy of its bobbing (quadratic drag alone
    // would leave a floating body ringing for minutes). It is zero for a body fully under or fully out of the water, and
    // largest when half in; the rate scales with the body's own bobbing frequency √(g/size).
    const waveRate = 4 * share * (1 - share) * Math.sqrt(g / (2 * b.radius));
    b.v = scl(b.v, Math.max(0, 1 - waveRate * dt));
    // fluid also damps spin; a lighter body is damped faster (a simple model, not a derivation)
    b.w = add(b.w, mulMV(b.invIw, scl(torque, dt)));
    const spinDamping = Math.min(20, (2 * share * f.density) / b.density);
    b.w = scl(b.w, Math.max(0, 1 - spinDamping * dt));
  }

  // ---- pin joint ---------------------------------------------------------------------------------------------------------

  private preparePin(pin: Pin): { K: Mat3 | null; ra: Vec3 } {
    const b = pin.body;
    const ra = mulMV(b.R, pin.localAnchor);
    const S = skew(ra);
    const IS = matMul(b.invIw, S);
    const SIS = matMul(S, IS);
    // K = invMass * I - [r]x * invI * [r]x
    const K: Mat3 = [];
    for (let i = 0; i < 9; i++) K.push((i % 4 === 0 ? b.invMass : 0) - SIS[i]);
    return { K: inv3(K), ra };
  }

  private solvePin(pin: Pin, data: { K: Mat3 | null; ra: Vec3 }, dt: number): void {
    const b = pin.body;
    if (!data.K || !b.mobile) return;
    const ra = data.ra;
    const C = sub(add(b.p, ra), pin.worldAnchor);
    const cdot = add(b.v, cross(b.w, ra));
    const rhs = scl(add(cdot, scl(C, PIN_BIAS / dt)), -1);
    const P = mulMV(data.K, rhs);
    b.v = add(b.v, scl(P, b.invMass));
    b.w = add(b.w, mulMV(b.invIw, cross(ra, P)));
  }

  // ---- sleeping ---------------------------------------------------------------------------------------------------------

  private updateSleep(live: readonly Contact[], dt: number): void {
    const bodies = this.bodies;
    const parent = bodies.map((b) => b.index);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    const keepAwake = new Set<number>();
    for (const j of this.joints) {
      if (j.a.mobile && j.b.mobile) parent[find(j.a.index)] = find(j.b.index);
      if (j.driven) {
        keepAwake.add(j.a.index);
        keepAwake.add(j.b.index);
      }
    }
    for (const c of live) {
      const [a, b] = [c.a, c.b];
      if (a.mobile && b.mobile) parent[find(a.index)] = find(b.index);
      else {
        const other = a.mobile ? b : a;
        const mover = a.mobile ? a : b;
        if (other.kind === "kinematic" && this.arrives(other)) keepAwake.add(mover.index);
      }
    }
    const calm = (b: Body) => !b.pinned && !b.inFluid && !keepAwake.has(b.index) && dot(b.v, b.v) < SLEEP_LINEAR * SLEEP_LINEAR && dot(b.w, b.w) < SLEEP_ANGULAR * SLEEP_ANGULAR;
    const islandTime = new Map<number, number>();
    for (const b of bodies) {
      if (!b.mobile) continue;
      b.sleepTime = calm(b) ? b.sleepTime + dt : 0;
      const root = find(b.index);
      islandTime.set(root, Math.min(islandTime.get(root) ?? Infinity, b.sleepTime));
    }
    for (const b of bodies) {
      if (!b.mobile) continue;
      if ((islandTime.get(find(b.index)) ?? 0) >= SLEEP_SECONDS) {
        b.asleep = true;
        b.v = [0, 0, 0];
        b.w = [0, 0, 0];
      }
    }
  }
}
