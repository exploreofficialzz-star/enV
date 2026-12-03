/**
 * Checks for the joints of the rigid-body solver. As in physics-solver.test.ts, every expected number comes from a formula or a
 * plain statement ("a hinge turns only about its axis"), not from a snapshot.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { relativeTurn, swingTwist } from "./physics-joints.ts";
import type { Joint } from "./physics-joints.ts";
import { PhysicsWorld } from "./physics-solver.ts";
import type { Body, BodyConfig } from "./physics-solver.ts";
import type { Vec3, Vec4 } from "./types.ts";

const DT = 1 / 240;
const IDENTITY: Vec4 = [0, 0, 0, 1];

const qMul = (a: Vec4, b: Vec4): Vec4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const turnAbout = (axis: 0 | 1 | 2, angle: number): Vec4 => {
  const q: Vec4 = [0, 0, 0, Math.cos(angle / 2)];
  q[axis] = Math.sin(angle / 2);
  return q;
};
const near = (actual: number, expected: number, tolerance: number, what: string) => assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: expected ${expected} ± ${tolerance}, got ${actual}`);

/** A box of water-like density (1000 kg/m³), like a limb. */
function limb(id: string, position: Vec3, half: Vec3, extra: Partial<BodyConfig> = {}): BodyConfig {
  return { id, kind: "dynamic", shape: { type: "box", half }, position, quaternion: IDENTITY, density: 1000, friction: 0.6, restitution: 0, drag: 1, ...extra };
}
const slab = (id: string, position: Vec3, half: Vec3): BodyConfig => limb(id, position, half, { kind: "static" });
const floor = () => slab("floor", [0, -1, 0], [50, 1, 50]);
const NO_GRAVITY: Vec3 = [0, 0, 0];

function run(world: PhysicsWorld, seconds: number, each?: (t: number) => void): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    world.step(DT, i * DT);
    each?.((i + 1) * DT);
  }
}

describe("joint maths", () => {
  it("a turn is split into twist about X and swing about Y and Z, and the pieces come back", () => {
    let seed = 5;
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
    for (let i = 0; i < 300; i++) {
      const twist = next() * 5;
      const sy = next() * 2;
      const sz = next() * 2;
      const angle = Math.hypot(sy, sz);
      const k = Math.sin(angle / 2) / angle;
      const swing: Vec4 = [0, sy * k, sz * k, Math.cos(angle / 2)];
      const q = qMul(swing, turnAbout(0, twist));
      const r = swingTwist(q[3] < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q);
      near(r.swingY, sy, 1e-9, `swing Y ${i}`);
      near(r.swingZ, sz, 1e-9, `swing Z ${i}`);
      near(Math.cos(r.twist), Math.cos(twist), 1e-9, `twist ${i}`);
      near(Math.sin(r.twist), Math.sin(twist), 1e-9, `twist ${i}`);
    }
    assert.deepEqual(swingTwist([0, 0, 0, 1]), { twist: 0, swingY: 0, swingZ: 0 });
  });

  it("the turn between two frames is the identity when they point the same way, whatever the bodies' own turns", () => {
    const qa = qMul(turnAbout(1, 0.7), turnAbout(0, -0.3));
    const frameA = turnAbout(2, 0.4);
    // body B turned so that its frame lands exactly on A's
    const frameB = turnAbout(0, 1.1);
    const world = qMul(qa, frameA);
    const qb = qMul(world, [-frameB[0], -frameB[1], -frameB[2], frameB[3]]);
    const r = relativeTurn(qa, frameA, qb, frameB);
    near(r[0], 0, 1e-12, "x");
    near(r[1], 0, 1e-12, "y");
    near(r[2], 0, 1e-12, "z");
    near(r[3], 1, 1e-12, "w");
  });
});

