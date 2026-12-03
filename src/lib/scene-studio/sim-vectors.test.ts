/**
 * The shared physics fixture and reading rules for the Kotlin and Swift players: one real baked file, the scene that
 * names it, and the exact poses a player must produce from it. Players never simulate, so this file is the whole
 * physics contract for them.
 *
 * Regenerate (deliberately, when the solver or the file format changes) with UPDATE_SCENE_STUDIO_VECTORS=1.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { bakePhysics } from "./physics-bake.ts";
import { physicsInputHash } from "./physics-plan.ts";
import { BUILDER_TYPES, checkAgainstRegistry } from "./registry.ts";
import { sha256Hex } from "./sha256.ts";
import { createSimPlayback, decodeSim, packQuaternion, unpackQuaternion } from "./sim-file.ts";
import { validateScene } from "./validate.ts";
import type { Vec4 } from "./types.ts";

const root = new URL("../../../apps/shared/scene-studio/", import.meta.url);
const FIXTURE = new URL("sims/crate-drop.sim", root);
const SOURCE_SCENE = new URL("scenes/valid/07-physics-crate-drop.json", root);
const BAKED_SCENE = new URL("scenes/valid/10-physics-baked-crate-drop.json", root);
const VECTORS = new URL("sim-vectors.json", root);
const UPDATE = process.env.UPDATE_SCENE_STUDIO_VECTORS === "1";

const source = JSON.parse(readFileSync(SOURCE_SCENE, "utf8"));
const validated = validateScene(source, { knownTypes: BUILDER_TYPES });
assert.ok(validated.ok && validated.scene, "the source example must be valid");
const baked = bakePhysics(validated.scene);
assert.ok(baked.ok, baked.ok ? "" : baked.reason);
if (!baked.ok) throw new Error("unreachable");
const bakedBytes = baked.bytes;

const bakedScene = { ...source, sim: { file: "crate-drop.sim", sha256: sha256Hex(bakedBytes) } };

/** Round to 12 decimals so the stored numbers are stable text; players compare with a tolerance. */
const r12 = (n: number): number => Math.round(n * 1e12) / 1e12;
const rv = (v: readonly number[]): number[] => v.map(r12);

function buildVectors() {
  const decoded = decodeSim(bakedBytes);
  assert.ok(decoded.ok);
  if (!decoded.ok) throw new Error("unreachable");
  const data = decoded.data;
  const play = createSimPlayback(data);
  const fps = data.fps;
  // exactly on a frame, between frames, before the start, after the end, and over frames a sleeping body does not record
  const times = [-1, 0, 1 / fps, 0.5 / fps, 0.5, 0.75, 1, 1.2345, 2, 3.3333333, 4.9, (data.frameCount - 1) / fps, 99];
  const samples = data.tracks.flatMap((t) =>
    times.map((time) => {
      const pose = play.sample(t.id, time)!;
      return { id: t.id, time, position: rv(pose.position), quaternion: rv(pose.quaternion) };
    }),
  );
  const quats: Vec4[] = [[0, 0, 0, 1], [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [-1, 0, 0, 0], [0, 0, 0, -1], [0.5, 0.5, 0.5, 0.5], [-0.5, 0.5, -0.5, 0.5], [0.1, 0.2, 0.3, 0.9], [0.7071067811865476, 0, 0, 0.7071067811865476], [0.3, -0.8, 0.1, 0.5], [-0.2, -0.3, -0.9, -0.1]];
  const unit = quats.map((q) => {
    const l = Math.hypot(...q);
    return q.map((x) => x / l) as Vec4;
  });
  return {
    description:
      "Physics playback: one baked .sim file (sims/crate-drop.sim, made by this project's solver from scenes/valid/07-physics-crate-drop.json), the exact header and runs it contains, the poses a player must produce at given times, and the rotation packing rule. Players decode and interpolate only. Tolerances: decoding 1e-9, interpolation 1e-7 (slerp uses acos/sin). Regenerate with UPDATE_SCENE_STUDIO_VECTORS=1 only when the solver or the format deliberately changes.",
    file: "sims/crate-drop.sim",
    scene: "scenes/valid/10-physics-baked-crate-drop.json",
    byteLength: bakedBytes.length,
    sha256: sha256Hex(bakedBytes),
    header: { version: 1, bodyCount: data.tracks.length, frameCount: data.frameCount, fps: data.fps, solverHz: data.solverHz, inputHash: data.inputHash },
    sceneInputHash: physicsInputHash(validated.scene!),
    tracks: data.tracks.map((t) => ({ id: t.id, runs: t.runs, samples: t.positions.length / 3 })),
    samples,
    quaternionPacking: unit.map((q) => {
      const words = packQuaternion(q);
      return { quaternion: rv(q), words, unpacked: rv(unpackQuaternion(...words)) };
    }),
  };
}

test("the shared physics fixture, its scene and its vectors are current (regenerate deliberately)", () => {
  const vectors = JSON.parse(JSON.stringify(buildVectors()));
  if (UPDATE) {
    mkdirSync(new URL("sims/", root), { recursive: true });
    writeFileSync(FIXTURE, baked.bytes);
    writeFileSync(BAKED_SCENE, `${JSON.stringify(bakedScene, null, 2)}\n`);
    writeFileSync(VECTORS, `${JSON.stringify(vectors, null, 2)}\n`);
  }
  const stored = new Uint8Array(readFileSync(FIXTURE));
  assert.deepEqual(stored, baked.bytes, "a fresh bake no longer gives the stored file: the solver changed. If that is intended, regenerate and bump SOLVER_VERSION");
  assert.deepEqual(JSON.parse(readFileSync(BAKED_SCENE, "utf8")), bakedScene);
  assert.deepEqual(JSON.parse(readFileSync(VECTORS, "utf8")), vectors);
});

test("the shipped baked example is a valid scene that points at the shipped file", () => {
  const raw = JSON.parse(readFileSync(BAKED_SCENE, "utf8"));
  const r = validateScene(raw, { knownTypes: BUILDER_TYPES });
  assert.ok(r.ok && r.scene);
  assert.deepEqual(checkAgainstRegistry(r.scene), []);
  const file = new Uint8Array(readFileSync(FIXTURE));
  assert.equal(r.scene.sim?.sha256, sha256Hex(file));
  const decoded = decodeSim(file);
  assert.ok(decoded.ok);
  if (decoded.ok) assert.equal(decoded.data.inputHash, physicsInputHash(r.scene), "the file was baked from exactly this scene");
});

test("the vectors cover held frames, interpolation and both ends", () => {
  const v = JSON.parse(readFileSync(VECTORS, "utf8"));
  assert.ok(v.tracks.some((t: { runs: unknown[]; samples: number }) => t.runs.length >= 1 && t.samples < v.header.frameCount), "at least one body has frames that are not recorded");
  assert.ok(v.samples.length >= 20);
  assert.equal(v.quaternionPacking.length, 12);
  for (const q of v.quaternionPacking) {
    const dot = q.quaternion.reduce((n: number, x: number, i: number) => n + x * q.unpacked[i], 0);
    assert.ok(Math.abs(dot) > 0.999999, "packing keeps the rotation");
  }
});
