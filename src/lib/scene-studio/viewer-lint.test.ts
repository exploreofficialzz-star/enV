import test from "node:test";
import assert from "node:assert/strict";
import { parseScene } from "./index.ts";
import type { Scene } from "./types.ts";
import { viewerCheck, viewerSummary } from "./viewer-lint.ts";
import type { ViewerReport } from "./viewer-lint.ts";
import { directScene } from "./director.ts";

function sceneOf(json: object): Scene {
  const r = parseScene(JSON.stringify(json));
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  return r.scene!;
}
const ids = (r: ViewerReport) => r.findings.map((f) => f.id);
const walk = (id: string, to: number, end = 4) => ({ target: id, property: "position", keyframes: [{ time: 0, value: [0, 0, 0] }, { time: end, value: [to, 0, 0] }] });
const hero = { id: "hero", type: "character" };
const camera = { position: [0, 2, 8], lookAt: [0, 1, 0] };

test("a calm scene with a person who moves from the start has nothing to fix", () => {
  const r = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [hero], animations: [walk("hero", 3, 6)] }));
  assert.deepEqual(ids(r), []);
  assert.ok(r.passed.length >= 4);
  assert.equal(viewerSummary(r), "Nothing to fix. Check the questions below with a person.");
});

test("L7: a cut and a line of speech 0.3 s apart is a blink risk; 0.6 s apart is fine; 0.1 s apart is one moment", () => {
  const make = (lineAt: number) =>
    sceneOf({
      settings: { fps: 10, duration: 8 },
      camera,
      shots: [{ id: "s1", start: 3, ...camera }],
      objects: [hero],
      dialogue: [{ speaker: "hero", text: "Hello there", start: lineAt }],
      captions: { enabled: true },
      animations: [walk("hero", 3, 8)],
    });
  const close = viewerCheck(make(3.3));
  assert.deepEqual(ids(close), ["blink-risk"]);
  assert.equal(close.findings[0].severity, "flag");
  assert.equal(close.findings[0].law, "L7");
  assert.equal(close.findings[0].at, 3.3);
  assert.match(close.findings[0].message, /0\.3 s apart/);
  assert.deepEqual(ids(viewerCheck(make(3.6))), []);
  assert.deepEqual(ids(viewerCheck(make(3.1))), [], "within 0.2 s they are one moment");
  assert.deepEqual(ids(viewerCheck(make(3.2))), ["blink-risk"], "0.2 s is the start of the window");
});

test("L8: 4 cuts in an 8 second scene is over the ceiling of 2; 2 cuts is fine", () => {
  const shots = (n: number) => Array.from({ length: n }, (_v, i) => ({ id: `s${i}`, start: 1.5 + i * 1.5, ...camera }));
  const base = (n: number) => sceneOf({ settings: { fps: 10, duration: 8 }, camera, shots: shots(n), objects: [hero], animations: [walk("hero", 3, 8)] });
  const many = viewerCheck(base(4));
  assert.ok(ids(many).includes("cut-ceiling"));
  assert.equal(many.findings.find((f) => f.id === "cut-ceiling")!.severity, "flag");
  assert.equal(many.facts.cuts, 4);
  assert.ok(!ids(viewerCheck(base(2))).includes("cut-ceiling"));
});

test("L8: the ceiling is 10 cuts in 30 s for a long scene", () => {
  const shots = (n: number, gap: number) => Array.from({ length: n }, (_v, i) => ({ id: `s${i}`, start: 2 + i * gap, ...camera }));
  const long = (n: number, gap: number) => sceneOf({ settings: { fps: 5, duration: 60 }, camera, shots: shots(n, gap), objects: [hero], animations: [walk("hero", 3, 60)] });
  assert.ok(!ids(viewerCheck(long(10, 2.9))).includes("cut-ceiling"));
  assert.ok(ids(viewerCheck(long(12, 2.5))).includes("cut-ceiling"));
});

