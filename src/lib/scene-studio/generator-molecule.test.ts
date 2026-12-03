import test from "node:test";
import assert from "node:assert/strict";
import { drawGenerator } from "./generators.ts";
import { length, sub } from "./generator-3d.ts";
import type { V3 } from "./generator-3d.ts";
import { builtInMolecule, elementOf, MOLECULE_NAMES, moleculeFromAtoms, withSubscripts } from "./generator-molecule.ts";
import type { Molecule } from "./generator-molecule.ts";

const C = { width: 1280, height: 720, time: 0, seed: 7, ink: "#111111", line: 3 };
const draw = (params: Record<string, string | number | boolean | string[]> = {}, c = {}) => drawGenerator("molecule", params, { ...C, ...c });
const near = (a: number, b: number, eps: number, what = "") => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} vs ${b}`);
const dist = (m: Molecule, i: number, j: number) => length(sub(m.atoms[i].p, m.atoms[j].p));
const angle = (m: Molecule, a: number, centre: number, b: number) => {
  const u = sub(m.atoms[a].p, m.atoms[centre].p) as V3;
  const v = sub(m.atoms[b].p, m.atoms[centre].p) as V3;
  return (Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (length(u) * length(v))) * 180) / Math.PI;
};
const mol = (name: string) => builtInMolecule(name)!;

test("water is bent: O-H 0.96 angstrom and H-O-H 104.5 degrees", () => {
  const w = mol("water");
  near(dist(w, 0, 1), 0.96, 0.01);
  near(dist(w, 0, 2), 0.96, 0.01);
  near(angle(w, 1, 0, 2), 104.5, 0.1);
});

test("carbon dioxide is straight, methane is a tetrahedron, ammonia is a pyramid", () => {
  near(angle(mol("co2"), 1, 0, 2), 180, 1e-6);
  const ch4 = mol("methane");
  for (const [a, b] of [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]]) near(angle(ch4, a, 0, b), 109.47, 0.05, `H${a}-C-H${b}`);
  for (let i = 1; i <= 4; i++) near(dist(ch4, 0, i), 1.09, 0.005);
  const nh3 = mol("ammonia");
  for (const [a, b] of [[1, 2], [1, 3], [2, 3]]) near(angle(nh3, a, 0, b), 106.7, 0.2);
  near(dist(nh3, 0, 1), 1.01, 0.005);
});

test("benzene is a flat regular ring: six equal C-C bonds of 1.39 and every atom in one plane", () => {
  const b = mol("benzene");
  for (let i = 0; i < 6; i++) near(dist(b, i, (i + 1) % 6), 1.39, 0.005);
  assert.ok(b.atoms.every((a) => a.p[1] === 0), "lies in the horizontal plane so it turns like a plate");
  assert.equal(b.bonds.filter((x) => x.order === 2).length, 3);
  assert.equal(b.bonds.length, 12);
});

test("ethanol has the textbook bond lengths and a bent C-C-O, and every hydrogen is tetrahedral about its carbon", () => {
  const e = mol("ethanol");
  near(dist(e, 0, 1), 1.52, 0.01);
  near(dist(e, 1, 2), 1.43, 0.01);
  near(angle(e, 0, 1, 2), 107.8, 0.2);
  assert.equal(e.atoms.length, 9);
  assert.equal(e.atoms.filter((a) => a.el === "H").length, 6);
  for (const h of [3, 4, 5]) near(dist(e, 0, h), 1.09, 0.01, `C1-H${h}`);
  for (const h of [6, 7]) near(dist(e, 1, h), 1.09, 0.01, `C2-H${h}`);
  near(angle(e, 6, 1, 7), 109.5, 0.5);
  assert.equal(e.bonds.length, 8);
});

test("names and formulas are found in any case, with subscripts, dashes or spaces; the whole list is built in", () => {
  for (const text of ["Water", "H2O", "h₂o", "  WATER ", "carbon-dioxide", "Carbon  Dioxide", "CO₂"]) assert.ok(builtInMolecule(text), text);
  assert.equal(builtInMolecule("unobtainium"), null);
  for (const name of MOLECULE_NAMES) assert.ok(builtInMolecule(name), name);
  assert.equal(withSubscripts("C2H5OH"), "C₂H₅OH");
});

test("your own atoms: bonds are found from the distances, and lines that cannot be read are reported", () => {
  const read = moleculeFromAtoms(["O 0 0 0", "h 0.757 0.586 0", "H -0.757, 0.586, 0", "what", "C 1 2"]);
  assert.equal(read.molecule.atoms.length, 3);
  assert.deepEqual(read.bad, ["what", "C 1 2"]);
  assert.deepEqual(read.molecule.bonds.map((b) => [b.a, b.b]), [[0, 1], [0, 2]], "the two H are 1.5 apart: not bonded");
  assert.equal(read.molecule.atoms[1].el, "H");
  assert.equal(moleculeFromAtoms(["Na 0 0 0", "Cl 2.36 0 0"]).molecule.bonds.length, 1);
  assert.equal(moleculeFromAtoms(["Na 0 0 0", "Cl 9 0 0"]).molecule.bonds.length, 0);
  assert.deepEqual(elementOf("Qq"), elementOf("Zz"), "an unknown element is drawn in a stand-in colour");
});

test("drawing: one ball per atom, a bond (two strokes) per bond, the name above, and a note for what it could not read", () => {
  const out = draw({ molecule: "methane" });
  assert.deepEqual(out.notes, []);
  assert.equal(out.ops.filter((o) => o.op === "ellipse" && (o as { stroke?: string }).stroke).length, 5);
  const text = out.ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text);
  assert.ok(text.includes("Methane · CH₄"));
  assert.match(draw({ molecule: "unobtainium" }).notes[0], /not built in, so water is shown/);
  assert.match(draw({ atoms: ["O 0 0 0", "nonsense"] }).notes[0], /Could not read the atom "nonsense"/);
  assert.equal(draw({ atoms: ["Xx 0 0 0"] }).ops.length > 0, true);
});

test("atoms draw in one after another, it turns, and in the line look the element letters use ink (a white letter would vanish)", () => {
  const first = draw({ molecule: "ethanol", draw: 3 }, { time: 0.6 }).ops.filter((o) => o.op === "ellipse" && (o as { stroke?: string }).stroke).length;
  assert.ok(first > 0 && first < 9);
  assert.notDeepEqual(draw({}, { time: 0 }).ops, draw({}, { time: 2 }).ops);
  const letters = (outlineOnly: boolean) => draw({ molecule: "water" }, { outlineOnly }).ops.filter((o) => o.op === "text" && (o as { text: string }).text.length <= 2).map((o) => (o as { color: string }).color);
  assert.ok(letters(false).includes("#ffffff"), "white on the red oxygen when fills are drawn");
  assert.ok(letters(true).every((c) => c === "#111111"));
});
