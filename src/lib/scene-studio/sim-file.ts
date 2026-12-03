/**
 * The baked physics file ("sidecar", extension .sim): the position and rotation of every simulated body at every
 * frame. The scene names it in `sim` with a SHA-256 of these exact bytes, so the web, Android and iOS players all
 * replay the same motion without any of them running a physics engine. Players only decode and interpolate.
 *
 * The format is independent of whatever produced it (the built-in solver today, Rapier or anything else later).
 *
 * Layout (all numbers little-endian):
 *   header   "ESIM" (4 bytes) · u16 version (1) · u16 body count · u32 frame count · f32 fps · u32 solver Hz ·
 *            32 bytes: SHA-256 of the scene inputs this was baked from (all zero when unknown), so an editor can tell a
 *            stale file from a current one even after the project was saved and reopened
 *   per body u8 id length · id (UTF-8) · u8 mode · u32 run count · runs · samples
 *   mode     0 = positions as 3 × u16 between per-axis f32 min/max stored just before the samples (6 × f32: minX minY minZ maxX maxY maxZ)
 *            1 = positions as 3 × f32 (used when a body travels more than 30 m)
 *   run      u32 start frame · u32 frame count   (runs are in order, never overlap, and lie inside the frame count)
 *   sample   position (6 or 12 bytes) · rotation (6 bytes), one per frame of every run, in run order
 *
 * A frame that no run covers holds the last sample before it (a resting body is simply not recorded again).
 * Every body's first run starts at frame 0.
 *
 * Rotation is "smallest three": the largest of the four components is dropped (and the quaternion flipped so it is
 * positive); the other three, in index order, each take 15 bits as q = round((v + 1/√2) / √2 · 32767), and the dropped
 * component is rebuilt as √(1 − a² − b² − c²). The 2-bit index of the dropped component is the top bit of the first
 * u16 (low bit of the index) and the top bit of the second u16 (high bit); the top bit of the third u16 is zero.
 * Position: v = min + q / 65535 · (max − min), computed in 64-bit floats from the stored 32-bit min and max.
 * Precision: under 0.25 mm per axis for a body that travels up to 30 m, and 0.003° of rotation.
 *
 * Playback at time t: f = t · fps, blend frame ⌊f⌋ and ⌊f⌋+1 (position linearly, rotation by slerp: see animation.ts),
 * both clamped to the first and last frame.
 */
import { slerp } from "./animation.ts";
import type { Vec3, Vec4 } from "./types.ts";

export const SIM_MAGIC = "ESIM";
export const SIM_VERSION = 1;
/** Bodies that stay inside this many metres on every axis use the compact position mode. */
export const SIM_COMPACT_EXTENT = 30;
export const SIM_LIMITS = { maxBodies: 512, maxFrames: 2_000_000, maxIdLength: 100 } as const;

const HEADER_BYTES = 52;
const INV_SQRT2 = Math.SQRT1_2;
const Q15 = 32767;

export interface SimRun {
  start: number;
  count: number;
}
export interface SimTrack {
  id: string;
  runs: SimRun[];
  /** x y z per recorded frame, run after run. */
  positions: number[];
  /** x y z w per recorded frame, run after run. */
  quaternions: number[];
}
export interface SimData {
  fps: number;
  frameCount: number;
  solverHz: number;
  /** Lower-case hex SHA-256 of the scene inputs the file was baked from; "" when unknown. */
  inputHash?: string;
  tracks: SimTrack[];
}

// ---- rotation packing --------------------------------------------------------------------------------------------------

export function packQuaternion(q: Vec4): [number, number, number] {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  let c = [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
  let largest = 0;
  for (let i = 1; i < 4; i++) if (Math.abs(c[i]) > Math.abs(c[largest])) largest = i;
  if (c[largest] < 0) c = c.map((x) => -x);
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    if (i === largest) continue;
    const v = Math.max(-INV_SQRT2, Math.min(INV_SQRT2, c[i]));
    out.push(Math.round(((v + INV_SQRT2) / (2 * INV_SQRT2)) * Q15));
  }
  out[0] |= (largest & 1) << 15;
  out[1] |= ((largest >> 1) & 1) << 15;
  return [out[0], out[1], out[2]];
}

