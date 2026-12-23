import test from "node:test";
import assert from "node:assert/strict";
// loaded by address so the type check does not pull the untyped JavaScript file into the program
const { resolve } = await import(new URL("./human-resolve.mjs", import.meta.url).href);

// stand-in metadata: the shape of `extras.human` in human.glb, with only what these tests read
const items = ["eyes", "lashes", "lashes_long", "teeth_upper", "teeth_lower", "tongue", "brows", "brows_thick", "short", "bob", "ponytail", "casual_f", "casual_m", "casual_f2", "casual_m2", "smart_f", "smart_m", "work", "dress", "kimono", "robe", "top_tshirt", "bottom_trousers", "shoes", "boots", "flats", "swaddle"];
const body = { morphs: ["female", "teen", "girl", "baby", "newborn", "tall", "short"], height: 1.7, dHeight: {}, joints: [[0, 1, 0]], dJoints: {} };
const skin = ["young", "old"].flatMap((a) => ["african", "asian", "caucasian"].flatMap((r) => ["female", "male"].map((s) => [`${a}_${r}_${s}`, [0.5, 0.4, 0.3]])));
const meta = { adult: body, child: { ...body, height: 1.2 }, items: Object.fromEntries(items.map((n) => [n, {}])), textures: {}, animations: ["stand", "walk"], skinMean: Object.fromEntries(skin) };
const clothes = (person: object): string[] => resolve(meta, person).items.filter((i: string) => /^(casual|smart|work|dress|kimono|robe|top_|bottom_|swaddle)/.test(i));

test("every way of naming an outfit leaves the person dressed", () => {
  for (const [outfit, worn] of [["casual", "casual_m"], ["smart", "smart_m"], ["suit", "smart_m"], ["Suit", "smart_m"], ["overalls", "work"], ["work overalls", "work"], ["hooded robe", "robe"], ["spacesuit", "casual_m"], ["swaddle", "casual_m"]]) {
    assert.deepEqual(clothes({ age: 30, outfit }), [worn], outfit);
  }
  assert.match(resolve(meta, { age: 30, outfit: "spacesuit" }).warnings.join(), /unknown outfit/);
  assert.deepEqual(clothes({ age: 10, outfit: "suit" }), ["casual_m"], "children keep to the child outfits");
  assert.equal(resolve(meta, { age: 0 }).extras.includes("swaddle"), true, "a newborn is still swaddled");
});

test("an age that is not a number never undresses anyone", () => {
  for (const age of ["ten", "", null, Number.NaN, {}]) {
    const r = resolve(meta, { age });
    assert.equal(r.mesh, "adult");
    assert.deepEqual(clothes({ age }), ["casual_m"], String(age));
  }
  assert.equal(resolve(meta, { age: "10 years" }).mesh, "child");
  assert.equal(resolve(meta, { age: "10" }).mesh, "child");
});

test("sex is read whatever its capitals", () => {
  for (const sex of ["female", "Female", " FEMALE ", "woman", "girl"]) assert.deepEqual(clothes({ age: 30, sex }), ["casual_f"], sex);
  assert.deepEqual(clothes({ age: 30, sex: "male" }), ["casual_m"]);
});