describe("a joint holds two bodies at one point", () => {
  it("a rod hanging from a fixed point swings, stays attached, and never rises above where it started", () => {
    const world = new PhysicsWorld();
    const anchor = world.addBody(slab("anchor", [0, 3, 0], [0.05, 0.05, 0.05]));
    const rod = world.addBody(limb("rod", [0.5, 3, 0], [0.5, 0.04, 0.04]));
    const joint = world.addJoint({ a: anchor, b: rod, worldAnchor: [0, 3, 0], frameA: IDENTITY, frameB: IDENTITY });
    let drift = 0;
    let highest = -Infinity;
    let lowest = Infinity;
    run(world, 4, () => {
      drift = Math.max(drift, joint.separation());
      highest = Math.max(highest, rod.p[1]);
      lowest = Math.min(lowest, rod.p[1]);
    });
    assert.ok(drift < 0.002, `the joint came apart by ${drift} m`);
    assert.ok(highest < 3.01, `the rod gained height: ${highest}`);
    assert.ok(lowest < 2.55, `the rod swung down to the bottom (centre ${lowest} of 2.5)`);
  });

  it("a chain of four links falling from a fixed point stays together", () => {
    const world = new PhysicsWorld();
    let prev: Body = world.addBody(slab("anchor", [0, 4, 0], [0.05, 0.05, 0.05]));
    const joints: Joint[] = [];
    for (let i = 0; i < 4; i++) {
      const link = world.addBody(limb(`link${i}`, [0.3 + 0.6 * i, 4, 0], [0.3, 0.04, 0.04]));
      joints.push(world.addJoint({ a: prev, b: link, worldAnchor: [0.6 * i, 4, 0], frameA: IDENTITY, frameB: IDENTITY }));
      prev = link;
    }
    let drift = 0;
    run(world, 3, () => {
      for (const j of joints) drift = Math.max(drift, j.separation());
    });
    assert.ok(drift < 0.01, `a link came ${drift} m away from its neighbour`);
  });

  it("two free bodies joined at a point share their motion: the pair's centre of mass falls like a single body", () => {
    const world = new PhysicsWorld();
    const a = world.addBody(limb("a", [0, 5, 0], [0.3, 0.1, 0.1]));
    const b = world.addBody(limb("b", [0.6, 5, 0], [0.3, 0.1, 0.1]));
    world.addJoint({ a, b, worldAnchor: [0.3, 5, 0], frameA: IDENTITY, frameB: IDENTITY });
    run(world, 0.5);
    // the two have equal mass, so the centre of mass is the middle; it falls 0.5 g t² (the solver's own stepping adds half a step: 0.5 g t (t + dt))
    const centre = (a.p[1] + b.p[1]) / 2;
    near(centre, 5 - 0.5 * 9.80665 * 0.5 * (0.5 + DT), 0.002, "centre of mass height");
  });
});