export function unpackQuaternion(a: number, b: number, c: number): Vec4 {
  const largest = ((a >> 15) & 1) | (((b >> 15) & 1) << 1);
  const parts = [a & Q15, b & Q15, c & Q15].map((x) => (x / Q15) * 2 * INV_SQRT2 - INV_SQRT2);
  const rest = Math.sqrt(Math.max(0, 1 - parts[0] * parts[0] - parts[1] * parts[1] - parts[2] * parts[2]));
  const q: number[] = [0, 0, 0, 0];
  let next = 0;
  for (let i = 0; i < 4; i++) q[i] = i === largest ? rest : parts[next++];
  return [q[0], q[1], q[2], q[3]];
}

// ---- encoding ----------------------------------------------------------------------------------------------------------

const utf8 = new TextEncoder();

export function encodeSim(data: SimData): Uint8Array {
  const parts: Uint8Array[] = [];
  const header = new DataView(new ArrayBuffer(HEADER_BYTES));
  utf8.encodeInto(SIM_MAGIC, new Uint8Array(header.buffer, 0, 4));
  header.setUint16(4, SIM_VERSION, true);
  header.setUint16(6, data.tracks.length, true);
  header.setUint32(8, data.frameCount, true);
  header.setFloat32(12, data.fps, true);
  header.setUint32(16, data.solverHz, true);
  const input = data.inputHash ?? "";
  if (input !== "" && !/^[0-9a-f]{64}$/.test(input)) throw new Error("inputHash must be 64 lower-case hex digits");
  for (let i = 0; i < 32 && input !== ""; i++) header.setUint8(20 + i, parseInt(input.slice(i * 2, i * 2 + 2), 16));
  parts.push(new Uint8Array(header.buffer));

  for (const t of data.tracks) {
    const id = utf8.encode(t.id);
    const samples = t.positions.length / 3;
    let lo: Vec3 = [Infinity, Infinity, Infinity];
    let hi: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < samples; i++) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], t.positions[i * 3 + k]);
        hi[k] = Math.max(hi[k], t.positions[i * 3 + k]);
      }
    }
    if (samples === 0) (lo = [0, 0, 0]), (hi = [0, 0, 0]);
    const compact = [0, 1, 2].every((k) => hi[k] - lo[k] <= SIM_COMPACT_EXTENT);
    // the stored bounds are 32-bit, so encoding must quantise against exactly what a reader will see
    const min = lo.map(Math.fround) as Vec3;
    const max = hi.map(Math.fround) as Vec3;
    for (let k = 0; k < 3; k++) {
      if (min[k] > lo[k]) min[k] = Math.fround(lo[k] - Math.abs(lo[k]) * 1.2e-7 - 1e-30);
      if (max[k] < hi[k]) max[k] = Math.fround(hi[k] + Math.abs(hi[k]) * 1.2e-7 + 1e-30);
    }
    const perSample = compact ? 12 : 18;
    const size = 1 + id.length + 1 + 4 + t.runs.length * 8 + (compact ? 24 : 0) + samples * perSample;
    const buffer = new DataView(new ArrayBuffer(size));
    let at = 0;
    buffer.setUint8(at++, id.length);
    new Uint8Array(buffer.buffer).set(id, at);
    at += id.length;
    buffer.setUint8(at++, compact ? 0 : 1);
    buffer.setUint32(at, t.runs.length, true);
    at += 4;
    for (const r of t.runs) {
      buffer.setUint32(at, r.start, true);
      buffer.setUint32(at + 4, r.count, true);
      at += 8;
    }
    if (compact) {
      for (let k = 0; k < 3; k++, at += 4) buffer.setFloat32(at, min[k], true);
      for (let k = 0; k < 3; k++, at += 4) buffer.setFloat32(at, max[k], true);
    }
    for (let i = 0; i < samples; i++) {
      for (let k = 0; k < 3; k++) {
        const v = t.positions[i * 3 + k];
        if (compact) {
          const range = max[k] - min[k];
          buffer.setUint16(at, range > 0 ? Math.max(0, Math.min(65535, Math.round(((v - min[k]) / range) * 65535))) : 0, true);
          at += 2;
        } else {
          buffer.setFloat32(at, v, true);
          at += 4;
        }
      }
      const [a, b, c] = packQuaternion([t.quaternions[i * 4], t.quaternions[i * 4 + 1], t.quaternions[i * 4 + 2], t.quaternions[i * 4 + 3]]);
      buffer.setUint16(at, a, true);
      buffer.setUint16(at + 2, b, true);
      buffer.setUint16(at + 4, c, true);
      at += 6;
    }
    parts.push(new Uint8Array(buffer.buffer));
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

