/**
 * Builds human skeletons in memory for the tests of the humanoid retarget (and later the ragdoll). Not used by the app.
 * The same body can be given the bone names of any common rig, any local bone axes, a size, and an "Armature" above it with its own scale
 * (the way a Mixamo file in centimetres comes out of a converter), so the tests can show the retarget never relies on one rig's habits.
 */
import { quatInv, quatMul, quatNorm, quatRotate } from "./humanoid-retarget.ts";
import { makeGlb } from "./glb-fixture.ts";
import type { BindSkeleton, Quat } from "./humanoid-retarget.ts";
import type { V3 } from "./generator-figure.ts";
import type { GlbDoc } from "./glb-fixture.ts";

/** How one rig names its bones. A `*` in a name is replaced by the side's token. */
export interface NameSet {
  tokens: [string, string];
  hips: string;
  spine: string[];
  neck: string;
  head: string;
  shoulder: string;
  upperArm: string;
  foreArm: string;
  hand: string;
  upLeg: string;
  lowLeg: string;
  foot: string;
  toe: string;
  /** Bones the retarget must leave alone: fingers under the hand, a twist helper under the upper arm, end markers. */
  fingers: string[];
  helpers: { name: string; under: "head" | "toe" | "upperArm" | "foreArm" }[];
}

export const NAME_SETS: Record<string, NameSet> = {
  mixamo: {
    tokens: ["Left", "Right"], hips: "mixamorig:Hips", spine: ["mixamorig:Spine", "mixamorig:Spine1", "mixamorig:Spine2"], neck: "mixamorig:Neck", head: "mixamorig:Head",
    shoulder: "mixamorig:*Shoulder", upperArm: "mixamorig:*Arm", foreArm: "mixamorig:*ForeArm", hand: "mixamorig:*Hand",
    upLeg: "mixamorig:*UpLeg", lowLeg: "mixamorig:*Leg", foot: "mixamorig:*Foot", toe: "mixamorig:*ToeBase",
    fingers: ["mixamorig:*HandIndex1", "mixamorig:*HandThumb1", "mixamorig:*HandPinky1"],
    helpers: [{ name: "mixamorig:HeadTop_End", under: "head" }, { name: "mixamorig:*Toe_End", under: "toe" }],
  },
  quaternius: {
    tokens: ["L", "R"], hips: "Hips", spine: ["Abdomen", "Torso"], neck: "Neck", head: "Head",
    shoulder: "Shoulder.*", upperArm: "UpperArm.*", foreArm: "LowerArm.*", hand: "Fist.*",
    upLeg: "UpperLeg.*", lowLeg: "LowerLeg.*", foot: "Foot.*", toe: "Toes.*",
    fingers: ["Index1.*", "Thumb1.*"], helpers: [],
  },
  vrm: {
    tokens: ["L", "R"], hips: "J_Bip_C_Hips", spine: ["J_Bip_C_Spine", "J_Bip_C_Chest", "J_Bip_C_UpperChest"], neck: "J_Bip_C_Neck", head: "J_Bip_C_Head",
    shoulder: "J_Bip_*_Shoulder", upperArm: "J_Bip_*_UpperArm", foreArm: "J_Bip_*_LowerArm", hand: "J_Bip_*_Hand",
    upLeg: "J_Bip_*_UpperLeg", lowLeg: "J_Bip_*_LowerLeg", foot: "J_Bip_*_Foot", toe: "J_Bip_*_ToeBase",
    fingers: ["J_Bip_*_Index1", "J_Bip_*_Thumb1"], helpers: [],
  },
  unreal: {
    tokens: ["l", "r"], hips: "pelvis", spine: ["spine_01", "spine_02", "spine_03"], neck: "neck_01", head: "head",
    shoulder: "clavicle_*", upperArm: "upperarm_*", foreArm: "lowerarm_*", hand: "hand_*",
    upLeg: "thigh_*", lowLeg: "calf_*", foot: "foot_*", toe: "ball_*",
    fingers: ["index_01_*", "thumb_01_*"],
    helpers: [{ name: "upperarm_twist_01_*", under: "upperArm" }, { name: "lowerarm_twist_01_*", under: "foreArm" }],
  },
  blender: {
    tokens: ["L", "R"], hips: "pelvis", spine: ["spine", "spine.001"], neck: "neck", head: "head",
    shoulder: "shoulder.*", upperArm: "upper_arm.*", foreArm: "forearm.*", hand: "hand.*",
    upLeg: "thigh.*", lowLeg: "shin.*", foot: "foot.*", toe: "toe.*",
    fingers: ["f_index.01.*"], helpers: [],
  },
  biped: {
    tokens: ["L", "R"], hips: "Bip01 Pelvis", spine: ["Bip01 Spine", "Bip01 Spine1"], neck: "Bip01 Neck", head: "Bip01 Head",
    shoulder: "Bip01 * Clavicle", upperArm: "Bip01 * UpperArm", foreArm: "Bip01 * Forearm", hand: "Bip01 * Hand",
    upLeg: "Bip01 * Thigh", lowLeg: "Bip01 * Calf", foot: "Bip01 * Foot", toe: "Bip01 * Toe0",
    fingers: ["Bip01 * Finger0"], helpers: [],
  },
};

