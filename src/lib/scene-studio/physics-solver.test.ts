/**
 * Textbook checks for the rigid-body solver. Every expected number comes from a formula you can do on paper, so a
 * failure here means the physics is wrong, not that a snapshot changed.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GRAVITY, checkMaterialTable, combineMaterials, getMaterial, isKnownMaterial, MATERIAL_NAMES, PHYSICS_MATERIALS, WATER_DENSITY } from "./physics-materials.ts";
import { PhysicsWorld, type BodyConfig, type Fluid } from "./physics-solver.ts";
import type { Vec3, Vec4 } from "./types.ts";

const DT = 1 / 240;
const IDENTITY: Vec4 = [0, 0, 0, 1];
const g = GRAVITY;

function ball(id: string, position: Vec3, radius: number, material = "default", extra: Partial<BodyConfig> = {}): BodyConfig {
  const m = getMaterial(material);
  return { id, kind: "dynamic", shape: { type: "sphere", radius }, position, quaternion: IDENTITY, density: m.density, friction: m.friction, restitution: m.restitution, drag: m.drag, ...extra };
}
function box(id: string, position: Vec3, half: Vec3, material = "default", extra: Partial<BodyConfig> = {}): BodyConfig {
  const m = getMaterial(material);
  return { id, kind: "dynamic", shape: { type: "box", half }, position, quaternion: IDENTITY, density: m.density, friction: m.friction, restitution: m.restitution, drag: m.drag, ...extra };
}
/** A big static slab whose top surface is at y = 0. */
function floor(material = "default", restitution?: number): BodyConfig {
  return box("floor", [0, -1, 0], [50, 1, 50], material, { kind: "static", ...(restitution === undefined ? {} : { restitution }) });
}
function run(world: PhysicsWorld, seconds: number, each?: (t: number) => void): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    world.step(DT, i * DT);
    each?.((i + 1) * DT);
  }
}
const near = (actual: number, expected: number, tolerance: number, what: string) => assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: expected ${expected} ± ${tolerance}, got ${actual}`);
const within = (actual: number, expected: number, fraction: number, what: string) => near(actual, expected, Math.abs(expected) * fraction, what);

describe("physics materials", () => {
  it("the table passes its own rules", () => {
    assert.deepEqual(checkMaterialTable(), []);
  });
  it("is case-insensitive and falls back to the default row", () => {
    assert.equal(getMaterial("WOOD").name, "wood");
    assert.equal(getMaterial("unobtainium").name, "default");
    assert.equal(getMaterial(undefined).name, "default");
    assert.ok(isKnownMaterial("Rubber"));
    assert.ok(!isKnownMaterial("unobtainium"));
  });
  it("lists every row once", () => {
    assert.equal(new Set(MATERIAL_NAMES).size, PHYSICS_MATERIALS.length);
    assert.ok(MATERIAL_NAMES.includes("iron") && MATERIAL_NAMES.includes("foam"));
  });
  it("densities have the order a person expects", () => {
    const d = (n: string) => getMaterial(n).density;
    assert.ok(d("foam") < d("pine") && d("pine") < WATER_DENSITY && WATER_DENSITY < d("glass") && d("glass") < d("iron") && d("iron") < d("lead") && d("lead") < d("gold"));
    assert.ok(d("ice") < WATER_DENSITY);
  });
  it("pairs combine friction by geometric mean and restitution by the larger", () => {
    const c = combineMaterials(getMaterial("rubber"), getMaterial("wood"));
    near(c.friction, Math.sqrt(0.8 * 0.4), 1e-12, "friction");
    assert.equal(c.restitution, 0.8);
  });
});

describe("rigid bodies: motion under gravity", () => {
  it("free fall takes √(2h/g), to within one step", () => {
    const w = new PhysicsWorld();
    const b = w.addBody(ball("a", [0, 100, 0], 0.1));
    let fell = 0;
    let speedThen = 0;
    run(w, 6, (t) => {
      if (!fell && b.p[1] <= 100 - 80) {
        fell = t;
        speedThen = -b.v[1];
      }
    });
    near(fell, Math.sqrt((2 * 80) / g), 2 * DT, "time to fall 80 m");
    near(speedThen, g * fell, 0.05 * g, "speed");
  });

  it("a projectile lands at v²·sin2θ/g (within 1%) and stays in its plane", () => {
    const speed = 20;
    const angle = (40 * Math.PI) / 180;
    const w = new PhysicsWorld();
    w.addBody(floor());
    const b = w.addBody(ball("a", [0, 0.1 + 0.002, 0], 0.1, "default", { velocity: [speed * Math.cos(angle), speed * Math.sin(angle), 0] }));
    let landed = 0;
    let airborne = false;
    run(w, 4.5, (t) => {
      if (b.p[1] > 1) airborne = true;
      if (airborne && !landed && b.p[1] <= 0.1 + 0.01) landed = b.p[0];
    });
    within(landed, (speed * speed * Math.sin(2 * angle)) / g, 0.01, "range");
    near(b.p[2], 0, 1e-9, "sideways drift");
  });

  it("a ball resting on the floor stays at rest, at the right height, and falls asleep", () => {
    const w = new PhysicsWorld();
    w.addBody(floor());
    const b = w.addBody(ball("a", [0, 0.5, 0], 0.5));
    run(w, 3);
    near(b.p[1], 0.5, 0.002, "resting height");
    assert.ok(b.asleep, "should be asleep");
    assert.deepEqual(b.v, [0, 0, 0]);
  });

  it("a box dropped tilted lands, settles flat on a face and falls asleep", () => {
    const w = new PhysicsWorld();
    w.addBody(floor("default", 0.2));
    const a = 0.4;
    const b = w.addBody(box("c", [0, 2, 0], [0.5, 0.5, 0.5], "wood", { quaternion: [Math.sin(a) * 0.6, 0, Math.sin(a) * 0.8, Math.cos(a)], restitution: 0.2 }));
    run(w, 6);
    assert.ok(b.asleep, "should settle");
    // flat on a face means one of its axes points straight up: the height is exactly half the box
    near(b.p[1], 0.5, 0.005, "height");
  });

  it("a tall thin box leaning past its tipping point falls over, and one leaning less stays up", () => {
    const tip = (degrees: number) => {
      const w = new PhysicsWorld();
      w.addBody(floor("default", 0));
      const half: Vec3 = [0.1, 0.5, 0.1];
      const a = (degrees * Math.PI) / 180;
      // tilt about z, with the lowest edge resting on the floor
      const q: Vec4 = [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
      const lowest = half[0] * Math.cos(a) + half[1] * Math.sin(a);
      const b = w.addBody(box("t", [0, lowest + 0.002, 0], half, "wood", { quaternion: q, restitution: 0 }));
      run(w, 5);
      return b;
    };
    // the tipping angle is atan(width / height) = atan(0.2 / 1) = 11.3°
    const stays = tip(6);
    near(Math.abs(stays.q[2]), 0, 0.01, "stays upright");
    const falls = tip(16);
    near(falls.p[1], 0.1, 0.01, "lies on its side");
  });

  it("a box resting on the floor stays level and keeps its height", () => {
    const w = new PhysicsWorld();
    w.addBody(floor());
    const b = w.addBody(box("c", [0, 0.6, 0], [0.5, 0.5, 0.5]));
    run(w, 4);
    near(b.p[1], 0.5, 0.003, "resting height");
    near(Math.abs(b.q[0]) + Math.abs(b.q[1]) + Math.abs(b.q[2]), 0, 0.002, "tilt");
    assert.ok(b.asleep);
  });
});

describe("rigid bodies: bouncing and collisions", () => {
  it("bounce heights follow the restitution (h₁ = e²·h₀)", () => {
    const e = 0.8;
    const w = new PhysicsWorld();
    w.addBody(floor("default", e));
    const b = w.addBody(ball("a", [0, 2.1, 0], 0.1, "default", { restitution: e }));
    let apex = 0;
    let lowest = Infinity;
    let sawBounce = false;
    run(w, 2.2, () => {
      if (b.v[1] > 0) sawBounce = true;
      if (sawBounce) apex = Math.max(apex, b.p[1]);
      lowest = Math.min(lowest, b.p[1]);
    });
    // dropped from a centre height of 2.1 (2 m of free fall above the resting height 0.1)
    near(apex - 0.1, e * e * 2, 0.01, "first bounce height");
    // one step at impact speed (6.3 m/s at 240 Hz) is 2.6 cm of travel, which is the most it can overlap before being pushed out
    assert.ok(lowest > 0.1 - 0.03, `sank into the floor: ${lowest}`);
  });

  it("a perfectly elastic ball keeps its energy: ten bounces return to within 0.5% of the drop height", () => {
    const w = new PhysicsWorld();
    w.addBody(floor("default", 1));
    const b = w.addBody(ball("a", [0, 2.1, 0], 0.1, "default", { restitution: 1 }));
    const apexes: number[] = [];
    let before = 0;
    run(w, 15, () => {
      if (before > 0 && b.v[1] <= 0) apexes.push(b.p[1] - 0.1);
      before = b.v[1];
    });
    assert.ok(apexes.length >= 10, `only ${apexes.length} bounces`);
    for (const apex of apexes.slice(0, 10)) near(apex, 2, 0.01, "apex");
  });

  it("a ball with no restitution does not bounce", () => {
    const w = new PhysicsWorld();
    w.addBody(floor("default", 0));
    const b = w.addBody(ball("a", [0, 2, 0], 0.1, "default", { restitution: 0 }));
    let bounced = false;
    run(w, 3, () => {
      if (b.v[1] > 0.3) bounced = true;
    });
    assert.ok(!bounced);
  });

  it("an elastic head-on collision of equal balls swaps their velocities and keeps momentum", () => {
    const w = new PhysicsWorld({ gravity: [0, 0, 0] });
    const a = w.addBody(ball("a", [-2, 0, 0], 0.25, "steel", { velocity: [3, 0, 0], restitution: 1 }));
    const b = w.addBody(ball("b", [0, 0, 0], 0.25, "steel", { restitution: 1 }));
    const p0 = a.mass * a.v[0];
    run(w, 2);
    near(a.v[0], 0, 0.02, "first ball");
    near(b.v[0], 3, 0.02, "second ball");
    near(a.mass * a.v[0] + b.mass * b.v[0], p0, p0 * 1e-6, "momentum");
  });

  it("a heavy ball barely slows when it hits a light one, and the light one flies off at about 2v", () => {
    const w = new PhysicsWorld({ gravity: [0, 0, 0] });
    const heavy = w.addBody(ball("h", [-2, 0, 0], 0.3, "lead", { velocity: [2, 0, 0], restitution: 1 }));
    const light = w.addBody(ball("l", [0, 0, 0], 0.1, "foam", { restitution: 1 }));
    const m1 = heavy.mass;
    const m2 = light.mass;
    run(w, 2);
    near(heavy.v[0], ((m1 - m2) / (m1 + m2)) * 2, 0.02, "heavy ball");
    near(light.v[0], ((2 * m1) / (m1 + m2)) * 2, 0.02, "light ball");
  });

  it("a perfectly inelastic collision shares momentum (restitution 0)", () => {
    const w = new PhysicsWorld({ gravity: [0, 0, 0] });
    const a = w.addBody(ball("a", [-2, 0, 0], 0.25, "default", { velocity: [4, 0, 0], restitution: 0 }));
    const b = w.addBody(ball("b", [0, 0, 0], 0.25, "default", { restitution: 0 }));
    run(w, 2);
    near(a.v[0], 2, 0.02, "first ball");
    near(b.v[0], 2, 0.02, "second ball");
  });

  it("a stack of three boxes stays standing for ten seconds", () => {
    const w = new PhysicsWorld();
    w.addBody(floor());
    const boxes = [0, 1, 2].map((i) => w.addBody(box(`b${i}`, [0, 0.5 + i * 1.001, 0], [0.5, 0.5, 0.5], "wood")));
    run(w, 10);
    boxes.forEach((b, i) => {
      near(b.p[1], 0.5 + i, 0.02, `box ${i} height`);
      near(b.p[0], 0, 0.01, `box ${i} sideways drift`);
    });
  });
});

describe("rigid bodies: friction and slopes", () => {
  /** A box on a slope: the slope is a large static box tilted by `degrees` about the z axis. */
  function slope(degrees: number, material: string) {
    const a = (degrees * Math.PI) / 180;
    const w = new PhysicsWorld();
    const q: Vec4 = [0, 0, Math.sin(-a / 2), Math.cos(-a / 2)]; // rotate so the surface falls toward +x
    const m = getMaterial(material);
    w.addBody({ id: "ramp", kind: "static", shape: { type: "box", half: [20, 1, 5] }, position: [0, 0, 0], quaternion: q, density: m.density, friction: m.friction, restitution: 0, drag: 1 });
    // up the slope's normal is (sin a, cos a); put the block just on the surface at the middle
    const n: Vec3 = [Math.sin(a), Math.cos(a), 0];
    const half = 0.25;
    const p: Vec3 = [n[0] * (1 + half + 0.001), n[1] * (1 + half + 0.001), 0];
    const b = w.addBody({ id: "blk", kind: "dynamic", shape: { type: "box", half: [half, half, half] }, position: p, quaternion: q, density: m.density, friction: m.friction, restitution: 0, drag: 1 });
    return { w, b, a, mu: m.friction };
  }

  it("a block stays put below the friction angle and slides above it", () => {
    const stay = slope(15, "wood"); // tan 15° = 0.27 < 0.4
    run(stay.w, 3);
    near(Math.hypot(stay.b.p[0], stay.b.p[1]) - Math.hypot(...([Math.sin((15 * Math.PI) / 180) * 1.251, Math.cos((15 * Math.PI) / 180) * 1.251] as [number, number])), 0, 0.02, "movement below the friction angle");

    const slide = slope(30, "wood"); // tan 30° = 0.577 > 0.4
    run(slide.w, 1);
    assert.ok(slide.b.v[0] > 1, `should be sliding, speed ${slide.b.v[0]}`);
  });

  it("a sliding block accelerates at g(sin θ − μ cos θ)", () => {
    const { w, b, a, mu } = slope(35, "wood");
    const start = [...b.p] as Vec3;
    run(w, 0.5);
    const t = 0.5;
    const travelled = Math.hypot(b.p[0] - start[0], b.p[1] - start[1]);
    const expected = 0.5 * g * (Math.sin(a) - mu * Math.cos(a)) * t * t;
    within(travelled, expected, 0.06, "distance slid in 0.5 s");
  });

  it("a block on a flat floor with a push slows down at μ·g", () => {
    const w = new PhysicsWorld();
    const m = getMaterial("wood");
    w.addBody(floor("wood"));
    const b = w.addBody(box("c", [0, 0.2, 0], [0.2, 0.2, 0.2], "wood", { velocity: [2, 0, 0], restitution: 0 }));
    run(w, 0.3);
    near(b.v[0], 2 - m.friction * g * 0.3, 0.08, "speed after 0.3 s");
  });
});

describe("rigid bodies: pendulum and spin", () => {
  it("a pinned pendulum swings with period 2π√(L/g) (within 1%)", () => {
    const L = 2;
    const theta = (5 * Math.PI) / 180;
    const pivot: Vec3 = [0, 5, 0];
    const w = new PhysicsWorld();
    const b = w.addBody(ball("bob", [pivot[0] + L * Math.sin(theta), pivot[1] - L * Math.cos(theta), 0], 0.02, "iron"));
    w.addPin({ body: b, worldAnchor: pivot });
    // measure the time between two upward crossings of x = 0 (one full period)
    const crossings: number[] = [];
    let prev = b.p[0];
    run(w, 12, (t) => {
      if (prev < 0 && b.p[0] >= 0) crossings.push(t - (DT * b.p[0]) / (b.p[0] - prev));
      prev = b.p[0];
    });
    assert.ok(crossings.length >= 4, "should have swung several times");
    const period = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
    // a small-angle correction (1 + θ²/16) and the bob's own size (2r²/5L²) are both far under 1%
    within(period, 2 * Math.PI * Math.sqrt(L / g), 0.01, "period");
  });

  it("a pendulum keeps its length and its energy", () => {
    const L = 1.5;
    const pivot: Vec3 = [0, 4, 0];
    const w = new PhysicsWorld();
    const b = w.addBody(ball("bob", [pivot[0] + L, pivot[1], 0], 0.05, "iron"));
    w.addPin({ body: b, worldAnchor: pivot });
    let worstLength = 0;
    let highest = -Infinity;
    run(w, 10, (t) => {
      worstLength = Math.max(worstLength, Math.abs(Math.hypot(b.p[0] - pivot[0], b.p[1] - pivot[1]) - L));
      if (t > 4) highest = Math.max(highest, b.p[1]);
    });
    assert.ok(worstLength < 0.01 * L, `rope stretched by ${worstLength}`);
    // released level with the pivot, it should keep returning to about that height
    near(highest, pivot[1], 0.06 * L, "height after several swings");
  });

  it("a spinning body in space keeps its angular velocity", () => {
    const w = new PhysicsWorld({ gravity: [0, 0, 0] });
    const b = w.addBody(ball("a", [0, 0, 0], 0.3, "default", { angularVelocity: [0, 3, 0] }));
    run(w, 2);
    near(b.w[1], 3, 1e-9, "spin");
  });
});

describe("rigid bodies: water", () => {
  const level = 2;
  const pool = (maxWave = 0): Fluid => ({ density: WATER_DENSITY, minX: -50, maxX: 50, minZ: -50, maxZ: 50, surface: () => level, maxWave });

  it("a sphere floats with the fraction submerged equal to the density ratio", () => {
    const w = new PhysicsWorld({ fluids: [pool()] });
    const r = 0.5;
    const b = w.addBody(ball("a", [0, level + 0.3, 0], r, "pine"));
    run(w, 25);
    // submerged cap depth d satisfies V_cap(d) = (ρ/ρw)·V
    const target = (getMaterial("pine").density / WATER_DENSITY) * ((4 / 3) * Math.PI * r ** 3);
    const depth = Math.min(2 * r, Math.max(0, level - (b.p[1] - r)));
    const cap = (Math.PI * depth * depth * (3 * r - depth)) / 3;
    within(cap, target, 0.03, "submerged volume");
  });

  it("a box floats at its density ratio (wood in water: 70% under)", () => {
    const w = new PhysicsWorld({ fluids: [pool()] });
    const h = 0.5;
    const b = w.addBody(box("a", [0, level + 0.2, 0], [0.5, h, 0.5], "wood"));
    run(w, 25);
    const bottom = b.p[1] - h;
    const submergedFraction = (level - bottom) / (2 * h);
    near(submergedFraction, 0.7, 0.02, "fraction under water");
    near(b.v[1], 0, 0.01, "settled");
  });

  it("an iron ball sinks and a foam ball is pushed up", () => {
    const w = new PhysicsWorld({ fluids: [pool()] });
    const iron = w.addBody(ball("iron", [-3, level + 0.1, 0], 0.2, "iron"));
    const foam = w.addBody(ball("foam", [3, level - 1.5, 0], 0.2, "foam"));
    w.addBody(box("bed", [0, -1, 0], [50, 1, 50], "stone", { kind: "static" }));
    run(w, 6);
    assert.ok(iron.p[1] < 0.5, `iron should reach the bottom, is at ${iron.p[1]}`);
    assert.ok(foam.p[1] > level - 0.3, `foam should rise to the surface, is at ${foam.p[1]}`);
  });

  it("water slows a falling ball well below free-fall speed (terminal velocity)", () => {
    const w = new PhysicsWorld({ fluids: [pool()] });
    const r = 0.1;
    const b = w.addBody(ball("iron", [0, level - 0.5, 0], r, "iron"));
    let fastest = 0;
    run(w, 3, () => (fastest = Math.max(fastest, -b.v[1])));
    // terminal speed: ½ρw·Cd·A·v² = (ρ − ρw)·V·g
    const m = getMaterial("iron");
    const v = (4 / 3) * Math.PI * r ** 3;
    const terminal = Math.sqrt(((m.density - WATER_DENSITY) * v * g) / (0.5 * WATER_DENSITY * m.drag * Math.PI * r * r));
    within(fastest, terminal, 0.1, "terminal speed");
  });

  it("a wave under a floating box lifts it with the wave", () => {
    const wave: Fluid = { density: WATER_DENSITY, minX: -50, maxX: 50, minZ: -50, maxZ: 50, surface: (_x, _z, t) => level + 0.2 * Math.sin(t * 2), maxWave: 0.2 };
    const w = new PhysicsWorld({ fluids: [wave] });
    const b = w.addBody(box("a", [0, level, 0], [0.5, 0.5, 0.5], "wood"));
    let lo = Infinity;
    let hi = -Infinity;
    run(w, 12, (t) => {
      if (t > 6) {
        lo = Math.min(lo, b.p[1]);
        hi = Math.max(hi, b.p[1]);
      }
    });
    assert.ok(hi - lo > 0.1 && hi - lo < 0.7, `it should bob by about the wave height, bobbed ${hi - lo}`);
  });
});

describe("rigid bodies: moving platforms and robustness", () => {
  it("a kinematic platform carries a box and pushes it along", () => {
    const w = new PhysicsWorld();
    const m = getMaterial("wood");
    const plat = w.addBody({ id: "plat", kind: "kinematic", shape: { type: "box", half: [2, 0.1, 1] }, position: [0, -0.1, 0], quaternion: IDENTITY, density: m.density, friction: 0.8, restitution: 0, drag: 1 });
    const b = w.addBody(box("c", [0, 0.25, 0], [0.25, 0.25, 0.25], "rubber", { restitution: 0 }));
    for (let i = 0; i < 480; i++) {
      const t = (i + 1) * DT;
      plat.target = { p: [t * 0.5, -0.1, 0], q: IDENTITY };
      w.step(DT, i * DT);
    }
    near(plat.p[0], 1, 0.01, "platform");
    near(b.p[0], 1, 0.15, "box carried with it");
    assert.equal(plat.p[1], -0.1);
  });

  it("a box thrown at a wall bounces back, not through", () => {
    const w = new PhysicsWorld({ gravity: [0, 0, 0] });
    w.addBody({ id: "wall", kind: "static", shape: { type: "box", half: [0.5, 5, 5] }, position: [3, 0, 0], quaternion: IDENTITY, density: 1000, friction: 0.5, restitution: 0.5, drag: 1 });
    const b = w.addBody(box("c", [0, 0, 0], [0.25, 0.25, 0.25], "default", { velocity: [30, 0, 0], restitution: 0.5 }));
    run(w, 1);
    assert.ok(b.p[0] < 2.5, `went through the wall: x = ${b.p[0]}`);
  });

  it("never produces a non-finite number from a violent start", () => {
    const w = new PhysicsWorld();
    w.addBody(floor());
    const bodies = [0, 1, 2, 3, 4, 5].map((i) => w.addBody(box(`b${i}`, [0, 0.3 + i * 0.3, 0], [0.5, 0.5, 0.5], "iron", { velocity: [i - 2.5, -20, 1], angularVelocity: [5, 7, 9] })));
    run(w, 4);
    for (const b of bodies) assert.ok([...b.p, ...b.q, ...b.v].every(Number.isFinite), `${b.id} is finite`);
    for (const b of bodies) assert.ok(b.p[1] > -0.2, `${b.id} did not fall through the floor (y=${b.p[1]})`);
  });

  it("is repeatable: the same start gives exactly the same result", () => {
    const make = () => {
      const w = new PhysicsWorld({ fluids: [pool()] });
      w.addBody(floor());
      for (let i = 0; i < 5; i++) w.addBody(box(`b${i}`, [i * 0.3, 0.8 + i * 0.7, i * 0.1], [0.3, 0.3, 0.3], "wood", { velocity: [0.2 * i, 0, 0], angularVelocity: [1, 2, 0.5] }));
      for (let i = 0; i < 3; i++) w.addBody(ball(`s${i}`, [-1 + i * 0.4, 3 + i, 0.2], 0.25, "rubber"));
      run(w, 5);
      return JSON.stringify(w.bodies.map((b) => [b.p, b.q, b.v, b.w, b.asleep]));
    };
    function pool(): Fluid {
      return { density: WATER_DENSITY, minX: -2, maxX: 2, minZ: -2, maxZ: 2, surface: () => 0.3, maxWave: 0 };
    }
    assert.equal(make(), make());
  });
});
