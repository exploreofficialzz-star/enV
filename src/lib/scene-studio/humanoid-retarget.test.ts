import test from "node:test";
import assert from "node:assert/strict";
import { CLIP_NAMES, CLIP_PERIOD, poseFor } from "./character-poses.ts";
import { BODY, skeletonFor } from "./generator-figure.ts";
import {
  bindSkeletonFromGlb, boneWords, classifyBone, leanAbout, mapHumanoid, poseHumanoid, prepareHumanoid,
  quatAxisAngle, quatFraction, quatFromAxes, quatFromTo, quatInv, quatMul, quatNorm, quatRotate,
} from "./humanoid-retarget.ts";
import { NAME_SETS, makeRig, rigDoc, rigGlb } from "./humanoid-fixture.ts";
import { makeGlb } from "./glb-fixture.ts";
import type { BindSkeleton, Humanoid, Quat } from "./humanoid-retarget.ts";
import type { V3 } from "./generator-figure.ts";
import type { Rig, RigOptions } from "./humanoid-fixture.ts";

// ---- helpers (independent of the module under test) -------------------------------------------------------------------------------------

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => [a[0] / len(a), a[1] / len(a), a[2] / len(a)];
/** The angle between two directions, accurate for tiny angles too. */
const angle = (a: V3, b: V3) => Math.atan2(len(cross(a, b)), dot(a, b));
const close = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} is not within ${eps} of ${b}`);
const closeV = (a: V3, b: V3, eps: number, what: string) => assert.ok(len(sub(a, b)) <= eps, `${what}: [${a.map((x) => x.toFixed(6))}] is not within ${eps} of [${b.map((x) => x.toFixed(6))}]`);
const sameTurn = (a: Quat, b: Quat) => 1 - Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);

function prepared(rig: Rig): Humanoid {
  const r = prepareHumanoid(rig.bind);
  if (!r.ok) throw new Error(r.reason);
  return r.humanoid;
}

const times = (clip: string): number[] => {
  const period = CLIP_PERIOD[clip] ?? 0;
  return period === 0 ? [0, 0.7] : Array.from({ length: 9 }, (_, k) => (period * (k + 0.37)) / 9);
};

/** Forward kinematics written out again here, so the module's own bookkeeping is checked against something else. */
function forward(bind: BindSkeleton, rotations: readonly Quat[], hips: number, hipsTranslation: V3): { position: V3[]; rotation: Quat[] } {
  const n = bind.names.length;
  const position: V3[] = new Array(n);
  const rotation: Quat[] = new Array(n);
  const rr: Quat = bind.rootRotation ?? [0, 0, 0, 1];
  const rt: V3 = bind.rootTranslation ?? [0, 0, 0];
  const rs = bind.rootScale ?? 1;
  const visit = (i: number) => {
    if (position[i]) return;
    const p = bind.parents[i] as number;
    if (p >= 0) visit(p);
    const pr = p < 0 ? rr : (rotation[p] as Quat);
    const pp = p < 0 ? rt : (position[p] as V3);
    const t = i === hips ? hipsTranslation : (bind.translations[i] as V3);
    const moved = quatRotate(pr, t);
    rotation[i] = quatNorm(quatMul(pr, rotations[i] as Quat));
    position[i] = [pp[0] + rs * moved[0], pp[1] + rs * moved[1], pp[2] + rs * moved[2]];
  };
  for (let i = 0; i < n; i++) visit(i);
  return { position, rotation };
}

const RIGS: { label: string; o: RigOptions }[] = [
  { label: "Mixamo names, arbitrary bone axes, centimetres under a 0.01 Armature", o: { names: "mixamo", axes: 3, armature: { scale: 0.01, translation: [0.4, 0, -1] }, extras: true } },
  { label: "Quaternius names, axes like the world's", o: { names: "quaternius", axes: "identity" } },
  { label: "Unreal names, a Root bone above the hips, 1.3 times the size", o: { names: "unreal", axes: 9, rootBone: true, size: 1.3, extras: true } },
  { label: "VRM names, one spine bone", o: { names: "vrm", axes: 5, spineBones: 1, extras: true } },
  { label: "Biped names, inches (Armature 0.0254), two spine bones", o: { names: "biped", axes: 11, spineBones: 2, armature: { scale: 0.0254 }, extras: true } },
  { label: "Blender names", o: { names: "blender", axes: 21 } },
];

// ---- the maths --------------------------------------------------------------------------------------------------------------------------

test("quaternion maths: from-to turns, fractions, inverse, and axes-to-turn in all four branches", () => {
  let seed = 7;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  for (let i = 0; i < 200; i++) {
    const a: V3 = [next(), next(), next()];
    const b: V3 = [next(), next(), next()];
    closeV(quatRotate(quatFromTo(a, b), unit(a)), unit(b), 1e-9, "from-to");
  }
  // opposite directions: any half turn across them
  for (const a of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.6, 0.8, 0]] as V3[]) closeV(quatRotate(quatFromTo(a, [-a[0], -a[1], -a[2]]), unit(a)), [-unit(a)[0], -unit(a)[1], -unit(a)[2]], 1e-9, "opposite");
  assert.deepEqual(quatFromTo([0, 1, 0], [0, 2, 0]), [0, 0, 0, 1], "same direction is no turn");
  const q = quatNorm([0.3, -0.5, 0.2, 0.7]);
  assert.ok(sameTurn(quatMul(q, quatInv(q)), [0, 0, 0, 1]) < 1e-12);
  assert.ok(sameTurn(quatMul(quatFraction(q, 0.5), quatFraction(q, 0.5)), q) < 1e-12, "half then half is the whole turn");
  assert.deepEqual(quatFraction([0, 0, 0, 1], 0.3), [0, 0, 0, 1]);
  closeV(quatRotate(quatAxisAngle([0, 0, 1], Math.PI / 2), [1, 0, 0]), [0, 1, 0], 1e-12, "a quarter turn about Z takes X to Y");
  // quatFromAxes: rotations whose matrix trace is negative about each axis take each of the other branches
  for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, 0.5, -0.8], [1, 1, 1]] as V3[]) {
    for (const deg of [0, 30, 100, 170, 179, 200, -120]) {
      const turn = quatAxisAngle(axis, (deg * Math.PI) / 180);
      const back = quatFromAxes(quatRotate(turn, [1, 0, 0]), quatRotate(turn, [0, 1, 0]), quatRotate(turn, [0, 0, 1]));
      assert.ok(sameTurn(back, turn) < 1e-12, `axis ${axis} ${deg} deg`);
    }
  }
});

test("leanAbout: a line bent at a pivot is made to point exactly where wanted; with the pivot at its start it is the plain turn", () => {
  let seed = 99;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  for (let i = 0; i < 200; i++) {
    const lower: V3 = [0.1 * next(), 0.2 + 0.1 * next(), 0.1 * next()];
    const upper: V3 = [0.1 * next(), 0.4 + 0.2 * next(), 0.1 * next()];
    const wanted: V3 = [next(), 0.5 + next() * 0.5, next()];
    const q = leanAbout(lower, upper, wanted);
    const line = [lower[0] + quatRotate(q, upper)[0], lower[1] + quatRotate(q, upper)[1], lower[2] + quatRotate(q, upper)[2]] as V3;
    assert.ok(angle(line, wanted) < 1e-8, `case ${i}: ${angle(line, wanted)}`);
    assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-12);
  }
  const plain = leanAbout([0, 0, 0], [0, 0.5, 0], [0, 1, 1]);
  assert.ok(sameTurn(plain, quatFromTo([0, 1, 0], [0, 1, 1])) < 1e-12, "no lower part: the plain turn");
  assert.deepEqual(leanAbout([0, 0.1, 0], [0, 0.4, 0], [0, 3, 0]), [0, 0, 0, 1], "already pointing there: no turn");
  // pointing the opposite way: a half turn, finite
  const back = leanAbout([0, 0.1, 0], [0, 0.4, 0], [0, -1, 0]);
  assert.ok(back.every(Number.isFinite) && Math.abs(Math.hypot(...back) - 1) < 1e-12);
  // a bend that cannot reach the direction (the lower part is longer than the upper and points across it) falls back to the plain turn, finite
  const stuck = leanAbout([0, 0, 1], [0, 0.01, 0], [0, 0, -1]);
  assert.ok(stuck.every(Number.isFinite) && Math.abs(Math.hypot(...stuck) - 1) < 1e-12);
});

// ---- finding the bones ----------------------------------------------------------------------------------------------------------------

test("bone words: prefixes, camel case, separators and digits", () => {
  assert.deepEqual(boneWords("mixamorig:LeftUpLeg"), ["left", "up", "leg"]);
  assert.deepEqual(boneWords("UpperArm.L"), ["upper", "arm", "l"]);
  assert.deepEqual(boneWords("J_Bip_L_Hand"), ["j", "bip", "l", "hand"]);
  assert.deepEqual(boneWords("Bip01 L Thigh"), ["bip", "l", "thigh"]);
  assert.deepEqual(boneWords("spine_01"), ["spine"]);
  assert.deepEqual(boneWords("Armature|Hips"), ["hips"]);
  assert.deepEqual(boneWords(""), []);
});

test("classifyBone: the roles and sides of common names, and the bones it must leave alone", () => {
  const cases: [string, string | undefined, 0 | 1 | undefined][] = [
    ["mixamorig:Hips", "hips", undefined], ["mixamorig:Spine2", "spine", undefined], ["mixamorig:Neck", "neck", undefined], ["mixamorig:Head", "head", undefined],
    ["mixamorig:LeftShoulder", "shoulder", 0], ["mixamorig:LeftArm", "upperArm", 0], ["mixamorig:RightForeArm", "foreArm", 1], ["mixamorig:RightHand", "hand", 1],
    ["mixamorig:LeftUpLeg", "upLeg", 0], ["mixamorig:RightLeg", "lowLeg", 1], ["mixamorig:LeftFoot", "foot", 0], ["mixamorig:RightToeBase", "toe", 1],
    ["UpperLeg.L", "upLeg", 0], ["LowerLeg.R", "lowLeg", 1], ["LowerArm.L", "foreArm", 0], ["Toes.R", "toe", 1], ["Fist.L", "hand", 0], ["Abdomen", "spine", undefined], ["Torso", "spine", undefined],
    ["J_Bip_C_UpperChest", "spine", undefined], ["J_Bip_L_LowerArm", "foreArm", 0], ["J_Bip_R_ToeBase", "toe", 1],
    ["pelvis", "hips", undefined], ["thigh_l", "upLeg", 0], ["calf_r", "lowLeg", 1], ["upperarm_l", "upperArm", 0], ["lowerarm_r", "foreArm", 1], ["ball_l", "toe", 0], ["clavicle_r", "shoulder", 1],
    ["Bip01 L Calf", "lowLeg", 0], ["Bip01 R Forearm", "foreArm", 1], ["Bip01 Pelvis", "hips", undefined],
    ["CC_Base_L_Thigh", "upLeg", 0], ["upper_arm.R", "upperArm", 1], ["shin.L", "lowLeg", 0],
    // left alone: fingers, twist helpers, end markers, face, props, controls, containers
    ["mixamorig:LeftHandIndex1", undefined, undefined], ["mixamorig:LeftHandThumb2", undefined, undefined], ["LeftForeArmTwist", undefined, undefined],
    ["mixamorig:HeadTop_End", undefined, undefined], ["mixamorig:LeftToe_End", undefined, undefined], ["Jaw", undefined, undefined], ["LeftEye", undefined, undefined],
    ["upperarm_twist_01_l", undefined, undefined], ["IK_Foot_L", undefined, undefined], ["Hand_IK.R", undefined, undefined], ["weapon_r", undefined, undefined],
    ["Armature", undefined, undefined], ["root", undefined, undefined], ["Root", undefined, undefined], ["", undefined, undefined], ["Bone12", undefined, undefined],
  ];
  for (const [name, part, side] of cases) {
    const c = classifyBone(name);
    assert.equal(c?.part, part, `${name}: part`);
    if (part !== undefined && part !== "hips" && part !== "spine" && part !== "neck" && part !== "head") assert.equal(c?.side, side, `${name}: side`);
  }
});

test("mapHumanoid finds the same body parts in every rig's names, fingers and helpers do not confuse it", () => {
  for (const names of Object.keys(NAME_SETS)) {
    const rig = makeRig({ names, extras: true, axes: 4 });
    const r = mapHumanoid(rig.bind);
    assert.equal(r.ok, true, names);
    if (!r.ok) continue;
    const m = r.map;
    const label = (i: number | undefined) => (i === undefined ? "none" : rig.bind.names[i]);
    assert.equal(label(m.hips), label(rig.role.hips), `${names}: hips`);
    assert.deepEqual(m.spine.map(label), rig.role.spine.map(label), `${names}: spine, nearest the hips first`);
    assert.equal(label(m.neck), label(rig.role.neck), `${names}: neck`);
    assert.equal(label(m.head), label(rig.role.head), `${names}: head`);
    for (const s of [0, 1] as const) {
      assert.equal(label(m.upperArm[s]), label(rig.role.upperArm[s]), `${names}: upper arm ${s}`);
      assert.equal(label(m.foreArm[s]), label(rig.role.foreArm[s]), `${names}: forearm ${s}`);
      assert.equal(label(m.hand[s]), label(rig.role.hand[s]), `${names}: hand ${s}`);
      assert.equal(label(m.upLeg[s]), label(rig.role.upLeg[s]), `${names}: upper leg ${s}`);
      assert.equal(label(m.lowLeg[s]), label(rig.role.lowLeg[s]), `${names}: lower leg ${s}`);
      assert.equal(label(m.foot[s]), label(rig.role.foot[s]), `${names}: foot ${s}`);
      assert.equal(label(m.toe[s]), label(rig.role.toe[s]), `${names}: toe ${s}`);
    }
  }
});

test("the left side is the character's left (+X), whatever the order of the bones in the file", () => {
  const rig = makeRig({ names: "mixamo" });
  const r = mapHumanoid(rig.bind);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const h = prepared(rig);
  for (const part of [r.map.upperArm, r.map.foreArm, r.map.upLeg, r.map.lowLeg, r.map.foot]) {
    assert.ok((h.worldPosition[part[0]] as V3)[0] > 0, "index 0 is left, at +X");
    assert.ok((h.worldPosition[part[1]] as V3)[0] < 0, "index 1 is right, at -X");
  }
  // the same body with its bones listed in another order is mapped the same
  const order = rig.bind.names.map((_, i) => i).reverse();
  const index = new Map(order.map((old, k) => [old, k]));
  const flipped = {
    names: order.map((o) => rig.bind.names[o] as string),
    parents: order.map((o) => ((rig.bind.parents[o] as number) < 0 ? -1 : (index.get(rig.bind.parents[o] as number) as number))),
  };
  const f = mapHumanoid(flipped);
  assert.equal(f.ok, true);
  if (f.ok) assert.equal(flipped.names[f.map.upperArm[0]], rig.bind.names[r.map.upperArm[0]]);
});

test("a rig that cannot be driven is refused with the missing parts named", () => {
  const crate = mapHumanoid({ names: ["Root", "Lid", "Hinge", "Latch"], parents: [-1, 0, 0, 0] });
  assert.equal(crate.ok, false);
  if (!crate.ok) assert.ok(crate.missing.includes("hips") && crate.missing.includes("head") && crate.missing.includes("left foot"), crate.missing.join(", "));
  const noElbows = makeRig({ names: "mixamo", without: "foreArm" });
  const r = mapHumanoid(noElbows.bind);
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(r.missing, ["left forearm", "right forearm"]);
  const oneSided = makeRig({ names: "mixamo" });
  const renamed = { names: oneSided.bind.names.map((n, i) => (n.includes("Right") ? `Bone${i}` : n)), parents: oneSided.bind.parents };
  const o = mapHumanoid(renamed);
  assert.equal(o.ok, false);
  if (!o.ok) assert.deepEqual(o.missing, ["right upper arm", "right forearm", "right upper leg", "right lower leg", "right foot"]);
  const prep = prepareHumanoid(noElbows.bind);
  assert.equal(prep.ok, false);
  if (!prep.ok) assert.match(prep.reason, /cannot be driven.*left forearm/);
});

test("when several bones could be the same part, the one nearest the root is used, wherever it is listed in the file", () => {
  const rig = makeRig({ names: "mixamo" });
  // an extra "LeftArm" lower down the arm (a rig's duplicate), listed first
  const names = ["mixamorig:LeftArm_copy", ...rig.bind.names];
  const parents = [rig.role.hand[0] + 1, ...rig.bind.parents.map((p) => (p < 0 ? -1 : p + 1))];
  const r = mapHumanoid({ names, parents });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.map.upperArm[0], rig.role.upperArm[0] + 1, "the real upper arm, not the copy that hangs from the hand");
});

test("a spine bone off the path from hips to head is not part of the spine", () => {
  const rig = makeRig({ names: "mixamo", extras: false });
  const names = [...rig.bind.names, "mixamorig:Spine9"];
  const parents = [...rig.bind.parents, rig.role.upperArm[0]]; // hangs from an arm
  const r = mapHumanoid({ names, parents });
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.map.spine, rig.role.spine);
});

// ---- preparing a model ------------------------------------------------------------------------------------------------------------------

test("prepareHumanoid refuses damaged skeletons: lists of different length, bad parents, loops, legs with no length", () => {
  const rig = makeRig({ names: "mixamo" });
  const b = rig.bind;
  const shorter = { ...b, rotations: b.rotations.slice(1) };
  assert.match((prepareHumanoid(shorter) as { reason: string }).reason, /lists differ in length/);
  for (const bad of [99, -2, 3, 1.5]) {
    const parents = b.parents.slice();
    parents[3] = bad; // bone 3 is its own parent when bad === 3
    const r = prepareHumanoid({ ...b, parents });
    assert.equal(r.ok, false, `parent ${bad}`);
    if (!r.ok) assert.match(r.reason, /invalid parent/);
  }
  const loop = b.parents.slice();
  loop[0] = 1;
  loop[1] = 0; // hips and the first spine bone are each other's parent
  const r = prepareHumanoid({ ...b, parents: loop });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /loop/);
  const flat = { ...b, translations: b.translations.map((t, i) => (i === rig.role.lowLeg[0] || i === rig.role.foot[0] || i === rig.role.lowLeg[1] || i === rig.role.foot[1] ? ([0, 0, 0] as V3) : t)) };
  const z = prepareHumanoid(flat);
  assert.equal(z.ok, false);
  if (!z.ok) assert.match(z.reason, /legs have no length/);
});

test("the rest pose is rebuilt from the file's numbers: places and turns match the body that was used to write them", () => {
  for (const { label, o } of RIGS) {
    const rig = makeRig(o);
    const h = prepared(rig);
    rig.bind.names.forEach((name, i) => {
      closeV(h.worldPosition[i] as V3, rig.worldPosition[i] as V3, 1e-9, `${label}: ${name} place`);
      assert.ok(sameTurn(h.worldRotation[i] as Quat, rig.worldRotation[i] as Quat) < 1e-12, `${label}: ${name} turn`);
    });
  }
});

test("the model's size against the engine's body follows its legs, whatever unit the file is in", () => {
  const legOf = (rig: Rig) => {
    const d = (a: number, b: number) => len(sub(rig.worldPosition[a] as V3, rig.worldPosition[b] as V3));
    const r = rig.role;
    return (d(r.upLeg[0] as number, r.lowLeg[0] as number) + d(r.lowLeg[0] as number, r.foot[0] as number) + d(r.upLeg[1] as number, r.lowLeg[1] as number) + d(r.lowLeg[1] as number, r.foot[1] as number)) / 2;
  };
  const sizes: number[] = [];
  for (const o of [{ size: 1 }, { size: 0.5 }, { size: 2 }, { size: 1, armature: { scale: 0.01 } }, { size: 1, armature: { scale: 0.0254 } }] as RigOptions[]) {
    const rig = makeRig({ axes: 6, ...o });
    const h = prepared(rig);
    close(h.size, legOf(rig) / (BODY.thigh + BODY.shin), 1e-9, JSON.stringify(o));
    sizes.push(h.size);
  }
  close((sizes[1] as number) * 2, sizes[0] as number, 1e-9, "half the size, half the number");
  close((sizes[2] as number) / 2, sizes[0] as number, 1e-9, "twice the size, twice the number");
  close(sizes[3] as number, sizes[0] as number, 1e-9, "a model in centimetres under a 0.01 Armature is the same body");
  close(sizes[4] as number, sizes[0] as number, 1e-9, "inches under a 0.0254 Armature");
});

// ---- posing -----------------------------------------------------------------------------------------------------------------------------

test("every clip at every moment: the limbs point exactly where the engine's own skeleton points them", () => {
  for (const { label, o } of RIGS) {
    const rig = makeRig(o);
    const h = prepared(rig);
    const r = rig.role;
    for (const clip of CLIP_NAMES) {
      for (const t of times(clip)) {
        const pose = poseFor(clip, t);
        const S = skeletonFor(pose, 1);
        const p = poseHumanoid(h, clip, pose);
        for (const s of [0, 1] as const) {
          const where = `${label} / ${clip} @${t.toFixed(3)} / side ${s}`;
          const dir = (a: number, b: number) => unit(sub(p.worldPosition[b] as V3, p.worldPosition[a] as V3));
          assert.ok(angle(dir(r.upperArm[s] as number, r.foreArm[s] as number), unit(sub(S.arms[s].mid, S.arms[s].root))) < 1e-8, `${where}: upper arm`);
          assert.ok(angle(dir(r.foreArm[s] as number, r.hand[s] as number), unit(sub(S.arms[s].end, S.arms[s].mid))) < 1e-8, `${where}: forearm`);
          assert.ok(angle(dir(r.upLeg[s] as number, r.lowLeg[s] as number), unit(sub(S.legs[s].mid, S.legs[s].root))) < 1e-8, `${where}: thigh`);
          assert.ok(angle(dir(r.lowLeg[s] as number, r.foot[s] as number), unit(sub(S.legs[s].end, S.legs[s].mid))) < 1e-8, `${where}: shin`);
        }
      }
    }
  }
});

test("bones keep their lengths: poses only turn bones, never stretch them", () => {
  for (const { label, o } of RIGS) {
    const rig = makeRig(o);
    const h = prepared(rig);
    for (const clip of CLIP_NAMES) {
      for (const t of times(clip)) {
        const p = poseHumanoid(h, clip, poseFor(clip, t));
        rig.bind.parents.forEach((parent, i) => {
          if (parent < 0 || i === rig.role.hips) return;
          const rest = len(sub(rig.worldPosition[i] as V3, rig.worldPosition[parent] as V3));
          close(len(sub(p.worldPosition[i] as V3, p.worldPosition[parent] as V3)), rest, 1e-9, `${label} / ${clip}: ${rig.bind.names[i]}`);
        });
      }
    }
  }
});

test("the local turns and the hips' place rebuild the posed body (what the 3D scene sets on the bone nodes is consistent)", () => {
  for (const { label, o } of RIGS) {
    const rig = makeRig(o);
    const h = prepared(rig);
    for (const clip of CLIP_NAMES) {
      for (const t of times(clip)) {
        const p = poseHumanoid(h, clip, poseFor(clip, t));
        const f = forward(rig.bind, p.rotations, rig.role.hips, p.hipsTranslation);
        rig.bind.names.forEach((name, i) => {
          closeV(f.position[i] as V3, p.worldPosition[i] as V3, 1e-9, `${label} / ${clip} @${t.toFixed(2)}: ${name} place`);
          assert.ok(sameTurn(f.rotation[i] as Quat, p.worldRotation[i] as Quat) < 1e-12, `${label} / ${clip}: ${name} turn`);
        });
      }
    }
  }
});

test("only turns are set: every other bone's place relative to its parent stays what the file says", () => {
  const rig = makeRig({ names: "mixamo", axes: 8, extras: true });
  const h = prepared(rig);
  const p = poseHumanoid(h, "Walk", poseFor("Walk", 0.3));
  // the hips are the one bone whose place is set (the body moves through the world); all others are turns about their parents
  const f = forward(rig.bind, p.rotations, rig.role.hips, p.hipsTranslation);
  const moved = f.position.map((pos, i) => ((rig.bind.parents[i] as number) < 0 ? 0 : len(sub(pos, f.position[rig.bind.parents[i] as number] as V3))));
  rig.bind.parents.forEach((parent, i) => {
    if (parent < 0 || i === rig.role.hips) return;
    close(moved[i] as number, len(rig.bind.translations[i] as V3) * (rig.bind.rootScale ?? 1), 1e-9, rig.bind.names[i] as string);
  });
});

test("the trunk turns as one piece: bones above the first spine bone keep their relative turns, and the trunk points where the engine's does", () => {
  for (const { label, o } of RIGS) {
    const rig = makeRig(o);
    const h = prepared(rig);
    const rest = rig.bind.rotations;
    let worst = 0;
    for (const clip of CLIP_NAMES) {
      for (const t of times(clip)) {
        const pose = poseFor(clip, t);
        const S = skeletonFor(pose, 1);
        const p = poseHumanoid(h, clip, pose);
        for (const b of rig.role.spine.slice(1)) assert.ok(sameTurn(p.rotations[b] as Quat, rest[b] as Quat) < 1e-12, `${label} / ${clip}: ${rig.bind.names[b]} is turned by the spine bone below it only`);
        assert.ok(sameTurn(p.rotations[rig.role.neck] as Quat, rest[rig.role.neck] as Quat) < 1e-12, `${label} / ${clip}: the neck follows the trunk`);
        for (const s of [0, 1]) assert.ok(sameTurn(p.rotations[rig.role.shoulder[s] as number] as Quat, rest[rig.role.shoulder[s] as number] as Quat) < 1e-12, `${label} / ${clip}: the shoulders follow the trunk`);
        // hips to neck against the engine's hips to neck base
        const chord = unit(sub(p.worldPosition[rig.role.neck] as V3, p.worldPosition[rig.role.hips] as V3));
        worst = Math.max(worst, angle(chord, unit(sub(S.neckBase, S.hips))));
      }
    }
    assert.ok(worst < 1e-8, `${label}: the trunk is ${((worst * 180) / Math.PI).toFixed(4)} degrees off the engine's`);
  }
});

