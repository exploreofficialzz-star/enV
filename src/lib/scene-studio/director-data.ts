/**
 * Training and testing data for the Director, made locally and for free: random Briefs are drawn from the lexicon, written
 * out as sentences in several different ways, and kept only when the scene made from the Brief passes the validator and (when
 * things fall or float) the physics runs without anything blowing up. Each example is "words → Brief", which is exactly what an
 * on-device `DirectorModel` has to learn, so the same file serves three jobs:
 *
 *   1. a JSONL file to train or fine-tune a small model (`toJsonl`), split so that held-out examples use subject
 *      combinations and sentence shapes the training half never shows (`splitExamples`);
 *   2. a regression test for the built-in rules (the parser should read back the Brief each sentence was written from);
 *   3. a benchmark for any model, built-in or plugged in (`evaluateDirector`, in director-eval.ts).
 *
 * The sentences are generated from templates, so they are far tidier than real people's words. Scores on them say how much of
 * the planned language the Director covers, not how well it understands free writing; director-eval.ts keeps a short list of
 * hand-written prompts apart from the templates for that reason.
 */
import { LOOK_PRESET_DEFAULTS } from "./constants.ts";
import type { LookPresetName } from "./constants.ts";
import { emptyBrief } from "./director-brief.ts";
import type { Brief, BriefGenerator, BriefSpeech, BriefSubject } from "./director-brief.ts";
import { composeScene } from "./director-compose.ts";
import { CAMERA_WORDS, COLOURS, FORMAT_WORDS, LOOK_WORDS, NOUNS, PLACES, SIZE_WORDS, SKY_WORDS, VERBS, WEATHER_WORDS, pluralsOf } from "./director-lexicon.ts";
import type { Behaviour, FormatName, NounEntry, WeatherName } from "./director-lexicon.ts";
import { bakePhysics } from "./physics-bake.ts";
import { hash01 } from "./particles.ts";
import { analyseScene } from "./studio-session.ts";

export interface Example {
  id: number;
  prompt: string;
  /** What the prompt was written from: the answer a Director should give. */
  brief: Brief;
  /** Which sentence shape was used. */
  template: string;
  /** Template plus the subjects, used to keep whole groups on one side of the train / held-out split. */
  group: string;
}

type Rand = () => number;
const NOUN_BY_ID = new Map<string, NounEntry>(NOUNS.map((n) => [n.id, n]));
const NAMES = ["Mia", "Leo", "Sam", "Zara", "Omar", "Ada", "Noor", "Tariq", "Lena", "Kofi", "Ines", "Jonas"];
const COUNT_WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const SPEECH = ["Wait for me!", "Hello there!", "Look at that!", "Follow me.", "Where are we going?", "I am so tired.", "That was amazing!", "Let us go home.", "Good morning, everyone."];
const TITLES = ["Fractions", "How rain forms", "The water cycle", "Our trip", "Welcome", "Chapter one"];
const FORMULAS = ["x^2", "x^2 - 3", "2*x + 1", "sin(x)", "x^3 - x", "0.5*x^2"];
const CHART_DATA: ReadonlyArray<readonly [string[], number[]]> = [
  [["cats", "dogs", "birds"], [4, 7, 2]],
  [["Mon", "Tue", "Wed", "Thu"], [3, 5, 2, 8]],
  [["red", "blue", "green"], [10, 6, 4]],
];

const pickFrom = <T>(rand: Rand, items: readonly T[]): T => items[Math.min(items.length - 1, Math.floor(rand() * items.length))];
const chance = (rand: Rand, p: number): boolean => rand() < p;

// ---- drawing a Brief --------------------------------------------------------------------------------------------------------------------------------

/** Verbs a subject of each kind may be doing, as behaviours the Director understands. */
const ACTOR_DOES: readonly Behaviour[] = ["walk", "run", "wave", "sit", "jump", "stand"];
const SHAPE_DOES: readonly Behaviour[] = ["bounce", "fall", "roll"];

