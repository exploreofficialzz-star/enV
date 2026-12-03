import test from "node:test";
import assert from "node:assert/strict";
import { drawGenerator } from "./generators.ts";
import { layoutRooms, MAX_ROOMS, parseRooms } from "./generator-floorplan.ts";

const C = { width: 1280, height: 720, time: 10, seed: 7, ink: "#111111", line: 3 };
const draw = (params: Record<string, string | number | boolean | string[]> = {}, c = {}) => drawGenerator("floorPlan", params, { ...C, ...c });
const texts = (ops: ReturnType<typeof draw>["ops"]) => ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text);

test("rooms are read from plain words: a name, then width by depth, with x, ×, by or *, commas for decimals, and units", () => {
  const r = parseRooms(["Kitchen 4x3", "Living room: 5.5 × 4", "Bedroom 3,5 by 4 m", "Bath 2*2 metres", "3x3", "Hall - 2 x 6"]);
  assert.deepEqual(r.bad, []);
  assert.deepEqual(r.rooms.map((x) => [x.name, x.w, x.d]), [["Kitchen", 4, 3], ["Living room", 5.5, 4], ["Bedroom", 3.5, 4], ["Bath", 2, 2], ["Room 5", 3, 3], ["Hall", 2, 6]]);
  const bad = parseRooms(["Kitchen big", "Hall 2x", "", "four by five"]);
  assert.equal(bad.rooms.length, 0);
  assert.equal(bad.bad.length, 4);
  assert.deepEqual(parseRooms(["Shed 0x100"]).rooms.map((x) => [x.w, x.d]), [[0.5, 30]], "sizes are kept between half a metre and thirty");
  assert.equal(parseRooms(new Array(40).fill("A 1x1")).rooms.length, MAX_ROOMS);
});

test("the layout keeps real sizes, never overlaps, keeps the order, and starts a new row instead of running on", () => {
  const rooms = parseRooms(["Living 5x4", "Kitchen 3x4", "Bed 4x3.5", "Bath 2.5x2", "Hall 2x6", "Garage 6x6"]).rooms;
  const { placed, width, height } = layoutRooms(rooms);
  assert.deepEqual(placed.map((p) => p.name), rooms.map((r) => r.name));
  placed.forEach((a, i) => {
    assert.equal(a.w, rooms[i].w);
    assert.equal(a.d, rooms[i].d);
    for (const b of placed.slice(i + 1)) assert.ok(a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.d <= b.y + 1e-9 || b.y + b.d <= a.y + 1e-9, `${a.name} overlaps ${b.name}`);
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= width + 1e-9 && a.y + a.d <= height + 1e-9);
  });
  assert.ok(new Set(placed.map((p) => p.row)).size > 1, "more than one row");
  assert.deepEqual(layoutRooms([]), { placed: [], width: 0, height: 0 });
  const one = layoutRooms([{ name: "Studio", w: 30, d: 30 }]);
  assert.deepEqual([one.width, one.height], [30, 30]);
});

test("the drawing names every room with its size, adds the total area, and fits inside the picture", () => {
  const out = draw({ rooms: ["Living room 5x4", "Kitchen 3x4", "Bedroom 4x3.5", "Bathroom 2.5x2"] });
  assert.deepEqual(out.notes, []);
  const t = texts(out.ops);
  for (const s of ["Living room", "5 × 4 m", "Kitchen", "3 × 4 m", "Bedroom", "4 × 3.5 m", "Bathroom", "Total floor area: 51 m²"]) assert.ok(t.includes(s), s);
  for (const op of out.ops) if (op.op === "rect") assert.ok(op.x >= -1 && op.y >= -1 && op.x + op.w <= 1281 && op.y + op.h <= 721);
  assert.ok(!texts(draw({ area: false }).ops).some((s) => s.startsWith("Total")));
});

test("rooms that touch get doors (an arc each) and outside walls get windows; a lone room has windows but no door", () => {
  const arcs = (ops: ReturnType<typeof draw>["ops"]) => ops.filter((o) => o.op === "ellipse" && (o as { to?: number }).to !== undefined).length;
  assert.equal(arcs(draw({ rooms: ["A 4x4", "B 4x4", "C 4x4"] }).ops), 2);
  assert.equal(arcs(draw({ rooms: ["A 4x4"] }).ops), 0);
  const windows = draw({ rooms: ["A 4x4"] }).ops.filter((o) => o.op === "rect" && (o as { fill?: string }).fill === "#bfe3f5").length;
  assert.equal(windows, 4);
});

test("rooms draw in one after another, and bad lines are named without stopping the rest", () => {
  const started = draw({ draw: 3 }, { time: 0.5 }).ops.filter((o) => o.op === "rect" && (o as { fill?: string }).fill?.startsWith("#f") && (o as { w: number }).w < 1280).length;
  assert.ok(started >= 1 && started < 4);
  const out = draw({ rooms: ["Kitchen 4x3", "mystery"] });
  assert.match(out.notes[0], /Could not read the room "mystery"/);
  assert.ok(texts(out.ops).includes("Kitchen"));
  const none = draw({ rooms: ["nothing"] });
  assert.deepEqual(none.ops, []);
  assert.equal(none.notes.length, 2);
});

test("on its own paper it is dark ink whatever the scene's ink, and in the line look it takes the scene's ink", () => {
  const ink = (c: object) => new Set(draw({}, c).ops.map((o) => (o as { stroke?: string }).stroke).filter(Boolean));
  assert.deepEqual([...ink({ ink: "#f2efe8" })], ["#101418"]);
  assert.deepEqual([...ink({ ink: "#f2efe8", outlineOnly: true })], ["#f2efe8"]);
});