test("L1: an empty first frame and a fade-in are tips; a title on screen at the start is fine", () => {
  const empty = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [{ id: "b", type: "box" }], animations: [walk("b", 3, 6)] }));
  assert.ok(ids(empty).includes("empty-start"));
  assert.equal(empty.findings.find((f) => f.id === "empty-start")!.severity, "tip");
  const faded = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [hero], animations: [walk("hero", 3, 6), { target: "hero", property: "opacity", keyframes: [{ time: 0, value: 0 }, { time: 1, value: 1 }] }] }));
  assert.ok(ids(faded).includes("fade-in"));
  const titled = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [{ id: "b", type: "box" }], layers: [{ id: "t", type: "text", text: "Why do cats purr?", start: 0, end: 6 }], animations: [walk("b", 3, 6)] }));
  assert.ok(!ids(titled).includes("empty-start"));
});

test("L4: a still scene with nothing said in the first 3 seconds is a tip; speech at 1 s fixes it", () => {
  const still = viewerCheck(sceneOf({ settings: { fps: 10, duration: 8 }, camera, objects: [hero] }));
  assert.ok(ids(still).includes("slow-start"));
  const talk = viewerCheck(sceneOf({ settings: { fps: 10, duration: 8 }, camera, objects: [hero], dialogue: [{ speaker: "hero", text: "Hi", start: 1 }], captions: { enabled: true } }));
  assert.ok(!ids(talk).includes("slow-start"));
});

test("L14: six people moving for a whole second is an overload tip; a pile of boxes counts as one thing", () => {
  const people = Array.from({ length: 6 }, (_v, i) => ({ id: `p${i}`, type: "character", position: [i, 0, 0] }));
  const crowd = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: people, animations: people.map((p) => walk(p.id, 3, 6)) }));
  const over = crowd.findings.find((f) => f.id === "overload");
  assert.ok(over, JSON.stringify(crowd.findings));
  assert.equal(over!.law, "L14");
  assert.ok(crowd.facts.peakThings.count >= 6);
  const boxes = Array.from({ length: 12 }, (_v, i) => ({ id: `b${i}`, type: "box", position: [i, 0, 0] }));
  const pile = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [hero, ...boxes], animations: [walk("hero", 3, 6), ...boxes.map((b) => walk(b.id, 2, 6))] }));
  assert.ok(!ids(pile).includes("overload"));
  assert.ok(pile.facts.peakThings.count <= 2);
});

test("L11: ten quiet seconds is a tip that names the stretch; a new line in the middle ends it", () => {
  const quiet = viewerCheck(sceneOf({ settings: { fps: 5, duration: 12 }, camera, objects: [hero], dialogue: [{ speaker: "hero", text: "Hi", start: 0 }], captions: { enabled: true } }));
  const p = quiet.findings.find((f) => f.id === "plateau");
  assert.ok(p);
  assert.equal(p!.severity, "tip");
  assert.equal(p!.grade, "C");
  assert.ok(quiet.facts.longestQuiet.seconds >= 11.9);
  const lively = viewerCheck(sceneOf({ settings: { fps: 5, duration: 12 }, camera, objects: [hero], dialogue: [{ speaker: "hero", text: "Hi", start: 0 }, { speaker: "hero", text: "Look", start: 6 }], captions: { enabled: true } }));
  assert.ok(!ids(lively).includes("plateau"));
});

test("L9: the same motion style five times is a tip; mixed devices are fine", () => {
  const boxes = Array.from({ length: 5 }, (_v, i) => ({ id: `b${i}`, type: "box", motion: "bounce", position: [i, 0, 0] }));
  const same = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [hero, ...boxes], animations: [walk("hero", 3, 6)] }));
  const f = same.findings.find((x) => x.id === "device-repeat");
  assert.ok(f);
  assert.match(f!.message, /bounce motion/);
  assert.match(f!.message, /5 times/);
  const mixed = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [hero, { id: "b", type: "box", motion: "bounce" }, { id: "c", type: "box", motion: "squash" }], animations: [walk("hero", 3, 6)] }));
  assert.ok(!ids(mixed).includes("device-repeat"));
});