test("the head takes the engine head's turn (nod and turn), the neck only follows", () => {
  const rig = makeRig({ names: "unreal", axes: 17, rootBone: true });
  const h = prepared(rig);
  for (const clip of ["Idle", "Talk", "Swim", "Fall", "Run"]) {
    for (const t of times(clip)) {
      const pose = poseFor(clip, t);
      const S = skeletonFor(pose, 1);
      const p = poseHumanoid(h, clip, pose);
      const change = quatMul(p.worldRotation[rig.role.head] as Quat, quatInv(h.worldRotation[rig.role.head] as Quat));
      const o = S.head([0, 0, 0]);
      for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]) {
        assert.ok(angle(quatRotate(change, axis), unit(sub(S.head(axis), o))) < 1e-8, `${clip} @${t.toFixed(2)}: head axis ${axis}`);
      }
    }
  }
  // a head that nods and turns really does: the Idle clip turns the head a little to each side
  const forward = (t: number) => quatRotate(poseHumanoid(h, "Idle", poseFor("Idle", t)).worldRotation[rig.role.head] as Quat, [0, 0, 1]);
  const turned = [0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 2.8].map((t) => forward(t)[0]);
  assert.ok(Math.max(...turned) - Math.min(...turned) > 0.001, "the head moves over the clip");
});

