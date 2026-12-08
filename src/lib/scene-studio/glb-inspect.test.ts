import test from "node:test";
import assert from "node:assert/strict";
import { inspectGlb, looksHumanoid } from "./glb-inspect.ts";
import { HUMAN_JOINTS, humanDoc, humanGlb, makeGlb } from "./glb-fixture.ts";

test("a rigged human: counts, triangles, skeleton, clips and bounds are read from the file", () => {
  const r = inspectGlb(humanGlb());
  assert.equal(r.ok, true, r.problems.join(" | "));
  assert.deepEqual(r.problems, []);
  assert.equal(r.counts.meshes, 1);
  assert.equal(r.counts.skins, 1);
  assert.equal(r.counts.animations, 3);
  assert.equal(r.triangles, 4); // 12 indices
  assert.equal(r.joints, HUMAN_JOINTS.length);
  assert.deepEqual(r.jointNames, HUMAN_JOINTS);
  assert.deepEqual(r.animations.map((a) => [a.name, a.seconds]), [["CharacterArmature|Idle", 2], ["CharacterArmature|Walk", 1], ["CharacterArmature|Run", 0.8]]);
  assert.equal(r.generator, "test-fixture");
  assert.equal(r.bytes, humanGlb().byteLength);
  assert.deepEqual(r.bounds, { min: [-0.5, 0, -0.2], max: [0.5, 1.8, 0.2], size: [1, 1.8, 0.4], skinned: true });
  assert.deepEqual(r.warnings, []);
});

test("materials, primitive assignments, morph target names and animated channel paths are inspected without guessing semantics", () => {
  const doc = humanDoc();
  const meshes = doc.meshes as Record<string, unknown>[];
  meshes[0] = {
    name: "HeroMesh",
    extras: { targetNames: ["MouthSmile", "BlinkLeft"] },
    primitives: [
      { attributes: { POSITION: 0 }, indices: 1, material: 0, targets: [{ POSITION: 0 }, { POSITION: 0 }] },
      { attributes: { POSITION: 0 }, indices: 1, material: 1 },
    ],
  };
  doc.materials = [
    { name: "Body_Material", pbrMetallicRoughness: { baseColorFactor: [0.8, 0.5, 0.3, 1], metallicFactor: 0.1, roughnessFactor: 0.7, baseColorTexture: { index: 0 } } },
    { name: "Clothes_Material", alphaMode: "MASK", doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.1, 0.2, 0.8, 1] } },
  ];
  const animations = doc.animations as Record<string, unknown>[];
  const channels = animations[0].channels as Record<string, unknown>[];
  channels.push({ sampler: 0, target: { node: 5, path: "weights" } });
  const r = inspectGlb(makeGlb(doc, 100));
  assert.deepEqual(r.materialDetails.map((m) => m.name), ["Body_Material", "Clothes_Material"]);
  assert.equal(r.materialDetails[0].hasBaseColorTexture, true);
  assert.deepEqual(r.materialDetails[0].baseColorFactor, [0.8, 0.5, 0.3, 1]);
  assert.equal(r.materialDetails[1].alphaMode, "MASK");
  assert.equal(r.materialDetails[1].doubleSided, true);
  assert.deepEqual(r.materialBindings, [
    { mesh: "HeroMesh", primitive: 0, material: "Body_Material" },
    { mesh: "HeroMesh", primitive: 1, material: "Clothes_Material" },
  ]);
  assert.deepEqual(r.morphTargets, [{ mesh: "HeroMesh", names: ["MouthSmile", "BlinkLeft"] }]);
  assert.ok(r.animationChannels.some((channel) => channel.animation === "CharacterArmature|Idle" && channel.target === "Head" && channel.path === "weights"));
});

test("not a usable file: each kind of damage is named, and nothing throws", () => {
  const good = humanGlb();
  const text = new TextEncoder().encode("hello world, this is not a model at all");
  assert.match(inspectGlb(new Uint8Array(0)).problems[0] ?? "", /too small/);
  assert.match(inspectGlb(text).problems[0] ?? "", /not a \.glb/);
  const v1 = good.slice();
  new DataView(v1.buffer).setUint32(4, 1, true);
  assert.match(inspectGlb(v1).problems[0] ?? "", /glTF 2\.0/);
  assert.match(inspectGlb(good.slice(0, good.length - 40)).problems[0] ?? "", /cut short/);
  const badChunk = good.slice();
  new DataView(badChunk.buffer).setUint32(12, 0x7fffff00, true);
  assert.match(inspectGlb(badChunk).problems[0] ?? "", /chunk runs past/);
  const noJson = makeGlb({ asset: { version: "2.0" } });
  new DataView(noJson.buffer).setUint32(16, 0x12345678, true); // the only chunk is no longer JSON
  assert.match(inspectGlb(noJson).problems[0] ?? "", /no JSON chunk/);
  const brokenJson = good.slice();
  brokenJson[21] = 0x7b; // "{" where the first key's quote should be
  brokenJson[22] = 0x7b;
  assert.match(inspectGlb(brokenJson).problems[0] ?? "", /cannot be read/);
  for (const bad of [text, good.slice(0, 30), brokenJson]) assert.equal(inspectGlb(bad).ok, false);
});

