/**
 * Checks for the simulated body. The body is built on a synthetic rig (humanoid-fixture.ts) so the tests need no downloaded model; the same
 * code was also run on a real, downloaded body (see the notes), which is not bundled. Expected numbers come from a statement ("a knee
 * does not bend backwards", "the masses add up to the person's mass") or from the engine's own clips, not from a snapshot of the output.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CLIP_NAMES, CLIP_PERIOD, poseFor } from "./character-poses.ts";
import { poseHumanoid, prepareHumanoid, quatAxisAngle, quatInv, quatMul, quatRotate } from "./humanoid-retarget.ts";
import type { Humanoid, HumanoidPose, Quat } from "./humanoid-retarget.ts";
import { NAME_SETS, makeRig } from "./humanoid-fixture.ts";
import type { RigOptions } from "./humanoid-fixture.ts";
import { Ragdoll, boxesTouch, limitTurn, planRagdoll, turnVector } from "./physics-ragdoll.ts";
import type { RagdollOptions } from "./physics-ragdoll.ts";
import { relativeTurn, swingTwist } from "./physics-joints.ts";
import { PhysicsWorld } from "./physics-solver.ts";
import type { V3 } from "./generator-figure.ts";
import type { Vec4 } from "./types.ts";

const DT = 1 / 240;
const DEG = Math.PI / 180;
const len = (a: readonly number[]) => Math.hypot(a[0] as number, a[1] as number, a[2] as number);
const sub = (a: readonly number[], b: readonly number[]): V3 => [(a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number), (a[2] as number) - (b[2] as number)];
const dot = (a: readonly number[], b: readonly number[]) => (a[0] as number) * (b[0] as number) + (a[1] as number) * (b[1] as number) + (a[2] as number) * (b[2] as number);
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angleBetween = (a: V3, b: V3) => Math.atan2(len(cross(a, b)), dot(a, b));
const near = (actual: number, expected: number, tolerance: number, what: string) => assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: expected ${expected} ± ${tolerance}, got ${actual}`);
const q4 = (q: Quat): Vec4 => [q[0], q[1], q[2], q[3]];

function humanoid(o: RigOptions = {}): Humanoid {
  const r = prepareHumanoid(makeRig(o).bind);
  if (!r.ok) throw new Error(r.reason);
  return r.humanoid;
}

const poseAt = (h: Humanoid, clip: string, time: number): HumanoidPose => poseHumanoid(h, clip, poseFor(clip, time));

interface Scene {
  world: PhysicsWorld;
  h: Humanoid;
  body: Ragdoll;
  start: HumanoidPose;
}

/** A floor whose top is at y = 0, a body in `clip` at `time` (its soles on the floor for the standing clips). */
function scene(o: { rig?: RigOptions; body?: RagdollOptions; clip?: string; time?: number; lift?: number } = {}): Scene {
  const h = humanoid(o.rig);
  const world = new PhysicsWorld();
  world.addBody({ id: "floor", kind: "static", shape: { type: "box", half: [30, 1, 30] }, position: [0, -1, 0], quaternion: [0, 0, 0, 1], density: 1, friction: 0.8, restitution: 0, drag: 1 });
  let start = poseAt(h, o.clip ?? "Idle", o.time ?? 0);
  if (o.lift) start = { ...start, worldPosition: start.worldPosition.map((p) => [p[0], p[1] + (o.lift as number), p[2]] as V3) };
  return { world, h, body: new Ragdoll(world, h, start, o.body), start };
}

/** The lowest corner of any part's box, independent of the module: the box's centre plus each rotated corner. */
function lowestPoint(body: Ragdoll): number {
  let low = Infinity;
  for (const p of body.parts) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const c = quatRotate(p.body.q, [sx * p.half[0], sy * p.half[1], sz * p.half[2]]);
    low = Math.min(low, p.body.p[1] + c[1]);
  }
  return low;
}

const allFinite = (body: Ragdoll) => body.parts.every((p) => [...p.body.p, ...p.body.q, ...p.body.v, ...p.body.w].every(Number.isFinite));
const maxSeparation = (body: Ragdoll) => Math.max(...body.joints.map((j) => j.joint.separation()));

/** How far a joint is outside its limits (radians), by the joint's own swing and twist. */
function overshoot(body: Ragdoll): number {
  let worst = 0;
  body.jointAngles().forEach((a, k) => {
    const j = body.joints[k]!;
    const over = (v: number, r: readonly [number, number]) => Math.max(0, r[0] - v, v - r[1]);
    worst = Math.max(worst, over(a.swingY, j.swingY), over(a.swingZ, j.swingZ), over(a.twist, j.twist));
  });
  return worst;
}

const partIndex = (body: Ragdoll, id: string): number => {
  const i = body.parts.findIndex((p) => p.id === id);
  assert.ok(i >= 0, `no part ${id}`);
  return i;
};

/** The distance between where a bone is in the simulation and where `want` has it. */
const boneError = (body: Ragdoll, got: HumanoidPose, want: HumanoidPose): { mean: number; max: number } => {
  let sum = 0;
  let max = 0;
  for (const p of body.plan.parts) {
    const e = len(sub(got.worldPosition[p.driver] as V3, want.worldPosition[p.driver] as V3));
    sum += e;
    max = Math.max(max, e);
  }
  return { mean: sum / body.plan.parts.length, max };
};

const times = (clip: string): number[] => {
  const period = CLIP_PERIOD[clip] ?? 0;
  return period === 0 ? [0, 0.7] : Array.from({ length: 12 }, (_, k) => (period * (k + 0.37)) / 12);
};

