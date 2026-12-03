import { useEffect, useMemo, useState } from "react";
import { physicsInputHash } from "@/lib/scene-studio/physics-plan";
import { needsSimulation, resolveSim } from "@/lib/scene-studio/physics-session";
import type { SimResolution } from "@/lib/scene-studio/physics-session";
import type { SimPlayback } from "@/lib/scene-studio/sim-file";
import type { Scene } from "@/lib/scene-studio/types";

/**
 * Browser glue for physics: makes (or reuses) the baked simulation whenever the scene changes, and tells the screen
 * what state it is in. All the decisions live in src/lib/scene-studio/physics-session.ts and are tested there.
 */
export type SimulationState =
  /** Nothing in the scene falls, so there is nothing to wait for. */
  | { status: "idle" }
  | { status: "baking"; fraction: number }
  | { status: "ready"; resolution: SimResolution }
  | { status: "failed"; message: string };

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function useSimulation(scene: Scene | null, ok: boolean, files: ReadonlyMap<string, Uint8Array>): SimulationState {
  // the state is stored with the key it was made for, so a result for an older scene is never shown for a newer one
  const [stored, setStored] = useState<{ key: string; state: SimulationState }>({ key: "", state: { status: "idle" } });
  // Only what the physics depends on matters here: adding a picture or a model, or changing a colour or the camera,
  // must not make it run again. (The fingerprint is the same one stored inside the baked file.)
  const key = useMemo(() => (scene && ok && needsSimulation(scene) ? physicsInputHash(scene) : ""), [scene, ok]);
  const simName = scene?.sim?.file;
  const simHash = scene?.sim?.sha256;
  const simBytes = simName ? files.get(simName) : undefined;
  const simFiles = useMemo<ReadonlyMap<string, Uint8Array>>(() => (simName && simBytes ? new Map([[simName, simBytes]]) : new Map()), [simName, simBytes]);

  useEffect(() => {
    if (!scene || key === "") return;
    let cancelled = false;
    const set = (state: SimulationState) => {
      if (!cancelled) setStored({ key, state });
    };
    resolveSim(scene, simFiles, {
      onProgress: (fraction) => set({ status: "baking", fraction }),
      shouldCancel: () => cancelled,
    })
      .then((resolution) => {
        if (resolution.playback) set({ status: "ready", resolution });
        else if (resolution.notes.length > 0) set({ status: "failed", message: resolution.notes.join(" ") });
        else if (!resolution.cancelled) set({ status: "idle" });
      })
      .catch((e: unknown) => set({ status: "failed", message: `The physics could not be worked out: ${errorText(e)}` }));
    return () => {
      cancelled = true;
    };
    // `scene` is read from the render that changed `key`, which is the scene the key was made from
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, simHash, simFiles]);

  if (key === "") return { status: "idle" };
  return stored.key === key ? stored.state : { status: "baking", fraction: 0 };
}

/** The playback to give the painter, or null when there is none (yet). */
export const playbackOf = (state: SimulationState): SimPlayback | null => (state.status === "ready" ? state.resolution.playback : null);

/** Notes about the physics for the "things to know" list. */
export function simulationNotes(state: SimulationState): string[] {
  if (state.status === "failed") return [state.message];
  if (state.status === "ready") return state.resolution.notes;
  return [];
}