test("L13: speech with captions off is a tip, with captions on it passes", () => {
  const speech = { settings: { fps: 10, duration: 6 }, camera, objects: [hero], dialogue: [{ speaker: "hero", text: "Hi", start: 0.5 }], animations: [walk("hero", 3, 6)] };
  const off = viewerCheck(sceneOf({ ...speech, captions: { enabled: false } }));
  assert.ok(ids(off).includes("muted"));
  const on = viewerCheck(sceneOf({ ...speech, captions: { enabled: true } }));
  assert.ok(!ids(on).includes("muted"));
  assert.ok(on.passed.some((p) => p.id === "muted"));
});

test("physics that has not been worked out is reported as a note, not guessed", () => {
  const r = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [{ id: "ball", type: "sphere", position: [0, 4, 0], physics: { body: "dynamic", material: "rubber" } }, { id: "floor", type: "box", size: [10, 0.2, 10], physics: { body: "static", material: "wood" } }] }));
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /physics has not been worked out/);
  assert.ok(!ids(r).includes("slow-start") && !ids(r).includes("plateau"), "no guessing about movement that has not been computed");
});

test("the report always lists what only a person can check and the publishing reminders", () => {
  const r = viewerCheck(sceneOf({ settings: { fps: 10, duration: 6 }, camera, objects: [hero], animations: [walk("hero", 3, 6)] }));
  assert.ok(r.needsPerson.length >= 6);
  assert.ok(r.needsPerson.some((q) => q.includes("sound off")));
  assert.ok(r.reminders.some((x) => x.includes("AI-made")));
});

test("the same scene always gets the same report, and checking never changes the scene", () => {
  const scene = sceneOf({ settings: { fps: 10, duration: 8 }, camera, shots: [{ id: "s1", start: 3, ...camera }], objects: [hero], dialogue: [{ speaker: "hero", text: "Hello", start: 3.3 }], animations: [walk("hero", 3, 8)] });
  const before = JSON.stringify(scene);
  const a = viewerCheck(scene);
  const b = viewerCheck(scene);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(scene), before);
});

test("the Director's scenes can be checked, and never throw, for a spread of prompts", () => {
  const prompts = [
    "a girl walks her dog in the park",
    "two boys throw a ball on the beach, vertical, 12 seconds, \"watch this!\"",
    "a pencil lesson on the graph of x^2 - 3",
    "a car chases a man down the street at night, close up",
    "bar chart of sales 10, 20, 30 in cartoon style",
    "a boat floats on a lake in the rain",
  ];
  for (const p of prompts) {
    const d = directScene(p);
    assert.ok(d.ok && d.scene, p);
    const r = viewerCheck(d.scene!);
    assert.ok(Array.isArray(r.findings), p);
    for (const f of r.findings) {
      assert.ok(f.message.length > 10 && f.fix.length > 10, `${p}: ${f.id}`);
      assert.match(f.law, /^L\d+$/);
      assert.ok(f.severity === "flag" || f.severity === "tip");
    }
  }
});

test("summary wording counts flags and tips", () => {
  const rep = (f: Array<"flag" | "tip">): ViewerReport => ({
    findings: f.map((severity, i) => ({ id: `x${i}`, law: "L7", severity, grade: "A", message: "m", fix: "f" })),
    passed: [],
    needsPerson: [],
    reminders: [],
    facts: { duration: 1, cuts: 0, moments: [], peakThings: { count: 0, at: 0 }, longestQuiet: { from: 0, to: 1, seconds: 1 }, devices: [] },
    notes: [],
  });
  assert.equal(viewerSummary(rep(["flag"])), "1 thing to fix");
  assert.equal(viewerSummary(rep(["flag", "flag", "tip"])), "2 things to fix and 1 tip");
  assert.equal(viewerSummary(rep(["tip", "tip"])), "2 tips");
});

test("L4: a person who is waving or talking is doing something even though they do not change place; one who just stands is not", () => {
  const still = (clip: string) => viewerCheck(sceneOf({ settings: { fps: 10, duration: 8 }, camera, objects: [{ id: "hero", type: "character", clip }] }));
  for (const clip of ["Wave", "Talk", "Walk", "Run", "Swim"]) assert.ok(!ids(still(clip)).includes("slow-start"), clip);
  for (const clip of ["Idle", "Sit", "idle"]) assert.ok(ids(still(clip)).includes("slow-start"), clip);
});
