/**
 * Builds small .glb files in memory for the tests of the GLB inspector and the import gate. Not used by the app.
 * A real file's vertex data is not needed: the inspector reads only the JSON chunk and the declared sizes.
 */
export type GlbDoc = Record<string, unknown>;

/** Wraps a glTF JSON document (and an empty binary chunk of the given length) into a GLB 2.0 container. */
export function makeGlb(doc: GlbDoc, binLength = 0): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(doc));
  const jsonPadded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(0x20);
  jsonPadded.set(json);
  const binPadded = Math.ceil(binLength / 4) * 4;
  const total = 12 + 8 + jsonPadded.length + (binPadded > 0 ? 8 + binPadded : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonPadded.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonPadded, 20);
  if (binPadded > 0) {
    const at = 20 + jsonPadded.length;
    view.setUint32(at, binPadded, true);
    view.setUint32(at + 4, 0x004e4942, true);
  }
  return out;
}

export const HUMAN_JOINTS = [
  "Root", "Hips", "Spine", "Chest", "Neck", "Head", "UpperArm.L", "LowerArm.L", "Hand.L", "UpperArm.R", "LowerArm.R", "Hand.R",
  "UpperLeg.L", "LowerLeg.L", "Foot.L", "UpperLeg.R", "LowerLeg.R", "Foot.R",
];

export interface HumanOptions {
  /** Animation clips as [name, seconds]. */
  clips?: [string, number][];
  joints?: string[];
  /** Leave the skeleton out (a static prop). */
  noSkin?: boolean;
  extensionsRequired?: string[];
  extensionsUsed?: string[];
  /** Extra fields merged into the asset block, e.g. { copyright: "…" }. */
  asset?: Record<string, unknown>;
  /** A uri to put on the first buffer. */
  bufferUri?: string;
  imageUri?: string;
  /** Number of indices of the one primitive (3 per triangle). */
  indices?: number;
  mode?: number;
  meshes?: number;
  binLength?: number;
  bufferLength?: number;
}

/** A glTF document shaped like a downloaded rigged human: a skeleton of named joints, one skinned mesh and some clips. */
export function humanDoc(o: HumanOptions = {}): GlbDoc {
  const joints = o.joints ?? HUMAN_JOINTS;
  const clips = o.clips ?? [["CharacterArmature|Idle", 2], ["CharacterArmature|Walk", 1], ["CharacterArmature|Run", 0.8]];
  const nodes: GlbDoc[] = joints.map((name, i) => ({ name, ...(i + 1 < joints.length ? { children: [i + 1] } : {}) }));
  const meshNode = nodes.length;
  nodes.push(o.noSkin ? { name: "Body", mesh: 0 } : { name: "Body", mesh: 0, skin: 0 });
  const accessors: GlbDoc[] = [
    { bufferView: 0, componentType: 5126, count: 6, type: "VEC3", min: [-0.5, 0, -0.2], max: [0.5, 1.8, 0.2] },
    { bufferView: 1, componentType: 5123, count: o.indices ?? 12, type: "SCALAR" },
  ];
  const samplers = clips.map(([, seconds], i) => {
    accessors.push({ bufferView: 2, componentType: 5126, count: 4, type: "SCALAR", min: [0], max: [seconds] });
    return { input: 2 + i, output: 0 };
  });
  const primitive: GlbDoc = { attributes: { POSITION: 0 }, indices: 1, ...(o.mode !== undefined ? { mode: o.mode } : {}) };
  const doc: GlbDoc = {
    asset: { version: "2.0", generator: "test-fixture", ...(o.asset ?? {}) },
    scene: 0,
    scenes: [{ nodes: o.noSkin ? [meshNode] : [0, meshNode] }],
    nodes,
    meshes: Array.from({ length: o.meshes ?? 1 }, () => ({ primitives: [primitive] })),
    accessors,
    bufferViews: [{ buffer: 0, byteLength: 72 }, { buffer: 0, byteOffset: 72, byteLength: 24 }, { buffer: 0, byteOffset: 96, byteLength: 4 }],
    buffers: [{ byteLength: o.bufferLength ?? 100, ...(o.bufferUri ? { uri: o.bufferUri } : {}) }],
    ...(o.noSkin ? {} : { skins: [{ joints: joints.map((_, i) => i) }] }),
    ...(clips.length > 0 ? { animations: clips.map(([name], i) => ({ name, samplers: [samplers[i]], channels: [{ sampler: 0, target: { node: 1, path: "rotation" } }] })) } : {}),
    ...(o.imageUri ? { images: [{ uri: o.imageUri }] } : {}),
    ...(o.extensionsRequired ? { extensionsRequired: o.extensionsRequired } : {}),
    ...(o.extensionsUsed ? { extensionsUsed: o.extensionsUsed } : {}),
  };
  return doc;
}

export const humanGlb = (o: HumanOptions = {}): Uint8Array => makeGlb(humanDoc(o), o.binLength ?? 100);