describe("the parts", () => {
  it("makes sixteen parts and fifteen joints for a body with three spine bones", () => {
    const { body } = scene();
    assert.deepEqual(body.parts.map((p) => p.id), [
      "pelvis", "abdomen", "chest", "head", "upperArm.L", "foreArm.L", "hand.L", "thigh.L", "shin.L", "foot.L", "upperArm.R", "foreArm.R", "hand.R", "thigh.R", "shin.R", "foot.R",
    ]);
    assert.equal(body.joints.length, 15);
    assert.equal(new Set(body.parts.map((p) => p.body)).size, 16, "each part is its own body in the world");
    for (const j of body.joints) assert.ok(body.parts.includes(j.parent) && body.parts.includes(j.child));
  });

  it("makes fewer trunk parts for a body with fewer spine bones, never fewer limbs", () => {
    assert.equal(scene({ rig: { spineBones: 2 } }).body.parts.length, 16);
    const one = scene({ rig: { spineBones: 1 } }).body;
    assert.equal(one.parts.length, 15);
    assert.ok(!one.parts.some((p) => p.id === "abdomen") && one.parts.some((p) => p.id === "chest"));
    const none = scene({ rig: { spineBones: 0 } }).body;
    assert.equal(none.parts.length, 14);
    assert.ok(!none.parts.some((p) => p.id === "chest" || p.id === "abdomen"));
    for (const body of [one, none]) assert.equal(body.joints.length, body.parts.length - 1);
    for (const id of ["upperArm.L", "hand.R", "thigh.L", "foot.R", "head"]) assert.ok(none.parts.some((p) => p.id === id), id);
  });

  it("gives the parts the person's mass: the shares add up and follow the body", () => {
    for (const mass of [70, 45, 110]) {
      const { body } = scene({ body: { mass } });
      near(body.parts.reduce((s, p) => s + p.mass, 0), mass, 1e-9, `total at ${mass} kg`);
      for (const p of body.parts) near(p.body.mass, p.mass, 1e-9 * mass, `world mass of ${p.id}`);
      const by = (id: string) => body.parts[partIndex(body, id)]!.mass;
      assert.ok(by("thigh.L") > by("shin.L") && by("shin.L") > by("foot.L"), "leg parts get lighter towards the foot");
      assert.ok(by("upperArm.L") > by("foreArm.L") && by("foreArm.L") > by("hand.L"), "arm parts get lighter towards the hand");
      near(by("pelvis") + by("abdomen") + by("chest"), 0.435 * mass, 1e-9 * mass, "the trunk's share");
      assert.equal(by("thigh.L"), by("thigh.R"), "left and right parts weigh the same");
    }
    const rigid = scene({ rig: { spineBones: 0 } }).body;
    near(rigid.parts[0]!.mass, 0.435 * 70, 1e-9, "a rigid trunk is all pelvis");
  });

  it("sizes the parts from the bones: legs, arms and head are where the skeleton says", () => {
    const { body, h, start } = scene();
    for (const p of body.plan.parts) {
      const part = body.parts[partIndex(body, p.id)]!;
      const pivot = start.worldPosition[p.driver] as V3;
      // the bone's own place, in the part's own axes, lands back on the bone
      const world = sub(part.body.p, quatRotate(part.body.q, p.pivotLocal).map((x) => -x) as unknown as V3);
      assert.ok(len(sub(world, pivot)) < 1e-9, `${p.id}: its bone sits where the pose says`);
    }
    const thigh = body.plan.parts[partIndex(body, "thigh.L")]!;
    const hip = start.worldPosition[h.map.upLeg[0]] as V3;
    const knee = start.worldPosition[h.map.lowLeg[0]] as V3;
    near(thigh.half[1] * 2, len(sub(hip, knee)), 1e-9, "the thigh box is as long as the thigh bone");
    assert.ok(thigh.half[0] < 0.2 * body.plan.legLength, "and slimmer than it is long");
  });

  it("stands on its soles: the lowest point of the body is the floor", () => {
    const { body } = scene();
    near(lowestPoint(body), 0, 1e-6, "lowest point at the start");
    for (const clip of ["Walk", "Talk", "Wave"]) near(lowestPoint(scene({ clip }).body), 0, 0.04, `${clip}: lowest point`);
  });

  it("starts with every joint's point shared and the joint angles at zero in the reference pose", () => {
    const { body } = scene();
    assert.ok(maxSeparation(body) < 1e-9, `joint separation ${maxSeparation(body)}`);
    for (const a of body.jointAngles()) {
      for (const [axis, v] of [["swing Y", a.swingY], ["swing Z", a.swingZ], ["twist", a.twist]] as const) assert.ok(Math.abs(v) < 2 * DEG, `${a.id} ${axis} is ${(v / DEG).toFixed(2)}° at the reference pose`);
    }
  });

  it("starts with nothing overlapping: only the floor is touched", () => {
    const { body, world } = scene();
    // one step: parts that overlap at the start would push each other apart, which shows as a jump
    const before = body.parts.map((p) => [...p.body.p] as V3);
    body.drive(poseAt(humanoid(), "Idle", 0), 1);
    world.step(DT, 0);
    const moved = Math.max(...body.parts.map((p, i) => len(sub(p.body.p, before[i] as V3))));
    assert.ok(moved < 0.003, `a part jumped ${moved} m in the first step`);
  });
});

describe("boxesTouch", () => {
  const I: Quat = [0, 0, 0, 1];
  it("sees overlapping, touching and separated boxes", () => {
    assert.equal(boxesTouch([0, 0, 0], I, [1, 1, 1], [1.5, 0, 0], I, [1, 1, 1], 0), true);
    assert.equal(boxesTouch([0, 0, 0], I, [1, 1, 1], [2.5, 0, 0], I, [1, 1, 1], 0), false);
    assert.equal(boxesTouch([0, 0, 0], I, [1, 1, 1], [2.5, 0, 0], I, [1, 1, 1], 0.6), true, "a margin counts as touching");
    assert.equal(boxesTouch([0, 0, 0], I, [1, 1, 1], [2.5, 0, 0], I, [1, 1, 1], 0.4), false);
  });
  it("sees a turned box: a corner reaches further than the half size", () => {
    const turned = quatAxisAngle([0, 0, 1], Math.PI / 4);
    // a unit cube turned 45° about Z reaches √2 along X
    assert.equal(boxesTouch([0, 0, 0], turned, [1, 1, 1], [2.3, 0, 0], I, [1, 1, 1], 0), true);
    assert.equal(boxesTouch([0, 0, 0], I, [1, 1, 1], [2.3, 0, 0], I, [1, 1, 1], 0), false);
  });
  it("sees two boxes that only cross edge to edge, which no face axis separates", () => {
    // long thin boxes crossing like an X, one above the other: they overlap when the gap is under the thickness
    const a = quatAxisAngle([0, 1, 0], Math.PI / 4);
    const b = quatAxisAngle([0, 1, 0], -Math.PI / 4);
    assert.equal(boxesTouch([0, 0, 0], a, [2, 0.1, 0.1], [0, 0.15, 0], b, [2, 0.1, 0.1], 0), true);
    assert.equal(boxesTouch([0, 0, 0], a, [2, 0.1, 0.1], [0, 0.35, 0], b, [2, 0.1, 0.1], 0), false);
    // the same crossing but tilted so that only an edge-edge axis separates them
    const tilt = quatMul(quatAxisAngle([1, 0, 0], 0.3), a);
    assert.equal(boxesTouch([0, 0, 0], tilt, [2, 0.1, 0.1], [0, 0.6, 0], b, [2, 0.1, 0.1], 0), false);
  });
});

