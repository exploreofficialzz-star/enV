/**
 * Matches the clip names a scene asks for ("Walk", "Wave" ...) to the animation names inside a model someone downloaded.
 *
 * Every pack names its clips differently: "CharacterArmature|Walk", "Armature|Running", "Idle_Neutral", "Sit_Idle", "WalkCycle01".
 * The engine's own clip names are the eight in `character-poses.ts`; this finds the model's clip that means the same thing, so a
 * scene that says `"clip": "Run"` works with any rigged human instead of only with one pack's spelling.
 *
 * Pure, no state: the same names and the same request always pick the same clip (ties are broken by a fixed rule, not by order
 * of arrival), so every platform makes the same choice.
 *
 * Names are split into words (an armature prefix before "|", "/" or ":" is dropped, camelCase and digits separate words), then:
 *   1. the whole name equals the clip name ("Walk", "armature|walk")
 *   2. the name holds a word that means the clip ("Running", "Jog", "Greeting") and no word that means another clip
 *      (so "Sit_Idle" is a Sit clip, never the Idle one, and "Walk_Wave" belongs to neither until asked for by name; the Idle
 *      words are weak and give way to any other clip's word)
 *   3. for a name that is not one of the eight, every word of the request appears in the clip's name ("Dance" finds "Hip_Hop_Dance")
 * and when nothing fits, a missing clip falls back to Idle so a model never freezes in its bind pose (the T-pose).
 */
import { CLIP_NAMES } from "./character-poses.ts";

/** Words that mean each built-in clip, all lower case. The Idle words are weak (see `meaningsOf`): "Sit_Idle" is a Sit clip, not an Idle one. */
export const CLIP_WORDS: Record<string, readonly string[]> = {
  Idle: ["idle", "stand", "standing", "breathing", "breath", "neutral", "rest", "waiting"],
  Walk: ["walk", "walking", "stroll"],
  Run: ["run", "running", "jog", "jogging", "sprint", "sprinting"],
  Wave: ["wave", "waving", "hello", "greet", "greeting"],
  Talk: ["talk", "talking", "speak", "speaking", "chat", "gesture", "gesturing"],
  Swim: ["swim", "swimming", "paddle", "tread"],
  Fall: ["fall", "falling", "tumble"],
  Sit: ["sit", "sitting", "seated"],
};

/** The part of a clip name after the armature prefix ("CharacterArmature|Walk" -> "Walk"). */
export function clipLabel(name: string): string {
  const cut = Math.max(name.lastIndexOf("|"), name.lastIndexOf("/"), name.lastIndexOf(":"));
  return (cut >= 0 ? name.slice(cut + 1) : name).trim();
}

/** The lower-case words of a clip name: "WalkCycle01" -> ["walk","cycle"], "Sit_Idle" -> ["sit","idle"]. */
export function clipWords(name: string): string[] {
  return clipLabel(name)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** The built-in clip a request names (any capitals), or undefined when it names none of the eight. */
export function builtInClip(wanted: string): string | undefined {
  const lower = clipLabel(wanted).toLowerCase();
  return CLIP_NAMES.find((c) => c.toLowerCase() === lower);
}

/**
 * The built-in clips a name could mean (usually one). Two or more means the name is ambiguous ("Walk_Wave"). The words that mean Idle
 * are weak: next to a word for another clip they only describe it ("Sit_Idle" is a sitting clip, "Walk_Idle" a walking one).
 */
function meaningsOf(words: readonly string[]): string[] {
  const all = CLIP_NAMES.filter((c) => (CLIP_WORDS[c] ?? []).some((w) => words.includes(w)));
  return all.length > 1 ? all.filter((c) => c !== "Idle") : all;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Fewer words first (a plain "Walk" beats "Walk_Gun_Shoot"), then plain text order, so the choice never depends on list order. */
function ranked(names: readonly string[]): string | undefined {
  return [...names].sort((a, b) => clipWords(a).length - clipWords(b).length || compare(clipLabel(a).toLowerCase(), clipLabel(b).toLowerCase()) || compare(a, b))[0];
}

function pick(names: readonly string[], wanted: string): string | undefined {
  const label = clipLabel(wanted).toLowerCase();
  if (!label) return undefined;
  const exact = names.filter((n) => clipLabel(n).toLowerCase() === label);
  if (exact.length > 0) return ranked(exact);
  const builtIn = builtInClip(wanted);
  if (builtIn) {
    // a word that means this clip and no other clip
    const means = names.filter((n) => {
      const m = meaningsOf(clipWords(n));
      return m.length === 1 && m[0] === builtIn;
    });
    return ranked(means);
  }
  const need = clipWords(wanted);
  if (need.length === 0) return undefined;
  return ranked(names.filter((n) => need.every((w) => clipWords(n).includes(w))));
}

/**
 * The clip name inside the model to play for a request, or undefined when the model has no clips at all.
 * A request for a clip the model lacks plays its Idle instead (and nothing when it has no Idle either).
 */
/** Picks only a matching action; unlike pickClipName, it does not silently substitute Idle. */
export function pickRequestedClipName(names: readonly string[], wanted: string | undefined): string | undefined {
  if (names.length === 0) return undefined;
  const asked = wanted && wanted.trim() ? wanted : "Idle";
  return pick(names, asked);
}

/** Preserves the established user-facing rule: missing actions can fall back to Idle. */
export function pickClipName(names: readonly string[], wanted: string | undefined): string | undefined {
  if (names.length === 0) return undefined;
  const asked = wanted && wanted.trim() ? wanted : "Idle";
  return pick(names, asked) ?? (builtInClip(asked) === "Idle" ? undefined : pick(names, "Idle"));
}

export interface ClipCoverage {
  /** For each of the eight built-in clips, the model's own clip name that plays for it (absent when the model has none). */
  found: Record<string, string>;
  /** Built-in clips the model has nothing for (these fall back to Idle). */
  missing: string[];
  /** The model's clips that no built-in clip maps to (still playable by their own name). */
  extra: string[];
}

/** Which of the engine's clips a model covers: what the import report shows and what goes into the manifest's `clips` list. */
export function clipCoverage(names: readonly string[]): ClipCoverage {
  const found: Record<string, string> = {};
  const missing: string[] = [];
  for (const clip of CLIP_NAMES) {
    const exact = names.filter((n) => clipLabel(n).toLowerCase() === clip.toLowerCase());
    const means = names.filter((n) => {
      const m = meaningsOf(clipWords(n));
      return m.length === 1 && m[0] === clip;
    });
    const hit = ranked(exact) ?? ranked(means);
    if (hit !== undefined) found[clip] = hit;
    else missing.push(clip);
  }
  const used = new Set(Object.values(found));
  return { found, missing, extra: names.filter((n) => !used.has(n)) };
}
