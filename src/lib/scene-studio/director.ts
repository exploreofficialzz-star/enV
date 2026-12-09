/**
 * The Director: a few plain words in, a finished scene out.
 *
 *   words → Brief (director-parse.ts, or an on-device model you plug in) → scene file (director-compose.ts)
 *         → checked by the same validator the paste box uses → repaired when something is wrong → the scene text.
 *
 * What is built in is a set of written rules, not a trained network: it understands the sentences listed in
 * director-lexicon.ts and says so when it does not understand a word. A trained model can be plugged in later through
 * `DirectorModel` (it only has to answer with the short Brief JSON, never a whole scene), and everything after it, the
 * checks and the repair loop, stays the same. Nothing here uses the network.
 */
import { LOOK_PRESETS, ENVIRONMENT_PRESETS } from "./constants.ts";
import { composeScene } from "./director-compose.ts";
import type { Json } from "./director-compose.ts";
import { checkBrief, emptyBrief } from "./director-brief.ts";
import type { Brief } from "./director-brief.ts";
import { CAMERA_WORDS, FORMAT_SIZES, NOUNS, PLACES, WEATHER_WORDS, pluralsOf } from "./director-lexicon.ts";
import type { NounEntry } from "./director-lexicon.ts";
import { MAX_PROMPT_CHARS, parseBrief } from "./director-parse.ts";
import { bakePhysics } from "./physics-bake.ts";
import { buildFixRequest } from "./prompt.ts";
import { analyseScene } from "./studio-session.ts";
import type { AnalysisEnv, SceneAnalysis } from "./studio-session.ts";
import type { Scene, SceneIssue } from "./types.ts";

/** An on-device model that turns a description into a Brief. Plug one in; nothing like it is bundled. */
export interface DirectorModel {
  readonly name: string;
  /**
   * Answer with the Brief for `prompt` as JSON text. When `feedback` is set it says what was wrong with the last answer
   * (the same wording the "Copy fix request" button uses), so the model can correct itself.
   */
  proposeBrief(prompt: string, feedback?: string): Promise<string> | string;
}

export interface DirectOptions {
  /** Changes the little random choices (where the trees go). The same words and seed always make the same scene. */
  seed?: number;
  /** Files the person added to the project (a scene that uses them passes the check). */
  uploads?: ReadonlySet<string>;
  library?: AnalysisEnv["library"];
  /** Run the physics once to see that nothing blows up (default true). */
  checkPhysics?: boolean;
  /** How many times a model may be asked to fix its own answer (default 2). */
  maxRepairs?: number;
}

export type DirectSource = "rules" | "model" | "model, then rules";

export interface DirectResult {
  /** The scene can be previewed and exported. */
  ok: boolean;
  /** The scene as text, ready for the editor (empty when nothing could be made). */
  text: string;
  scene: Scene | null;
  brief: Brief;
  /** One sentence saying what was made. */
  summary: string;
  /** Plain-words things the person should know: what was assumed, what is a stand-in, what was left out. */
  notes: string[];
  /** Whatever the validator still reports (warnings, or the errors when `ok` is false). */
  issues: SceneIssue[];
  source: DirectSource;
  /** How many answers the model gave (0 for the built-in rules). */
  tries: number;
  /** What the Director changed to make the scene pass, in plain words. */
  repairs: string[];
}

const EMPTY_ERROR = (message: string): SceneIssue => ({
  severity: "error",
  code: "director-nothing",
  path: "$",
  message,
  fix: 'Describe what to show, for example "a girl chasing a dog through a rainy park, pencil style".',
});

// ---- what was understood ------------------------------------------------------------------------------------------------------------------------

const list = (items: string[]): string => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** True when the Brief has something to show. */
export function hasContent(brief: Brief): boolean {
  return brief.subjects.length > 0 || brief.generators.length > 0 || brief.weather.length > 0 || brief.place !== undefined || brief.speech.length > 0;
}

const article = (word: string): string => (/^[aeiou8]/i.test(word) || /^11|^18/.test(word) ? "an" : "a");
const withArticle = (phrase: string): string => `${article(phrase)} ${phrase}`;
const NOUN_ENTRY = new Map<string, NounEntry>(NOUNS.map((n) => [n.id, n]));
const AT_PLACES = new Set(["beach", "shore", "seaside", "coast", "island", "playground"]);
const ON_PLACES = new Set(["street", "farm", "hill", "hills", "cliff", "island"]);

/** "in the park", "at the beach", "on the street", "in space". */
export function placePhrase(place: string): string {
  if (place === "space" || place === "void" || place === "nowhere") return "in space";
  return `${AT_PLACES.has(place) ? "at" : ON_PLACES.has(place) ? "on" : "in"} the ${place}`;
}