const ACTORS = NOUNS.filter((n) => n.role === "actor" && ["girl", "boy", "woman", "man", "child", "teacher"].includes(n.id));
const ANIMALS = NOUNS.filter((n) => n.role === "standin" && ["dog", "cat", "horse", "rabbit", "bear", "cow"].includes(n.id));
const SHAPES = NOUNS.filter((n) => n.role === "shape" && ["ball", "cube", "cylinder", "cone"].includes(n.id));
const COLOUR_CHOICES = ["red", "blue", "green", "yellow", "orange", "purple", "pink"];
const SIZE_CHOICES = ["small", "big", "giant"];
const PLACE_CHOICES = PLACES.filter((p) => p.ground !== "none");

export type Kind = "people" | "chase" | "shapes" | "tower" | "place" | "water" | "lesson" | "chart" | "talk";
const KINDS: ReadonlyArray<readonly [Kind, number]> = [["people", 4], ["chase", 3], ["shapes", 3], ["tower", 2], ["place", 2], ["water", 1], ["lesson", 3], ["chart", 2], ["talk", 2]];

function pickKind(rand: Rand): Kind {
  const total = KINDS.reduce((a, [, w]) => a + w, 0);
  let r = rand() * total;
  for (const [k, w] of KINDS) {
    r -= w;
    if (r <= 0) return k;
  }
  return "people";
}