export interface RigOptions {
  names?: keyof typeof NAME_SETS;
  /** Local bone axes: "identity" (every bone's axes are the world's) or a seed for arbitrary ones. */
  axes?: "identity" | number;
  /** Everything above the skeleton's root: an "Armature" with a size and a place. */
  armature?: { scale: number; translation?: V3 };
  /** Overall size multiplier of the body (1 = about 1.7 m). */
  size?: number;
  /** Add the bones that must be ignored (fingers, twist helpers, end markers). */
  extras?: boolean;
  /** Put a "Root" bone above the hips. */
  rootBone?: boolean;
  /** Spine bones to use (the name set's first n). */
  spineBones?: number;
  /** Leave out one of the named bones (to test a rig that cannot be driven). */
  without?: string;
}

export interface Rig {
  bind: BindSkeleton;
  /** Bone index per role (arms, legs: [left, right]). */
  role: { hips: number; spine: number[]; neck: number; head: number; shoulder: number[]; upperArm: number[]; foreArm: number[]; hand: number[]; upLeg: number[]; lowLeg: number[]; foot: number[]; toe: number[] };
  /** The rest pose computed independently of the retarget code: world place and turn of every bone, in metres. */
  worldPosition: V3[];
  worldRotation: Quat[];
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomTurn(next: () => number): Quat {
  const u1 = next();
  const u2 = next();
  const u3 = next();
  return [Math.sqrt(1 - u1) * Math.sin(2 * Math.PI * u2), Math.sqrt(1 - u1) * Math.cos(2 * Math.PI * u2), Math.sqrt(u1) * Math.sin(2 * Math.PI * u3), Math.sqrt(u1) * Math.cos(2 * Math.PI * u3)];
}

/** A person in a T-pose (left = +X, up = +Y, facing +Z) standing on the floor, with the names and axes asked for. */
export function makeRig(o: RigOptions = {}): Rig {
  const set = NAME_SETS[o.names ?? "mixamo"] as NameSet;
  const k = o.size ?? 1;
  const next = rng(typeof o.axes === "number" ? o.axes : 1);
  const bones: { name: string; parent: number; pos: V3 }[] = [];
  const role: Rig["role"] = { hips: -1, spine: [], neck: -1, head: -1, shoulder: [-1, -1], upperArm: [-1, -1], foreArm: [-1, -1], hand: [-1, -1], upLeg: [-1, -1], lowLeg: [-1, -1], foot: [-1, -1], toe: [-1, -1] };
  const add = (name: string, parent: number, x: number, y: number, z: number): number => {
    bones.push({ name, parent, pos: [x * k, y * k, z * k] });
    return bones.length - 1;
  };
  const side = (template: string, s: 0 | 1) => template.replace("*", set.tokens[s]);
  const skip = (name: string) => o.without !== undefined && o.without === name;
  let rootIndex = -1;
  if (o.rootBone) rootIndex = add("Root", -1, 0, 0, 0);
  role.hips = add(set.hips, rootIndex, 0, 1.0, 0);
  const nSpine = Math.min(o.spineBones ?? set.spine.length, set.spine.length);
  let top = role.hips;
  for (let i = 0; i < nSpine; i++) {
    top = add(set.spine[i] as string, top, 0, 1.0 + (0.5 * (i + 1)) / (nSpine + 1), 0.01 * (i + 1));
    role.spine.push(top);
  }
  role.neck = add(set.neck, top, 0, 1.5, 0.02);
  role.head = add(set.head, role.neck, 0, 1.6, 0.02);
  for (const s of [0, 1] as const) {
    const sign = s === 0 ? 1 : -1;
    role.shoulder[s] = add(side(set.shoulder, s), top, sign * 0.06, 1.44, 0.02);
    role.upperArm[s] = add(side(set.upperArm, s), role.shoulder[s] as number, sign * 0.17, 1.44, 0);
    if (o.extras) for (const h of set.helpers) if (h.under === "upperArm") add(side(h.name, s), role.upperArm[s] as number, sign * 0.3, 1.44, 0);
    role.foreArm[s] = skip("foreArm") ? (role.upperArm[s] as number) : add(side(set.foreArm, s), role.upperArm[s] as number, sign * 0.45, 1.44, 0);
    if (o.extras) for (const h of set.helpers) if (h.under === "foreArm") add(side(h.name, s), role.foreArm[s] as number, sign * 0.58, 1.44, 0);
    role.hand[s] = add(side(set.hand, s), role.foreArm[s] as number, sign * 0.72, 1.44, 0);
    if (o.extras) set.fingers.forEach((f, i) => add(side(f, s), role.hand[s] as number, sign * (0.78 + 0.02 * i), 1.44, 0.01 * i));
    role.upLeg[s] = add(side(set.upLeg, s), role.hips, sign * 0.09, 0.95, 0);
    role.lowLeg[s] = add(side(set.lowLeg, s), role.upLeg[s] as number, sign * 0.09, 0.52, 0.01);
    role.foot[s] = add(side(set.foot, s), role.lowLeg[s] as number, sign * 0.09, 0.08, 0);
    role.toe[s] = add(side(set.toe, s), role.foot[s] as number, sign * 0.09, 0.03, 0.14);
    if (o.extras) for (const h of set.helpers) if (h.under === "toe") add(side(h.name, s), role.toe[s] as number, sign * 0.09, 0.03, 0.22);
  }
  if (o.extras) for (const h of set.helpers) if (h.under === "head") add(h.name, role.head, 0, 1.78, 0.02);

  // world turns (arbitrary axes), then the local numbers a file would store
  const armature = o.armature ?? { scale: 1, translation: [0, 0, 0] as V3 };
  const rootT = armature.translation ?? ([0, 0, 0] as V3);
  const turns: Quat[] = bones.map(() => (typeof o.axes === "number" ? randomTurn(next) : ([0, 0, 0, 1] as Quat)));
  const translations: V3[] = [];
  const rotations: Quat[] = [];
  bones.forEach((b, i) => {
    const p = b.parent;
    const parentTurn: Quat = p < 0 ? [0, 0, 0, 1] : (turns[p] as Quat);
    const parentPos: V3 = p < 0 ? rootT : (bones[p] as { pos: V3 }).pos;
    const d = quatRotate(quatInv(parentTurn), [b.pos[0] - parentPos[0], b.pos[1] - parentPos[1], b.pos[2] - parentPos[2]]);
    translations.push([d[0] / armature.scale, d[1] / armature.scale, d[2] / armature.scale]);
    rotations.push(quatNorm(quatMul(quatInv(parentTurn), turns[i] as Quat)));
  });
  return {
    bind: {
      names: bones.map((b) => b.name), parents: bones.map((b) => b.parent), translations, rotations,
      rootTranslation: rootT, rootRotation: [0, 0, 0, 1], rootScale: armature.scale,
    },
    role,
    worldPosition: bones.map((b) => b.pos),
    worldRotation: turns,
  };
}

/** The skeleton as a .glb document: an optional "Armature" node above the joints, the joints as nodes, a skinned mesh. */
export function rigDoc(rig: Rig, o: { armature?: boolean; matrices?: boolean } = {}): GlbDoc {
  const b = rig.bind;
  const offset = o.armature ? 1 : 0;
  const nodes: GlbDoc[] = [];
  if (o.armature) nodes.push({ name: "Armature", scale: [b.rootScale ?? 1, b.rootScale ?? 1, b.rootScale ?? 1], translation: b.rootTranslation ?? [0, 0, 0], children: [] });
  b.names.forEach((name, i) => {
    const t = b.translations[i] as V3;
    const r = b.rotations[i] as Quat;
    const children = b.parents.flatMap((p, j) => (p === i ? [j + offset] : []));
    const base: GlbDoc = { name, ...(children.length ? { children } : {}) };
    if (o.matrices) {
      const [x, y, z, w] = r;
      base.matrix = [
        1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
        2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
        2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
        t[0], t[1], t[2], 1,
      ];
    } else Object.assign(base, { translation: [t[0], t[1], t[2]], rotation: [r[0], r[1], r[2], r[3]] });
    nodes.push(base);
  });
  if (o.armature) (nodes[0] as { children: number[] }).children = b.parents.flatMap((p, j) => (p < 0 ? [j + 1] : []));
  const meshNode = nodes.length;
  nodes.push({ name: "Body", mesh: 0, skin: 0 });
  return {
    asset: { version: "2.0", generator: "test-fixture" },
    scene: 0,
    scenes: [{ nodes: o.armature ? [0, meshNode] : [...b.parents.flatMap((p, j) => (p < 0 ? [j] : [])), meshNode] }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [-1, 0, -1], max: [1, 2, 1] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36 }],
    skins: [{ joints: b.names.map((_, i) => i + offset) }],
  };
}

export const rigGlb = (rig: Rig, o: { armature?: boolean; matrices?: boolean } = {}): Uint8Array => makeGlb(rigDoc(rig, o), 36);
