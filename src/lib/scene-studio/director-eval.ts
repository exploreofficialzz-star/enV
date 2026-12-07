/**
 * Measures a Director (the built-in rules or any `DirectorModel` behind `directSceneWithModel`) on examples whose right answer is
 * known. It reports, in plain fractions:
 *
 *   valid          the scene passes the same check the paste box uses
 *   validFirstTry  ... and the Director did not have to take anything out or calm anything down
 *   brief          every field of the Brief matches the one the sentence was written from
 *   objects        the scene has every named thing and the right number of each thing that was asked for
 *   physicsCalm    nothing had to be held still because the physics went unstable
 *   fields         the match for each part of the Brief on its own (look, format, subjects, speech, drawings...)
 *
 * `HAND_WRITTEN` is a short list of descriptions written by hand, not from templates, with only the parts that must be right
 * listed. It is the fairer test of the rules; the generated examples are the larger one.
 */
import type { Brief, BriefGenerator, BriefSubject } from "./director-brief.ts";
import { nameToId } from "./director-brief.ts";
import type { DirectResult } from "./director.ts";
import type { Example } from "./director-data.ts";

export type Director = (prompt: string) => DirectResult | Promise<DirectResult>;

export const FIELDS = ["look", "format", "duration", "sky", "weather", "place", "camera", "subjects", "behaviours", "speech", "generators"] as const;
export type Field = (typeof FIELDS)[number];

const subjectKey = (s: BriefSubject): string => `${s.noun}|${s.count}|${s.name?.toLowerCase() ?? ""}|${s.colour ?? ""}|${s.scale ?? ""}`;
const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && [...a].sort().join("\u0001") === [...b].sort().join("\u0001");
const squash = (s: string): string => s.replace(/\s+/g, "").toLowerCase();

function generatorKey(g: BriefGenerator): string {
  switch (g.kind) {
    case "numberLine":
      return `numberLine|${g.from}|${g.to}|${[...(g.marks ?? [])].sort((a, b) => a - b).join(",")}`;
    case "graph":
      return `graph|${squash(g.expression)}|${g.xMin ?? ""}|${g.xMax ?? ""}`;
    case "chart":
      return `chart|${g.chart}|${g.labels.map((l) => l.toLowerCase()).join(",")}|${g.values.join(",")}`;
    case "diagram":
      return `diagram|${g.diagram}|${g.items.map((i) => i.toLowerCase()).join(",")}`;
    case "title":
      return `title|${g.text.toLowerCase()}`;
    case "lowerThird":
      return `lowerThird|${g.name.toLowerCase()}`;
  }
}

/** Which parts of `actual` match `expected`. Only the parts named in `only` are compared when it is given. */
export function compareBriefs(expected: Partial<Brief>, actual: Brief, only?: readonly Field[]): Record<Field, boolean> {
  const has = (f: Field): boolean => only === undefined || only.includes(f);
  const e = expected;
  const result = {} as Record<Field, boolean>;
  result.look = !has("look") || e.look === actual.look;
  result.format = !has("format") || (e.format ?? "landscape") === actual.format;
  result.duration = !has("duration") || e.duration === actual.duration;
  result.sky = !has("sky") || (e.sky ?? "day") === actual.sky;
  result.weather = !has("weather") || sameSet(e.weather ?? [], actual.weather);
  result.place = !has("place") || e.place === actual.place;
  result.camera = !has("camera") || (e.camera ?? "auto") === actual.camera;
  result.subjects = !has("subjects") || sameSet((e.subjects ?? []).map(subjectKey), actual.subjects.map(subjectKey));
  result.behaviours =
    !has("behaviours") ||
    (e.subjects ?? []).every((s) => {
      const match = actual.subjects.find((a) => subjectKey(a) === subjectKey(s));
      return match !== undefined && match.behaviour === s.behaviour && match.target === s.target;
    });
  result.speech = !has("speech") || sameSet((e.speech ?? []).map((l) => `${l.speaker.toLowerCase()}|${l.text}`), actual.speech.map((l) => `${l.speaker.toLowerCase()}|${l.text}`));
  result.generators = !has("generators") || sameSet((e.generators ?? []).map(generatorKey), actual.generators.map(generatorKey));
  return result;
}

