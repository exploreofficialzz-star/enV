/**
 * The "solid" generator: a geometric solid (cube, pyramid, prism, the other regular solids, cylinder, cone, sphere) turning on
 * its sheet, drawn solid or as a wire frame, with its faces / edges / vertices counted underneath for lessons.
 * Faces of the flat-faced solids are found from their corner points (a small convex-hull search), so the counts are worked out,
 * not typed in, and Euler's formula (corners - edges + faces = 2) is a test. Pure; see generator-3d.ts for the turntable.
 */
import type { DrawOp } from "./generator-draw.ts";
import { cross, dot, facesViewer, lit, mean, normalize, place, sub, turned, turntableFor } from "./generator-3d.ts";
import type { V3 } from "./generator-3d.ts";
import { easeOut, numberOf, shadeHex, textOf, flagOf } from "./generator-kit.ts";
import type { Recipe } from "./generator-kit.ts";

export const SOLID_SHAPES = ["cube", "tetrahedron", "octahedron", "dodecahedron", "icosahedron", "pyramid", "prism", "cylinder", "cone", "sphere"] as const;

export interface Mesh {
  name: string;
  verts: V3[];
  /** Each face lists its corners in order, seen from outside. */
  faces: number[][];
  /** The outward direction of each face. */
  normals: V3[];
  /** True for solids with only flat faces (their corners, edges and faces can be counted). */
  flat: boolean;
  facts: string;
}

const PHI = (1 + Math.sqrt(5)) / 2;

/** Faces of the convex solid whose corners are `verts`: every plane with all corners on one side, its corners in order around it. */
function hullFaces(verts: readonly V3[]): number[][] {
  const faces: number[][] = [];
  const seen = new Set<string>();
  const eps = 1e-6;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const normal = normalize(cross(sub(verts[j], verts[i]), sub(verts[k], verts[i])));
        if (normal[0] === 0 && normal[1] === 0 && normal[2] === 0) continue;
        const d = dot(normal, verts[i]);
        let above = false;
        let below = false;
        const onPlane: number[] = [];
        for (let m = 0; m < n && !(above && below); m++) {
          const s = dot(normal, verts[m]) - d;
          if (s > eps) above = true;
          else if (s < -eps) below = true;
          else onPlane.push(m);
        }
        if (above && below) continue;
        const key = onPlane.join(",");
        if (seen.has(key)) continue;
        seen.add(key);
        const centre = mean(onPlane.map((m) => verts[m]));
        const u = normalize(sub(verts[onPlane[0]], centre));
        const w = cross(normal, u);
        const angle = (m: number) => Math.atan2(dot(sub(verts[m], centre), w), dot(sub(verts[m], centre), u));
        faces.push([...onPlane].sort((a, b) => angle(a) - angle(b)));
      }
    }
  }
  return faces;
}

/** Centres and shrinks the corners to fit a sphere of radius 1, turns every face outward and works out its direction. */
function finish(name: string, verts: V3[], faces: number[][], flat: boolean, facts: string): Mesh {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const v of verts) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], v[a]);
    hi[a] = Math.max(hi[a], v[a]);
  }
  const middle: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const moved = verts.map((v) => sub(v, middle));
  const radius = Math.max(...moved.map((v) => Math.hypot(v[0], v[1], v[2])));
  const unit: V3[] = moved.map((v) => [v[0] / radius, v[1] / radius, v[2] / radius]);
  const outFaces: number[][] = [];
  const normals: V3[] = [];
  for (const face of faces) {
    // the direction by Newell's method (also right for faces with repeated corners)
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < face.length; i++) {
      const a = unit[face[i]];
      const b = unit[face[(i + 1) % face.length]];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    let normal = normalize([nx, ny, nz]);
    if (normal[0] === 0 && normal[1] === 0 && normal[2] === 0) continue;
    let ordered = face;
    if (dot(normal, mean(face.map((m) => unit[m]))) < 0) {
      ordered = [...face].reverse();
      normal = [-normal[0], -normal[1], -normal[2]];
    }
    outFaces.push(ordered);
    normals.push(normal);
  }
  return { name, verts: unit, faces: outFaces, normals, flat, facts };
}

const signs = (a: number, b: number, c: number): V3[] => {
  const out: V3[] = [];
  for (const x of a === 0 ? [0] : [-a, a]) for (const y of b === 0 ? [0] : [-b, b]) for (const z of c === 0 ? [0] : [-c, c]) out.push([x, y, z]);
  return out;
};