// ---- decoding ----------------------------------------------------------------------------------------------------------

export type SimDecodeResult = { ok: true; data: SimData } | { ok: false; error: string };

const fail = (error: string): SimDecodeResult => ({ ok: false, error });

/** Reads a .sim file. Never throws: a damaged file comes back as `{ ok: false, error }` in plain words. */
export function decodeSim(bytes: Uint8Array): SimDecodeResult {
  if (bytes.length < HEADER_BYTES) return fail("The physics file is too short to be real.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== SIM_MAGIC) return fail("This is not a physics file (wrong first bytes).");
  const version = view.getUint16(4, true);
  if (version !== SIM_VERSION) return fail(`This physics file is version ${version}; this player reads version ${SIM_VERSION}.`);
  const bodyCount = view.getUint16(6, true);
  const frameCount = view.getUint32(8, true);
  const fps = view.getFloat32(12, true);
  const solverHz = view.getUint32(16, true);
  if (bodyCount > SIM_LIMITS.maxBodies) return fail(`The physics file lists ${bodyCount} bodies; the limit is ${SIM_LIMITS.maxBodies}.`);
  if (frameCount < 1 || frameCount > SIM_LIMITS.maxFrames) return fail("The physics file has an impossible number of frames.");
  if (!(fps > 0 && fps <= 240)) return fail("The physics file has an impossible frame rate.");

  const tracks: SimTrack[] = [];
  const hashBytes = Array.from(bytes.subarray(20, 52));
  const inputHash = hashBytes.every((x) => x === 0) ? "" : hashBytes.map((x) => x.toString(16).padStart(2, "0")).join("");
  let at = HEADER_BYTES;
  const need = (n: number) => at + n <= bytes.length;
  for (let b = 0; b < bodyCount; b++) {
    if (!need(1)) return fail("The physics file ends in the middle of a body.");
    const idLength = view.getUint8(at++);
    if (idLength === 0 || idLength > SIM_LIMITS.maxIdLength || !need(idLength + 5)) return fail("The physics file has a damaged body name.");
    const id = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(at, at + idLength));
    at += idLength;
    const mode = view.getUint8(at++);
    if (mode !== 0 && mode !== 1) return fail(`Body "${id}" uses position mode ${mode}, which this player does not know.`);
    const runCount = view.getUint32(at, true);
    at += 4;
    if (runCount < 1 || runCount > frameCount || !need(runCount * 8)) return fail(`Body "${id}" has a damaged list of recorded frames.`);
    const runs: SimRun[] = [];
    let samples = 0;
    let nextFree = 0;
    for (let r = 0; r < runCount; r++) {
      const start = view.getUint32(at, true);
      const count = view.getUint32(at + 4, true);
      at += 8;
      if (count < 1 || start < nextFree || start + count > frameCount) return fail(`Body "${id}" has frames out of order or past the end.`);
      if (r === 0 && start !== 0) return fail(`Body "${id}" does not start at frame 0.`);
      runs.push({ start, count });
      samples += count;
      nextFree = start + count;
    }
    const min: Vec3 = [0, 0, 0];
    const max: Vec3 = [0, 0, 0];
    if (mode === 0) {
      if (!need(24)) return fail(`Body "${id}" has damaged position limits.`);
      for (let k = 0; k < 3; k++, at += 4) min[k] = view.getFloat32(at, true);
      for (let k = 0; k < 3; k++, at += 4) max[k] = view.getFloat32(at, true);
      if (![...min, ...max].every(Number.isFinite)) return fail(`Body "${id}" has damaged position limits.`);
    }
    const perSample = mode === 0 ? 12 : 18;
    if (!need(samples * perSample)) return fail(`The physics file ends in the middle of body "${id}".`);
    const positions: number[] = new Array(samples * 3);
    const quaternions: number[] = new Array(samples * 4);
    for (let i = 0; i < samples; i++) {
      for (let k = 0; k < 3; k++) {
        if (mode === 0) {
          positions[i * 3 + k] = min[k] + (view.getUint16(at, true) / 65535) * (max[k] - min[k]);
          at += 2;
        } else {
          positions[i * 3 + k] = view.getFloat32(at, true);
          at += 4;
        }
      }
      const q = unpackQuaternion(view.getUint16(at, true), view.getUint16(at + 2, true), view.getUint16(at + 4, true));
      at += 6;
      for (let k = 0; k < 4; k++) quaternions[i * 4 + k] = q[k];
    }
    if (!positions.every(Number.isFinite)) return fail(`Body "${id}" has a position that is not a number.`);
    tracks.push({ id, runs, positions, quaternions });
  }
  if (at !== bytes.length) return fail("The physics file has extra bytes at the end.");
  return { ok: true, data: { fps, frameCount, solverHz, inputHash, tracks } };
}