describe("limits", () => {
  it("a hinge (swing locked) turns about its axis only, even when pushed sideways", () => {
    const world = new PhysicsWorld();
    const anchor = world.addBody(slab("anchor", [0, 3, 0], [0.05, 0.05, 0.05]));
    // the rod lies along +Y of the joint frame... here it hangs out along +Z and may swing about X only
    const rod = world.addBody(limb("rod", [0, 3, 0.4], [0.04, 0.04, 0.4], { angularVelocity: [0, 4, 0] }));
    const joint = world.addJoint({ a: anchor, b: rod, worldAnchor: [0, 3, 0], frameA: IDENTITY, frameB: IDENTITY, swingY: [0, 0], swingZ: [0, 0] });
    let worst = 0;
    let travel = 0;
    run(world, 2, () => {
      const s = swingTwist(joint.turn());
      worst = Math.max(worst, Math.abs(s.swingY), Math.abs(s.swingZ));
      travel = Math.max(travel, Math.abs(s.twist));
    });
    assert.ok(worst < 0.03, `the locked swing moved by ${worst} rad`);
    assert.ok(travel > 0.5, `the twist (the hinge's own turn) should move freely, it moved ${travel}`);
  });

  it("a twist range stops the twist at its ends", () => {
    const world = new PhysicsWorld({ gravity: NO_GRAVITY });
    const anchor = world.addBody(slab("anchor", [0, 0, 0], [0.05, 0.05, 0.05]));
    const rod = world.addBody(limb("rod", [0.4, 0, 0], [0.4, 0.05, 0.05], { angularVelocity: [6, 0, 0] }));
    const joint = world.addJoint({ a: anchor, b: rod, worldAnchor: [0, 0, 0], frameA: IDENTITY, frameB: IDENTITY, twist: [-0.5, 0.5] });
    let high = -Infinity;
    let low = Infinity;
    run(world, 2, () => {
      const t = swingTwist(joint.turn()).twist;
      high = Math.max(high, t);
      low = Math.min(low, t);
    });
    assert.ok(high < 0.55, `twisted to ${high}`);
    assert.ok(high > 0.4, `it should reach the limit, reached ${high}`);
    assert.ok(low > -0.55, `twisted to ${low}`);
    // and spun the other way
    const world2 = new PhysicsWorld({ gravity: NO_GRAVITY });
    const a2 = world2.addBody(slab("anchor", [0, 0, 0], [0.05, 0.05, 0.05]));
    const r2 = world2.addBody(limb("rod", [0.4, 0, 0], [0.4, 0.05, 0.05], { angularVelocity: [-6, 0, 0] }));
    const j2 = world2.addJoint({ a: a2, b: r2, worldAnchor: [0, 0, 0], frameA: IDENTITY, frameB: IDENTITY, twist: [-0.5, 0.5] });
    let low2 = Infinity;
    run(world2, 2, () => (low2 = Math.min(low2, swingTwist(j2.turn()).twist)));
    assert.ok(low2 > -0.55 && low2 < -0.4, `spun the other way to ${low2}`);
  });

  it("a swing limit holds a rod up against gravity at the limit, and without it the rod falls much further", () => {
    const drop = (limit: [number, number] | undefined) => {
      const world = new PhysicsWorld();
      const anchor = world.addBody(slab("anchor", [0, 3, 0], [0.05, 0.05, 0.05]));
      const rod = world.addBody(limb("rod", [0.4, 3, 0], [0.4, 0.04, 0.04]));
      const joint = world.addJoint({ a: anchor, b: rod, worldAnchor: [0, 3, 0], frameA: IDENTITY, frameB: IDENTITY, ...(limit ? { swingZ: limit } : {}), swingY: [0, 0], twist: [0, 0] });
      let end = 0;
      run(world, 2.5, () => (end = swingTwist(joint.turn()).swingZ));
      return end;
    };
    // gravity turns the rod about -Z; it stops at the limit
    const held = drop([-0.7, 0.3]);
    near(held, -0.7, 0.05, "rod resting on its limit");
    const free = drop(undefined);
    assert.ok(Math.abs(free) > 1.2, `with no limit it hangs well past 0.7 rad: ${free}`);
  });

  it("limits on both sides: pushed up past the top it stops there too", () => {
    const world = new PhysicsWorld({ gravity: NO_GRAVITY });
    const anchor = world.addBody(slab("anchor", [0, 0, 0], [0.05, 0.05, 0.05]));
    const rod = world.addBody(limb("rod", [0.4, 0, 0], [0.4, 0.04, 0.04], { angularVelocity: [0, 0, 5] }));
    const joint = world.addJoint({ a: anchor, b: rod, worldAnchor: [0, 0, 0], frameA: IDENTITY, frameB: IDENTITY, swingZ: [-0.7, 0.3], swingY: [0, 0], twist: [0, 0] });
    let top = -Infinity;
    run(world, 1.5, () => (top = Math.max(top, swingTwist(joint.turn()).swingZ)));
    assert.ok(top < 0.35 && top > 0.2, `stopped at ${top}`);
  });
});