test("every truncation and a thousand random byte flips give a report, never an exception", () => {
  const good = humanGlb();
  for (let n = 0; n < good.length; n += 5) {
    const r = inspectGlb(good.slice(0, n));
    assert.equal(r.ok, false, `truncated to ${n} bytes`);
  }
  let seed = 12345;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let i = 0; i < 1000; i++) {
    const copy = good.slice();
    for (let k = 0; k < 3; k++) copy[next() % copy.length] = next() & 255;
    const r = inspectGlb(copy);
    assert.equal(typeof r.ok, "boolean");
    assert.ok(Array.isArray(r.problems) && Array.isArray(r.warnings));
  }
});

test("compression the app cannot decode blocks the file (required) or warns (optional)", () => {
  for (const [ext, name] of [["KHR_draco_mesh_compression", "Draco"], ["EXT_meshopt_compression", "meshopt"], ["KHR_texture_basisu", "Basis"]] as const) {
    const r = inspectGlb(humanGlb({ extensionsRequired: [ext], extensionsUsed: [ext] }));
    assert.equal(r.ok, false, ext);
    assert.match(r.problems.join(" "), new RegExp(name));
    assert.match(r.problems.join(" "), /no decoder/);
    const optional = inspectGlb(humanGlb({ extensionsUsed: [ext] }));
    assert.equal(optional.ok, true, `${ext} used but not required must not block`);
    assert.match(optional.warnings.join(" "), new RegExp(name));
  }
  const unknown = inspectGlb(humanGlb({ extensionsRequired: ["VENDOR_secret_sauce"] }));
  assert.equal(unknown.ok, false);
  assert.match(unknown.problems[0] ?? "", /VENDOR_secret_sauce.*does not support/);
  const fine = inspectGlb(humanGlb({ extensionsRequired: ["KHR_materials_unlit", "KHR_texture_transform"], extensionsUsed: ["KHR_materials_unlit", "KHR_texture_transform"] }));
  assert.equal(fine.ok, true);
});

test("everything must be inside the file: paths and web addresses are refused, embedded data is fine", () => {
  for (const uri of ["https://example.com/model.bin", "http://example.com/a.png", "textures/skin.png", "../outside.bin", "//cdn.example.com/x"]) {
    const asBuffer = inspectGlb(humanGlb({ bufferUri: uri }));
    assert.equal(asBuffer.ok, false, uri);
    assert.deepEqual(asBuffer.externalUris, [uri]);
    assert.match(asBuffer.problems.join(" "), /never loads files from the internet/);
    const asImage = inspectGlb(humanGlb({ imageUri: uri }));
    assert.equal(asImage.ok, false, uri);
    assert.deepEqual(asImage.externalUris, [uri]);
  }
  const embedded = inspectGlb(humanGlb({ imageUri: "data:image/png;base64,iVBORw0KGgo=" }));
  assert.equal(embedded.ok, true);
  assert.deepEqual(embedded.externalUris, []);
  const long = inspectGlb(humanGlb({ bufferUri: `https://example.com/${"a".repeat(300)}` }));
  assert.ok((long.problems[0] ?? "").length < 260, "a long address is shortened in the message");
});

test("a buffer bigger than the data the file holds means it is cut short", () => {
  const r = inspectGlb(humanGlb({ bufferLength: 5000, binLength: 100 }));
  assert.equal(r.ok, false);
  assert.match(r.problems[0] ?? "", /5000 bytes.*holds 100/);
  assert.equal(inspectGlb(humanGlb({ bufferLength: 100, binLength: 100 })).ok, true);
  assert.equal(inspectGlb(humanGlb({ bufferLength: 98, binLength: 100 })).ok, true, "padding after the data is allowed");
});

test("a file with no mesh has nothing to draw", () => {
  const doc = humanDoc();
  doc.meshes = [];
  const r = inspectGlb(makeGlb(doc, 100));
  assert.equal(r.ok, false);
  assert.match(r.problems.join(" "), /no meshes/);
});

test("no skeleton and no clips are warnings with the consequence spelled out", () => {
  const prop = inspectGlb(humanGlb({ noSkin: true, clips: [] }));
  assert.equal(prop.ok, true);
  assert.match(prop.warnings.join(" "), /no skeleton/);
  const stiff = inspectGlb(humanGlb({ clips: [] }));
  assert.equal(stiff.ok, true);
  assert.match(stiff.warnings.join(" "), /no animation clips.*T-pose/);
  const moving = inspectGlb(humanGlb({ noSkin: true }));
  assert.match(moving.warnings.join(" "), /animations but no skin/);
});