describe("limitTurn", () => {
  const range = (lo: number, hi: number): [number, number] => [lo * DEG, hi * DEG];
  const about = (x: number, y: number, z: number, t: number): Vec4 => {
    const q = quatMul(quatMul(quatAxisAngle([0, 1, 0], y), quatAxisAngle([0, 0, 1], z)), quatAxisAngle([1, 0, 0], t));
    return q[3] < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q4(q);
  };
  it("returns the very same turn when it is inside the limits", () => {
    const r = about(0, 10 * DEG, -5 * DEG, 20 * DEG);
    assert.equal(limitTurn(r, range(-30, 30), range(-30, 30), range(-45, 45)), r);
  });
  it("brings each piece inside on its own and leaves the others alone", () => {
    const r = about(0, 50 * DEG, 10 * DEG, 20 * DEG);
    const a = swingTwist(r);
    const out = swingTwist(limitTurn(r, range(-30, 30), range(-30, 30), range(-45, 45)));
    near(out.swingY, 30 * DEG, 1e-9, "swing Y clamped");
    near(out.swingZ, a.swingZ, 1e-9, "swing Z untouched");
    near(out.twist, a.twist, 1e-9, "twist untouched");
    const t = swingTwist(limitTurn(about(0, 0, 0, -100 * DEG), range(-30, 30), range(-30, 30), range(-45, 45)));
    near(t.twist, -45 * DEG, 1e-9, "twist clamped");
    const z = swingTwist(limitTurn(about(0, 0, 80 * DEG, 0), range(-30, 30), range(-30, 30), range(-45, 45)));
    near(z.swingZ, 30 * DEG, 1e-9, "swing Z clamped");
  });
  it("gives a unit turn with the shorter way round (w ≥ 0), and a locked piece is held exactly", () => {
    const out = limitTurn(about(0, 70 * DEG, 40 * DEG, -60 * DEG), range(0, 0), range(-30, 30), range(-10, 10));
    near(Math.hypot(...out), 1, 1e-12, "unit length");
    assert.ok(out[3] >= 0);
    near(swingTwist(out).swingY, 0, 1e-12, "locked swing Y");
  });
});

describe("what the body is asked to do (targets)", () => {
  it("keeps every part inside its joint's limits, whatever the clip asks", () => {
    const { body, h } = scene();
    for (const clip of CLIP_NAMES) for (const t of times(clip)) {
      const target = body.targets(poseAt(h, clip, t), clip !== "Swim" && clip !== "Fall");
      body.joints.forEach((j) => {
        const turn = relativeTurn(q4(target[body.parts.indexOf(j.parent)] as Quat), j.joint.frameA, q4(target[body.parts.indexOf(j.child)] as Quat), j.joint.frameB);
        const a = swingTwist(turn);
        for (const [what, v, r] of [["swing Y", a.swingY, j.swingY], ["swing Z", a.swingZ, j.swingZ], ["twist", a.twist, j.twist]] as const) {
          assert.ok(v >= r[0] - 1e-9 && v <= r[1] + 1e-9, `${clip} t=${t.toFixed(2)} ${j.id} ${what} ${(v / DEG).toFixed(1)}° outside [${(r[0] / DEG).toFixed(0)}, ${(r[1] / DEG).toFixed(0)}]`);
        }
      });
    }
  });

  it("makes elbows and knees bend only their own way: the hinge angle is never negative beyond the 3° of give", () => {
    const { body, h } = scene();
    const hinges = body.joints.filter((j) => j.kind === "elbow" || j.kind === "knee");
    assert.equal(hinges.length, 4);
    let most = 0;
    for (const clip of CLIP_NAMES) for (const t of times(clip)) {
      const target = body.targets(poseAt(h, clip, t), true);
      for (const j of hinges) {
        const a = swingTwist(relativeTurn(q4(target[body.parts.indexOf(j.parent)] as Quat), j.joint.frameA, q4(target[body.parts.indexOf(j.child)] as Quat), j.joint.frameB));
        assert.ok(a.swingY >= -3 * DEG - 1e-9, `${clip} ${j.id} bends ${(a.swingY / DEG).toFixed(1)}°`);
        assert.ok(Math.abs(a.swingZ) <= 6 * DEG + 1e-9, `${clip} ${j.id} sideways ${(a.swingZ / DEG).toFixed(1)}°`);
        most = Math.max(most, a.swingY);
      }
    }
    assert.ok(most > 60 * DEG, `the clips do bend the joints (most: ${(most / DEG).toFixed(0)}°)`);
  });

  it("reaches the engine's bone directions for every clip (Swim's and Fall's arms are held back by the shoulder limits)", () => {
    const { body, h } = scene();
    const limbs = ["upperArm", "foreArm", "thigh", "shin"];
    for (const clip of CLIP_NAMES) {
      let worstLeg = 0;
      let worstArm = 0;
      for (const t of times(clip)) {
        const pose = poseAt(h, clip, t);
        const target = body.targets(pose, clip !== "Swim" && clip !== "Fall");
        body.plan.parts.forEach((p, i) => {
          if (!limbs.includes(p.role)) return;
          const child = body.plan.parts.findIndex((c) => c.parent === i && (c.role === "foreArm" || c.role === "shin" || c.role === "hand" || c.role === "foot"));
          const wanted = sub(pose.worldPosition[(body.plan.parts[child] as { driver: number }).driver] as V3, pose.worldPosition[p.driver] as V3);
          const got = quatRotate(target[i] as Quat, [0, 1, 0]);
          const err = angleBetween(wanted, got);
          if (p.role === "thigh" || p.role === "shin") worstLeg = Math.max(worstLeg, err);
          else worstArm = Math.max(worstArm, err);
        });
      }
      assert.ok(worstLeg < 1 * DEG, `${clip}: legs ${(worstLeg / DEG).toFixed(2)}° off the engine's directions`);
      // Swim's windmill goes past what a shoulder can do, and Fall's flung arms a little past it: the shoulder limit holds them back
      if (clip === "Swim") assert.ok(worstArm < 90 * DEG, `Swim arms ${(worstArm / DEG).toFixed(0)}°`);
      else if (clip === "Fall") assert.ok(worstArm < 10 * DEG, `Fall arms ${(worstArm / DEG).toFixed(1)}°`);
      else assert.ok(worstArm < 1 * DEG, `${clip}: arms ${(worstArm / DEG).toFixed(2)}° off the engine's directions`);
    }
  });

  it("keeps the feet flat on the ground for standing clips, and lets them follow the shins in Swim and Fall", () => {
    const { body, h } = scene();
    const foot = partIndex(body, "foot.L");
    for (const clip of ["Idle", "Wave", "Talk"]) {
      const up = quatRotate(body.targets(poseAt(h, clip, 0.3), true)[foot] as Quat, [0, 1, 0]);
      assert.ok(angleBetween(up, [0, 1, 0]) < 1e-6, `${clip}: the sole's up is the world's up`);
    }
    const level = quatRotate(body.targets(poseAt(h, "Swim", 0.2), true)[foot] as Quat, [0, 1, 0]);
    const follow = quatRotate(body.targets(poseAt(h, "Swim", 0.2), false)[foot] as Quat, [0, 1, 0]);
    assert.ok(angleBetween(level, follow) > 5 * DEG, "with levelFeet off the foot is not forced flat");
  });

  it("turns the flat feet with the way the body faces", () => {
    const { body, h } = scene();
    const foot = partIndex(body, "foot.L");
    const pose = poseAt(h, "Idle", 0);
    // the whole body turned about the vertical: the legs turn with the hips, so the ankle has nothing to take up
    const turnedBody = quatAxisAngle([0, 1, 0], 40 * DEG);
    const turned: HumanoidPose = { ...pose, worldRotation: pose.worldRotation.map((q) => quatMul(turnedBody, q as Quat)) };
    const base = body.targets(pose, true)[foot] as Quat;
    const after = body.targets(turned, true)[foot] as Quat;
    const toe = quatRotate(base, [0, 0, 1]);
    const toeAfter = quatRotate(after, [0, 0, 1]);
    near(angleBetween(toe, toeAfter), 40 * DEG, 1e-6, "the foot turns by the body's yaw");
  });
});

