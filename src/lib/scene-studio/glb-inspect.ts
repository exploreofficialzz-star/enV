/**
 * Reads a .glb (binary glTF 2.0) without loading it into any 3D engine, and says what is inside: meshes, triangles, skeleton,
 * animation clips, textures, size, and whether the engine can load it on a phone with no network.
 *
 * Why it exists: models downloaded from the internet arrive in every shape. Some need a decompressor the app does not ship (Draco,
 * meshopt, Basis), some point at files or web addresses instead of holding everything inside, some have no skeleton so no clip can
 * play. The import gate (`asset-ingest.ts`) runs this first and refuses the ones that would fail on a device, with the reason.
 *
 * Pure: bytes in, a report out; it never throws on bad input (it reports it) and never reads the network or the disk.
 * It reads only the JSON chunk and the declared sizes; it does not decode vertices, so it cannot tell a corrupt mesh from a good one.
 */
export interface GlbAnimation {
  name: string;
  /** Length in seconds (latest key time minus earliest). */
  seconds: number;
  channels: number;
}
export interface GlbMaterial {
  name: string;
  alphaMode: string;
  doubleSided: boolean;
  baseColorFactor?: number[];
  metallicFactor?: number;
  roughnessFactor?: number;
  hasBaseColorTexture: boolean;
}
export interface GlbMaterialBinding {
  mesh: string;
  primitive: number;
  material?: string;
}
export interface GlbMorphTargetSet {
  mesh: string;
  names: string[];
}
export interface GlbAnimationChannel {
  animation: string;
  target: string;
  path: string;
}

export interface GlbReport {
  /** True when the file is a structurally sound GLB 2.0 that the checks below found nothing blocking in. */
  ok: boolean;
  /** Reasons the engine cannot use the file. Empty when ok. */
  problems: string[];
  /** Things worth knowing that do not block (size, triangle count, no skeleton ...). */
  warnings: string[];
  bytes: number;
  generator?: string;
  copyright?: string;
  extensionsUsed: string[];
  extensionsRequired: string[];
  /** Buffers or images that point outside the file (a path or a web address) instead of holding their data inside it. */
  externalUris: string[];
  counts: { scenes: number; nodes: number; meshes: number; primitives: number; materials: number; textures: number; images: number; skins: number; animations: number };
  /** Triangles over all meshes, each mesh counted once. */
  triangles: number;
  /** Joints of the largest skeleton (0 when the model has none). */
  joints: number;
  jointNames: string[];
  animations: GlbAnimation[];
  /** Material names and their render-relevant PBR properties, read from the GLB JSON chunk. */
  materialDetails: GlbMaterial[];
  /** The actual material assigned to each mesh primitive; no body-part meaning is inferred from names. */
  materialBindings: GlbMaterialBinding[];
  /** Blend-shape names for each mesh. Unnamed targets receive stable target_N labels. */
  morphTargets: GlbMorphTargetSet[];
  /** Per-clip animated nodes and channel paths, including "weights" for facial/body morphs. */
  animationChannels: GlbAnimationChannel[];
  /**
   * Extent of the meshes as the file declares it. For a skinned mesh this is the mesh's own space, before the skeleton's transform,
   * and many exporters leave such a model lying down (Z up), so no height is claimed: the engine measures the loaded model and
   * fits it to the requested height itself. `skinned` says which kind of bounds these are. Absent when the file declares none.
   */
  bounds?: { min: [number, number, number]; max: [number, number, number]; size: [number, number, number]; skinned: boolean };
}

const MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

/** Extensions the engine's loader can read with nothing downloaded. Anything else listed as required blocks the file. */
export const SUPPORTED_EXTENSIONS: readonly string[] = [
  "KHR_materials_unlit",
  "KHR_materials_emissive_strength",
  "KHR_materials_ior",
  "KHR_materials_specular",
  "KHR_materials_clearcoat",
  "KHR_materials_sheen",
  "KHR_materials_transmission",
  "KHR_materials_volume",
  "KHR_materials_pbrSpecularGlossiness",
  "KHR_texture_transform",
  "KHR_lights_punctual",
  "KHR_mesh_quantization",
];