describe("limits and joints from a bad start", () => {
  it("a rod that starts far past its limit is brought back inside it, gently (the push back is capped in speed)", () => {
    const world = new PhysicsWorld({ gravity: NO_GRAVITY });
    const anchor = world.addBody(slab("anchor", [0, 0, 0], [0.05, 0.05, 0.05]));
    // the rod starts turned 1.4 rad about Z, with the limit at 0.3
    const start = turnAbout(2, 1.4);
    const rod = world.addBody(limb("rod", [0.4 * Math.cos(1.4), 0.4 * Math.sin(1.4), 0], [0.4, 0.04, 0.04], { quaternion: start }));
    const joint = world.addJoint({ a: anchor, b: rod, worldAnchor: [0, 0, 0], frameA: IDENTITY, frameB: IDENTITY, swingZ: [-0.7, 0.3], swingY: [0, 0], twist: [0, 0] });
    let fastest = 0;
    run(world, 1.5, () => (fastest = Math.max(fastest, Math.hypot(...rod.w))));
    near(swingTwist(joint.turn()).swingZ, 0.3, 0.05, "back at the limit");
    assert.ok(fastest < 9, `it was flung back at ${fastest} rad/s`);
  });

  it("a joint at a point off the centre of a turned body is attached from the first step (bodies need not start upright)", () => {
    const world = new PhysicsWorld();
    const a = world.addBody(limb("a", [1, 3, 2], [0.3, 0.1, 0.2], { quaternion: qMul(turnAbout(1, 0.7), turnAbout(0, 0.4)) }));
    const b = world.addBody(limb("b", [1.6, 2.8, 2.3], [0.3, 0.1, 0.1], { quaternion: qMul(turnAbout(2, -0.5), turnAbout(1, 1.1)) }));
    const joint = world.addJoint({ a, b, worldAnchor: [1.3, 2.9, 2.1], frameA: IDENTITY, frameB: IDENTITY });
    near(joint.separation(), 0, 1e-12, "at the start");
    let drift = 0;
    run(world, 1.5, () => (drift = Math.max(drift, joint.separation())));
    assert.ok(drift < 0.003, `the joint came apart by ${drift}`);
  });

  it("a locked swing resists a push either way, about either axis", () => {
    for (const spin of [[0, 4, 0], [0, -4, 0], [0, 0, 4], [0, 0, -4]] as Vec3[]) {
      const world = new PhysicsWorld({ gravity: NO_GRAVITY });
      const anchor = world.addBody(slab("anchor", [0, 0, 0], [0.05, 0.05, 0.05]));
      const rod = world.addBody(limb("rod", [0.4, 0, 0], [0.4, 0.04, 0.04], { angularVelocity: spin }));
      const joint = world.addJoint({ a: anchor, b: rod, worldAnchor: [0, 0, 0], frameA: IDENTITY, frameB: IDENTITY, swingY: [0, 0], swingZ: [0, 0], twist: [-1, 1] });
      let worst = 0;
      run(world, 1, () => {
        const t = swingTwist(joint.turn());
        worst = Math.max(worst, Math.abs(t.swingY), Math.abs(t.swingZ));
      });
      assert.ok(worst < 0.03, `pushed with ${spin}, the swing reached ${worst}`);
    }
  });
});