test("feet are planted for standing clips: the lowest sole is on the floor, none below it", () => {
  for (const { label, o } of RIGS) {
    const rig = makeRig(o);
    const h = prepared(rig);
    const soles = [...rig.role.foot, ...rig.role.toe];
    for (const clip of ["Idle", "Walk", "Run", "Wave", "Talk", "Sit"]) {
      for (const t of times(clip)) {
        const p = poseHumanoid(h, clip, poseFor(clip, t));
        const heights = soles.map((b) => (p.worldPosition[b] as V3)[1] - (rig.worldPosition[b] as V3)[1]);
        close(Math.min(...heights), 0, 1e-9, `${label} / ${clip} @${t.toFixed(2)}: lowest sole`);
      }
    }
  }
});

test("swimming and falling are not planted (the body is not on the floor), unless asked", () => {
  const rig = makeRig({ names: "mixamo", axes: 2, rootBone: true });
  const h = prepared(rig);
  for (const clip of ["Swim", "Fall"]) {
    for (const t of times(clip)) {
      const pose = poseFor(clip, t);
      const S = skeletonFor(pose, 1);
      const free = poseHumanoid(h, clip, pose);
      const expected: V3 = [(rig.worldPosition[rig.role.hips] as V3)[0] + S.hips[0] * h.size, (rig.worldPosition[rig.role.hips] as V3)[1] + (S.hips[1] - BODY.hips) * h.size, (rig.worldPosition[rig.role.hips] as V3)[2] + S.hips[2] * h.size];
      closeV(free.worldPosition[rig.role.hips] as V3, expected, 1e-9, `${clip} @${t.toFixed(2)}: hips go where the engine's go, scaled`);
    }
  }
  // asked to plant, the lowest sole is on the floor even in a swim
  const forced = poseHumanoid(h, "Swim", poseFor("Swim", 0.3), { plant: true });
  const soles = [...rig.role.foot, ...rig.role.toe];
  close(Math.min(...soles.map((b) => (forced.worldPosition[b] as V3)[1] - (rig.worldPosition[b] as V3)[1])), 0, 1e-9, "forced plant");
  // and a walk that is not planted floats where the engine's hips put it
  const walkFree = poseHumanoid(h, "Walk", poseFor("Walk", 0.25), { plant: false });
  const walkPlanted = poseHumanoid(h, "Walk", poseFor("Walk", 0.25));
  assert.ok((walkPlanted.worldPosition[rig.role.hips] as V3)[1] < (walkFree.worldPosition[rig.role.hips] as V3)[1] - 0.05, "planting lowers the body when both feet have swung up");
  // a bone above the hips (the rig's Root) is not lifted by the planting
  closeV(walkPlanted.worldPosition[0] as V3, rig.worldPosition[0] as V3, 1e-12, "Root stays where the file puts it");
});