describe("the pose the body gives back", () => {
  it("is the pose it was built in, bone for bone, when nothing has moved", () => {
    for (const clip of ["Idle", "Walk", "Run", "Wave", "Talk", "Sit"]) for (const t of times(clip).slice(0, 4)) {
      const { body, h, start } = scene({ clip, time: t });
      const back = body.pose();
      for (const p of body.plan.parts) {
        const e = len(sub(back.worldPosition[p.driver] as V3, start.worldPosition[p.driver] as V3));
        // within a millimetre: the hinge's bend plane leaves a residue of a few hundredths of a degree in the forearm's aim
        assert.ok(e < 1e-3, `${clip} t=${t.toFixed(2)}: ${p.id}'s bone is ${e} m from where the pose put it`);
      }
      // bones with no part of their own (fingers, toes, spine bones above the second) ride along: all finite, and the hips are where they were
      assert.ok(back.worldPosition.every((v) => v.every(Number.isFinite)) && back.worldRotation.every((q) => q.every(Number.isFinite)));
      assert.ok(len(sub(back.worldPosition[h.map.hips] as V3, start.worldPosition[h.map.hips] as V3)) < 1e-9);
    }
  });

  it("turns with the parts: a part turned by some angle turns its bone by the same angle", () => {
    const { body, h, start } = scene();
    const chest = body.parts[partIndex(body, "chest")]!;
    const before = body.pose();
    const turn = quatAxisAngle([1, 0, 0], 0.4);
    // turn the chest about the first spine bone's place, a rigid motion of the one part
    const pivot = before.worldPosition[chest.driver] as V3;
    const rel = sub(chest.body.p, pivot);
    const moved = quatRotate(turn, rel);
    chest.body.p = [pivot[0] + moved[0], pivot[1] + moved[1], pivot[2] + moved[2]];
    chest.body.q = q4(quatMul(turn, chest.body.q));
    chest.body.refresh();
    const after = body.pose();
    // the neck bone hangs from the chest: it moves as the chest's point does
    const neck = h.map.neck as number;
    const want = quatRotate(turn, sub(before.worldPosition[neck] as V3, pivot));
    const got = sub(after.worldPosition[neck] as V3, pivot);
    assert.ok(len(sub(got, want)) < 1e-9, "the neck bone moves with the chest");
    assert.ok(len(sub(after.worldPosition[h.map.hips] as V3, start.worldPosition[h.map.hips] as V3)) < 1e-9, "the pelvis stays");
  });
});