describe("motors", () => {
  /** A rod out along +X from a fixed point, held by a motor that wants it turned `target` radians about Z. */
  function motorRod(target: number, maxTorque: number, extra: { friction?: number; gain?: number } = {}) {
    const world = new PhysicsWorld();
    const anchor = world.addBody(slab("anchor", [0, 3, 0], [0.05, 0.05, 0.05]));
    const rod = world.addBody(limb("rod", [0.4, 3, 0], [0.4, 0.04, 0.04]));
    const joint = world.addJoint({ a: anchor, b: rod, worldAnchor: [0, 3, 0], frameA: IDENTITY, frameB: IDENTITY, swingY: [0, 0], twist: [0, 0], friction: extra.friction });
    joint.motor = { orientation: turnAbout(2, target), maxTorque, gain: extra.gain ?? 20, maxSpeed: 8 };
    return { world, rod, joint };
  }

  it("a strong motor takes a rod to the angle it is told, against gravity, and holds it there", () => {
    for (const target of [0.6, 0, -0.5]) {
      const { world, joint } = motorRod(target, 400);
      run(world, 2);
      near(swingTwist(joint.turn()).swingZ, target, 0.03, `target ${target}`);
    }
  });

  it("a weak motor cannot hold the rod up (it needs about m·g·L/2 = 25 N·m at the level), a strong one can", () => {
    const weak = motorRod(0, 5);
    run(weak.world, 2);
    assert.ok(swingTwist(weak.joint.turn()).swingZ < -0.2, `the weak motor held it at ${swingTwist(weak.joint.turn()).swingZ}`);
    const strong = motorRod(0, 80);
    run(strong.world, 2);
    near(swingTwist(strong.joint.turn()).swingZ, 0, 0.03, "strong motor");
  });

  it("a motor of strength 0 is a free joint: the rod drops as if there were none", () => {
    const off = motorRod(0.6, 0);
    let lowest = 0;
    run(off.world, 1.5, () => (lowest = Math.min(lowest, swingTwist(off.joint.turn()).swingZ)));
    assert.ok(lowest < -1.4, `it should swing down to hang (about -1.57): ${lowest}`);
    assert.equal(off.joint.driven, false);
  });

  it("joint friction holds a rod that gravity alone would swing down", () => {
    const stiff = motorRod(0, 0, { friction: 100 });
    stiff.joint.motor = null;
    run(stiff.world, 2);
    assert.ok(swingTwist(stiff.joint.turn()).swingZ > -0.05, `friction held it at ${swingTwist(stiff.joint.turn()).swingZ}`);
    const loose = motorRod(0, 0, { friction: 1 });
    loose.joint.motor = null;
    run(loose.world, 2);
    assert.ok(swingTwist(loose.joint.turn()).swingZ < -0.8, `light friction should let it drop: ${swingTwist(loose.joint.turn()).swingZ}`);
  });

  it("a motor changes no angular momentum of the pair (what it gives one body it takes from the other)", () => {
    const world = new PhysicsWorld({ gravity: NO_GRAVITY });
    const a = world.addBody(limb("a", [-0.2, 0, 0], [0.2, 0.05, 0.05]));
    const b = world.addBody(limb("b", [0.2, 0, 0], [0.2, 0.08, 0.05]));
    const joint = world.addJoint({ a, b, worldAnchor: [0, 0, 0], frameA: IDENTITY, frameB: IDENTITY, swingY: [0, 0], twist: [0, 0] });
    joint.motor = { orientation: turnAbout(2, 0.8), maxTorque: 60, gain: 10, maxSpeed: 4 };
    const momentum = (): Vec3 => {
      const total: Vec3 = [0, 0, 0];
      for (const x of [a, b]) {
        const inertia = x.invInertia.map((v) => 1 / v);
        const R = x.R;
        // I_world · w = R diag(I) Rᵀ w
        const local: Vec3 = [R[0] * x.w[0] + R[3] * x.w[1] + R[6] * x.w[2], R[1] * x.w[0] + R[4] * x.w[1] + R[7] * x.w[2], R[2] * x.w[0] + R[5] * x.w[1] + R[8] * x.w[2]];
        const scaled: Vec3 = [inertia[0]! * local[0], inertia[1]! * local[1], inertia[2]! * local[2]];
        const spin: Vec3 = [R[0] * scaled[0] + R[1] * scaled[1] + R[2] * scaled[2], R[3] * scaled[0] + R[4] * scaled[1] + R[5] * scaled[2], R[6] * scaled[0] + R[7] * scaled[1] + R[8] * scaled[2]];
        const orbit: Vec3 = [x.p[1] * x.v[2] - x.p[2] * x.v[1], x.p[2] * x.v[0] - x.p[0] * x.v[2], x.p[0] * x.v[1] - x.p[1] * x.v[0]];
        for (let i = 0; i < 3; i++) total[i] = total[i]! + spin[i]! + x.mass * orbit[i]!;
      }
      return total;
    };
    let worst = 0;
    let moved = 0;
    run(world, 0.6, () => {
      worst = Math.max(worst, Math.hypot(...momentum()));
      moved = Math.max(moved, Math.abs(b.w[2]));
    });
    assert.ok(moved > 0.5, "the motor really moved the body");
    assert.ok(worst < 0.15, `angular momentum of the pair reached ${worst} (the motor adds none; the joint's own correction adds a little)`);
  });

  it("a motor drives the child body and turns the parent the other way (equal and opposite)", () => {
    const world = new PhysicsWorld({ gravity: NO_GRAVITY });
    const a = world.addBody(limb("a", [-0.2, 0, 0], [0.2, 0.05, 0.05]));
    const b = world.addBody(limb("b", [0.2, 0, 0], [0.2, 0.05, 0.05]));
    const joint = world.addJoint({ a, b, worldAnchor: [0, 0, 0], frameA: IDENTITY, frameB: IDENTITY, swingY: [0, 0], twist: [0, 0] });
    joint.motor = { orientation: turnAbout(2, 0.5), maxTorque: 50, gain: 10, maxSpeed: 4 };
    // the bodies have the same mass and shape, so the angular momentum about the joint stays zero: b turns up by as much as a turns down about their centres
    run(world, 0.1);
    assert.ok(b.w[2] > 0 && a.w[2] < 0, `b turns ${b.w[2]} and a turns ${a.w[2]}`);
  });
});