test("the clips look like their names: the wave raises one hand, a walk swings the legs in turn, a sit folds the legs, a run leans, a swim lies down", () => {
  const rig = makeRig({ names: "quaternius", axes: 13 });
  const h = prepared(rig);
  const r = rig.role;
  const at = (p: { worldPosition: V3[] }, b: number) => p.worldPosition[b] as V3;
  // Idle: arms and legs hang
  const idle = poseHumanoid(h, "Idle", poseFor("Idle", 0));
  for (const s of [0, 1]) {
    assert.ok(unit(sub(at(idle, r.foreArm[s] as number), at(idle, r.upperArm[s] as number)))[1] < -0.9, "an idle arm hangs");
    assert.ok(unit(sub(at(idle, r.lowLeg[s] as number), at(idle, r.upLeg[s] as number)))[1] < -0.99, "an idle leg is straight down");
  }
  // Wave: the right hand (the character's right, -X) goes up and out, the left hangs
  const wave = poseHumanoid(h, "Wave", poseFor("Wave", 0.3));
  assert.ok(at(wave, r.hand[1] as number)[1] - at(wave, r.upperArm[1] as number)[1] > 0.15, "the waving hand is above its shoulder");
  assert.ok(at(wave, r.hand[1] as number)[0] < at(wave, r.upperArm[1] as number)[0], "and out to the right");
  assert.ok(at(wave, r.hand[0] as number)[1] - at(wave, r.upperArm[0] as number)[1] < -0.3, "the other hand hangs");
  // Walk: the ankles swing forward and back, in turn
  const swing = (side: number, t: number) => at(poseHumanoid(h, "Walk", poseFor("Walk", t)), r.foot[side] as number)[2] - (rig.worldPosition[r.foot[side] as number] as V3)[2];
  assert.ok(swing(0, 0.25) > 0.2 && swing(1, 0.25) < -0.2, "left forward while right is back");
  assert.ok(swing(0, 0.75) < -0.2 && swing(1, 0.75) > 0.2, "half a stride later it is the other way round");
  // Sit: the thighs are level and point forward; the hips are much lower than standing
  const sit = poseHumanoid(h, "Sit", poseFor("Sit", 0));
  for (const s of [0, 1]) assert.ok(unit(sub(at(sit, r.lowLeg[s] as number), at(sit, r.upLeg[s] as number)))[2] > 0.95, "a sitting thigh points forward");
  assert.ok(at(idle, r.hips)[1] - at(sit, r.hips)[1] > 0.15 * h.size, "the hips are lower when sitting");
  // Run: the trunk leans forward
  const run = poseHumanoid(h, "Run", poseFor("Run", 0.1));
  assert.ok(unit(sub(at(run, r.neck), at(run, r.hips)))[2] > 0.1, "a runner leans forward");
  // Swim: the body lies face down (the trunk points mostly forward)
  const swim = poseHumanoid(h, "Swim", poseFor("Swim", 0.1));
  assert.ok(unit(sub(at(swim, r.neck), at(swim, r.hips)))[2] > 0.7, "a swimmer's trunk is nearly level");
});