/** The decompressors that need a script or a decoder file fetched at run time, which the app never does. */
const NEEDS_DECODER: Record<string, string> = {
  KHR_draco_mesh_compression: "Draco mesh compression",
  EXT_meshopt_compression: "meshopt compression",
  KHR_texture_basisu: "Basis Universal textures",
};

type Num3 = [number, number, number];
type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const num = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const nums = (v: unknown, n: number): number[] | undefined => (Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x)) ? (v as number[]) : undefined);

function empty(bytes: number): GlbReport {
  return {
    ok: false,
    problems: [],
    warnings: [],
    bytes,
    extensionsUsed: [],
    extensionsRequired: [],
    externalUris: [],
    counts: { scenes: 0, nodes: 0, meshes: 0, primitives: 0, materials: 0, textures: 0, images: 0, skins: 0, animations: 0 },
    triangles: 0,
    joints: 0,
    jointNames: [],
    animations: [],
    materialDetails: [],
    materialBindings: [],
    morphTargets: [],
    animationChannels: [],
  };
}

// ---- 4x4 matrices (column-major, as glTF stores them) -------------------------------------------------------------------------

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function multiply(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += (a[k * 4 + r] ?? 0) * (b[c * 4 + k] ?? 0);
  return out;
}

function localMatrix(node: Json): number[] {
  const m = nums(node.matrix, 16);
  if (m) return m;
  const t = nums(node.translation, 3) ?? [0, 0, 0];
  const q = nums(node.rotation, 4) ?? [0, 0, 0, 1];
  const s = nums(node.scale, 3) ?? [1, 1, 1];
  const len = Math.hypot(q[0] ?? 0, q[1] ?? 0, q[2] ?? 0, q[3] ?? 0) || 1;
  const [x, y, z, w] = [(q[0] ?? 0) / len, (q[1] ?? 0) / len, (q[2] ?? 0) / len, (q[3] ?? 1) / len];
  const sx = s[0] ?? 1, sy = s[1] ?? 1, sz = s[2] ?? 1;
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    t[0] ?? 0, t[1] ?? 0, t[2] ?? 0, 1,
  ];
}

function transformPoint(m: readonly number[], p: Num3): Num3 {
  return [
    (m[0] ?? 0) * p[0] + (m[4] ?? 0) * p[1] + (m[8] ?? 0) * p[2] + (m[12] ?? 0),
    (m[1] ?? 0) * p[0] + (m[5] ?? 0) * p[1] + (m[9] ?? 0) * p[2] + (m[13] ?? 0),
    (m[2] ?? 0) * p[0] + (m[6] ?? 0) * p[1] + (m[10] ?? 0) * p[2] + (m[14] ?? 0),
  ];
}

/** Parses the container and returns the JSON document and the size of its binary chunk, or the sentence that says what is wrong. */
export function readContainer(data: Uint8Array): { doc: Json; binLength: number } | string {
  if (data.byteLength < 20) return "The file is too small to be a GLB.";
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return 'This is not a .glb file (it does not start with "glTF"). A .gltf file with separate files must be exported as a single .glb.';
  const version = view.getUint32(4, true);
  if (version !== 2) return `Only glTF 2.0 is supported (the file says version ${version}).`;
  const declared = view.getUint32(8, true);
  if (declared > data.byteLength) return `The file is cut short: its header says ${declared} bytes but only ${data.byteLength} arrived.`;
  let offset = 12;
  let json: string | undefined;
  let binLength = 0;
  while (offset + 8 <= declared) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + length > declared) return "A chunk runs past the end of the file; the file is damaged.";
    if (type === CHUNK_JSON && json === undefined) json = new TextDecoder("utf-8", { fatal: false }).decode(data.subarray(start, start + length));
    else if (type === CHUNK_BIN && binLength === 0) binLength = length;
    offset = start + length;
  }
  if (json === undefined) return "The file has no JSON chunk.";
  try {
    const doc: unknown = JSON.parse(json);
    if (!isObj(doc)) return "The JSON chunk is not an object.";
    return { doc, binLength };
  } catch {
    return "The JSON chunk cannot be read; the file is damaged.";
  }
}

