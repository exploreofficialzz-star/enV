import test from "node:test";
import assert from "node:assert/strict";
import { drawGenerator } from "./generators.ts";
import { dot, mean } from "./generator-3d.ts";
import { meshEdges, solidFacts, solidMesh, SOLID_SHAPES } from "./generator-solid.ts";

const C = { width: 1280, height: 720, time: 0, seed: 7, ink: "#111111", line: 3 };
const draw = (params: Record<string, string | number | boolean> = {}, c = {}) => drawGenerator("solid", params, { ...C, ...c });

test("faces, edges and corners are worked out, and Euler's formula (corners - edges + faces = 2) holds for every flat-faced solid", () => {
  const known: Record<string, [number, number, number]> = { tetrahedron: [4, 6, 4], cube: [6, 12, 8], octahedron: [8, 12, 6], dodecahedron: [12, 30, 20], icosahedron: [20, 30, 12], pyramid: [5, 8, 5], prism: [5, 9, 6] };
  for (const [shape, [faces, edges, corners]] of Object.entries(known)) {
    const mesh = solidMesh(shape);
    assert.equal(mesh.faces.length, faces, `${shape} faces`);
    assert.equal(meshEdges(mesh).length, edges, `${shape} edges`);
    assert.equal(mesh.verts.length, corners, `${shape} corners`);
    assert.equal(corners - edges + faces, 2, `${shape} Euler`);
    assert.equal(mesh.flat, true);
  }
  assert.equal(solidFacts(solidMesh("cube")), "6 faces · 12 edges · 8 corners");
});

test("every face points outward, every solid fits in a sphere of radius 1, and each edge belongs to exactly two faces", () => {
  for (const shape of SOLID_SHAPES) {
    const mesh = solidMesh(shape);
    mesh.faces.forEach((face, f) => assert.ok(dot(mesh.normals[f], mean(face.map((i) => mesh.verts[i]))) > 0, `${shape} face ${f} points outward`));
    assert.ok(Math.max(...mesh.verts.map((v) => Math.hypot(...v))) <= 1 + 1e-9, shape);
    if (mesh.flat) for (const e of meshEdges(mesh)) assert.equal(e.faces.length, 2, `${shape} edge ${e.a}-${e.b}`);
  }
});

test("curved solids say so in words and a name it does not know is a cube", () => {
  assert.match(solidFacts(solidMesh("cylinder")), /2 flat faces/);
  assert.match(solidFacts(solidMesh("sphere")), /1 curved surface/);
  assert.equal(solidMesh("teapot").name, "cube");
});

test("a solid cube shows at most three faces at once, and a wire frame shows its hidden edges faintly", () => {
  const faces = (time: number) => draw({ shape: "cube", label: false, facts: false }, { time }).ops.filter((o) => o.op === "path").length;
  for (const t of [0, 1, 2.3, 5, 9]) assert.ok(faces(t) <= 3 && faces(t) >= 1, `${faces(t)} faces at ${t}`);
  const wire = draw({ shape: "cube", style: "wire", label: false, facts: false, tilt: 30 }).ops.filter((o) => o.op === "path") as Array<{ alpha?: number }>;
  assert.equal(wire.length, 12, "all twelve edges");
  assert.ok(wire.some((p) => (p.alpha ?? 1) < 0.5) && wire.some((p) => p.alpha === 1), "hidden ones faint, front ones solid");
  assert.equal((draw({ shape: "cube", style: "wire", hidden: false, label: false, facts: false, tilt: 30 }).ops.filter((o) => o.op === "path") as unknown[]).length < 12, true);
});

test("it turns with time, writes its name and counts underneath, and draws in", () => {
  assert.notDeepEqual(draw({}, { time: 0 }).ops, draw({}, { time: 1 }).ops);
  assert.deepEqual(draw({ spin: 0 }, { time: 0 }).ops, draw({ spin: 0 }, { time: 7 }).ops, "no spin, no change");
  const text = draw({ shape: "octahedron" }).ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text);
  assert.deepEqual(text, ["Octahedron", "8 faces · 12 edges · 6 corners"]);
  const small = draw({ draw: 2, start: 0 }, { time: 0.5 }).ops;
  assert.ok(small.every((o) => (o as { alpha?: number }).alpha! < 1), "fading in");
});