test("everything is finite and every turn is a unit turn, across rigs, clips and a fine sweep of time", () => {
  for (const { label, o } of RIGS) {
    const rig = makeRig(o);
    const h = prepared(rig);
    for (const clip of CLIP_NAMES) {
      const period = CLIP_PERIOD[clip] || 1;
      for (let k = 0; k <= 60; k++) {
        const p = poseHumanoid(h, clip, poseFor(clip, (period * k) / 60));
        for (const q of [...p.rotations, ...p.worldRotation]) assert.ok(q.every(Number.isFinite) && Math.abs(Math.hypot(...q) - 1) < 1e-9, `${label} / ${clip}: ${q}`);
        for (const v of [...p.worldPosition, p.hipsTranslation]) assert.ok(v.every(Number.isFinite), `${label} / ${clip}: ${v}`);
      }
    }
  }
});

test("clips that repeat give the same numbers a period later; poses are deterministic and nothing is modified", () => {
  const rig = makeRig({ names: "mixamo", axes: 4, armature: { scale: 0.01 }, extras: true });
  const before = JSON.stringify(rig.bind);
  const h = prepared(rig);
  assert.equal(JSON.stringify(rig.bind), before, "preparing does not change the skeleton it was given");
  const frozen = JSON.stringify(h);
  for (const clip of CLIP_NAMES) {
    const period = CLIP_PERIOD[clip] || 1;
    const a = poseHumanoid(h, clip, poseFor(clip, 0.3 * period));
    const b = poseHumanoid(h, clip, poseFor(clip, 0.3 * period));
    assert.equal(JSON.stringify(a), JSON.stringify(b), `${clip}: same input, same numbers`);
    if (CLIP_PERIOD[clip] !== 0) {
      const later = poseHumanoid(h, clip, poseFor(clip, 0.3 * period + period));
      a.rotations.forEach((q, i) => assert.ok(sameTurn(q, later.rotations[i] as Quat) < 1e-9, `${clip}: bone ${i} after a period`));
    }
  }
  assert.equal(JSON.stringify(h), frozen, "posing does not change the prepared model");
});

