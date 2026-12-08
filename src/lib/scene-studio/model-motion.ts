import { pickClipName } from "./clip-map.ts";

export type ModelMotionChoice =
  | { source: "model-clip"; clipName: string }
  | { source: "model-clip-fallback"; clipName: string }
  | { source: "shared-pose" }
  | { source: "built-in" };

/**
 * Select a non-frozen motion path for an imported character. Prefer an authored clip;
 * when no clip maps, use the shared pose retargeter if its rig is compatible. If only
 * unrelated clips exist and no retargeter is possible, use one explicit model clip as
 * a visible fallback. A model with no motion support must use the built-in rig.
 */
export function chooseModelMotion(
  clipNames: readonly string[],
  requested: string | undefined,
  hasHumanoidDriver: boolean,
): ModelMotionChoice {
  const matched = pickClipName(clipNames, requested);
  if (matched) {
    const asked = requested?.trim().toLowerCase() || "idle";
    return {
      source: matched.toLowerCase() === asked ? "model-clip" : "model-clip-fallback",
      clipName: matched,
    };
  }
  if (hasHumanoidDriver) return { source: "shared-pose" };
  if (clipNames.length > 0) return { source: "model-clip-fallback", clipName: clipNames[0]! };
  return { source: "built-in" };
}
