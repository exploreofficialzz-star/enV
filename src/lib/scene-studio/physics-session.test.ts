import test from "node:test";
import assert from "node:assert/strict";
import { checkLooseFile } from "./bundle.ts";
import { needsSimulation, resolveSim, withSimReference } from "./physics-session.ts";
import { checkUploads, openProject, saveProject } from "./project.ts";
import { BUILDER_TYPES } from "./registry.ts";
import { validateScene } from "./validate.ts";
import type { Scene } from "./types.ts";

function scene(objects: object[], extra: object = {}): Scene {
  const r = validateScene(JSON.parse(JSON.stringify({ version: "1.1", settings: { fps: 30, duration: 3 }, objects, ...extra })), { knownTypes: BUILDER_TYPES });
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  return r.scene;
}
const floor = { id: "floor", type: "box", size: [30, 1, 30], position: [0, -0.5, 0], physics: { body: "static", material: "concrete" } };
const crate = (y = 3) => ({ id: "crate", type: "crate", position: [0, y, 0], physics: { body: "dynamic", material: "wood" } });
const none: ReadonlyMap<string, Uint8Array> = new Map();

test("a scene with nothing falling needs no simulation", async () => {
  const s = scene([floor, { id: "ball", type: "sphere" }]);
  assert.equal(needsSimulation(s), false);
  const r = await resolveSim(s, none);
  assert.deepEqual([r.source, r.playback, r.notes, r.file], ["none", null, [], undefined]);
});

test("a falling body is simulated once, then the saved file is reused", async () => {
  const s = scene([floor, crate()]);
  assert.equal(needsSimulation(s), true);
  const first = await resolveSim(s, none);
  assert.equal(first.source, "baked");
  assert.ok(first.playback && first.file && first.scene.sim);
  assert.deepEqual(first.notes, []);

  // a saved project holds the file and the scene that points at it: nothing is simulated again
  const files = new Map([[first.file!.name, first.file!.bytes]]);
  let progressCalls = 0;
  const second = await resolveSim(first.scene, files, { onProgress: () => progressCalls++ });
  assert.equal(second.source, "file");
  assert.equal(progressCalls, 0);
  assert.deepEqual(second.file, undefined);
  assert.deepEqual(second.playback!.sample("crate", 2), first.playback!.sample("crate", 2));
});

test("a file that no longer matches the scene is not trusted, and the reason is given", async () => {
  const first = await resolveSim(scene([floor, crate()]), none);
  const files = new Map([[first.file!.name, first.file!.bytes]]);

  // the scene was edited after baking: the crate starts higher
  const edited = { ...first.scene, objects: first.scene.objects.map((o) => (o.id === "crate" ? { ...o, position: [0, 5, 0] as [number, number, number] } : o)) };
  const stale = await resolveSim(edited, files);
  assert.equal(stale.source, "baked");
  assert.match(stale.notes.join(" "), /changed after its physics was recorded/);

  // the file was damaged
  const damaged = first.file!.bytes.slice();
  damaged[damaged.length - 3] ^= 0xff;
  const bad = await resolveSim(first.scene, new Map([[first.file!.name, damaged]]));
  assert.equal(bad.source, "baked");
  assert.match(bad.notes.join(" "), /changed or damaged/);

  // the file is missing
  const missing = await resolveSim(first.scene, none);
  assert.equal(missing.source, "baked");
  assert.match(missing.notes.join(" "), /is not included/);

  // a colour change does not matter
  const recoloured = { ...first.scene, objects: first.scene.objects.map((o) => (o.id === "crate" ? { ...o, color: "#00ff00" } : o)) };
  assert.equal((await resolveSim(recoloured, files)).source, "file");
});

test("cancelling gives no file and no playback", async () => {
  let polls = 0;
  const r = await resolveSim(scene([floor, crate()]), none, { shouldCancel: () => ++polls > 1 });
  assert.equal(r.cancelled, true);
  assert.deepEqual([r.source, r.playback], ["none", null]);
});

test("the scene text gets the reference, in place of any old one, without losing other fields", () => {
  const text = JSON.stringify({ version: "1.1", objects: [{ id: "a", type: "box" }], sim: { file: "old.sim", sha256: "00".repeat(32) } });
  const ref = { file: "physics.sim", sha256: "ab".repeat(32) };
  const out = JSON.parse(withSimReference(text, ref));
  assert.deepEqual(out.sim, ref);
  assert.deepEqual(out.objects, [{ id: "a", type: "box" }]);
  assert.equal("sim" in JSON.parse(withSimReference(text, null)), false);
  assert.equal(withSimReference("not json", ref), "not json");
  assert.equal(withSimReference("[1]", ref), "[1]");
});

test("a .sim file travels in a project zip and is not reported as unused", async () => {
  const baked = await resolveSim(scene([floor, crate()]), none);
  const name = baked.file!.name;
  assert.deepEqual(checkLooseFile(name, baked.file!.bytes), { ok: true, name, kind: "physics" });
  assert.equal(checkLooseFile("fake.sim", new TextEncoder().encode("hello, this is not physics data at all......................................")).ok, false);

  const sceneText = withSimReference(JSON.stringify({ version: "1.1", settings: { fps: 30, duration: 3 }, objects: [floor, crate()] }), baked.scene.sim!);
  const zip = await saveProject({ name: "drop", sceneText, assets: new Map([[name, baked.file!.bytes]]) });
  const opened = await openProject(zip, async () => {
    throw new Error("stored, not compressed");
  });
  assert.ok(opened.ok && opened.verified, JSON.stringify(opened.issues));
  assert.deepEqual(opened.assets.get(name), baked.file!.bytes);
  assert.deepEqual(checkUploads(baked.scene, new Set([name])), []);
});

test("the AI instructions describe physics from the same lists the code uses", async () => {
  const { buildAiInstructions } = await import("./prompt.ts");
  const { MATERIAL_NAMES } = await import("./physics-materials.ts");
  const { PHYSICS_TYPES } = await import("./physics-shapes.ts");
  const { PHYSICS_BODIES } = await import("./constants.ts");
  const text = buildAiInstructions();
  const section = text.slice(text.indexOf("PHYSICS ("), text.indexOf("OBJECT TYPES"));
  assert.ok(section.length > 200);
  for (const m of MATERIAL_NAMES) assert.ok(section.includes(m), `material ${m}`);
  for (const t of PHYSICS_TYPES) assert.ok(section.includes(t), `type ${t}`);
  for (const b of PHYSICS_BODIES) assert.ok(section.includes(`"${b}"`), `body ${b}`);
});