function ring(sides: number, radius: number, y: number): V3[] {
  return Array.from({ length: sides }, (_, i) => [radius * Math.cos((2 * Math.PI * i) / sides), y, radius * Math.sin((2 * Math.PI * i) / sides)] as V3);
}

function build(shape: string): Mesh {
  switch (shape) {
    case "tetrahedron": {
      const v: V3[] = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
      return finish(shape, v, hullFaces(v), true, "");
    }
    case "octahedron": {
      const v: V3[] = [...signs(1, 0, 0), ...signs(0, 1, 0), ...signs(0, 0, 1)];
      return finish(shape, v, hullFaces(v), true, "");
    }
    case "dodecahedron": {
      const g = 1 / PHI;
      const v: V3[] = [...signs(1, 1, 1), ...signs(0, g, PHI), ...signs(g, PHI, 0), ...signs(PHI, 0, g)];
      return finish(shape, v, hullFaces(v), true, "");
    }
    case "icosahedron": {
      const v: V3[] = [...signs(0, 1, PHI), ...signs(1, PHI, 0), ...signs(PHI, 0, 1)];
      return finish(shape, v, hullFaces(v), true, "");
    }
    case "pyramid": {
      const v: V3[] = [[-1, -0.8, -1], [1, -0.8, -1], [1, -0.8, 1], [-1, -0.8, 1], [0, 1.2, 0]];
      return finish(shape, v, hullFaces(v), true, "");
    }
    case "prism": {
      const tri = [90, 210, 330].map((d) => [1.1 * Math.cos((d * Math.PI) / 180), 1.1 * Math.sin((d * Math.PI) / 180)]);
      const v: V3[] = [...tri.map(([x, y]) => [x, y, -1] as V3), ...tri.map(([x, y]) => [x, y, 1] as V3)];
      return finish(shape, v, hullFaces(v), true, "");
    }
    case "cylinder": {
      const sides = 28;
      const v: V3[] = [...ring(sides, 0.8, -0.9), ...ring(sides, 0.8, 0.9)];
      const faces: number[][] = [Array.from({ length: sides }, (_, i) => i), Array.from({ length: sides }, (_, i) => sides + i)];
      for (let i = 0; i < sides; i++) faces.push([i, (i + 1) % sides, sides + ((i + 1) % sides), sides + i]);
      return finish(shape, v, faces, false, "2 flat faces · 1 curved surface · 2 curved edges");
    }
    case "cone": {
      const sides = 28;
      const v: V3[] = [...ring(sides, 0.85, -0.8), [0, 1.1, 0]];
      const faces: number[][] = [Array.from({ length: sides }, (_, i) => i)];
      for (let i = 0; i < sides; i++) faces.push([i, (i + 1) % sides, sides]);
      return finish(shape, v, faces, false, "1 flat face · 1 curved surface · 1 curved edge · 1 vertex");
    }
    default: {
      // sphere: bands of quads between circles of latitude (the poles are single points)
      const bands = 10;
      const around = 20;
      const v: V3[] = [[0, 1, 0]];
      for (let j = 1; j < bands; j++) v.push(...ring(around, Math.sin((Math.PI * j) / bands), Math.cos((Math.PI * j) / bands)));
      v.push([0, -1, 0]);
      const at = (j: number, i: number) => 1 + (j - 1) * around + (i % around);
      const faces: number[][] = [];
      for (let i = 0; i < around; i++) faces.push([0, at(1, i + 1), at(1, i)]);
      for (let j = 1; j < bands - 1; j++) for (let i = 0; i < around; i++) faces.push([at(j, i), at(j, i + 1), at(j + 1, i + 1), at(j + 1, i)]);
      for (let i = 0; i < around; i++) faces.push([v.length - 1, at(bands - 1, i), at(bands - 1, i + 1)]);
      return finish("sphere", v, faces, false, "1 curved surface · no edges or corners");
    }
  }
}

const cache = new Map<string, Mesh>();
/** The mesh of a solid (cube when the name is not one of SOLID_SHAPES). Built once. */
export function solidMesh(shape: string): Mesh {
  const name = (SOLID_SHAPES as readonly string[]).includes(shape) ? shape : "cube";
  let mesh = cache.get(name);
  if (!mesh) {
    if (name === "cube") {
      const v = signs(1, 1, 1);
      mesh = finish("cube", v, hullFaces(v), true, "");
    } else {
      mesh = build(name);
    }
    cache.set(name, mesh);
  }
  return mesh;
}