/** Draws one random Brief. The same `rand` stream always gives the same Brief. */
export function sampleBrief(rand: Rand, kind: Kind = pickKind(rand)): Brief {
  const brief = emptyBrief();
  const lesson = kind === "lesson" || kind === "chart";
  const looks: LookPresetName[] = lesson ? ["flat", "pencil", "cartoon", "ink"] : ["realistic", "pencil", "ink", "cartoon", "realistic"];
  brief.look = pickFrom(rand, looks);
  if (brief.look === "pencil" || brief.look === "ink") brief.dimension = undefined;
  if (chance(rand, 0.25)) brief.format = pickFrom<FormatName>(rand, ["vertical", "square", "landscape"]);
  if (chance(rand, 0.3)) brief.duration = pickFrom(rand, [5, 6, 8, 10, 12, 15, 20]);

  const sceneryKind = kind !== "lesson" && kind !== "chart";
  if (sceneryKind) {
    if (chance(rand, 0.5)) brief.sky = pickFrom(rand, ["sunset", "night", "overcast"] as const);
    if (chance(rand, 0.35)) brief.weather = [pickFrom<WeatherName>(rand, ["rain", "snow", "fog", "dust"])];
    if (kind !== "water" && chance(rand, 0.5)) {
      const place = pickFrom(rand, PLACE_CHOICES);
      brief.place = place.words[0];
      brief.ground = place.ground;
    }
    if (chance(rand, 0.2)) brief.camera = pickFrom(rand, ["pushIn", "aerial", "closeUp", "wide"] as const);
  }
  const person = (): BriefSubject => ({ noun: pickFrom(rand, ACTORS).id, count: 1 });
  const named = (): BriefSubject => ({ noun: "person", count: 1, name: pickFrom(rand, NAMES) });
  const dress = (s: BriefSubject, allowColour: boolean): BriefSubject => {
    if (allowColour && chance(rand, 0.35)) s.colour = COLOURS[pickFrom(rand, COLOUR_CHOICES)];
    return s;
  };

  switch (kind) {
    case "people": {
      const count = pickFrom(rand, [1, 1, 2]);
      for (let k = 0; k < count; k++) {
        const s = chance(rand, 0.4) ? named() : person();
        s.behaviour = pickFrom(rand, ACTOR_DOES);
        brief.subjects.push(s);
      }
      if (brief.subjects.length === 2 && brief.subjects[0].noun === brief.subjects[1].noun && !brief.subjects[0].name && !brief.subjects[1].name) brief.subjects[1] = { ...named(), behaviour: brief.subjects[1].behaviour };
      break;
    }
    case "chase": {
      const hunter = chance(rand, 0.5) ? person() : named();
      const prey = pickFrom(rand, ANIMALS);
      hunter.behaviour = "chase";
      hunter.target = prey.id;
      brief.subjects.push(hunter, { noun: prey.id, count: 1, behaviour: "run" });
      break;
    }
    case "shapes": {
      const shape = pickFrom(rand, SHAPES);
      const s = dress({ noun: shape.id, count: pickFrom(rand, [1, 2, 3, 4, 5]), behaviour: pickFrom(rand, SHAPE_DOES) }, true);
      if (chance(rand, 0.2)) s.scale = SIZE_WORDS[pickFrom(rand, SIZE_CHOICES)];
      brief.subjects.push(s);
      break;
    }
    case "tower":
      brief.subjects.push({ noun: "crate", count: pickFrom(rand, [3, 4, 5, 6]), behaviour: "fall" });
      break;
    case "place": {
      const s = person();
      s.behaviour = pickFrom(rand, ["walk", "run", "stand"] as const);
      brief.subjects.push(s);
      if (!brief.place) {
        const place = pickFrom(rand, PLACE_CHOICES);
        brief.place = place.words[0];
        brief.ground = place.ground;
      }
      break;
    }
    case "water":
      brief.subjects.push({ noun: "boat", count: 1, behaviour: "float" }, { noun: "water", count: 1 });
      break;
    case "talk": {
      const speakers = chance(rand, 0.5) ? [named()] : [named(), named()];
      if (speakers.length === 2 && speakers[0].name === speakers[1].name) speakers[1].name = NAMES[(NAMES.indexOf(speakers[1].name ?? "") + 1) % NAMES.length];
      for (const s of speakers) {
        s.behaviour = "talk";
        brief.subjects.push(s);
        brief.speech.push({ speaker: s.name ?? s.noun, text: pickFrom(rand, SPEECH) } as BriefSpeech);
      }
      brief.captions = true;
      break;
    }
    case "lesson": {
      const gens: BriefGenerator[] = [];
      if (chance(rand, 0.4)) gens.push({ kind: "title", text: pickFrom(rand, TITLES) });
      if (chance(rand, 0.7)) {
        const from = pickFrom(rand, [-5, -3, 0]);
        const to = from + pickFrom(rand, [6, 8, 10]);
        gens.push({ kind: "numberLine", from, to, marks: [from + 2, to - 2] });
      }
      if (chance(rand, 0.7) || gens.length === 0) {
        const expression = pickFrom(rand, FORMULAS);
        gens.push({ kind: "graph", expression: expression.replace(/\*/g, "") });
      }
      brief.generators = gens;
      break;
    }
    case "chart": {
      const [labels, values] = pickFrom(rand, CHART_DATA);
      brief.generators = [{ kind: "chart", chart: pickFrom(rand, ["bar", "pie", "line"] as const), labels: [...labels], values: [...values] }];
      break;
    }
  }
  return brief;
}

// ---- writing a Brief as a sentence ----------------------------------------------------------------------------------------------------------------

const thirdPerson = (base: string): string => (/(s|x|z|ch|sh|o)$/.test(base) ? `${base}es` : /[^aeiou]y$/.test(base) ? `${base.slice(0, -1)}ies` : `${base}s`);
const colourWord = (hex: string): string | undefined => Object.keys(COLOURS).find((k) => COLOURS[k] === hex && COLOUR_CHOICES.includes(k));
const sizeWord = (scale: number): string | undefined => SIZE_CHOICES.find((k) => SIZE_WORDS[k] === scale);
const verbWord = (b: Behaviour): string => VERBS.find((v) => v.behaviour === b)?.bases[0] ?? b;