test("a rig with a rigid trunk (no spine bones) and no neck can still be posed", () => {
  const rig = makeRig({ names: "mixamo", spineBones: 0, axes: 5 });
  const names = rig.bind.names.slice();
  // the head hangs straight from the hips' child chain: drop the neck bone by renaming it to something the retarget ignores
  names[rig.role.neck] = "Collar_Bone_X";
  const h = prepareHumanoid({ ...rig.bind, names });
  assert.equal(h.ok, true, h.ok ? "" : h.reason);
  if (!h.ok) return;
  assert.deepEqual(h.humanoid.map.spine, []);
  assert.equal(h.humanoid.map.neck, undefined);
  const p = poseHumanoid(h.humanoid, "Run", poseFor("Run", 0.1));
  assert.ok(p.rotations.every((q) => q.every(Number.isFinite)));
  const leaning = unit(sub(p.worldPosition[rig.role.head] as V3, p.worldPosition[rig.role.hips] as V3));
  assert.ok(leaning[2] > 0.05, "the body still leans, from the pelvis");
});

// ---- reading the skeleton from a file ------------------------------------------------------------------------------------------------

test("bindSkeletonFromGlb: the skeleton read from a .glb is the one written, with the Armature folded into the root", () => {
  for (const matrices of [false, true]) {
    for (const { label, o } of RIGS) {
      const rig = makeRig(o);
      const hasArmature = o.armature !== undefined;
      const r = bindSkeletonFromGlb(rigGlb(rig, { armature: hasArmature, matrices }));
      assert.equal(r.ok, true, `${label}: ${r.ok ? "" : r.reason}`);
      if (!r.ok) continue;
      assert.deepEqual(r.bind.names, rig.bind.names);
      assert.deepEqual(r.bind.parents, rig.bind.parents);
      const eps = matrices ? 1e-9 : 1e-12;
      r.bind.translations.forEach((t, i) => closeV(t, rig.bind.translations[i] as V3, eps * Math.max(1, len(t)), `${label}: translation ${i}`));
      r.bind.rotations.forEach((q, i) => assert.ok(sameTurn(q, rig.bind.rotations[i] as Quat) < 1e-12, `${label}: rotation ${i}`));
      close(r.bind.rootScale ?? 1, rig.bind.rootScale ?? 1, 1e-12, `${label}: root scale`);
      if (hasArmature) closeV(r.bind.rootTranslation ?? [0, 0, 0], rig.bind.rootTranslation ?? [0, 0, 0], 1e-12, `${label}: root place`);
      // and the whole way: file -> skeleton -> rest pose is where the body stood
      const h = prepareHumanoid(r.bind);
      assert.equal(h.ok, true);
      if (h.ok) rig.bind.names.forEach((name, i) => closeV(h.humanoid.worldPosition[i] as V3, rig.worldPosition[i] as V3, 1e-8, `${label}: ${name} from the file`));
    }
  }
});