describe("a jointed body as a whole", () => {
  it("connected bodies do not collide with each other; unconnected ones still do; ignoreCollision adds more pairs", () => {
    const build = (joined: boolean, ignored: boolean, reversed = false) => {
      const world = new PhysicsWorld({ gravity: NO_GRAVITY });
      const a = world.addBody(limb("a", [0, 0, 0], [0.3, 0.1, 0.1]));
      const b = world.addBody(limb("b", [0.4, 0, 0], [0.3, 0.1, 0.1])); // overlaps a by 0.2
      if (joined) world.addJoint({ a, b, worldAnchor: [0.2, 0, 0], frameA: IDENTITY, frameB: IDENTITY });
      if (ignored) (reversed ? world.ignoreCollision(b, a) : world.ignoreCollision(a, b));
      world.step(DT, 0);
      return world.lastContactCount;
    };
    assert.ok(build(false, false) > 0, "overlapping unconnected bodies touch");
    assert.equal(build(true, false), 0, "a joint's two bodies do not");
    assert.equal(build(false, true), 0, "ignoreCollision works without a joint");
    assert.equal(build(false, true, true), 0, "and whichever order the two bodies are named in");
  });

  it("the same setup twice gives the same numbers to the last bit", () => {
    const make = () => {
      const world = new PhysicsWorld();
      world.addBody(floor());
      let prev: Body = world.addBody(limb("hip", [0, 1.2, 0], [0.12, 0.08, 0.08], { angularVelocity: [0.4, 0.3, -0.2] }));
      for (let i = 0; i < 3; i++) {
        const next = world.addBody(limb(`seg${i}`, [0, 1.2 - 0.3 - 0.4 * i, 0], [0.05, 0.2, 0.05]));
        const j = world.addJoint({ a: prev, b: next, worldAnchor: [0, 1.2 - 0.1 - 0.4 * i, 0], frameA: IDENTITY, frameB: IDENTITY, swingZ: [-1, 1], swingY: [-1, 1], twist: [-0.5, 0.5] });
        if (i === 1) j.motor = { orientation: turnAbout(0, 0.3), maxTorque: 20, gain: 8, maxSpeed: 4 };
        prev = next;
      }
      run(world, 2);
      return JSON.stringify(world.bodies.map((b) => [b.p, b.q, b.v, b.w]));
    };
    assert.equal(make(), make());
  });

  it("a limp jointed body dropped on the floor stays finite, stays attached, rests above the floor, and falls asleep as one", () => {
    const world = new PhysicsWorld();
    world.addBody(floor());
    const parts: Body[] = [];
    const top = 2.5; // the hip's height; the four segments hang 1.6 m below it, so the lowest starts 0.9 m up
    let prev: Body = world.addBody(limb("hip", [0, top, 0], [0.12, 0.08, 0.08], { angularVelocity: [1.5, 0, 0.5] }));
    parts.push(prev);
    const joints: Joint[] = [];
    for (let i = 0; i < 4; i++) {
      const next = world.addBody(limb(`seg${i}`, [0, top - 0.25 - 0.4 * i, 0], [0.05, 0.2, 0.05]));
      joints.push(world.addJoint({ a: prev, b: next, worldAnchor: [0, top - 0.08 - 0.4 * i, 0], frameA: IDENTITY, frameB: IDENTITY, swingY: [-1.2, 1.2], swingZ: [-1.2, 1.2], twist: [-0.6, 0.6], friction: 0.5 }));
      parts.push(next);
      prev = next;
    }
    let drift = 0;
    run(world, 8, () => {
      for (const j of joints) drift = Math.max(drift, j.separation());
    });
    for (const b of parts) {
      assert.ok([...b.p, ...b.q, ...b.v].every(Number.isFinite), `${b.id} went non-finite`);
      assert.ok(b.p[1] > -0.05, `${b.id} sank through the floor: ${b.p[1]}`);
    }
    assert.ok(drift < 0.03, `a joint came ${drift} m apart`);
    assert.ok(parts.every((b) => b.asleep), `asleep: ${parts.map((b) => b.asleep)}`);
  });

  it("parts of a jointed body wake together", () => {
    const world = new PhysicsWorld({ gravity: NO_GRAVITY });
    const a = world.addBody(limb("a", [0, 0, 0], [0.2, 0.05, 0.05]));
    const b = world.addBody(limb("b", [0.4, 0, 0], [0.2, 0.05, 0.05]));
    const c = world.addBody(limb("c", [0.8, 0, 0], [0.2, 0.05, 0.05]));
    world.addJoint({ a, b, worldAnchor: [0.2, 0, 0], frameA: IDENTITY, frameB: IDENTITY });
    world.addJoint({ a: b, b: c, worldAnchor: [0.6, 0, 0], frameA: IDENTITY, frameB: IDENTITY });
    run(world, 1);
    assert.ok(a.asleep && b.asleep && c.asleep, "a body with nothing happening to it sleeps");
    a.asleep = false;
    world.step(DT, 0);
    assert.ok(!b.asleep && !c.asleep, "waking one wakes the rest");
  });

  it("a driven joint keeps its bodies awake", () => {
    const world = new PhysicsWorld({ gravity: NO_GRAVITY });
    const a = world.addBody(limb("a", [0, 0, 0], [0.2, 0.05, 0.05]));
    const b = world.addBody(limb("b", [0.4, 0, 0], [0.2, 0.05, 0.05]));
    const j = world.addJoint({ a, b, worldAnchor: [0.2, 0, 0], frameA: IDENTITY, frameB: IDENTITY });
    j.motor = { orientation: IDENTITY, maxTorque: 10, gain: 5, maxSpeed: 2 };
    run(world, 2);
    assert.ok(!a.asleep && !b.asleep, "a body being driven does not fall asleep");
    j.motor = null;
    run(world, 2);
    assert.ok(a.asleep && b.asleep, "and sleeps once the motor is off");
  });

  it("a hand held by a kinematic body follows it", () => {
    const world = new PhysicsWorld();
    const holder = world.addBody(limb("holder", [0, 2, 0], [0.05, 0.05, 0.05], { kind: "kinematic" }));
    const hand = world.addBody(limb("hand", [0.15, 2, 0], [0.15, 0.04, 0.04]));
    const joint = world.addJoint({ a: holder, b: hand, worldAnchor: [0, 2, 0], frameA: IDENTITY, frameB: IDENTITY });
    joint.motor = { orientation: IDENTITY, maxTorque: 200, gain: 20, maxSpeed: 8 };
    let drift = 0;
    run(world, 1.5, (t) => {
      holder.target = { p: [t * 1.0, 2, 0], q: IDENTITY };
      drift = Math.max(drift, joint.separation());
    });
    assert.ok(drift < 0.01, `the hand lagged by ${drift} m`);
    near(hand.p[0], 1.5 + 0.15, 0.1, "hand position");
    near(hand.p[1], 2, 0.05, "hand held level by the motor");
  });
});