/** Looks inside a .glb and reports. Never throws. */
export function inspectGlb(data: Uint8Array): GlbReport {
  const report = empty(data.byteLength);
  const container = readContainer(data);
  if (typeof container === "string") {
    report.problems.push(container);
    return report;
  }
  const { doc, binLength } = container;
  const asset = isObj(doc.asset) ? doc.asset : {};
  if (typeof asset.generator === "string") report.generator = asset.generator;
  if (typeof asset.copyright === "string") report.copyright = asset.copyright;
  if (typeof asset.version === "string" && !asset.version.startsWith("2")) report.problems.push(`Only glTF 2.0 is supported (asset.version is "${asset.version}").`);

  report.extensionsUsed = strings(doc.extensionsUsed);
  report.extensionsRequired = strings(doc.extensionsRequired);
  for (const ext of report.extensionsRequired) {
    if (NEEDS_DECODER[ext]) report.problems.push(`Needs ${NEEDS_DECODER[ext]} (${ext}), and the app ships no decoder for it. Export the model again without compression.`);
    else if (!SUPPORTED_EXTENSIONS.includes(ext)) report.problems.push(`Requires the glTF extension ${ext}, which the engine does not support.`);
  }
  for (const ext of report.extensionsUsed) {
    if (NEEDS_DECODER[ext] && !report.extensionsRequired.includes(ext)) report.warnings.push(`Uses ${NEEDS_DECODER[ext]} (${ext}) as an option; the app cannot decode it, so the plain data must be inside the file.`);
  }

  const nodes = list(doc.nodes);
  const meshes = list(doc.meshes);
  const accessors = list(doc.accessors);
  const skins = list(doc.skins);
  const animations = list(doc.animations);
  const materials = list(doc.materials);
  const buffers = list(doc.buffers);
  const images = list(doc.images);
  report.counts = {
    scenes: list(doc.scenes).length,
    nodes: nodes.length,
    meshes: meshes.length,
    primitives: meshes.reduce((n, m) => n + list(m.primitives).length, 0),
    materials: list(doc.materials).length,
    textures: list(doc.textures).length,
    images: images.length,
    skins: skins.length,
    animations: animations.length,
  };

  // everything must be inside the file: no paths, no web addresses
  for (const [kind, items] of [["buffer", buffers], ["image", images]] as const) {
    items.forEach((item, i) => {
      const uri = item.uri;
      if (typeof uri === "string" && !uri.startsWith("data:")) {
        report.externalUris.push(uri);
        report.problems.push(`The ${kind} ${i} points at "${uri.length > 80 ? `${uri.slice(0, 80)}...` : uri}" instead of holding its data inside the file. The engine never loads files from the internet or from beside the model.`);
      }
    });
  }
  const first = buffers[0];
  if (first && typeof first.uri !== "string") {
    const need = num(first.byteLength, 0);
    if (need > binLength) report.problems.push(`The model says it holds ${need} bytes of data but the file holds ${binLength}; it is cut short.`);
  }
  if (report.counts.meshes === 0) report.problems.push("The file contains no meshes, so there is nothing to draw.");

  // triangles and bounds
  const primitiveCount = (p: Json): number => {
    const attributes = isObj(p.attributes) ? p.attributes : {};
    const index = typeof p.indices === "number" ? accessors[p.indices] : undefined;
    const position = typeof attributes.POSITION === "number" ? accessors[attributes.POSITION] : undefined;
    const count = num((index ?? position)?.count, 0);
    const mode = num(p.mode, 4);
    if (mode === 4) return Math.floor(count / 3);
    if (mode === 5 || mode === 6) return Math.max(0, count - 2);
    return 0;
  };
  report.triangles = meshes.reduce((n, m) => n + list(m.primitives).reduce((k, p) => k + primitiveCount(p), 0), 0);

  // the skeleton: the largest skin, and the names of its joints (a humanoid check needs them)
  for (const skin of skins) {
    const joints = Array.isArray(skin.joints) ? skin.joints.filter((j): j is number => typeof j === "number") : [];
    if (joints.length > report.joints) {
      report.joints = joints.length;
      report.jointNames = joints.map((j) => (typeof nodes[j]?.name === "string" ? (nodes[j]?.name as string) : `node${j}`));
    }
  }

  report.materialDetails = materials.map((material, i) => {
    const pbr = isObj(material.pbrMetallicRoughness) ? material.pbrMetallicRoughness : {};
    const baseColorFactor = nums(pbr.baseColorFactor, 4);
    return {
      name: typeof material.name === "string" && material.name.trim() ? material.name : `material_${i}`,
      alphaMode: typeof material.alphaMode === "string" ? material.alphaMode : "OPAQUE",
      doubleSided: material.doubleSided === true,
      ...(baseColorFactor ? { baseColorFactor } : {}),
      ...(typeof pbr.metallicFactor === "number" ? { metallicFactor: pbr.metallicFactor } : {}),
      ...(typeof pbr.roughnessFactor === "number" ? { roughnessFactor: pbr.roughnessFactor } : {}),
      hasBaseColorTexture: isObj(pbr.baseColorTexture),
    };
  });
  const materialNames = report.materialDetails.map((material) => material.name);
  report.materialBindings = meshes.flatMap((mesh, meshIndex) => {
    const name = typeof mesh.name === "string" && mesh.name.trim() ? mesh.name : `mesh_${meshIndex}`;
    return list(mesh.primitives).map((primitive, primitiveIndex) => ({
      mesh: name,
      primitive: primitiveIndex,
      ...(typeof primitive.material === "number" && materialNames[primitive.material] !== undefined
        ? { material: materialNames[primitive.material] }
        : {}),
    }));
  });
  report.morphTargets = meshes.flatMap((mesh, meshIndex) => {
    const primitives = list(mesh.primitives);
    const targetCount = Math.max(0, ...primitives.map((primitive) => Array.isArray(primitive.targets) ? primitive.targets.length : 0));
    if (targetCount === 0) return [];
    const extras = isObj(mesh.extras) ? mesh.extras : {};
    const targetNames = strings(extras.targetNames);
    const name = typeof mesh.name === "string" && mesh.name.trim() ? mesh.name : `mesh_${meshIndex}`;
    return [{ mesh: name, names: Array.from({ length: targetCount }, (_, i) => targetNames[i]?.trim() || `target_${i}`) }];
  });
  const nodeNames = nodes.map((node, i) => typeof node.name === "string" && node.name.trim() ? node.name : `node${i}`);
  report.animationChannels = animations.flatMap((animation, animationIndex) => {
    const animationName = typeof animation.name === "string" && animation.name.trim() ? animation.name : `animation${animationIndex}`;
    return list(animation.channels).flatMap((channel) => {
      const target = isObj(channel.target) ? channel.target : {};
      const nodeIndex = typeof target.node === "number" ? target.node : -1;
      const path = typeof target.path === "string" ? target.path : "unknown";
      return nodeIndex >= 0 && nodeNames[nodeIndex] !== undefined ? [{ animation: animationName, target: nodeNames[nodeIndex], path }] : [];
    });
  });

  report.animations = animations.map((a, i) => {
    const samplers = list(a.samplers);
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of samplers) {
      const input = typeof s.input === "number" ? accessors[s.input] : undefined;
      const min = nums(input?.min, 1)?.[0];
      const max = nums(input?.max, 1)?.[0];
      if (min !== undefined) lo = Math.min(lo, min);
      if (max !== undefined) hi = Math.max(hi, max);
    }
    return { name: typeof a.name === "string" && a.name.trim() ? a.name : `animation${i}`, seconds: hi > lo ? Math.round((hi - lo) * 1000) / 1000 : 0, channels: list(a.channels).length };
  });

  report.bounds = boundsOf(doc, nodes, meshes, accessors);

  if (report.counts.skins === 0 && animations.length > 0) report.warnings.push("The model has animations but no skin, so they move whole parts rather than bending a body.");
  if (report.counts.skins === 0) report.warnings.push("The model has no skeleton: it can be placed and moved, but it cannot play body clips such as Walk or Wave.");
  else if (animations.length === 0) report.warnings.push("The model has a skeleton but no animation clips, so it will stay in its bind pose (a T-pose for most humans).");
  if (report.triangles > 100_000) report.warnings.push(`The model has ${report.triangles.toLocaleString("en-US")} triangles; phones draw several characters at once, so 100,000 or fewer per character is safer.`);
  if (data.byteLength > 8 * 1024 * 1024) report.warnings.push(`The file is ${(data.byteLength / 1024 / 1024).toFixed(1)} MB; the app downloads it for every user, so 8 MB or less per model is safer.`);
  if (!report.copyright && !report.generator) report.warnings.push("The file names no author or tool (asset.copyright and asset.generator are empty); record the author from the download page.");

  report.ok = report.problems.length === 0;
  return report;
}

