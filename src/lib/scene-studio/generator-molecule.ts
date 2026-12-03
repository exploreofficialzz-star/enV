/**
 * The "molecule" generator: a ball-and-stick model turning on its sheet. Built-in molecules are made from textbook bond
 * lengths (angstroms) and angles, so they have the right shape (water is bent, methane is a tetrahedron, benzene is a flat
 * ring). A scene can also list its own atoms as "O 0 0 0" lines; bonds are then found from the distances (covalent radii).
 * Atom colours are the usual chemistry colours (CPK / Jmol). Pure; see generator-3d.ts for the turntable.
 */
import type { DrawOp } from "./generator-draw.ts";
import { add, cross, length, mean, normalize, place, scale, sub, turned, turntableFor } from "./generator-3d.ts";
import type { V3 } from "./generator-3d.ts";
import { easeOut, flagOf, inkOn, numberOf, radians, shadeHex, stagger, textOf, textsOf } from "./generator-kit.ts";
import type { Recipe } from "./generator-kit.ts";

export interface Atom {
  el: string;
  p: V3;
}
export interface Bond {
  a: number;
  b: number;
  order: 1 | 2 | 3;
}
export interface Molecule {
  name: string;
  /** Plain text such as "H2O" (digits are shown as subscripts). */
  formula: string;
  atoms: Atom[];
  bonds: Bond[];
}

// ---- elements -----------------------------------------------------------------------------------------------------------------

interface Element {
  colour: string;
  /** How big the ball is drawn, in angstroms. */
  ball: number;
  /** Covalent radius in angstroms, for finding bonds. */
  covalent: number;
}
const ELEMENTS: Record<string, Element> = {
  H: { colour: "#ffffff", ball: 0.3, covalent: 0.31 },
  He: { colour: "#d9ffff", ball: 0.3, covalent: 0.28 },
  Li: { colour: "#cc80ff", ball: 0.6, covalent: 1.28 },
  C: { colour: "#505050", ball: 0.45, covalent: 0.76 },
  N: { colour: "#3050f8", ball: 0.42, covalent: 0.71 },
  O: { colour: "#ff2d2d", ball: 0.4, covalent: 0.66 },
  F: { colour: "#90e050", ball: 0.38, covalent: 0.57 },
  Ne: { colour: "#b3e3f5", ball: 0.38, covalent: 0.58 },
  Na: { colour: "#ab5cf2", ball: 0.65, covalent: 1.66 },
  Mg: { colour: "#8aff00", ball: 0.6, covalent: 1.41 },
  Si: { colour: "#f0c8a0", ball: 0.55, covalent: 1.11 },
  P: { colour: "#ff8000", ball: 0.55, covalent: 1.07 },
  S: { colour: "#e6d02e", ball: 0.55, covalent: 1.05 },
  Cl: { colour: "#1ff01f", ball: 0.55, covalent: 1.02 },
  K: { colour: "#8f40d4", ball: 0.7, covalent: 2.03 },
  Ca: { colour: "#3dff00", ball: 0.65, covalent: 1.76 },
  Fe: { colour: "#e06633", ball: 0.6, covalent: 1.32 },
  Cu: { colour: "#c88033", ball: 0.58, covalent: 1.32 },
  Zn: { colour: "#7d80b0", ball: 0.58, covalent: 1.22 },
  Br: { colour: "#a62929", ball: 0.6, covalent: 1.2 },
  I: { colour: "#940094", ball: 0.65, covalent: 1.39 },
};
const UNKNOWN_ELEMENT: Element = { colour: "#ff69b4", ball: 0.5, covalent: 1.0 };
export const elementOf = (symbol: string): Element => ELEMENTS[symbol] ?? UNKNOWN_ELEMENT;
export const KNOWN_ELEMENTS: readonly string[] = Object.keys(ELEMENTS);

// ---- built-in molecules -------------------------------------------------------------------------------------------------------

const TETRA = 1 / 3; // the cosine of the bond angle of a tetrahedron is -1/3 (109.47 degrees)

