import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SIM_COMPACT_EXTENT, SIM_VERSION, createSimPlayback, decodeSim, encodeSim, packQuaternion, unpackQuaternion, type SimData } from "./sim-file.ts";
import type { Vec4 } from "./types.ts";

/** A tiny seeded generator so the tests never depend on Math.random. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x1_0000_0000);
}
function randomQuaternion(next: () => number): Vec4 {
  const q: Vec4 = [next() * 2 - 1, next() * 2 - 1, next() * 2 - 1, next() * 2 - 1];
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
/** Angle in degrees between two rotations. */
function angleBetween(a: Vec4, b: Vec4): number {
  const d = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
  return (2 * Math.acos(d) * 180) / Math.PI;
}
function sampleData(extent = 10, frames = 90): SimData {
  const next = rng(7);
  const positions: number[] = [];
  const quaternions: number[] = [];
  for (let i = 0; i < frames; i++) {
    positions.push((next() - 0.5) * extent, next() * extent, (next() - 0.5) * extent);
    quaternions.push(...randomQuaternion(next));
  }
  return { fps: 60, frameCount: frames, solverHz: 240, tracks: [{ id: "crate", runs: [{ start: 0, count: frames }], positions, quaternions }] };
}

describe("rotation packing", () => {
  it("is accurate to well under 0.05° for any rotation", () => {
    const next = rng(1);
    let worst = 0;
    for (let i = 0; i < 5000; i++) {
      const q = randomQuaternion(next);
      worst = Math.max(worst, angleBetween(q, unpackQuaternion(...packQuaternion(q))));
    }
    assert.ok(worst < 0.01, `worst error ${worst}°`);
  });
  it("handles the four 'dropped component' cases and the sign flip", () => {
    for (const q of [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [-1, 0, 0, 0], [0, 0, 0, -1], [0.5, 0.5, 0.5, 0.5], [-0.5, 0.5, -0.5, 0.5]] as Vec4[]) {
      assert.ok(angleBetween(q, unpackQuaternion(...packQuaternion(q))) < 0.01, JSON.stringify(q));
    }
  });
  it("keeps the spare bit of the third word clear and the index in the top bits of the first two", () => {
    const [a, b, c] = packQuaternion([0, 0, 1, 0]); // the largest component is index 2: binary 10
    assert.equal(a >> 15, 0);
    assert.equal(b >> 15, 1);
    assert.equal(c >> 15, 0);
  });
});

