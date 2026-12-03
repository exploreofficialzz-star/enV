import test from "node:test";
import assert from "node:assert/strict";
import { cross, dot, facesViewer, length, normalize, place, rotateYawPitch, turned, turntableFor } from "./generator-3d.ts";
import type { V3 } from "./generator-3d.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const nearV = (a: V3, b: V3, eps = 1e-9) => a.forEach((v, i) => near(v, b[i], eps));

test("turning keeps lengths; a quarter turn about the vertical moves the right-hand side away from the viewer", () => {
  for (const p of [[1, 0, 0], [0.3, -0.7, 0.2], [0, 0, 1]] as V3[]) near(length(rotateYawPitch(p, 0.7, -0.4)), length(p));
  nearV(rotateYawPitch([1, 0, 0], Math.PI / 2, 0), [0, 0, -1]);
  nearV(rotateYawPitch([0, 0, 1], Math.PI / 2, 0), [1, 0, 0]);
});

test("tipping by a positive angle brings the top toward the viewer", () => {
  nearV(rotateYawPitch([0, 1, 0], 0, Math.PI / 2), [0, 0, 1]);
});

test("the middle lands in the middle of the sheet; nearer points are bigger and farther ones smaller; up is up on the sheet", () => {
  const t = turntableFor(1280, 720, 0, 0, 0, 0);
  const mid = place([0, 0, 0], t);
  near(mid.x, 640);
  near(mid.y, 360);
  near(mid.k, 1);
  assert.ok(place([0, 0, 0.5], t).k > 1 && place([0, 0, -0.5], t).k < 1);
  assert.ok(place([0, 0.5, 0], t).y < mid.y, "a point above the middle is higher up on the sheet (smaller y)");
  assert.ok(place([0.5, 0, 0], t).x > mid.x);
});

test("the turntable spins with time and is a pure function of its inputs", () => {
  const a = turntableFor(1280, 720, 2, 90, 10, 30);
  const b = turntableFor(1280, 720, 2, 90, 10, 30);
  assert.deepEqual(a, b);
  near(a.yaw, ((30 + 180) * Math.PI) / 180);
  assert.deepEqual(turned([1, 2, 3], a), turned([1, 2, 3], b));
});

test("a flat part faces the viewer when its outward direction points toward the eye", () => {
  const t = turntableFor(1280, 720, 0, 0, 0, 0);
  assert.equal(facesViewer([0, 0, 1], [0, 0, 1], t), true);
  assert.equal(facesViewer([0, 0, -1], [0, 0, -1], t), false);
  assert.equal(facesViewer([1, 0, 0], [1, 0, 0], t), false, "seen exactly edge on from the middle it is not facing");
  near(dot(cross([1, 0, 0], [0, 1, 0]), [0, 0, 1]), 1);
  nearV(normalize([0, 3, 4]), [0, 0.6, 0.8]);
});