describe("falling limp", () => {
  const fall = (o: Parameters<typeof scene>[0] = {}, seconds = 6) => {
    const s = scene({ ...o, body: { released: true, ...(o.body ?? {}) } });
    let worstSeparation = 0;
    let lowest = Infinity;
    let finite = true;
    for (let i = 0; i < seconds / DT; i++) {
      s.body.drive(s.start, 0);
      s.world.step(DT, i * DT);
      worstSeparation = Math.max(worstSeparation, maxSeparation(s.body));
      lowest = Math.min(lowest, lowestPoint(s.body));
      finite &&= allFinite(s.body);
    }
    return { ...s, worstSeparation, lowest, finite };
  };

  it("collapses onto the floor and comes to rest, joints together, nothing through the floor", () => {
    const r = fall();
    assert.ok(r.finite, "every position and speed stays finite");
    assert.ok(r.worstSeparation < 0.02, `joints came ${r.worstSeparation} m apart`);
    assert.ok(r.lowest > -0.02, `a part went ${-r.lowest} m into the floor`);
    assert.ok(r.body.kineticEnergy() < 0.05, `still moving: ${r.body.kineticEnergy()} J`);
    assert.ok(r.body.centreOfMass()[1] < 0.3, `centre of mass still ${r.body.centreOfMass()[1]} m up`);
    assert.ok((r.body.parts[partIndex(r.body, "head")]!.body.p[1]) < 0.4, "the head is down");
    assert.ok(r.world.notes.length === 0, "the solver had nothing to complain about");
  });

  it("rests with every joint inside its limits (to a few degrees), and knees and elbows bent the right way", () => {
    const r = fall();
    assert.ok(overshoot(r.body) < 4 * DEG, `${(overshoot(r.body) / DEG).toFixed(1)}° past a limit at rest`);
    for (const a of r.body.jointAngles()) {
      if (a.id.includes(">shin") || a.id.includes(">foreArm")) assert.ok(a.swingY > -3 * DEG - 4 * DEG, `${a.id} bent backwards ${(a.swingY / DEG).toFixed(1)}°`);
    }
  });

  it("falls the way gravity says: a free fall of the body's centre of mass until something is touched", () => {
    // lifted well off the floor: until the soles land the centre of mass falls as ½·g·t²
    const s = scene({ lift: 3, body: { released: true } });
    const y0 = s.body.centreOfMass()[1];
    const t = 0.5;
    for (let i = 0; i < t / DT; i++) {
      s.body.drive(s.start, 0);
      s.world.step(DT, i * DT);
    }
    near(y0 - s.body.centreOfMass()[1], 0.5 * 9.80665 * t * (t + DT), 0.02, "the drop of the centre of mass in half a second");
    assert.ok(maxSeparation(s.body) < 0.01);
  });

  it("falls and rests the same way every time (bit for bit)", () => {
    const a = fall({}, 3);
    const b = fall({}, 3);
    assert.deepEqual(a.body.parts.map((p) => [...p.body.p, ...p.body.q]), b.body.parts.map((p) => [...p.body.p, ...p.body.q]));
  });

  it("settles from every clip's starting pose, however it is posed", () => {
    for (const clip of CLIP_NAMES) {
      const h = humanoid();
      const start = poseAt(h, clip, (CLIP_PERIOD[clip] ?? 1) * 0.37);
      const probe = new Ragdoll(new PhysicsWorld(), h, start, { released: true });
      const lift = -lowestPoint(probe) + 0.05;
      const r = fall({ clip, time: (CLIP_PERIOD[clip] ?? 1) * 0.37, lift }, 6);
      assert.ok(r.finite, `${clip}: finite`);
      assert.ok(r.worstSeparation < 0.05, `${clip}: joints came ${r.worstSeparation} m apart`);
      assert.ok(r.body.kineticEnergy() < 0.5, `${clip}: still moving at the end (${r.body.kineticEnergy()} J)`);
      assert.ok(overshoot(r.body) < 6 * DEG, `${clip}: ${(overshoot(r.body) / DEG).toFixed(1)}° past a limit at rest`);
    }
  });

  it("falls the same for a lighter person and for a smaller body: the torques scale with the body", () => {
    const heavy = fall({}, 3);
    const light = fall({ body: { mass: 35 } }, 3);
    const hs = heavy.body.centreOfMass();
    const ls = light.body.centreOfMass();
    assert.ok(len(sub(hs, ls)) < 0.25, `centres of mass ${len(sub(hs, ls))} m apart`);
    const small = fall({ rig: { size: 0.5 }, body: { mass: 10 } }, 3);
    assert.ok(small.finite && small.worstSeparation < 0.02);
    assert.ok(small.body.centreOfMass()[1] < 0.2, "the small body is down too");
  });

  it("works for every naming style of rig", () => {
    for (const names of Object.keys(NAME_SETS)) {
      const r = fall({ rig: { names: names as keyof typeof NAME_SETS } }, 3);
      assert.equal(r.body.parts.length, 16, names);
      assert.ok(r.finite && r.worstSeparation < 0.02, `${names}: ${r.worstSeparation}`);
    }
  });
});