test("bindSkeletonFromGlb: nodes above the Armature are folded in, and the order the skin lists its joints in does not matter", () => {
  const rig = makeRig({ names: "mixamo", axes: 3, armature: { scale: 0.01 } });
  const doc = rigDoc(rig, { armature: true }) as { nodes: Record<string, unknown>[]; scenes: { nodes: number[] }[]; skins: { joints: number[] }[] };
  const scene = doc.nodes.length;
  doc.nodes.push({ name: "Scene", translation: [1, 2, 3], scale: [2, 2, 2], children: [0] });
  doc.scenes = [{ nodes: [scene, scene - 1] }];
  doc.skins[0]!.joints.reverse();
  const r = bindSkeletonFromGlb(makeGlb(doc as never, 36));
  assert.equal(r.ok, true, r.ok ? "" : r.reason);
  if (!r.ok) return;
  assert.deepEqual(r.bind.names, rig.bind.names.slice().reverse());
  close(r.bind.rootScale ?? 0, 0.02, 1e-12, "2 x 0.01");
  const h = prepareHumanoid(r.bind);
  assert.equal(h.ok, true, h.ok ? "" : h.reason);
  if (!h.ok) return;
  const wanted = (b: string): V3 => {
    const p = rig.worldPosition[rig.bind.names.indexOf(b)] as V3;
    return [p[0] * 2 + 1, p[1] * 2 + 2, p[2] * 2 + 3];
  };
  r.bind.names.forEach((name, i) => closeV(h.humanoid.worldPosition[i] as V3, wanted(name), 1e-8, name));
});

test("bindSkeletonFromGlb: turns and places above the skeleton are composed in order (a scene turned a quarter, an Armature turned back)", () => {
  const rig = makeRig({ names: "mixamo", axes: 6, armature: { scale: 0.01, translation: [0.3, 0.1, -0.2] } });
  const doc = rigDoc(rig, { armature: true }) as { nodes: Record<string, unknown>[]; scenes: { nodes: number[] }[] };
  const sceneT: V3 = [0.5, 1, 2];
  const T = rig.bind.rootTranslation as V3;
  // the scene turns +90 degrees about X: (x, y, z) -> (x, -z, y); undo that for the Armature's own place
  const d: V3 = [T[0] - sceneT[0], T[1] - sceneT[1], T[2] - sceneT[2]];
  doc.nodes[0] = { ...doc.nodes[0], rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2], translation: [d[0], d[2], -d[1]] };
  const scene = doc.nodes.length;
  doc.nodes.push({ name: "Scene", rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2], translation: sceneT, children: [0] });
  doc.scenes = [{ nodes: [scene, scene - 1] }];
  const r = bindSkeletonFromGlb(makeGlb(doc as never, 36));
  assert.equal(r.ok, true, r.ok ? "" : r.reason);
  if (!r.ok) return;
  assert.ok(sameTurn(r.bind.rootRotation ?? [0, 0, 0, 1], [0, 0, 0, 1]) < 1e-12, "the two quarter turns cancel");
  const h = prepared({ ...rig, bind: r.bind });
  rig.bind.names.forEach((name, i) => closeV(h.worldPosition[i] as V3, rig.worldPosition[i] as V3, 1e-8, name));
});

test("bindSkeletonFromGlb: turns above the skeleton compose in the order of the file even when they do not cancel", () => {
  const rig = makeRig({ names: "mixamo" });
  const doc = rigDoc(rig, { armature: true }) as { nodes: Record<string, unknown>[]; scenes: { nodes: number[] }[] };
  doc.nodes[0] = { ...doc.nodes[0], scale: [1, 1, 1], translation: [0, 0, 0], rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2] }; // the Armature: a quarter turn about X
  const scene = doc.nodes.length;
  doc.nodes.push({ name: "Scene", rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], children: [0] }); // above it: a quarter turn about Y
  doc.scenes = [{ nodes: [scene, scene - 1] }];
  const r = bindSkeletonFromGlb(makeGlb(doc as never, 36));
  assert.equal(r.ok, true, r.ok ? "" : r.reason);
  if (!r.ok) return;
  // a vector meets the Armature's turn first: (1,2,3) -> (1,-3,2) about X, then the Scene's: (x,y,z) -> (z,y,-x) about Y
  closeV(quatRotate(r.bind.rootRotation ?? [0, 0, 0, 1], [1, 2, 3]), [2, -3, -1], 1e-12, "composed turn");
});