function nounPhrase(s: BriefSubject, rand: Rand): string {
  if (s.name) return s.name;
  const entry = NOUN_BY_ID.get(s.noun)!;
  const adj = [s.scale !== undefined ? sizeWord(s.scale) : undefined, s.colour !== undefined ? colourWord(s.colour) : undefined].filter((w): w is string => w !== undefined).join(" ");
  if (s.count === 1) {
    const w = entry.words[0];
    const head = `${adj ? `${adj} ` : ""}${w}`;
    return `${/^[aeiou]/.test(head) ? "an" : "a"} ${head}`;
  }
  const plural = pluralsOf(entry)[0];
  const n = s.count <= 10 && chance(rand, 0.8) ? COUNT_WORDS[s.count] : String(s.count);
  return `${n} ${adj ? `${adj} ` : ""}${plural}`;
}

function clause(s: BriefSubject, all: readonly BriefSubject[], rand: Rand): string {
  const np = nounPhrase(s, rand);
  const plural = !s.name && s.count > 1;
  const b = s.behaviour;
  if (b === undefined) return np;
  if (b === "chase" && s.target) {
    const target = all.find((o) => o.noun === s.target);
    const tnp = target ? `${NOUN_BY_ID.get(target.noun)!.words[0]}` : s.target;
    return chance(rand, 0.5) ? `${np} ${plural ? "chase" : "chases"} the ${tnp}` : `${np} chasing the ${tnp}`;
  }
  if (b === "run" && all.some((o) => o.behaviour === "chase" && o.target === s.noun)) return "";
  const base = verbWord(b);
  return `${np} ${plural ? base : thirdPerson(base)}`;
}

const prepositionFor = (word: string): string => (["street", "city", "town", "village", "neighbourhood", "neighborhood", "downtown", "suburb"].includes(word) ? "on the" : "in the");
const lookPhrase = (look: LookPresetName, rand: Rand): string => {
  const words = LOOK_WORDS[look];
  const w = words[Math.min(words.length - 1, Math.floor(rand() * Math.min(3, words.length)))];
  return pickFrom(rand, [`${w} style`, `in ${w} style`, `${w}`]);
};

/** One written description of a Brief. Returns the sentence and the name of the shape used (for splitting the data). */
export function phraseBrief(brief: Brief, rand: Rand): { prompt: string; template: string } {
  const parts: string[] = [];
  let template = "";
  const drawn = brief.generators.length > 0;

  if (drawn) {
    template = "lesson";
    const words = brief.generators.map((g) => drawing(g, rand));
    const intro = pickFrom(rand, ["a maths lesson:", "a short lesson:", "a video with", "show", ""]);
    parts.push(`${intro} ${words.join(", then ")}`.trim());
  } else {
    const clauses = brief.subjects.map((s) => clause(s, brief.subjects, rand)).filter((c) => c !== "");
    const joiner = pickFrom(rand, [" and ", ", while ", ". "]);
    template = `scene-${clauses.length}`;
    let body = clauses.join(joiner);
    const speech = brief.speech.map((l) => `${l.speaker} says "${l.text}"`);
    if (speech.length > 0) body = `${body}${body === "" ? "" : ". "}${speech.join(". Then ")}`;
    if (brief.place) body += ` ${prepositionFor(brief.place)} ${brief.place}`;
    parts.push(body);
    const when: string[] = [];
    if (brief.weather.length > 0) when.push(`in the ${pickFrom(rand, WEATHER_WORDS[brief.weather[0]].slice(0, 3))}`);
    if (brief.sky !== "day") when.push(pickFrom(rand, [`at ${SKY_WORDS[brief.sky as "night" | "sunset" | "overcast"][0]}`]));
    if (when.length > 0) parts.push(when.join(" "));
  }
  const style: string[] = [];
  if (brief.look !== "realistic") style.push(lookPhrase(brief.look, rand));
  else if (chance(rand, 0.2)) style.push("cinematic");
  if (brief.camera !== "auto") style.push(CAMERA_WORDS[brief.camera][0]);
  if (brief.format !== "landscape") style.push(`${FORMAT_WORDS[brief.format][0]}${chance(rand, 0.5) ? " video" : ""}`);
  if (brief.duration !== undefined) style.push(`${brief.duration} seconds`);
  const text = [parts.join(" "), ...style].filter((p) => p !== "").join(", ").replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
  return { prompt: text, template };
}