describe("following an animation", () => {
  const follow = (clip: string, seconds: number, o: { strength?: number; body?: RagdollOptions; rig?: RigOptions; launch?: boolean } = {}) => {
    const s = scene({ clip, rig: o.rig, body: o.body });
    if (o.launch) s.body.launch(clip, 0);
    let sum = 0;
    let n = 0;
    let max = 0;
    let separation = 0;
    for (let i = 0; i < seconds / DT; i++) {
      const t = i * DT;
      s.body.driveClip(clip, t, o.strength ?? 1);
      s.world.step(DT, t);
      separation = Math.max(separation, maxSeparation(s.body));
      if (t > 1) {
        const e = boneError(s.body, s.body.pose(), poseAt(s.h, clip, t + DT));
        sum += e.mean;
        max = Math.max(max, e.max);
        n++;
      }
    }
    return { ...s, mean: sum / n, max, separation };
  };

  it("stands still when asked to: the held body keeps every bone within a centimetre of the pose", () => {
    const r = follow("Idle", 3);
    assert.ok(r.max < 0.01, `worst bone ${r.max} m off`);
    assert.ok(r.separation < 0.005);
    assert.ok(lowestPoint(r.body) > -0.005, "and not through the floor");
  });

  it("walks the cycle: bones stay within a few centimetres (on soles that let the in-place cycle slide)", () => {
    const r = follow("Walk", 4, { body: { footFriction: 0.1 } });
    assert.ok(r.mean < 0.03, `mean error ${r.mean} m`);
    assert.ok(r.max < 0.1, `worst error ${r.max} m`);
    assert.ok(r.separation < 0.02);
  });

  it("runs the cycle too (the hips bob 33 cm at up to 13 g: the trunk, neck and shoulders are strong enough to carry that)", () => {
    const r = follow("Run", 3, { launch: true, body: { footFriction: 0.1 } });
    assert.ok(r.mean < 0.03, `mean error ${r.mean} m`);
    // the worst moment is a foot leaving the ground (about 25 cm off for a few frames): the clip's knee bends from straight with a corner (the
    // joint's target accelerates at 3000 rad/s²) and a torque-limited leg cannot turn that corner instantly
    assert.ok(r.max < 0.3, `worst error ${r.max} m`);
    assert.ok(r.separation < 0.03, `joints ${r.separation} m apart`);
    // the head and the arms are where the clip puts them, not thrown about by the bounce
    const pose = r.body.pose();
    const want = poseAt(r.h, "Run", 3 - DT);
    for (const id of ["head", "upperArm.L", "upperArm.R", "foreArm.L", "foreArm.R"]) {
      const driver = r.body.parts[partIndex(r.body, id)]!.driver;
      assert.ok(len(sub(pose.worldPosition[driver] as V3, want.worldPosition[driver] as V3)) < 0.1, id);
    }
  });

  it("launch: a body that starts inside a fast cycle is given the cycle's speed, so its joints do not tear apart while the motors catch up", () => {
    const still = follow("Run", 1, { body: { footFriction: 0.1 } });
    const moving = follow("Run", 1, { launch: true, body: { footFriction: 0.1 } });
    assert.ok(still.separation > 0.05, `started at rest the legs come ${still.separation} m apart`);
    assert.ok(moving.separation < 0.02, `launched they stay within ${moving.separation} m`);
    // a nearly still pose gives next to nothing: launching Idle gives only the breathing's speed
    const idle = scene({ clip: "Idle" });
    idle.body.launch("Idle", 0);
    for (const p of idle.body.parts) assert.ok(len(p.body.v) < 0.1 && len(p.body.w) < 0.25, `${p.id}: ${len(p.body.v)} m/s, ${len(p.body.w)} rad/s`);
  });

  it("does the same for half the person's mass and a smaller body (torque follows mass and length)", () => {
    const base = follow("Walk", 3, { body: { footFriction: 0.1 } });
    const light = follow("Walk", 3, { body: { footFriction: 0.1, mass: 35 } });
    assert.ok(Math.abs(base.mean - light.mean) < 0.01, `${base.mean} against ${light.mean}`);
    const small = follow("Walk", 3, { rig: { size: 0.5 }, body: { footFriction: 0.1, mass: 10 } });
    assert.ok(small.mean < 0.02, `small body ${small.mean} m`);
  });

  it("follows less closely as the strength falls, and goes limp at zero", () => {
    // arms held straight out: the shoulder motor has to carry the arm's weight (about 10 N·m of the 140 N·m it can give)
    const h = humanoid();
    const out = poseHumanoid(h, "Idle", { ...poseFor("Idle", 0), armOutL: 1.5, armOutR: 1.5 });
    const errorAt = (strength: number): number => {
      const world = new PhysicsWorld();
      world.addBody({ id: "floor", kind: "static", shape: { type: "box", half: [30, 1, 30] }, position: [0, -1, 0], quaternion: [0, 0, 0, 1], density: 1, friction: 0.8, restitution: 0, drag: 1 });
      const body = new Ragdoll(world, h, out);
      for (let i = 0; i < 2 / DT; i++) {
        body.drive(out, strength);
        world.step(DT, i * DT);
      }
      const driver = body.parts[partIndex(body, "foreArm.L")]!.driver;
      return len(sub(body.pose().worldPosition[driver] as V3, out.worldPosition[driver] as V3));
    };
    const full = errorAt(1);
    const quarter = errorAt(0.3);
    const weak = errorAt(0.05);
    const none = errorAt(0);
    assert.ok(full < 0.005, `full strength holds the elbow within ${full} m`);
    assert.ok(quarter < 0.005, `a third of the strength still carries the arm (${quarter} m)`);
    assert.ok(weak > full + 0.03, `a twentieth lets it sag (${weak} m against ${full} m)`);
    assert.ok(none > weak + 0.1, `and none lets it drop (${none} m against ${weak} m)`);
  });

  it("gives way to a push and comes back, the more so the weaker it is", () => {
    const idle = poseAt(humanoid(), "Idle", 0);
    const shove = (strength: number): { farthest: number; after: number } => {
      const s = scene({ clip: "Idle" });
      const arm = s.body.parts.filter((p) => p.side === 0 && (p.role === "upperArm" || p.role === "foreArm" || p.role === "hand"));
      assert.equal(arm.length, 3);
      const rest = arm.map((p) => [...p.body.p] as V3);
      let farthest = 0;
      for (let i = 0; i < 3 / DT; i++) {
        if (i === Math.round(1 / DT)) {
          // the whole left arm shoved sideways at 3 m/s
          for (const p of arm) {
            p.body.v = [p.body.v[0] + 3, p.body.v[1], p.body.v[2]];
            p.body.asleep = false;
          }
        }
        s.body.drive(idle, strength);
        s.world.step(DT, i * DT);
        if (i > 1 / DT) farthest = Math.max(farthest, ...arm.map((p, k) => len(sub(p.body.p, rest[k] as V3))));
      }
      return { farthest, after: Math.max(...arm.map((p, k) => len(sub(p.body.p, rest[k] as V3)))) };
    };
    const strong = shove(1);
    const weak = shove(0.3);
    assert.ok(strong.farthest > 0.03, `the shove moved the arm ${strong.farthest} m`);
    assert.ok(strong.after < 0.005, `and the motors brought it back to within ${strong.after} m`);
    assert.ok(weak.farthest > strong.farthest * 1.5, `a weaker body gives way more (${weak.farthest} m against ${strong.farthest} m)`);
  });

  it("is the same every time (bit for bit)", () => {
    const a = follow("Walk", 1.5, { body: { footFriction: 0.1 } });
    const b = follow("Walk", 1.5, { body: { footFriction: 0.1 } });
    assert.deepEqual(a.body.parts.map((p) => [...p.body.p, ...p.body.q]), b.body.parts.map((p) => [...p.body.p, ...p.body.q]));
  });
});

describe("holding and letting go of the pelvis", () => {
  it("holds the pelvis where the pose has it, and a limp trunk folds over it once nudged", () => {
    const run = (nudge: number) => {
      const s = scene();
      const pelvis = s.body.parts[0]!;
      const head = s.body.parts[partIndex(s.body, "head")]!;
      const y0 = pelvis.body.p[1];
      const head0 = head.body.p[1];
      head.body.v = [0, 0, nudge];
      for (let i = 0; i < 2 / DT; i++) {
        s.body.drive(s.start, 0);
        s.world.step(DT, i * DT);
      }
      return { held: s.body.held, pelvis: pelvis.body.p[1] - y0, head: head.body.p[1] - head0, separation: maxSeparation(s.body) };
    };
    const nudged = run(0.3);
    assert.equal(nudged.held, true);
    near(nudged.pelvis, 0, 0.002, "the pelvis does not fall");
    assert.ok(nudged.head < -0.1, `the limp trunk folded over: the head dropped ${-nudged.head} m`);
    assert.ok(nudged.separation < 0.01);
    // exactly balanced and left alone, a simulated trunk has nothing to tip it: it stays up
    near(run(0).head, 0, 0.01, "an untouched, balanced trunk");
  });

  it("lets go on release: from then on the pelvis falls too", () => {
    const s = scene({ lift: 1 });
    const pelvis = s.body.parts[0]!;
    for (let i = 0; i < 0.3 / DT; i++) {
      s.body.drive(s.start, 0);
      s.world.step(DT, i * DT);
    }
    const held = pelvis.body.p[1];
    s.body.release();
    assert.equal(s.body.held, false);
    s.body.release();
    assert.equal(s.body.held, false, "releasing twice is harmless");
    for (let i = 0; i < 0.3 / DT; i++) {
      s.body.drive(s.start, 0);
      s.world.step(DT, i * DT);
    }
    assert.ok(pelvis.body.p[1] < held - 0.2, `the pelvis fell ${held - pelvis.body.p[1]} m`);
    assert.equal(s.body.anchor.target, null);
  });

  it("lets the legs swing on a held pelvis without the knees folding backwards or the hips over-extending", () => {
    // held high above the floor in the Sit pose, then limp: the legs swing down and stop against their limits
    const s = scene({ clip: "Sit", lift: 2 });
    let kneeLow = Infinity;
    let hipLow = Infinity;
    let hipHigh = -Infinity;
    for (let i = 0; i < 3 / DT; i++) {
      s.body.drive(s.start, 0);
      s.world.step(DT, i * DT);
      s.body.jointAngles().forEach((a, k) => {
        const j = s.body.joints[k]!;
        if (j.kind === "knee") kneeLow = Math.min(kneeLow, a.swingY);
        if (j.kind === "hip") {
          hipLow = Math.min(hipLow, a.swingY);
          hipHigh = Math.max(hipHigh, a.swingY);
        }
      });
    }
    assert.ok(kneeLow > -3 * DEG - 6 * DEG, `a knee bent backwards ${(kneeLow / DEG).toFixed(1)}°`);
    assert.ok(hipLow > -65 * DEG - 8 * DEG, `a hip extended ${(hipLow / DEG).toFixed(1)}°`);
    assert.ok(hipHigh < 125 * DEG + 8 * DEG, `a hip flexed ${(hipHigh / DEG).toFixed(1)}°`);
    assert.ok(s.body.jointAngles().every((a) => [a.swingY, a.swingZ, a.twist].every(Number.isFinite)));
  });
});