/** "A 6 second pencil video with a girl and a dog, rain, in the park." in plain words. */
export function briefSummary(brief: Brief, seconds?: number): string {
  const nouns = brief.subjects.map((s) => {
    if (s.name) return s.name;
    const entry = NOUN_ENTRY.get(s.noun);
    if (s.count > 1) return `${s.count} ${entry ? pluralsOf(entry)[0] : `${s.noun}s`}`;
    return s.noun === "water" ? "water" : withArticle(s.noun);
  });
  const drawings = brief.generators.map((g) => withArticle(g.kind === "numberLine" ? "number line" : g.kind === "lowerThird" ? "name tag" : g.kind === "chart" ? `${g.chart} chart` : g.kind === "diagram" ? g.diagram : g.kind));
  const withs = [...nouns, ...drawings];
  const kind = `${seconds !== undefined ? `${Math.round(seconds * 10) / 10} second ` : ""}${brief.look === "realistic" ? "" : `${brief.look} `}${brief.format} video`.replace(/\s+/g, " ").trim();
  const text = `${article(kind)} ${kind}${withs.length > 0 ? ` with ${list(withs)}` : ""}`;
  const parts: string[] = [];
  if (brief.place) parts.push(placePhrase(brief.place));
  if (brief.weather.length > 0) parts.push(`with ${list(brief.weather)}`);
  if (brief.sky === "night") parts.push("at night");
  else if (brief.sky === "sunset") parts.push("at sunset");
  else if (brief.sky === "overcast") parts.push("under a grey sky");
  if (brief.speech.length > 0) parts.push(`${brief.speech.length} spoken line${brief.speech.length === 1 ? "" : "s"}`);
  const sentence = `${text}${parts.length > 0 ? ` ${parts.join(", ")}` : ""}.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/** The Brief language written out for a model: what it may say, from the same lists the rules use. */
export function briefGuide(): string {
  return [
    "Answer with ONE JSON object (a Brief), nothing else. Every field is optional.",
    `look: one of ${LOOK_PRESETS.join(", ")}`,
    "dimension: 1d, 2d or 3d (only when asked)",
    `format: one of ${Object.keys(FORMAT_SIZES).join(", ")}`,
    "duration: seconds, 2 to 120",
    `sky: one of ${ENVIRONMENT_PRESETS.join(", ")}`,
    `weather: any of ${Object.keys(WEATHER_WORDS).join(", ")}`,
    `place: one of ${PLACES.map((p) => p.words[0]).join(", ")}`,
    `subjects: [{ "noun": one of ${NOUNS.map((n) => n.id).join(", ")}, "count": number, "name"?: string, "colour"?: "#rrggbb", "behaviour"?: walk|run|chase|follow|fall|bounce|stack|roll|slide|throw|float|swim|wave|talk|sit|jump|spin|grow|appear|stand, "target"?: noun, "appearance"?: { "skin"?: "#rrggbb", "hair"?: short|long|afro|bun|cap|bald, "hairColor"?: "#rrggbb", "shirt"?: "#rrggbb", "pants"?: "#rrggbb" } }]`,
    'speech: [{ "speaker": name or noun, "text": what is said, "voice"?: female|male|british female|british male|american female|american male|default|voice id }]',
    `camera: one of auto, ${Object.keys(CAMERA_WORDS).join(", ")}`,
    'generators: [{ "kind": "numberLine"|"graph"|"chart"|"diagram"|"title"|"lowerThird", ... }] (see the examples)',
  ].join("\n");
}

// ---- turning a Brief into a checked scene -------------------------------------------------------------------------------------------------------

const objectIndex = (path: string): number | undefined => {
  const m = /^\$\.objects\[(\d+)\]/.exec(path);
  return m ? Number(m[1]) : undefined;
};

/** Takes out the objects the validator rejected (and anything that points at them). Returns what was left out. */
export function dropFailing(scene: Json, issues: readonly SceneIssue[]): string[] {
  const objects = scene.objects as Json[];
  const bad = new Set<number>();
  for (const i of issues) {
    if (i.severity !== "error") continue;
    const k = objectIndex(i.path);
    if (k !== undefined && k < objects.length) bad.add(k);
  }
  if (bad.size === 0) return [];
  const gone = [...bad].map((k) => String(objects[k].id));
  scene.objects = objects.filter((_o, k) => !bad.has(k));
  const keep = (v: unknown): boolean => !(typeof v === "string" && gone.includes(v));
  if (Array.isArray(scene.animations)) scene.animations = (scene.animations as Json[]).filter((a) => keep(a.target));
  if (Array.isArray(scene.dialogue)) scene.dialogue = (scene.dialogue as Json[]).filter((d) => keep(d.speaker));
  return gone.map((id) => `I left out "${id}" because it did not pass the check.`);
}

/** Takes the physics off bodies that went unstable in a trial run, so they stay where they were put. */
export function calmUnstable(scene: Json, parsed: Scene, bake: (scene: Scene) => ReturnType<typeof bakePhysics> = bakePhysics): string[] {
  const baked = bake(parsed);
  if (!baked.ok) return [];
  const ids: string[] = [];
  for (const i of baked.issues) {
    if (i.code !== "physics-unstable") continue;
    const m = /^"(.+)" became unstable/.exec(i.message);
    if (m) ids.push(m[1]);
  }
  if (ids.length === 0) return [];
  for (const o of scene.objects as Json[]) if (ids.includes(String(o.id))) delete o.physics;
  return ids.map((id) => `"${id}" would not settle in the physics, so I left it standing still.`);
}

interface Built {
  ok: boolean;
  text: string;
  analysis: SceneAnalysis;
  notes: string[];
  repairs: string[];
}

function build(brief: Brief, options: DirectOptions): Built {
  const env: AnalysisEnv = { uploads: options.uploads ?? new Set(), library: options.library };
  const { scene, notes } = composeScene(brief, { seed: options.seed });
  const repairs: string[] = [];
  let text = JSON.stringify(scene, null, 2);
  let analysis = analyseScene(text, env);
  for (let round = 0; round < 3 && !analysis.ok; round++) {
    const dropped = dropFailing(scene, analysis.issues);
    if (dropped.length === 0) break;
    repairs.push(...dropped);
    text = JSON.stringify(scene, null, 2);
    analysis = analyseScene(text, env);
  }
  if (analysis.ok && analysis.scene && options.checkPhysics !== false) {
    const calmed = calmUnstable(scene, analysis.scene);
    if (calmed.length > 0) {
      repairs.push(...calmed);
      text = JSON.stringify(scene, null, 2);
      analysis = analyseScene(text, env);
    }
  }
  return { ok: analysis.ok, text, analysis, notes, repairs };
}

const unique = (items: readonly string[]): string[] => [...new Set(items)];

function finish(brief: Brief, built: Built, source: DirectSource, tries: number, extraNotes: readonly string[]): DirectResult {
  const duration = built.analysis.scene?.settings.duration;
  const notes = unique([...extraNotes, ...built.notes, ...built.repairs, ...built.analysis.notes]);
  return {
    ok: built.ok,
    text: built.ok ? built.text : "",
    scene: built.ok ? built.analysis.scene : null,
    brief,
    summary: built.ok ? briefSummary(brief, duration) : "I could not make a scene from that.",
    notes,
    issues: built.analysis.issues,
    source,
    tries,
    repairs: built.repairs,
  };
}

function nothing(brief: Brief, source: DirectSource, tries: number): DirectResult {
  const reasons = brief.notes.length > 0 ? brief.notes : ["I did not find a person, animal, object, place or drawing in that."];
  return {
    ok: false,
    text: "",
    scene: null,
    brief,
    summary: "I could not make a scene from that.",
    notes: unique(reasons),
    issues: [EMPTY_ERROR(reasons[0])],
    source,
    tries,
    repairs: [],
  };
}

/** The built-in Director: rules only, instant, works offline. */
export function directScene(prompt: string, options: DirectOptions = {}): DirectResult {
  const brief = parseBrief(prompt.slice(0, MAX_PROMPT_CHARS));
  if (prompt.trim() === "") return nothing({ ...brief, notes: ["Type a few words about what to show first."] }, "rules", 0);
  if (!hasContent(brief)) return nothing(brief, "rules", 0);
  return finish(brief, build(brief, options), "rules", 0, brief.notes);
}

/** Pulls the JSON object out of an answer that may be wrapped in a code block or a sentence. */
export function extractJson(answer: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(answer);
  const body = (fenced ? fenced[1] : answer).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/**
 * Asks a plugged-in model for the Brief, asks it to fix its answer when the check fails (up to `maxRepairs` times), and falls
 * back to the built-in rules when it cannot. The scene itself is always written by the composer, so a model can only
 * choose what to show, never produce a broken scene file.
 */
export async function directSceneWithModel(prompt: string, model: DirectorModel, options: DirectOptions = {}): Promise<DirectResult> {
  const text = prompt.slice(0, MAX_PROMPT_CHARS);
  const maxRepairs = Math.max(0, Math.min(options.maxRepairs ?? 2, 4));
  let feedback: string | undefined;
  let tries = 0;
  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    let answer: string;
    try {
      answer = await model.proposeBrief(text, feedback);
    } catch {
      break;
    }
    tries++;
    const json = extractJson(answer);
    const checked = checkBrief(json === undefined ? null : json);
    const errors = checked.issues.filter((i) => i.severity === "error");
    if (json === undefined || errors.length > 0 || !hasContent(checked.brief)) {
      const issues: SceneIssue[] = errors.length > 0 ? checked.issues : [{ severity: "error", code: "brief-empty", path: "$", message: json === undefined ? "The answer has no JSON object." : "The plan shows nothing.", fix: "Answer with one JSON object that lists the subjects." }];
      feedback = buildFixRequest(issues, answer);
      continue;
    }
    const built = build(checked.brief, options);
    if (built.ok) return finish(checked.brief, built, "model", tries, checked.issues.map((i) => i.message));
    feedback = buildFixRequest(built.analysis.issues, built.text);
  }
  const fallback = directScene(prompt, options);
  return { ...fallback, source: "model, then rules", tries, notes: unique([`The ${model.name} model did not give a usable plan, so the built-in rules were used.`, ...fallback.notes]) };
}

export { emptyBrief };
