/**
 * The screen's side of physics: "does this scene need a simulation, do we already have a good one, or must it be
 * baked now?" Pure and tested here, so the React screen only shows progress and passes the result on.
 *
 * A baked file is reused only when all of these hold; otherwise the scene is simulated again (it takes a moment and
 * gives the same motion), and a plain-words note says why:
 *   - the scene names the file and it is among the project's files;
 *   - its bytes match the fingerprint the scene recorded (not damaged or swapped);
 *   - it was baked from the same inputs as this scene (nothing that affects the physics changed since);
 *   - it has a track for every falling body.
 */
import { DEFAULT_SIM_FILE, bakePhysicsAsync } from "./physics-bake.ts";
import type { AsyncBakeOptions } from "./physics-bake.ts";
import { physicsInputHash, planPhysics } from "./physics-plan.ts";
import { sha256Hex } from "./sha256.ts";
import { createSimPlayback, decodeSim } from "./sim-file.ts";
import type { SimPlayback } from "./sim-file.ts";
import type { Scene, SimReference } from "./types.ts";

export interface SimResolution {
  /** "none": nothing to simulate (or it was cancelled or failed); "file": an existing file was reused; "baked": simulated just now. */
  source: "none" | "file" | "baked";
  playback: SimPlayback | null;
  /** The scene to play: the same scene, with `sim` pointing at the file in use. */
  scene: Scene;
  /** A file made just now, to be saved with the project. */
  file?: { name: string; bytes: Uint8Array };
  /** Plain-words things to tell the person. */
  notes: string[];
  cancelled?: boolean;
}

export type SimProgress = Pick<AsyncBakeOptions, "onProgress" | "shouldCancel">;

/** Does the scene have a falling body that needs a simulation? */
export const needsSimulation = (scene: Scene): boolean => planPhysics(scene).bodies.some((b) => b.kind === "dynamic");

export async function resolveSim(scene: Scene, files: ReadonlyMap<string, Uint8Array>, options: SimProgress = {}): Promise<SimResolution> {
  const plan = planPhysics(scene);
  const falling = plan.bodies.filter((b) => b.kind === "dynamic");
  if (falling.length === 0) return { source: "none", playback: null, scene, notes: [] };

  const notes: string[] = [];
  const name = scene.sim?.file;
  if (scene.sim && name !== undefined) {
    const bytes = files.get(name);
    if (!bytes) notes.push(`The physics file "${name}" is not included, so the physics was simulated again here.`);
    else if (sha256Hex(bytes) !== scene.sim.sha256) notes.push(`"${name}" is not the file this scene was saved with (it was changed or damaged), so the physics was simulated again.`);
    else {
      const decoded = decodeSim(bytes);
      if (!decoded.ok) notes.push(`"${name}" could not be read (${decoded.error}), so the physics was simulated again.`);
      else if (decoded.data.inputHash !== physicsInputHash(scene)) notes.push("The scene was changed after its physics was recorded, so the physics was simulated again.");
      else if (!falling.every((b) => decoded.data.tracks.some((t) => t.id === b.id))) notes.push(`"${name}" does not cover every falling object, so the physics was simulated again.`);
      else return { source: "file", playback: createSimPlayback(decoded.data), scene, notes: [] };
    }
  }

  const baked = await bakePhysicsAsync(scene, { ...options, fileName: name ?? DEFAULT_SIM_FILE });
  if (!baked.ok) {
    if (baked.reason === "cancelled") return { source: "none", playback: null, scene, notes: [], cancelled: true };
    return { source: "none", playback: null, scene, notes: [...notes, baked.reason] };
  }
  for (const issue of baked.issues) if (issue.code === "physics-unstable") notes.push(issue.message);
  // Play back what was written to the file, not the full-precision numbers it was made from, so the preview now, the
  // exported video, a reopened project and the phone apps all show exactly the same motion.
  const written = decodeSim(baked.bytes);
  if (!written.ok) return { source: "none", playback: null, scene, notes: [...notes, `The physics file could not be read back (${written.error}).`] };
  return { source: "baked", playback: createSimPlayback(written.data), scene: baked.scene, file: { name: baked.reference.file, bytes: baked.bytes }, notes };
}

/**
 * The scene text with its `sim` reference set (or removed, when `reference` is null), for saving a project together with
 * its baked file. Text that is not a JSON object is returned unchanged. The person's own formatting is not kept.
 */
export function withSimReference(sceneText: string, reference: SimReference | null): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(sceneText);
  } catch {
    return sceneText;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return sceneText;
  const next = { ...(parsed as Record<string, unknown>) };
  if (reference) next.sim = { file: reference.file, sha256: reference.sha256 };
  else delete next.sim;
  return JSON.stringify(next, null, 2);
}
