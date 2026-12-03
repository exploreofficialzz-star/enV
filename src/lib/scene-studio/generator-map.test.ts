import test from "node:test";
import assert from "node:assert/strict";
import { drawGenerator } from "./generators.ts";
import { clipNearer, shortestRoads, spreadPoints } from "./generator-map.ts";
import { randomFor } from "./generator-kit.ts";

type Pt = [number, number];
const C = { width: 1280, height: 720, time: 10, seed: 7, ink: "#111111", line: 3 };
const draw = (params: Record<string, string | number | boolean | string[] | number[]> = {}, c = {}) => drawGenerator("map", params, { ...C, ...c });
const area = (poly: Pt[]) => Math.abs(poly.reduce((s, p, i) => s + (p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1]), 0)) / 2;
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("cutting by the half-plane nearer one point keeps exactly that side", () => {
  const square: Pt[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const left = clipNearer(square, [2, 5], [8, 5]);
  near(area(left), 50);
  assert.ok(left.every((p) => p[0] <= 5 + 1e-9));
  near(area(clipNearer(square, [2, 5], [2, 5.0001])), 50, 0.1);
});

test("the regions tile the map exactly: their areas add up to the whole rectangle, with no gaps or overlaps", () => {
  const rect: Pt[] = [[0, 0], [100, 0], [100, 60], [0, 60]];
  for (const n of [2, 5, 9, 17]) {
    const pts = spreadPoints(n, 5, 5, 95, 55, randomFor(1, "t"));
    const cells = pts.map((t, i) => pts.reduce((poly, o, j) => (j === i ? poly : clipNearer(poly, t, o)), rect));
    near(cells.reduce((s, c) => s + area(c), 0), 6000, 1e-6);
    pts.forEach((t, i) => assert.ok(cells[i].length >= 3, `region ${i} of ${n} exists`));
  }
});

test("towns are well spread, inside the box, and the same for the same seed", () => {
  const a = spreadPoints(12, 10, 10, 90, 50, randomFor(5, "x"));
  assert.deepEqual(a, spreadPoints(12, 10, 10, 90, 50, randomFor(5, "x")));
  assert.notDeepEqual(a, spreadPoints(12, 10, 10, 90, 50, randomFor(6, "x")));
  assert.ok(a.every((p) => p[0] >= 10 && p[0] <= 90 && p[1] >= 10 && p[1] <= 50));
  const closest = (pts: Pt[]) => Math.min(...pts.flatMap((p, i) => pts.slice(i + 1).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))));
  const random = randomFor(5, "plain");
  const plain: Pt[] = Array.from({ length: 12 }, () => [10 + random() * 80, 10 + random() * 40]);
  assert.ok(closest(a) > closest(plain) * 0.9, "spread points are not closer together than plain random ones");
});

test("roads join all the towns with the least road: n - 1 connections, nothing cut off", () => {
  const pts: Pt[] = [[0, 0], [1, 0], [5, 0], [5, 4], [9, 9]];
  const roads = shortestRoads(pts);
  assert.equal(roads.length, 4);
  const seen = new Set([0]);
  for (let k = 0; k < 5; k++) for (const [a, b] of roads) if (seen.has(a) || seen.has(b)) { seen.add(a); seen.add(b); }
  assert.equal(seen.size, 5);
  assert.deepEqual(roads[0], [0, 1], "starts with the shortest hop");
  assert.deepEqual(shortestRoads([[1, 1]]), []);
});

test("the map shows every region name, a compass, roads, and shades by number from pale to the accent", () => {
  const out = draw({ regions: ["North", "East", "South"], values: [1, 5, 9], accent: "#2e86ab", title: "Sales" });
  assert.deepEqual(out.notes, []);
  const t = out.ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text);
  for (const s of ["North", "East", "South", "Sales", "N", "1", "9"]) assert.ok(t.includes(s), s);
  const fills = out.ops.flatMap((o) => (o.op === "path" && o.closed === true && o.fill !== undefined && o.points.length > 8 ? [o.fill] : []));
  assert.equal(new Set(fills).size, 3);
  const lum = (h: string) => parseInt(h.slice(1, 3), 16) + parseInt(h.slice(3, 5), 16) + parseInt(h.slice(5, 7), 16);
  assert.ok(lum(fills[0]) > lum(fills[1]) && lum(fills[1]) > lum(fills[2]), "a bigger number is a darker shade");
  assert.ok(out.ops.filter((o) => o.op === "path" && o.points.length === 4).length >= 2, "two roads join three towns");
});

test("the same words and seed always make the same map; another seed makes another", () => {
  assert.deepEqual(draw({}, { seed: 7 }), draw({}, { seed: 7 }));
  assert.notDeepEqual(draw({}, { seed: 7 }).ops, draw({}, { seed: 8 }).ops);
});

test("short or empty input is explained", () => {
  assert.match(draw({ regions: ["A", "B", "C"], values: [1] }).notes[0], /Only 1 of the 3 regions have a number/);
  assert.match(draw({ regions: [] }).notes[0], /no regions/);
  assert.deepEqual(draw({ regions: [] }).ops, []);
  assert.ok(draw({ regions: ["Only"] }).ops.length > 0);
  assert.ok(draw({ regions: new Array(40).fill("R").map((r, i) => r + i) }).ops.filter((o) => o.op === "ellipse").length === 24, "at most 24 regions");
});

test("in the line look there is no halo and no fixed dark colour; labels and lines use the scene's ink", () => {
  const out = draw({}, { outlineOnly: true, ink: "#eeeeee" });
  assert.ok(out.ops.filter((o) => o.op === "text").every((o) => (o as { color: string }).color === "#eeeeee"));
  assert.equal(out.ops.filter((o) => o.op === "text").length, 6, "five names and the N: no halo copies");
});