/** The distinct edges of a mesh (pairs of corner numbers) and, for each, the faces that meet there. */
export function meshEdges(mesh: Mesh): Array<{ a: number; b: number; faces: number[] }> {
  const map = new Map<string, { a: number; b: number; faces: number[] }>();
  mesh.faces.forEach((face, f) => {
    for (let i = 0; i < face.length; i++) {
      const p = face[i];
      const q = face[(i + 1) % face.length];
      if (p === q) continue;
      const a = Math.min(p, q);
      const b = Math.max(p, q);
      const key = `${a},${b}`;
      const edge = map.get(key) ?? { a, b, faces: [] };
      edge.faces.push(f);
      map.set(key, edge);
    }
  });
  return [...map.values()];
}

/** "6 faces · 12 edges · 8 corners" for a flat-faced solid, the shape's own words for a curved one. */
export function solidFacts(mesh: Mesh): string {
  if (!mesh.flat) return mesh.facts;
  return `${mesh.faces.length} faces · ${meshEdges(mesh).length} edges · ${mesh.verts.length} corners`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const solid: Recipe = (params, c, progress) => {
  const mesh = solidMesh(textOf(params, "shape", "cube"));
  const e = easeOut(progress);
  const accent = textOf(params, "accent", "#2e86ab");
  const wire = textOf(params, "style", "solid") === "wire";
  const turn = turntableFor(c.width, c.height, c.time, numberOf(params, "spin", 30), numberOf(params, "tilt", 20));
  turn.pixels *= 0.7 + 0.3 * e;
  const verts = mesh.verts.map((v) => turned(v, turn));
  const at = verts.map((v) => place(v, turn));
  const visible = mesh.faces.map((face, f) => facesViewer(turned(mesh.normals[f], turn), verts[face[0]], turn));
  const ops: DrawOp[] = [];

  if (!wire) {
    const order = mesh.faces.map((_, f) => f).filter((f) => visible[f]);
    const depth = (f: number) => mesh.faces[f].reduce((s, m) => s + verts[m][2], 0) / mesh.faces[f].length;
    order.sort((p, q) => depth(p) - depth(q));
    for (const f of order) {
      const points: number[] = [];
      for (const m of mesh.faces[f]) points.push(at[m].x, at[m].y);
      const fill = shadeHex(accent, -0.35 + 0.9 * lit(turned(mesh.normals[f], turn)));
      ops.push(mesh.flat
        ? { op: "path", points, closed: true, fill, stroke: c.ink, width: c.line * 1.3, alpha: e }
        : { op: "path", points, closed: true, fill, stroke: shadeHex(accent, -0.4), width: Math.max(0.6, c.line * 0.4), alpha: e });
    }
  } else {
    const showHidden = flagOf(params, "hidden", true) && mesh.flat;
    const edges = meshEdges(mesh);
    const drawEdge = (edge: { a: number; b: number }, alpha: number, width: number) => ops.push({ op: "path", points: [at[edge.a].x, at[edge.a].y, at[edge.b].x, at[edge.b].y], stroke: c.ink, width, alpha });
    if (showHidden) for (const edge of edges) if (!edge.faces.some((f) => visible[f])) drawEdge(edge, 0.3 * e, c.line * 0.7);
    for (const edge of edges) if (edge.faces.some((f) => visible[f])) drawEdge(edge, e, mesh.flat ? c.line * 1.3 : Math.max(0.6, c.line * 0.5));
  }

  const size = Math.max(10, 0.06 * c.height);
  if (flagOf(params, "label", true)) ops.push({ op: "text", x: c.width / 2, y: 0.07 * c.height, text: capital(mesh.name), size: size * 1.3, color: c.ink, font: "sans", align: "center", fit: { width: 0.9 * c.width, height: 0.1 * c.height }, alpha: e });
  if (flagOf(params, "facts", true)) ops.push({ op: "text", x: c.width / 2, y: 0.93 * c.height, text: solidFacts(mesh), size, color: c.ink, font: "sans", align: "center", fit: { width: 0.94 * c.width, height: 0.09 * c.height }, alpha: e });
  return { ops, notes: [] };
};