/** True when the skeleton's joint names look like a person's (hips, spine, head, arms and legs). Only a hint for a warning. */
export function looksHumanoid(jointNames: readonly string[]): boolean {
  const has = (re: RegExp) => jointNames.some((n) => re.test(n));
  return jointNames.length >= 15 && has(/hip|pelvis|root|torso/i) && has(/spine|chest|torso/i) && has(/head|neck/i) && has(/arm|shoulder|clavicle/i) && has(/leg|thigh|knee|foot|ankle/i);
}

/** A quantized position accessor (KHR_mesh_quantization) stores whole numbers meaning fractions of 1: its min and max are in those numbers. */
function unquantize(accessor: Json | undefined, v: number[] | undefined): number[] | undefined {
  if (!v || accessor?.normalized !== true) return v;
  const div = ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[num(accessor.componentType, 0)];
  const signed = accessor.componentType === 5120 || accessor.componentType === 5122;
  return div === undefined ? v : v.map((x) => (signed ? Math.max(x / div, -1) : x / div));
}

function boundsOf(doc: Json, nodes: Json[], meshes: Json[], accessors: Json[]): GlbReport["bounds"] {
  // world matrix of every node reachable from the scene (or from the roots when no scene is declared)
  const children = new Set<number>();
  for (const n of nodes) for (const c of Array.isArray(n.children) ? n.children : []) if (typeof c === "number") children.add(c);
  const scenes = list(doc.scenes);
  const sceneIndex = typeof doc.scene === "number" ? doc.scene : 0;
  const rootList = Array.isArray(scenes[sceneIndex]?.nodes) ? (scenes[sceneIndex]?.nodes as unknown[]).filter((x): x is number => typeof x === "number") : nodes.map((_, i) => i).filter((i) => !children.has(i));
  let min: Num3 = [Infinity, Infinity, Infinity];
  let max: Num3 = [-Infinity, -Infinity, -Infinity];
  let skinned = false;
  const seen = new Set<number>();
  const visit = (index: number, parent: readonly number[]) => {
    const node = nodes[index];
    if (!node || seen.has(index)) return; // a node reached twice would be a loop in a file that should be a tree
    seen.add(index);
    const world = multiply(parent, localMatrix(node));
    if (typeof node.mesh === "number" && meshes[node.mesh]) {
      // the glTF rules: a skinned mesh ignores its node's transform
      if (typeof node.skin === "number") skinned = true;
      const matrix = typeof node.skin === "number" ? IDENTITY : world;
      for (const p of list(meshes[node.mesh]?.primitives)) {
        const attributes = isObj(p.attributes) ? p.attributes : {};
        const acc = typeof attributes.POSITION === "number" ? accessors[attributes.POSITION] : undefined;
        const lo = unquantize(acc, nums(acc?.min, 3));
        const hi = unquantize(acc, nums(acc?.max, 3));
        if (!lo || !hi) continue;
        for (let corner = 0; corner < 8; corner++) {
          const q = transformPoint(matrix, [corner & 1 ? hi[0] ?? 0 : lo[0] ?? 0, corner & 2 ? hi[1] ?? 0 : lo[1] ?? 0, corner & 4 ? hi[2] ?? 0 : lo[2] ?? 0]);
          min = [Math.min(min[0], q[0]), Math.min(min[1], q[1]), Math.min(min[2], q[2])];
          max = [Math.max(max[0], q[0]), Math.max(max[1], q[1]), Math.max(max[2], q[2])];
        }
      }
    }
    for (const c of Array.isArray(node.children) ? node.children : []) if (typeof c === "number") visit(c, world);
  };
  for (const r of rootList) visit(r, IDENTITY);
  if (!Number.isFinite(min[0]) || !Number.isFinite(max[0])) return undefined;
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  return {
    min: [round(min[0]), round(min[1]), round(min[2])],
    max: [round(max[0]), round(max[1]), round(max[2])],
    size: [round(max[0] - min[0]), round(max[1] - min[1]), round(max[2] - min[2])],
    skinned,
  };
}