test("triangle counts follow the primitive mode; a very heavy model and file are warned about", () => {
  const tris = (o: Parameters<typeof humanGlb>[0]) => inspectGlb(humanGlb(o)).triangles;
  assert.equal(tris({ indices: 12 }), 4);
  assert.equal(tris({ indices: 12, mode: 5 }), 10); // strip: n - 2
  assert.equal(tris({ indices: 12, mode: 6 }), 10); // fan
  assert.equal(tris({ indices: 12, mode: 1 }), 0); // lines
  assert.equal(tris({ indices: 12, mode: 0 }), 0); // points
  assert.equal(tris({ indices: 12, meshes: 3 }), 12, "each mesh counted once");
  const heavy = inspectGlb(humanGlb({ indices: 450_000 }));
  assert.equal(heavy.triangles, 150_000);
  assert.match(heavy.warnings.join(" "), /150,000 triangles/);
  assert.equal(inspectGlb(humanGlb({ indices: 300_000 })).warnings.some((w) => /triangles/.test(w)), false, "100,000 exactly is not heavy");
  const big = inspectGlb(humanGlb({ binLength: 9 * 1024 * 1024, bufferLength: 9 * 1024 * 1024 }));
  assert.match(big.warnings.join(" "), /MB/);
});

test("bounds: a still mesh follows its node's transform; a skinned mesh ignores it (the glTF rule)", () => {
  const still = humanDoc({ noSkin: true, clips: [] });
  (still.nodes as Record<string, unknown>[])[(still.nodes as unknown[]).length - 1] = { name: "Body", mesh: 0, translation: [10, 0, 0], scale: [2, 2, 2] };
  const a = inspectGlb(makeGlb(still, 100)).bounds;
  assert.deepEqual(a?.min, [9, 0, -0.4]);
  assert.deepEqual(a?.max, [11, 3.6, 0.4]);
  assert.equal(a?.skinned, false);
  const skinned = humanDoc();
  (skinned.nodes as Record<string, unknown>[])[(skinned.nodes as unknown[]).length - 1] = { name: "Body", mesh: 0, skin: 0, translation: [10, 0, 0], scale: [2, 2, 2] };
  const b = inspectGlb(makeGlb(skinned, 100)).bounds;
  assert.deepEqual(b?.min, [-0.5, 0, -0.2]);
  assert.equal(b?.skinned, true);
  // a quarter turn about Z (x -> y) moves the extent accordingly
  const turned = humanDoc({ noSkin: true, clips: [] });
  const s = Math.SQRT1_2;
  (turned.nodes as Record<string, unknown>[])[(turned.nodes as unknown[]).length - 1] = { name: "Body", mesh: 0, rotation: [0, 0, s, s] };
  const c = inspectGlb(makeGlb(turned, 100)).bounds;
  assert.deepEqual(c?.size, [1.8, 1, 0.4]);
});

test("a node reached twice (a loop in a file that should be a tree) does not hang the reader", () => {
  const doc = humanDoc({ noSkin: true, clips: [] });
  (doc.nodes as Record<string, unknown>[])[0] = { name: "Loop", children: [0, 1] };
  doc.scenes = [{ nodes: [0] }]; // the scene starts inside the loop
  const r = inspectGlb(makeGlb(doc, 100));
  assert.equal(typeof r.ok, "boolean");
});

test("author hints: copyright and generator are reported, and a file naming neither is warned about", () => {
  const credited = inspectGlb(humanGlb({ asset: { copyright: "2024 Someone", generator: "Blender" } }));
  assert.equal(credited.copyright, "2024 Someone");
  assert.equal(credited.generator, "Blender");
  const doc = humanDoc();
  doc.asset = { version: "2.0" };
  assert.match(inspectGlb(makeGlb(doc, 100)).warnings.join(" "), /names no author or tool/);
});

test("looksHumanoid: a person's joint names pass, a crate's or a short chain's do not", () => {
  assert.equal(looksHumanoid(HUMAN_JOINTS), true);
  assert.equal(looksHumanoid(HUMAN_JOINTS.slice(0, 8)), false, "too few joints");
  assert.equal(looksHumanoid(Array.from({ length: 30 }, (_, i) => `Bone${i}`)), false);
  assert.equal(looksHumanoid([]), false);
  assert.equal(looksHumanoid(["Skeleton_torso_joint_1", "torso_joint_2", "neck_joint_1", "arm_joint_L_1", "arm_joint_L_2", "arm_joint_R_1", "arm_joint_R_2", "leg_joint_L_1", "leg_joint_L_2", "leg_joint_R_1", "leg_joint_R_2", "leg_joint_L_3", "leg_joint_R_3", "torso_joint_3", "neck_joint_2", "x"]), true, "joint names like the Khronos CesiumMan's");
});
