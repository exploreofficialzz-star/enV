import test from "node:test";
import assert from "node:assert/strict";
import { constrainSceneDimension } from "./spatial-compose.ts";

test("2D constrains assets, animation and physics to the picture plane and frames the actual XY bounds", () => {
  const scene: any = {
    settings: { duration: 4 },
    objects: [
      { id: "girl", type: "character", position: [-2, 1, 3], rotation: [35, 70, 25], physics: { body: "dynamic", velocity: [1, 2, 3] } },
      { id: "tree", type: "tree", position: [4, 5, -8], size: [2, 6, 2] },
      { id: "ground", type: "plane", position: [0, -0.2, 0], rotation: [-90, 0, 0], size: [40, 40, 1] },
      { id: "water", type: "water", position: [0, -5, -2], rotation: [0, 0, 0], size: [30, 1, 20] },
    ],
    animations: [
      { target: "girl", property: "position", keyframes: [{ time: 0, value: [-2, 1, 3] }, { time: 4, value: [3, 0, 5] }] },
      { target: "girl", property: "rotation", keyframes: [{ time: 0, value: [0, 0, 0] }, { time: 4, value: [90, 0, 180] }] },
      { target: "camera", property: "lookAt", keyframes: [{ time: 0, value: [0, 2, 0] }, { time: 4, value: [4, 2, 0] }] },
    ],
    camera: { type: "orthographic", position: [0, 2.4, 12], lookAt: [0, 2.4, 0] },
  };
  const notes = constrainSceneDimension(scene, "2d");
  const girl = scene.objects.find((o: any) => o.id === "girl");
  assert.deepEqual(girl.position, [-2, 1, 0]);
  assert.deepEqual(girl.rotation, [0, 0, 25]);
  assert.deepEqual(girl.physics.velocity, [1, 2, 0]);
  const tree = scene.objects.find((o: any) => o.id === "tree");
  assert.deepEqual(tree.position, [4, 5, 0]);
  const ground = scene.objects.find((o: any) => o.id === "ground");
  assert.equal(ground.size[1], 0.12);
  assert.equal(ground.size[2], 0.08);
  assert.deepEqual(ground.rotation, [0, 0, 0]);
  const water = scene.objects.find((o: any) => o.id === "water");
  assert.equal(water.rotation[0], 90);
  assert.equal(scene.animations[0].keyframes[1].value[2], 0);
  assert.deepEqual(scene.animations[1].keyframes[1].value, [0, 0, 180]);
  assert.equal(scene.camera.lookAt[2], 0);
  assert.equal(scene.camera.position[0], scene.camera.lookAt[0], "the camera must center the actual object bounds");
  assert.equal(scene.camera.position[1], scene.camera.lookAt[1]);
  assert.equal(scene.animations[2].keyframes[0].value[1], scene.camera.lookAt[1]);
  assert.equal(notes.length, 0);
});

test("1D reduces world objects to one axis, maps vertical travel to X and removes 3D-only physics/effects", () => {
  const scene: any = {
    settings: { duration: 4 },
    objects: [
      { id: "ball", type: "sphere", position: [1, 4, 2], scale: [1, 1, 1], physics: { body: "dynamic", velocity: [0, 0, 0] } },
      { id: "girl", type: "character", position: [0, 2, 3], rotation: [0, 90, 0], physics: { body: "dynamic" } },
      { id: "floor", type: "box", position: [0, -0.2, 0], size: [20, 0.4, 10], physics: { body: "static" } },
      { id: "weather-rain", type: "rain", position: [0, 9, -1] },
      { id: "graph", type: "generator", generator: "graph", position: [0, 1, 0], size: [6, 4, 1] },
    ],
    animations: [
      { target: "girl", property: "position", keyframes: [{ time: 0, value: [0, 2, 3] }, { time: 4, value: [0, 0, 3] }] },
      { target: "girl", property: "rotation", keyframes: [{ time: 0, value: [0, 0, 0] }, { time: 4, value: [0, 90, 0] }] },
    ],
    camera: { type: "orthographic", position: [0, 2.4, 12], lookAt: [0, 2.4, 0] },
  };
  const notes = constrainSceneDimension(scene, "1d");
  const ball = scene.objects.find((o: any) => o.id === "ball");
  const girl = scene.objects.find((o: any) => o.id === "girl");
  assert.deepEqual(ball.position, [1, 0, 0]);
  assert.equal(ball.physics, undefined);
  assert.deepEqual(ball.scale, [1, 0.08, 0.08]);
  assert.deepEqual(girl.position, [0, 0, 0]);
  assert.equal(girl.physics, undefined);
  assert.equal(scene.objects.some((o: any) => o.id === "weather-rain" || o.id === "floor"), false);
  assert.ok(scene.objects.some((o: any) => o.id === "director-axis"));
  assert.deepEqual(scene.objects.find((o: any) => o.id === "graph").position, [0, 1, 0], "math drawings retain their 2D sheet");
  const fall = scene.animations.find((a: any) => a.target === "girl" && a.property === "position");
  assert.deepEqual(fall.keyframes[0].value, [0, 0, 0]);
  assert.deepEqual(fall.keyframes[1].value, [2, 0, 0]);
  assert.ok(scene.animations.some((a: any) => a.target === "ball" && a.property === "position"), "a physics body becomes travel along the single axis");
  assert.deepEqual(scene.animations.find((a: any) => a.target === "girl" && a.property === "rotation").keyframes[1].value, [0, 0, 0]);
  assert.equal(scene.camera.lookAt[1], 0);
  assert.equal(scene.camera.position[1], 0);
  assert.ok(notes.some((n) => /1D scene/.test(n)));
});

test("portrait 2D camera distance expands to fit the full horizontal object span", () => {
  const scene: any = {
    settings: { width: 1080, height: 1920, duration: 4 },
    objects: [
      { id: "left", type: "box", position: [-10, 0, -4], size: [2, 2, 2] },
      { id: "right", type: "box", position: [10, 0, 7], size: [2, 2, 2] },
    ],
    animations: [],
    camera: { type: "orthographic", position: [0, 2.4, 13], lookAt: [0, 2.4, 0], fov: 40 },
  };
  constrainSceneDimension(scene, "2d");
  const distance = scene.camera.position[2];
  const orthoHeight = 2 * distance * Math.tan((scene.camera.fov * Math.PI) / 360);
  const halfWidth = orthoHeight * (1080 / 1920) / 2;
  assert.ok(halfWidth * 2 >= 24 * 1.1, "the view must contain both side objects and the framing margin");
  assert.equal(scene.camera.position[0], 0);
  assert.equal(scene.camera.lookAt[0], 0);
});

test("3D scenes are left unchanged", () => {
  const scene: any = {
    objects: [{ id: "ball", position: [1, 2, 3], physics: { body: "dynamic", velocity: [1, 2, 3] } }],
    animations: [{ target: "ball", property: "position", keyframes: [{ time: 0, value: [1, 2, 3] }] }],
    camera: { type: "perspective", position: [4, 5, 6], lookAt: [1, 2, 3] },
  };
  const before = structuredClone(scene);
  assert.deepEqual(constrainSceneDimension(scene, "3d"), []);
  assert.deepEqual(scene, before);
});