describe(".sim file", () => {
  it("round-trips a body within 0.25 mm and 0.01°", () => {
    const data = sampleData(10);
    const out = decodeSim(encodeSim(data));
    assert.ok(out.ok, out.ok ? "" : out.error);
    if (!out.ok) return;
    assert.equal(out.data.frameCount, 90);
    assert.equal(out.data.fps, 60);
    assert.equal(out.data.solverHz, 240);
    const [orig] = data.tracks;
    const [back] = out.data.tracks;
    assert.equal(back.id, "crate");
    assert.deepEqual(back.runs, orig.runs);
    let worstMetres = 0;
    let worstDegrees = 0;
    for (let i = 0; i < 90; i++) {
      for (let k = 0; k < 3; k++) worstMetres = Math.max(worstMetres, Math.abs(back.positions[i * 3 + k] - orig.positions[i * 3 + k]));
      worstDegrees = Math.max(worstDegrees, angleBetween(orig.quaternions.slice(i * 4, i * 4 + 4) as Vec4, back.quaternions.slice(i * 4, i * 4 + 4) as Vec4));
    }
    assert.ok(worstMetres < 0.00025, `position error ${worstMetres} m`);
    assert.ok(worstDegrees < 0.01, `rotation error ${worstDegrees}°`);
  });

  it("is compact: 12 bytes per frame plus a small header, and float32 positions beyond 30 m", () => {
    const small = encodeSim(sampleData(10, 100));
    assert.equal(small.length, 52 + 1 + 5 + 1 + 4 + 8 + 24 + 100 * 12);
    const wide = sampleData(SIM_COMPACT_EXTENT + 20, 100);
    const big = encodeSim(wide);
    assert.equal(big.length, 52 + 1 + 5 + 1 + 4 + 8 + 100 * 18);
    const out = decodeSim(big);
    assert.ok(out.ok);
    if (!out.ok) return;
    for (let i = 0; i < wide.tracks[0].positions.length; i++) assert.ok(Math.abs(out.data.tracks[0].positions[i] - wide.tracks[0].positions[i]) < 1e-5, "float32 precision");
  });

  it("carries the hash of the inputs it was baked from (and none when unknown)", () => {
    const hash = "ab".repeat(32);
    const withHash = decodeSim(encodeSim({ ...sampleData(), inputHash: hash }));
    assert.ok(withHash.ok);
    if (withHash.ok) assert.equal(withHash.data.inputHash, hash);
    const without = decodeSim(encodeSim(sampleData()));
    assert.ok(without.ok);
    if (without.ok) assert.equal(without.data.inputHash, "");
    assert.throws(() => encodeSim({ ...sampleData(), inputHash: "nope" }));
  });

  it("starts with ESIM and the version, little-endian", () => {
    const bytes = encodeSim(sampleData());
    assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), "ESIM");
    assert.equal(bytes[4] | (bytes[5] << 8), SIM_VERSION);
    assert.equal(bytes[6] | (bytes[7] << 8), 1);
  });

  it("encodes the same data to the same bytes every time", () => {
    assert.deepEqual(encodeSim(sampleData()), encodeSim(sampleData()));
  });

  it("copes with a body that never moves (zero range)", () => {
    const data: SimData = { fps: 30, frameCount: 3, solverHz: 240, tracks: [{ id: "still", runs: [{ start: 0, count: 3 }], positions: [1, 2, 3, 1, 2, 3, 1, 2, 3], quaternions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] }] };
    const out = decodeSim(encodeSim(data));
    assert.ok(out.ok);
    if (!out.ok) return;
    for (const v of out.data.tracks[0].positions.slice(0, 3)) assert.ok(Number.isFinite(v));
    assert.deepEqual(out.data.tracks[0].positions.slice(0, 3).map((v) => Math.round(v * 1e5) / 1e5), [1, 2, 3]);
  });

  it("rejects damaged files with plain-words errors instead of throwing", () => {
    const good = encodeSim(sampleData());
    const bad = (bytes: Uint8Array) => {
      const r = decodeSim(bytes);
      assert.ok(!r.ok);
      return r.ok ? "" : r.error;
    };
    assert.match(bad(new Uint8Array(5)), /too short/);
    const wrongMagic = good.slice();
    wrongMagic[0] = 0x58;
    assert.match(bad(wrongMagic), /not a physics file/);
    const wrongVersion = good.slice();
    wrongVersion[4] = 9;
    assert.match(bad(wrongVersion), /version 9/);
    assert.match(bad(good.slice(0, good.length - 7)), /ends in the middle/);
    const extra = new Uint8Array(good.length + 1);
    extra.set(good);
    assert.match(bad(extra), /extra bytes/);
    const noFrames = good.slice();
    new DataView(noFrames.buffer).setUint32(8, 0, true);
    assert.match(bad(noFrames), /impossible number of frames/);
    const badFps = good.slice();
    new DataView(badFps.buffer).setFloat32(12, 0, true);
    assert.match(bad(badFps), /frame rate/);
  });

  it("rejects runs that overlap, run past the end, or do not start at frame 0", () => {
    const mk = (runs: { start: number; count: number }[], positions = runs.reduce((n, r) => n + r.count, 0)) =>
      encodeSim({ fps: 60, frameCount: 10, solverHz: 240, tracks: [{ id: "a", runs, positions: new Array(positions * 3).fill(0), quaternions: Array.from({ length: positions }, () => [0, 0, 0, 1]).flat() }] });
    assert.ok(decodeSim(mk([{ start: 0, count: 4 }, { start: 6, count: 4 }])).ok);
    assert.ok(!decodeSim(mk([{ start: 0, count: 5 }, { start: 4, count: 3 }])).ok);
    assert.ok(!decodeSim(mk([{ start: 0, count: 5 }, { start: 8, count: 4 }])).ok);
    assert.ok(!decodeSim(mk([{ start: 2, count: 5 }])).ok);
  });

  it("never throws on random bytes", () => {
    const next = rng(99);
    const good = encodeSim(sampleData());
    for (let n = 0; n < 300; n++) {
      const copy = good.slice();
      for (let k = 0; k < 6; k++) copy[Math.floor(next() * copy.length)] = Math.floor(next() * 256);
      decodeSim(copy.subarray(0, Math.floor(next() * copy.length) + 1));
    }
  });
});