test("zero-length bones (a hand sitting on the elbow, as some rigs do) give finite numbers, not NaN", () => {
  const rig = makeRig({ names: "mixamo", axes: 3 });
  const translations = rig.bind.translations.map((t, i) => (i === rig.role.hand[0] || i === rig.role.foot[1] ? ([0, 0, 0] as V3) : t));
  const h = prepared({ ...rig, bind: { ...rig.bind, translations } });
  for (const clip of CLIP_NAMES) {
    for (const t of times(clip)) {
      const p = poseHumanoid(h, clip, poseFor(clip, t));
      for (const q of p.rotations) assert.ok(q.every(Number.isFinite), `${clip}: ${q}`);
      for (const v of p.worldPosition) assert.ok(v.every(Number.isFinite), `${clip}: ${v}`);
    }
  }
});

test("bindSkeletonFromGlb: a node given as a matrix is read with its own size, turn and place", () => {
  const rig = makeRig({ names: "mixamo", axes: 2 });
  const withMatrix = (m: number[]) => {
    const doc = rigDoc(rig, { armature: true }) as { nodes: Record<string, unknown>[] };
    doc.nodes[0] = { name: "Armature", matrix: m, children: (doc.nodes[0] as { children: number[] }).children };
    return doc;
  };
  const uniform = bindSkeletonFromGlb(makeGlb(withMatrix([0.01, 0, 0, 0, 0, 0.01, 0, 0, 0, 0, 0.01, 0, 4, 5, 6, 1]) as never, 36));
  assert.equal(uniform.ok, true);
  if (uniform.ok) {
    close(uniform.bind.rootScale ?? 0, 0.01, 1e-12, "size from the matrix");
    closeV(uniform.bind.rootTranslation ?? [0, 0, 0], [4, 5, 6], 1e-12, "place from the matrix");
  }
  for (const [axis, m] of [["Y", [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]], ["Z", [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1]], ["X", [3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]]] as const) {
    const r = bindSkeletonFromGlb(makeGlb(withMatrix(m.slice()) as never, 36));
    assert.equal(r.ok, false, `stretched along ${axis}`);
    if (!r.ok) assert.match(r.reason, /unevenly/);
  }
});

test("bindSkeletonFromGlb: files that cannot be read as a person's skeleton say why", () => {
  const rig = makeRig({ names: "mixamo", armature: { scale: 0.01 } });
  const withDoc = (edit: (d: { nodes: Record<string, unknown>[]; skins?: { joints: unknown[] }[]; [k: string]: unknown }) => void) => {
    const doc = rigDoc(rig, { armature: true }) as never;
    edit(doc);
    return bindSkeletonFromGlb(makeGlb(doc, 36));
  };
  const reason = (r: ReturnType<typeof bindSkeletonFromGlb>) => (r.ok ? "ok" : r.reason);
  assert.match(reason(bindSkeletonFromGlb(new Uint8Array(40))), /not a \.glb/);
  assert.match(reason(withDoc((d) => delete d.skins)), /no skeleton/);
  assert.match(reason(withDoc((d) => { d.skins = [{ joints: [] }]; })), /no skeleton/);
  assert.match(reason(withDoc((d) => d.skins?.[0]?.joints.push(9999))), /not in the file/);
  assert.match(reason(withDoc((d) => { d.nodes[5] = { ...d.nodes[5], scale: [2, 2, 2] }; })), /is scaled/);
  assert.match(reason(withDoc((d) => { d.nodes[0] = { ...d.nodes[0], scale: [1, 2, 1] }; })), /scaled unevenly/);
  assert.match(reason(bindSkeletonFromGlb(rigGlb(rig, { armature: true }), 3)), /no skeleton/);
});

test("bindSkeletonFromGlb: a node that sits between two joints without being one is refused, not silently dropped", () => {
  const rig = makeRig({ names: "mixamo" });
  const doc = rigDoc(rig) as { nodes: Record<string, unknown>[]; skins: { joints: number[] }[] };
  // a non-joint node with its own turn between the hips and the first spine bone
  const extra = doc.nodes.length;
  doc.nodes.push({ name: "Wrapper", rotation: [0, 0.38268343, 0, 0.92387953], children: [rig.role.spine[0]] });
  const hips = doc.nodes[rig.role.hips] as { children: number[] };
  hips.children = hips.children.map((c) => (c === rig.role.spine[0] ? extra : c));
  const r = bindSkeletonFromGlb(makeGlb(doc as never, 36));
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /Wrapper/);
});

test("bindSkeletonFromGlb: two root joints that hang from different places are refused", () => {
  const rig = makeRig({ names: "mixamo", extras: false });
  const doc = rigDoc(rig) as { nodes: Record<string, unknown>[]; skins: { joints: number[] }[]; scenes: { nodes: number[] }[] };
  const holder = doc.nodes.length;
  const stray = holder + 1;
  doc.nodes.push({ name: "Holder", translation: [5, 0, 0], children: [stray] }, { name: "StrayRoot", translation: [0, 1, 0] });
  doc.skins[0]!.joints.push(stray);
  doc.scenes[0]!.nodes.push(holder);
  const r = bindSkeletonFromGlb(makeGlb(doc as never, 36));
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /different|StrayRoot|root/i);
});

test("bindSkeletonFromGlb: bones that form a ring are refused", () => {
  const doc = rigDoc(makeRig({ names: "mixamo" })) as { nodes: Record<string, unknown>[] };
  doc.nodes[0] = { ...doc.nodes[0], children: [...((doc.nodes[0] as { children?: number[] }).children ?? []), 1] };
  doc.nodes[1] = { ...doc.nodes[1], children: [...((doc.nodes[1] as { children?: number[] }).children ?? []), 0] };
  const r = bindSkeletonFromGlb(makeGlb(doc as never, 36));
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /loop/);
});

test("bindSkeletonFromGlb: a loop of plain nodes above a joint does not hang the reader, and a joint listed twice is refused", () => {
  const doc = rigDoc(makeRig({ names: "mixamo" })) as { nodes: Record<string, unknown>[]; skins: { joints: number[] } [] };
  const a = doc.nodes.length;
  doc.nodes.push({ name: "A", children: [a + 1, 0] }, { name: "B", children: [a] });
  const r = bindSkeletonFromGlb(makeGlb(doc as never, 36));
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /loop/);
  const twice = rigDoc(makeRig({ names: "mixamo" })) as { skins: { joints: number[] }[] };
  twice.skins[0]!.joints.push(0);
  const t = bindSkeletonFromGlb(makeGlb(twice as never, 36));
  assert.equal(t.ok, false);
  if (!t.ok) assert.match(t.reason, /twice/);
});