describe("planRagdoll", () => {
  it("measures everything against the leg length: a body twice the size has parts twice the size", () => {
    const small = humanoid({ size: 1 });
    const big = humanoid({ size: 2 });
    const a = planRagdoll(small, poseAt(small, "Idle", 0), 70);
    const b = planRagdoll(big, poseAt(big, "Idle", 0), 70);
    near(b.legLength / a.legLength, 2, 1e-6, "leg length");
    a.parts.forEach((p, i) => {
      const q = b.parts[i]!;
      for (let k = 0; k < 3; k++) near(q.half[k]! / p.half[k]!, 2, 1e-6, `${p.id} half ${k}`);
    });
  });

  it("gives every joint a frame whose axes are square to each other and a mirrored right side", () => {
    const h = humanoid();
    const plan = planRagdoll(h, poseAt(h, "Idle", 0), 70);
    for (const j of plan.joints) {
      const axes = [quatRotate(j.frame, [1, 0, 0]), quatRotate(j.frame, [0, 1, 0]), quatRotate(j.frame, [0, 0, 1])];
      near(dot(axes[0]!, axes[1]!), 0, 1e-9, `${j.id} x·y`);
      near(dot(axes[1]!, axes[2]!), 0, 1e-9, `${j.id} y·z`);
      near(len(cross(axes[0]!, axes[1]!) as V3), 1, 1e-9, `${j.id} unit`);
      assert.ok(dot(cross(axes[0]!, axes[1]!), axes[2]!) > 0.999, `${j.id} right-handed`);
    }
    // the right side's frame is the point-mirror (x, −y, −z) of the left side's: the same limits mean the same movements
    const left = plan.joints.find((j) => j.id === "upperArm.L>foreArm.L")!;
    const right = plan.joints.find((j) => j.id === "upperArm.R>foreArm.R")!;
    const l = [quatRotate(left.frame, [1, 0, 0]), quatRotate(left.frame, [0, 1, 0]), quatRotate(left.frame, [0, 0, 1])];
    const r = [quatRotate(right.frame, [1, 0, 0]), quatRotate(right.frame, [0, 1, 0]), quatRotate(right.frame, [0, 0, 1])];
    for (let k = 0; k < 3; k++) {
      const mirrored: V3 = [-(l[k]![0] as number), l[k]![1] as number, l[k]![2] as number];
      const point: V3 = [-mirrored[0], -mirrored[1], -mirrored[2]];
      assert.ok(len(sub(r[k] as V3, point)) < 1e-9, `elbow frame axis ${k} mirrors`);
    }
  });

  it("makes the left and right side the same size and mass", () => {
    const h = humanoid();
    const plan = planRagdoll(h, poseAt(h, "Idle", 0), 70);
    for (const p of plan.parts) {
      if (p.side !== 0) continue;
      const q = plan.parts.find((o) => o.role === p.role && o.side === 1)!;
      assert.deepEqual(q.half.map((x) => Math.round(x * 1e6)), p.half.map((x) => Math.round(x * 1e6)), p.id);
      assert.equal(q.mass, p.mass);
    }
  });
});

describe("turnVector", () => {
  it("is the turn's axis times its angle, the short way round", () => {
    const q = quatAxisAngle([0, 0, 1], 0.8);
    const v = turnVector(q);
    near(v[2], 0.8, 1e-9, "about z");
    near(len(v), 0.8, 1e-9, "its size");
    // the same turn written with the opposite sign is the same turn
    const flipped = turnVector([-q[0], -q[1], -q[2], -q[3]]);
    near(flipped[2], 0.8, 1e-9, "the other sign gives the same vector");
    assert.deepEqual(turnVector([0, 0, 0, 1]), [0, 0, 0]);
  });
});