/** Does the scene hold every named thing, and the right number of each other thing? Returns what is missing. */
export function missingObjects(brief: Brief, result: DirectResult): string[] {
  const scene = result.scene;
  if (!scene) return ["no scene"];
  const ids = scene.objects.map((o) => o.id);
  const missing: string[] = [];
  const claimed = new Set<string>();
  for (const s of brief.subjects) {
    if (s.name) {
      const id = nameToId(s.name);
      if (!ids.includes(id)) missing.push(s.name);
      claimed.add(id);
    }
  }
  const byNoun = new Map<string, number>();
  for (const s of brief.subjects) if (!s.name) byNoun.set(s.noun, (byNoun.get(s.noun) ?? 0) + s.count);
  for (const [noun, count] of byNoun) {
    const have = ids.filter((id) => !claimed.has(id) && new RegExp(`^${noun}\\d*$`).test(id)).length;
    // a place may add more of the same thing as scenery (a park adds trees), never fewer
    if (have < count) missing.push(`${count} ${noun}${count === 1 ? "" : "s"} (found ${have})`);
  }
  const layers = Array.isArray(scene.layers) ? scene.layers as Array<{ type?: string; text?: string }> : [];
  for (const g of brief.generators) {
    const generatedObject = scene.objects.some((o) => o.type === "generator" && o.generator === g.kind);
    const frontLayer = g.kind === "title"
      ? layers.some((layer) => layer.type === "text" && typeof layer.text === "string" && layer.text.includes(g.text))
      : g.kind === "lowerThird"
        ? layers.some((layer) => layer.type === "text" && typeof layer.text === "string" && layer.text.includes(g.name))
        : false;
    if (!generatedObject && !frontLayer) missing.push(`a ${g.kind} drawing`);
  }
  return missing;
}

export interface Failure {
  prompt: string;
  wrong: string[];
}

export interface EvalReport {
  total: number;
  valid: number;
  validFirstTry: number;
  brief: number;
  objects: number;
  physicsCalm: number;
  fields: Record<Field, number>;
  meanMs: number;
  /** The first few examples that did not match, to look at. */
  failures: Failure[];
}

export interface EvalOptions {
  /** How many failures to keep (default 10). */
  keep?: number;
}

/** Runs `director` on every example and reports how often it got things right. Everything is a fraction from 0 to 1. */
export async function evaluateDirector(director: Director, examples: readonly Example[], options: EvalOptions = {}): Promise<EvalReport> {
  const fields = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;
  const failures: Failure[] = [];
  let valid = 0;
  let first = 0;
  let exact = 0;
  let objects = 0;
  let calm = 0;
  let ms = 0;
  for (const ex of examples) {
    const t0 = performance.now();
    const out = await director(ex.prompt);
    ms += performance.now() - t0;
    const cmp = compareBriefs(ex.brief, out.brief);
    const wrong: string[] = FIELDS.filter((f) => !cmp[f]);
    for (const f of FIELDS) if (cmp[f]) fields[f]++;
    const missing = missingObjects(ex.brief, out);
    if (out.ok) valid++;
    if (out.ok && out.repairs.length === 0) first++;
    if (!out.repairs.some((r) => r.includes("would not settle"))) calm++;
    if (wrong.length === 0) exact++;
    if (missing.length === 0) objects++;
    else wrong.push(`missing: ${missing.join(", ")}`);
    if ((wrong.length > 0 || !out.ok) && failures.length < (options.keep ?? 10)) failures.push({ prompt: ex.prompt, wrong: out.ok ? wrong : ["not valid", ...wrong] });
  }
  const n = Math.max(1, examples.length);
  for (const f of FIELDS) fields[f] /= n;
  return { total: examples.length, valid: valid / n, validFirstTry: first / n, brief: exact / n, objects: objects / n, physicsCalm: calm / n, fields, meanMs: ms / n, failures };
}

// ---- descriptions written by hand ---------------------------------------------------------------------------------------------------------------

export interface HandExample {
  prompt: string;
  expect: Partial<Brief>;
  /** The parts of the Brief that must match. */
  check: readonly Field[];
}