// ---- playback ----------------------------------------------------------------------------------------------------------

export interface SimPose {
  position: Vec3;
  quaternion: Vec4;
}

export interface SimPlayback {
  readonly fps: number;
  readonly frameCount: number;
  /** Seconds covered by the file: (frameCount − 1) / fps. */
  readonly duration: number;
  has(id: string): boolean;
  ids(): string[];
  /** The pose of a body at scene time `t` seconds, or undefined when the file has no such body. */
  sample(id: string, t: number): SimPose | undefined;
}

export function createSimPlayback(data: SimData): SimPlayback {
  const byId = new Map(data.tracks.map((t) => [t.id, t]));
  /** First-sample offset of every run, worked out once per body. */
  const offsets = new Map<string, number[]>();
  for (const t of data.tracks) {
    let running = 0;
    offsets.set(
      t.id,
      t.runs.map((r) => {
        const at = running;
        running += r.count;
        return at;
      }),
    );
  }
  /** The recorded sample index for a frame: inside a run it is that frame's sample; after a run it holds the run's last. */
  function sampleIndex(track: SimTrack, frame: number): number {
    const runs = track.runs;
    let lo = 0;
    let hi = runs.length - 1;
    let found = 0; // the last run that starts at or before `frame`
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (runs[mid].start <= frame) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    const r = runs[found];
    return offsets.get(track.id)![found] + Math.min(frame - r.start, r.count - 1);
  }
  const poseAt = (track: SimTrack, frame: number): SimPose => {
    const i = sampleIndex(track, frame);
    return {
      position: [track.positions[i * 3], track.positions[i * 3 + 1], track.positions[i * 3 + 2]],
      quaternion: [track.quaternions[i * 4], track.quaternions[i * 4 + 1], track.quaternions[i * 4 + 2], track.quaternions[i * 4 + 3]],
    };
  };
  const last = data.frameCount - 1;
  return {
    fps: data.fps,
    frameCount: data.frameCount,
    duration: last / data.fps,
    has: (id) => byId.has(id),
    ids: () => data.tracks.map((t) => t.id),
    sample(id, t) {
      const track = byId.get(id);
      if (!track) return undefined;
      const f = Math.max(0, Math.min(last, t * data.fps));
      const f0 = Math.floor(f);
      const f1 = Math.min(last, f0 + 1);
      const u = f - f0;
      const a = poseAt(track, f0);
      if (u === 0 || f1 === f0) return a;
      const b = poseAt(track, f1);
      return {
        position: [a.position[0] + (b.position[0] - a.position[0]) * u, a.position[1] + (b.position[1] - a.position[1]) * u, a.position[2] + (b.position[2] - a.position[2]) * u],
        quaternion: slerp(a.quaternion, b.quaternion, u),
      };
    },
  };
}