describe("launching, holding the hips, and strength", () => {
  it("launch gives each part exactly the clip's own speed: its centre and its turn one step on", () => {
    for (const [clip, level] of [["Run", true], ["Swim", false]] as const) {
      const time = 0.3;
      const { body, h } = scene({ clip, time });
      body.launch(clip, time);
      const here = poseAt(h, clip, time);
      const next = poseAt(h, clip, time + DT);
      const from = body.targets(here, level);
      const to = body.targets(next, level);
      body.plan.parts.forEach((p, i) => {
        const part = body.parts[i]!;
        const centre = (pose: HumanoidPose, q: Quat) => sub(pose.worldPosition[p.driver] as V3, quatRotate(q, p.pivotLocal));
        const moved = sub(centre(next, to[i]!), centre(here, from[i]!));
        assert.ok(len(sub(part.body.v, moved.map((x) => x / DT))) < 1e-6, `${clip} ${p.id} moves at ${part.body.v}`);
        // turning for one step at the part's spin takes its turn from where it is to where the clip has it next
        const spin = len(part.body.w);
        const step = spin * DT < 1e-12 ? ([0, 0, 0, 1] as Quat) : quatAxisAngle([part.body.w[0] / spin, part.body.w[1] / spin, part.body.w[2] / spin], spin * DT);
        const got = quatMul(step, from[i]!);
        const agree = Math.abs(got[0] * to[i]![0] + got[1] * to[i]![1] + got[2] * to[i]![2] + got[3] * to[i]![3]);
        assert.ok(1 - agree < 1e-9, `${clip} ${p.id} turns the wrong way (${1 - agree})`);
      });
    }
  });

  it("holds the hips high enough that the flat feet do not sink into the floor, and never lower than the clip has them", () => {
    const { body, h } = scene({ clip: "Run" });
    let raised = 0;
    for (const t of times("Run")) {
      const pose = poseAt(h, "Run", t);
      body.drive(pose, 1);
      const lift = (body.anchor.target as { p: readonly number[] }).p[1]! - (pose.worldPosition[h.map.hips] as V3)[1];
      assert.ok(lift > -1e-12, `the hold is below the hips at ${t} s`);
      raised = Math.max(raised, lift);
      const turns = body.targets(pose, true);
      let lowest = Infinity;
      body.plan.parts.forEach((p, i) => {
        if (p.role !== "foot") return;
        const q = turns[i]!;
        const pivot = pose.worldPosition[p.driver] as V3;
        const centre = sub([pivot[0], pivot[1] + lift, pivot[2]], quatRotate(q, p.pivotLocal));
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) lowest = Math.min(lowest, centre[1] + quatRotate(q, [sx * p.half[0], sy * p.half[1], sz * p.half[2]])[1]);
      });
      assert.ok(lowest > -1e-9, `a flat foot would be ${lowest} m below the floor at ${t} s`);
    }
    assert.ok(raised > 0.005, `the hold is raised by ${raised} m at most: the test pose never needed it`);
  });

  it("keeps each hand's turn against its forearm when the forearm is turned to fit its hinge", () => {
    // the Run at 0.47 s has the left forearm turned 56° about its own length to fit the elbow's hinge
    const { body, h } = scene({ clip: "Run", time: 0.47 });
    const base = poseAt(h, "Run", 0.47);
    const handBone = h.map.hand[0] as number;
    const pose: HumanoidPose = { ...base, worldRotation: base.worldRotation.map((q, i) => (i === handBone ? quatMul(quatAxisAngle([1, 0, 0], 0.4), q as Quat) : q)) as HumanoidPose["worldRotation"] };
    const turns = body.targets(pose, true);
    const fore = partIndex(body, "foreArm.L");
    const hand = partIndex(body, "hand.L");
    const joint = body.plan.joints.find((j) => j.parent === fore && j.child === hand)!;
    const parts = body.plan.parts;
    const frameA = quatMul(quatInv(parts[fore]!.axes), joint.frame);
    const frameB = quatMul(quatInv(parts[hand]!.axes), joint.frame);
    const original = (i: number): Quat => quatMul(pose.worldRotation[parts[i]!.driver] as Quat, parts[i]!.boneToBox);
    // the turn the pose gives the hand against its forearm, brought inside the wrist's limits like any other
    const want = limitTurn(relativeTurn(q4(original(fore)), q4(frameA), q4(original(hand)), q4(frameB)), joint.spec.swingY, joint.spec.swingZ, joint.spec.twist);
    const got = relativeTurn(q4(turns[fore]!), q4(frameA), q4(turns[hand]!), q4(frameB));
    const agree = Math.abs(want[0] * got[0] + want[1] * got[1] + want[2] * got[2] + want[3] * got[3]);
    assert.ok(1 - agree < 1e-9, `the hand's turn against the forearm changed by ${2 * Math.acos(Math.min(1, agree)) / DEG} degrees`);
    // and the pose really did bend the arm, so the forearm was turned: the test is about something
    const forearmMoved = quatMul(turns[fore]!, quatInv(original(fore)));
    assert.ok(2 * Math.acos(Math.min(1, Math.abs(forearmMoved[3]))) > 0.5, "the forearm was not turned to fit the hinge");
  });

  it("scales the torque with the person's mass and with leg length", () => {
    const big = scene().body;
    const light = scene({ body: { mass: 35 } }).body;
    const small = scene({ rig: { size: 0.5 } }).body;
    big.joints.forEach((j, k) => {
      near(light.joints[k]!.torque / j.torque, 0.5, 1e-9, `${j.id} at half the mass`);
      near(small.joints[k]!.torque / j.torque, small.plan.legLength / big.plan.legLength, 1e-9, `${j.id} at half the size`);
    });
  });

  it("gives each joint about the torque of a trained adult (N·m at 70 kg)", () => {
    const body = scene().body;
    const torque = (id: string) => body.joints.find((j) => j.id === id)!.torque;
    const within = (id: string, lo: number, hi: number) => assert.ok(torque(id) >= lo && torque(id) <= hi, `${id}: ${torque(id)} N·m is outside ${lo} to ${hi}`);
    within("pelvis>abdomen", 200, 450);
    within("abdomen>chest", 150, 400);
    within("chest>head", 40, 80);
    within("chest>upperArm.L", 100, 200);
    within("upperArm.L>foreArm.L", 40, 80);
    within("pelvis>thigh.L", 120, 260);
    within("thigh.L>shin.L", 100, 200);
  });

  it("clamps the strength between none and full", () => {
    const { body, h } = scene();
    const pose = poseAt(h, "Idle", 0);
    body.drive(pose, 7);
    for (const j of body.joints) assert.equal(j.joint.motor!.maxTorque, j.torque, `${j.id} cannot be stronger than full`);
    body.drive(pose, -3);
    for (const j of body.joints) assert.equal(j.joint.motor!.maxTorque, 0, `${j.id} cannot be weaker than none`);
  });

  it("measures kinetic energy as half the mass times the speed squared, summed over the parts", () => {
    const { body } = scene();
    assert.equal(body.kineticEnergy(), 0);
    const a = body.parts[0]!;
    const b = body.parts[3]!;
    a.body.v = [1, 2, 2];
    b.body.v = [0, 0, 3];
    near(body.kineticEnergy(), 0.5 * a.mass * 9 + 0.5 * b.mass * 9, 1e-9, "energy");
  });

  it("makes the soles as grippy as a shoe by default", () => {
    const { body } = scene();
    for (const p of body.plan.parts) if (p.role === "foot") assert.equal(p.friction, 1);
  });
});