/** Written by hand, in the way a person might type, not from the generator's templates. */
export const HAND_WRITTEN: readonly HandExample[] = [
  { prompt: "a girl chasing a dog through a rainy park, pencil style", expect: { look: "pencil", weather: ["rain"], place: "park", subjects: [{ noun: "girl", count: 1, behaviour: "chase", target: "dog" }, { noun: "dog", count: 1, behaviour: "run" }] }, check: ["look", "weather", "place", "subjects", "behaviours"] },
  { prompt: 'Mia and Leo run through the snow at night. Mia says "Wait for me!"', expect: { sky: "night", weather: ["snow"], subjects: [{ noun: "person", count: 1, name: "Mia", behaviour: "run" }, { noun: "person", count: 1, name: "Leo", behaviour: "run" }], speech: [{ speaker: "Mia", text: "Wait for me!" }] }, check: ["sky", "weather", "subjects", "speech"] },
  { prompt: "three red balls bounce on the ground, cartoon, 10 seconds", expect: { look: "cartoon", duration: 10, subjects: [{ noun: "ball", count: 3, colour: "#d64545", behaviour: "bounce" }] }, check: ["look", "duration", "subjects", "behaviours"] },
  { prompt: "a tower of five wooden crates collapses, slow zoom in, black and white comic, vertical", expect: { look: "ink", format: "vertical", camera: "pushIn", subjects: [{ noun: "crate", count: 5, behaviour: "fall" }] }, check: ["look", "format", "camera", "subjects"] },
  { prompt: "bar chart of cats 4, dogs 7, birds 2", expect: { generators: [{ kind: "chart", chart: "bar", labels: ["cats", "dogs", "birds"], values: [4, 7, 2] }] }, check: ["generators"] },
  { prompt: "a maths lesson: graph of y = x^2 - 3 from -4 to 4, then a number line from -5 to 5 marking 0 and 3", expect: { generators: [{ kind: "graph", expression: "x^2 - 3", xMin: -4, xMax: 4 }, { kind: "numberLine", from: -5, to: 5, marks: [0, 3] }] }, check: ["generators"] },
  { prompt: "two small green cubes roll across a beach at sunset", expect: { sky: "sunset", place: "beach", subjects: [{ noun: "cube", count: 2, colour: "#4f9d5d", scale: 0.7, behaviour: "roll" }] }, check: ["sky", "place", "subjects", "behaviours"] },
  { prompt: "a boat floats on a lake in the fog", expect: { weather: ["fog"], subjects: [{ noun: "boat", count: 1, behaviour: "float" }, { noun: "water", count: 1 }] }, check: ["weather", "subjects", "behaviours"] },
  { prompt: "stick figure waves hello, line drawing", expect: { look: "line", subjects: [{ noun: "person", count: 1, behaviour: "wave" }] }, check: ["look", "subjects", "behaviours"] },
  { prompt: "a teacher explains fractions in a funny cartoon for tiktok", expect: { look: "cartoon", format: "vertical", subjects: [{ noun: "teacher", count: 1, behaviour: "talk" }] }, check: ["look", "format", "subjects", "behaviours"] },
  { prompt: "a man and a woman walk down a street in the evening", expect: { sky: "sunset", place: "street", subjects: [{ noun: "man", count: 1, behaviour: "walk" }, { noun: "woman", count: 1, behaviour: "walk" }] }, check: ["sky", "place", "subjects", "behaviours"] },
  { prompt: "campfire in a forest at night, aerial view", expect: { sky: "night", place: "forest", weather: ["fire"], camera: "aerial" }, check: ["sky", "place", "weather", "camera"] },
];

/** Runs the hand-written descriptions and returns the fraction right (each only on the parts that must match). */
export async function evaluateHandWritten(director: Director): Promise<{ total: number; right: number; failures: Failure[] }> {
  let right = 0;
  const failures: Failure[] = [];
  for (const ex of HAND_WRITTEN) {
    const out = await director(ex.prompt);
    const cmp = compareBriefs(ex.expect, out.brief, ex.check);
    const wrong = ex.check.filter((f) => !cmp[f]);
    if (wrong.length === 0 && out.ok) right++;
    else failures.push({ prompt: ex.prompt, wrong: out.ok ? wrong : ["not valid", ...wrong] });
  }
  return { total: HAND_WRITTEN.length, right, failures };
}