describe(".sim playback", () => {
  const track = (positions: number[][], runs = [{ start: 0, count: positions.length }]) => ({
    fps: 10,
    frameCount: 10,
    solverHz: 240,
    tracks: [{ id: "b", runs, positions: positions.flat(), quaternions: positions.flatMap(() => [0, 0, 0, 1]) }],
  });
  const roundTrip = (d: SimData) => {
    const r = decodeSim(encodeSim(d));
    assert.ok(r.ok);
    return createSimPlayback((r as { data: SimData }).data);
  };

  it("lands exactly on frames and blends linearly between them", () => {
    const p = roundTrip(track([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0], [4, 0, 0], [5, 0, 0], [6, 0, 0], [7, 0, 0], [8, 0, 0], [9, 0, 0]]));
    assert.ok(Math.abs(p.sample("b", 0.3)!.position[0] - 3) < 1e-3);
    assert.ok(Math.abs(p.sample("b", 0.35)!.position[0] - 3.5) < 1e-3);
    assert.equal(p.duration, 0.9);
  });

  it("holds the ends, ignores times outside the file, and answers undefined for an unknown body", () => {
    const p = roundTrip(track([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0], [4, 0, 0], [5, 0, 0], [6, 0, 0], [7, 0, 0], [8, 0, 0], [9, 0, 0]]));
    assert.ok(Math.abs(p.sample("b", -5)!.position[0]) < 1e-3);
    assert.ok(Math.abs(p.sample("b", 99)!.position[0] - 9) < 1e-3);
    assert.equal(p.sample("nope", 0), undefined);
    assert.ok(p.has("b") && !p.has("nope"));
    assert.deepEqual(p.ids(), ["b"]);
  });

  it("holds the last sample over frames that no run covers (a body that fell asleep)", () => {
    // recorded for frames 0-2 (moving), asleep for frames 3-6, recorded again for frames 7-9
    const p = roundTrip(track([[0, 0, 0], [1, 0, 0], [2, 0, 0], [5, 0, 0], [6, 0, 0], [7, 0, 0]], [{ start: 0, count: 3 }, { start: 7, count: 3 }]));
    assert.ok(Math.abs(p.sample("b", 0.4)!.position[0] - 2) < 1e-3, "held at frame 4");
    assert.ok(Math.abs(p.sample("b", 0.6)!.position[0] - 2) < 1e-3, "held at frame 6");
    assert.ok(Math.abs(p.sample("b", 0.65)!.position[0] - 3.5) < 1e-3, "starts moving again between frames 6 and 7");
    assert.ok(Math.abs(p.sample("b", 0.7)!.position[0] - 5) < 1e-3);
  });

  it("blends rotation along the shortest path", () => {
    const half = Math.SQRT1_2;
    const d: SimData = { fps: 10, frameCount: 2, solverHz: 240, tracks: [{ id: "b", runs: [{ start: 0, count: 2 }], positions: [0, 0, 0, 0, 0, 0], quaternions: [0, 0, 0, 1, 0, 0, half, half] }] };
    const q = roundTrip(d).sample("b", 0.05)!.quaternion; // halfway between "none" and "90° about z" is 45° about z
    assert.ok(angleBetween(q, [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]) < 0.05);
  });
});