/** Three hydrogens on a carbon-like centre whose one other neighbour lies in direction `toward` (a unit vector). */
function methylHydrogens(centre: V3, toward: V3, twistDegrees: number, bond = 1.09): V3[] {
  const helper: V3 = Math.abs(toward[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(toward, helper));
  const w = cross(toward, u);
  return [0, 1, 2].map((k) => {
    const a = radians(twistDegrees + 120 * k);
    const across = add(scale(u, Math.cos(a)), scale(w, Math.sin(a)));
    return add(centre, scale(add(scale(toward, -TETRA), scale(across, Math.sqrt(8) / 3)), bond));
  });
}

/** Two hydrogens on a centre whose other neighbours lie in directions a and b (unit vectors). */
function pairHydrogens(centre: V3, a: V3, b: V3, bond = 1.09): V3[] {
  const away = normalize(scale(add(a, b), -1));
  const side = normalize(cross(a, b));
  const half = radians(54.75);
  return [1, -1].map((s) => add(centre, scale(add(scale(away, Math.cos(half)), scale(side, s * Math.sin(half))), bond)));
}

const unitTo = (from: V3, to: V3): V3 => normalize(sub(to, from));
const single = (a: number, b: number): Bond => ({ a, b, order: 1 });

function water(): Molecule {
  return { name: "Water", formula: "H2O", atoms: [{ el: "O", p: [0, 0, 0] }, { el: "H", p: [0.757, 0.586, 0] }, { el: "H", p: [-0.757, 0.586, 0] }], bonds: [single(0, 1), single(0, 2)] };
}
function carbonDioxide(): Molecule {
  return { name: "Carbon dioxide", formula: "CO2", atoms: [{ el: "C", p: [0, 0, 0] }, { el: "O", p: [1.16, 0, 0] }, { el: "O", p: [-1.16, 0, 0] }], bonds: [{ a: 0, b: 1, order: 2 }, { a: 0, b: 2, order: 2 }] };
}
function methane(): Molecule {
  const h = 1.09 / Math.sqrt(3);
  const atoms: Atom[] = [{ el: "C", p: [0, 0, 0] }, ...([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] as V3[]).map((s) => ({ el: "H", p: scale(s, h) }))];
  return { name: "Methane", formula: "CH4", atoms, bonds: [1, 2, 3, 4].map((i) => single(0, i)) };
}
function ammonia(): Molecule {
  // N-H 1.01 angstrom, H-N-H 106.7 degrees: the hydrogens sit on a cone 68 degrees from the vertical
  const beta = radians(67.99);
  const atoms: Atom[] = [{ el: "N", p: [0, 0, 0.3] }];
  for (let k = 0; k < 3; k++) atoms.push({ el: "H", p: [1.01 * Math.sin(beta) * Math.cos(radians(120 * k)), 1.01 * Math.sin(beta) * Math.sin(radians(120 * k)), 0.3 - 1.01 * Math.cos(beta)] });
  return { name: "Ammonia", formula: "NH3", atoms, bonds: [1, 2, 3].map((i) => single(0, i)) };
}
function ethane(): Molecule {
  const c1: V3 = [0, 0, -0.77];
  const c2: V3 = [0, 0, 0.77];
  const hs = [...methylHydrogens(c1, [0, 0, 1], 0), ...methylHydrogens(c2, [0, 0, -1], 60)];
  const atoms: Atom[] = [{ el: "C", p: c1 }, { el: "C", p: c2 }, ...hs.map((p) => ({ el: "H", p }))];
  return { name: "Ethane", formula: "C2H6", atoms, bonds: [single(0, 1), ...hs.map((_, i) => single(i < 3 ? 0 : 1, 2 + i))] };
}
function ethene(): Molecule {
  const atoms: Atom[] = [{ el: "C", p: [-0.667, 0, 0] }, { el: "C", p: [0.667, 0, 0] }];
  for (const [cx, sx] of [[-0.667, -1], [0.667, 1]] as const) for (const sz of [1, -1]) atoms.push({ el: "H", p: [cx + sx * 0.565, 0, sz * 0.929] }); // flat, like benzene
  return { name: "Ethene", formula: "C2H4", atoms, bonds: [{ a: 0, b: 1, order: 2 }, single(0, 2), single(0, 3), single(1, 4), single(1, 5)] };
}
function ethyne(): Molecule {
  return { name: "Ethyne", formula: "C2H2", atoms: [{ el: "C", p: [-0.6, 0, 0] }, { el: "C", p: [0.6, 0, 0] }, { el: "H", p: [-1.66, 0, 0] }, { el: "H", p: [1.66, 0, 0] }], bonds: [{ a: 0, b: 1, order: 3 }, single(0, 2), single(1, 3)] };
}
function benzene(): Molecule {
  const atoms: Atom[] = [];
  for (let i = 0; i < 6; i++) atoms.push({ el: "C", p: [1.39 * Math.cos(radians(60 * i)), 0, 1.39 * Math.sin(radians(60 * i))] }); // flat: the ring lies in the horizontal plane, so it turns like a plate
  for (let i = 0; i < 6; i++) atoms.push({ el: "H", p: [2.48 * Math.cos(radians(60 * i)), 0, 2.48 * Math.sin(radians(60 * i))] });
  const bonds: Bond[] = [];
  for (let i = 0; i < 6; i++) bonds.push({ a: i, b: (i + 1) % 6, order: i % 2 === 0 ? 2 : 1 }, single(i, 6 + i));
  return { name: "Benzene", formula: "C6H6", atoms, bonds };
}
function methanol(): Molecule {
  const c: V3 = [0, 0, 0];
  const o: V3 = [1.43, 0, 0];
  const hs = methylHydrogens(c, [1, 0, 0], 0);
  const hO: V3 = [o[0] + 0.96 * Math.cos(radians(71.1)), 0.96 * Math.sin(radians(71.1)), 0];
  const atoms: Atom[] = [{ el: "C", p: c }, { el: "O", p: o }, ...hs.map((p) => ({ el: "H", p })), { el: "H", p: hO }];
  return { name: "Methanol", formula: "CH3OH", atoms, bonds: [single(0, 1), single(0, 2), single(0, 3), single(0, 4), single(1, 5)] };
}
function ethanol(): Molecule {
  const c1: V3 = [0, 0, 0];
  const c2: V3 = [1.52, 0, 0];
  const o: V3 = [1.957, 1.362, 0];
  const hO: V3 = [o[0] + 0.96 * 0.9995, o[1] + 0.96 * 0.0296, 0];
  const h1 = methylHydrogens(c1, [1, 0, 0], 0);
  const h2 = pairHydrogens(c2, [-1, 0, 0], unitTo(c2, o));
  const atoms: Atom[] = [{ el: "C", p: c1 }, { el: "C", p: c2 }, { el: "O", p: o }, ...h1.map((p) => ({ el: "H", p })), ...h2.map((p) => ({ el: "H", p })), { el: "H", p: hO }];
  return { name: "Ethanol", formula: "C2H5OH", atoms, bonds: [single(0, 1), single(1, 2), single(0, 3), single(0, 4), single(0, 5), single(1, 6), single(1, 7), single(2, 8)] };
}
const pair = (name: string, formula: string, el: string, half: number, order: 1 | 2 | 3): Molecule => ({ name, formula, atoms: [{ el, p: [-half, 0, 0] }, { el, p: [half, 0, 0] }], bonds: [{ a: 0, b: 1, order }] });
function ozone(): Molecule {
  return { name: "Ozone", formula: "O3", atoms: [{ el: "O", p: [0, 0, 0] }, { el: "O", p: [1.0885, -0.67, 0] }, { el: "O", p: [-1.0885, -0.67, 0] }], bonds: [{ a: 0, b: 1, order: 2 }, single(0, 2)] };
}
function hydrogenChloride(): Molecule {
  return { name: "Hydrogen chloride", formula: "HCl", atoms: [{ el: "Cl", p: [0, 0, 0] }, { el: "H", p: [1.27, 0, 0] }], bonds: [single(0, 1)] };
}

interface Entry {
  keys: readonly string[];
  make: () => Molecule;
}
const ENTRIES: readonly Entry[] = [
  { keys: ["water", "h2o"], make: water },
  { keys: ["carbon dioxide", "co2"], make: carbonDioxide },
  { keys: ["methane", "ch4"], make: methane },
  { keys: ["ammonia", "nh3"], make: ammonia },
  { keys: ["ethane", "c2h6"], make: ethane },
  { keys: ["ethene", "ethylene", "c2h4"], make: ethene },
  { keys: ["ethyne", "acetylene", "c2h2"], make: ethyne },
  { keys: ["benzene", "c6h6"], make: benzene },
  { keys: ["methanol", "ch3oh"], make: methanol },
  { keys: ["ethanol", "alcohol", "c2h5oh"], make: ethanol },
  { keys: ["oxygen", "o2"], make: () => pair("Oxygen", "O2", "O", 0.6, 2) },
  { keys: ["nitrogen", "n2"], make: () => pair("Nitrogen", "N2", "N", 0.55, 3) },
  { keys: ["hydrogen", "h2"], make: () => pair("Hydrogen", "H2", "H", 0.37, 1) },
  { keys: ["ozone", "o3"], make: ozone },
  { keys: ["hydrogen chloride", "hcl"], make: hydrogenChloride },
];

/** The names the "molecule" setting understands, for messages and the docs. */
export const MOLECULE_NAMES: readonly string[] = ENTRIES.map((e) => e.keys[0]);

const SUBSCRIPTS: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9" };
/** A built-in molecule from a name or formula in any case ("Water", "h2o", "H₂O", "carbon-dioxide"), or null. */
export function builtInMolecule(text: string): Molecule | null {
  const key = [...text].map((ch) => SUBSCRIPTS[ch] ?? ch).join("").toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  const found = ENTRIES.find((e) => e.keys.includes(key));
  return found ? found.make() : null;
}

/** "H2O" as "H₂O" for display. */
export const withSubscripts = (formula: string): string => formula.replace(/\d/g, (d) => "₀₁₂₃₄₅₆₇₈₉"[Number(d)]);

const ATOM_LINE = /^([A-Za-z]{1,2})[\s,;]+(-?\d+(?:\.\d+)?)[\s,;]+(-?\d+(?:\.\d+)?)[\s,;]+(-?\d+(?:\.\d+)?)$/;

/** Atoms written as "O 0 0 0" lines (angstroms) with bonds found from the distances; lines that cannot be read are returned in `bad`. */
export function moleculeFromAtoms(lines: readonly string[]): { molecule: Molecule; bad: string[] } {
  const atoms: Atom[] = [];
  const bad: string[] = [];
  for (const line of lines) {
    const m = ATOM_LINE.exec(line.trim());
    if (!m) {
      bad.push(line);
      continue;
    }
    const el = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    atoms.push({ el, p: [Number(m[2]), Number(m[3]), Number(m[4])] });
  }
  const bonds: Bond[] = [];
  for (let i = 0; i < atoms.length && bonds.length < 120; i++) {
    for (let j = i + 1; j < atoms.length && bonds.length < 120; j++) {
      const d = length(sub(atoms[i].p, atoms[j].p));
      if (d > 0.3 && d <= 1.2 * (elementOf(atoms[i].el).covalent + elementOf(atoms[j].el).covalent)) bonds.push(single(i, j));
    }
  }
  return { molecule: { name: "Molecule", formula: "", atoms, bonds }, bad };
}

// ---- drawing --------------------------------------------------------------------------------------------------------------------

export const molecule: Recipe = (params, c, progress) => {
  const notes: string[] = [];
  let mol: Molecule | null = null;
  const lines = textsOf(params, "atoms");
  if (lines.length > 0) {
    const read = moleculeFromAtoms(lines);
    for (const bad of read.bad) notes.push(`Could not read the atom "${bad}". Write it like "O 0 0 0" (the element, then x, y, z in angstroms).`);
    if (read.molecule.atoms.length > 0) mol = read.molecule;
  }
  if (!mol) {
    const wanted = textOf(params, "molecule", "water");
    mol = builtInMolecule(wanted);
    if (!mol) {
      notes.push(`The molecule "${wanted}" is not built in, so water is shown. Built in: ${MOLECULE_NAMES.join(", ")}. Or list your own atoms like "O 0 0 0".`);
      mol = water();
    }
  }
  const ops: DrawOp[] = [];
  const centre = mean(mol.atoms.map((a) => a.p));
  const centred = mol.atoms.map((a) => sub(a.p, centre));
  const reach = Math.max(0.5, ...centred.map((p, i) => length(p) + elementOf(mol.atoms[i].el).ball));
  const unit = centred.map((p) => scale(p, 1 / reach));
  const turn = turntableFor(c.width, c.height, c.time, numberOf(params, "spin", 25), numberOf(params, "tilt", 15));
  const moved = unit.map((p) => turned(p, turn));
  const at = moved.map((p) => place(p, turn));
  const n = mol.atoms.length;
  const appear = (i: number) => stagger(progress, i, n);
  const radiusPx = (i: number) => (turn.pixels * elementOf(mol!.atoms[i].el).ball * at[i].k) / reach;
  const showLabels = flagOf(params, "labels", true);
  const bondWidth = Math.max(2, turn.pixels * 0.06);

  type Item = { depth: number; draw: () => void };
  const items: Item[] = [];
  mol.bonds.forEach((b) => {
    const a = at[b.a];
    const z = at[b.b];
    const dx = z.x - a.x;
    const dy = z.y - a.y;
    const len = Math.hypot(dx, dy);
    const al = Math.min(appear(b.a), appear(b.b));
    const trim = (i: number) => Math.min(radiusPx(i) * 0.85, len * 0.45);
    if (len < 1e-6 || al <= 0) return;
    const ux = dx / len;
    const uy = dy / len;
    const x0 = a.x + ux * trim(b.a);
    const y0 = a.y + uy * trim(b.a);
    const x1 = z.x - ux * trim(b.b);
    const y1 = z.y - uy * trim(b.b);
    items.push({
      depth: (moved[b.a][2] + moved[b.b][2]) / 2 - 1e-6,
      draw: () => {
        const strands = b.order;
        const gap = bondWidth * 1.7;
        for (let s = 0; s < strands; s++) {
          const off = (s - (strands - 1) / 2) * gap;
          const px = -uy * off;
          const py = ux * off;
          const w = strands === 1 ? bondWidth : bondWidth * 0.6;
          ops.push({ op: "path", points: [x0 + px, y0 + py, x1 + px, y1 + py], stroke: c.ink, width: w + c.line * 1.6, alpha: al });
          ops.push({ op: "path", points: [x0 + px, y0 + py, x1 + px, y1 + py], stroke: "#c4c9d1", width: w, alpha: al });
        }
      },
    });
  });
  mol.atoms.forEach((atom, i) => {
    const al = appear(i);
    if (al <= 0) return;
    const r = radiusPx(i) * (0.6 + 0.4 * al);
    items.push({
      depth: moved[i][2],
      draw: () => {
        const fill = elementOf(atom.el).colour;
        ops.push({ op: "ellipse", cx: at[i].x, cy: at[i].y, rx: r, ry: r, fill, stroke: c.ink, width: c.line * 1.2, alpha: al });
        ops.push({ op: "ellipse", cx: at[i].x - r * 0.3, cy: at[i].y - r * 0.3, rx: r * 0.34, ry: r * 0.3, fill: shadeHex(fill, 0.7), alpha: 0.55 * al });
        if (showLabels && r >= 9) ops.push({ op: "text", x: at[i].x, y: at[i].y, text: atom.el, size: r * 0.95, color: c.outlineOnly ? c.ink : inkOn(fill), font: "sans", align: "center", alpha: al });
      },
    });
  });
  items.sort((p, q) => p.depth - q.depth);
  for (const item of items) item.draw();

  if (flagOf(params, "label", true)) {
    const title = mol.formula ? `${mol.name} · ${withSubscripts(mol.formula)}` : mol.name;
    ops.push({ op: "text", x: c.width / 2, y: 0.07 * c.height, text: title, size: 0.08 * c.height, color: c.ink, font: "sans", align: "center", fit: { width: 0.9 * c.width, height: 0.1 * c.height }, alpha: easeOut(progress) });
  }
  return { ops, notes };
};