function drawing(g: BriefGenerator, rand: Rand): string {
  switch (g.kind) {
    case "numberLine":
      return `a number line from ${g.from} to ${g.to}${g.marks && g.marks.length > 0 ? ` marking ${g.marks.join(" and ")}` : ""}`;
    case "graph":
      return `${pickFrom(rand, ["graph of", "a graph of"])} y = ${g.expression}${g.xMin !== undefined ? ` from ${g.xMin} to ${g.xMax}` : ""}`;
    case "chart":
      return `a ${g.chart} chart of ${g.labels.map((l, i) => `${l} ${g.values[i]}`).join(", ")}`;
    case "diagram":
      return `a ${g.diagram} of ${g.items.join(", ")}`;
    case "title":
      return `title "${g.text}"`;
    case "lowerThird":
      return `name tag "${g.name}"`;
  }
}

// ---- making the data --------------------------------------------------------------------------------------------------------------------------------

/** True when the scene made from the Brief passes the validator and any physics in it stays stable. */
export function isUsable(brief: Brief): boolean {
  const { scene } = composeScene(brief);
  const analysis = analyseScene(JSON.stringify(scene), { uploads: new Set() });
  if (!analysis.ok || !analysis.scene) return false;
  if (analysis.warnings > 0) return false;
  const hasPhysics = analysis.scene.objects.some((o) => o.physics !== undefined);
  if (hasPhysics) {
    const baked = bakePhysics(analysis.scene);
    if (!baked.ok || baked.issues.some((i) => i.code === "physics-unstable")) return false;
  }
  return true;
}

export interface GenerateOptions {
  seed?: number;
  /** Check every example by composing and validating it (default true; slower, skipped by tests that only need shapes). */
  check?: boolean;
  /** Only these kinds of scene. */
  kinds?: readonly Kind[];
}

/** Draws `count` examples. The same seed gives the same list. Examples whose scene does not pass are skipped and replaced. */
export function generateExamples(count: number, options: GenerateOptions = {}): Example[] {
  const seed = options.seed ?? 1;
  const out: Example[] = [];
  let k = 0;
  const rand: Rand = () => hash01(seed, k++, 31);
  let guard = 0;
  while (out.length < count && guard++ < count * 6) {
    const kind = options.kinds ? pickFrom(rand, options.kinds) : pickKind(rand);
    const brief = sampleBrief(rand, kind);
    if (options.check !== false && !isUsable(brief)) continue;
    const { prompt, template } = phraseBrief(brief, rand);
    if (prompt === "" || prompt.length > 400) continue;
    out.push({ id: out.length, prompt, brief, template: `${kind}/${template}`, group: `${kind}/${template}|${brief.subjects.map((s) => `${s.noun}${s.count > 1 ? "s" : ""}`).sort().join("+")}|${brief.generators.map((g) => g.kind).join("+")}` });
  }
  return out;
}

function groupHash(group: string): number {
  let h = 2166136261;
  for (let i = 0; i < group.length; i++) {
    h ^= group.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100;
}

/** Holds back about `heldOut` (0 to 1) of the groups: whole subject-and-sentence combinations a model never trains on. */
export function splitExamples(examples: readonly Example[], heldOut = 0.2): { train: Example[]; heldOut: Example[] } {
  const cut = Math.round(heldOut * 100);
  const train: Example[] = [];
  const held: Example[] = [];
  for (const e of examples) (groupHash(e.group) < cut ? held : train).push(e);
  return { train, heldOut: held };
}

/** One JSON object per line: {"prompt": ..., "brief": ...}. Ready for a fine-tuning script. */
export function toJsonl(examples: readonly Example[]): string {
  return examples.map((e) => JSON.stringify({ prompt: e.prompt, brief: e.brief })).join("\n") + (examples.length > 0 ? "\n" : "");
}

/** The look presets that a generated Brief may use, so a test can check the sampler covers all of them. */
export const SAMPLED_LOOKS: readonly LookPresetName[] = Object.keys(LOOK_PRESET_DEFAULTS) as LookPresetName[];
