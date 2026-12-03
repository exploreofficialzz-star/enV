/**
 * Scores what a trained model said, and decides whether it earned its place next to the written rules.
 *
 * A trained model (training/director/) writes a Brief as JSON text for each description. This file reads that text the same way
 * `directSceneWithModel` does, and reports two things for every case:
 *   - "model alone": the Brief it wrote, with no fallback and no repair, compared field by field with the right answer
 *   - "through the Director": what a person would actually get once the Director has checked the answer and, when the model's
 *     answer is unusable, fallen back to the rules
 * The built-in rules are scored the same way (their own Brief written out as text and read back), so the two are directly
 * comparable and the comparison cannot be flattered by a different code path.
 *
 * The gate (`modelEarnsItsPlace`) is deliberately about real writing: generated sentences are tidier than anything a person types,
 * and the rules already read them perfectly, so a model that only matches the rules on generated text has shown nothing.
 */
import type { Brief } from "./director-brief.ts";
import { checkBrief } from "./director-brief.ts";
import { directScene, directSceneWithModel, extractJson, hasContent } from "./director.ts";
import { compareBriefs, FIELDS } from "./director-eval.ts";
import type { Field } from "./director-eval.ts";

export interface PredictionCase {
  prompt: string;
  /** The parts of the right answer that are known. */
  expect: Partial<Brief>;
  /** Only these parts must match (the hand-written cases list them). Default: all of them. */
  check?: readonly Field[];
}

export interface PredictionScore {
  total: number;
  /** Cases the predictions file had no answer for (counted as wrong). */
  missing: number;
  /** The answer contains a JSON object. */
  jsonValid: number;
  /** ... and it is a usable Brief (passes `checkBrief` with no errors and shows something). */
  briefValid: number;
  /** Model alone: every part that must match, matches. */
  exact: number;
  fields: Record<Field, number>;
  /** What a person gets after the Director's own checks and its fallback to the rules. */
  throughDirector: { valid: number; usedModel: number; fellBack: number };
  /** The first few that were wrong, to look at. */
  failures: Array<{ prompt: string; wrong: string[] }>;
}

export interface ScoreOptions {
  /** How many failures to keep (default 10). */
  keep?: number;
}

export async function scorePredictions(predictions: ReadonlyMap<string, string>, cases: readonly PredictionCase[], options: ScoreOptions = {}): Promise<PredictionScore> {
  const fields = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;
  const failures: PredictionScore["failures"] = [];
  let missing = 0;
  let jsonValid = 0;
  let briefValid = 0;
  let exact = 0;
  let valid = 0;
  let usedModel = 0;
  let fellBack = 0;
  for (const c of cases) {
    const raw = predictions.get(c.prompt);
    const wrong: string[] = [];
    if (raw === undefined) {
      missing++;
      wrong.push("no answer");
    } else {
      const json = extractJson(raw);
      if (json !== undefined) jsonValid++;
      else wrong.push("no JSON object");
      const checked = checkBrief(json === undefined ? null : json);
      const usable = json !== undefined && !checked.issues.some((i) => i.severity === "error") && hasContent(checked.brief);
      if (usable) briefValid++;
      else if (json !== undefined) wrong.push("not a usable Brief");
      const cmp = usable ? compareBriefs(c.expect, checked.brief, c.check) : undefined;
      for (const f of FIELDS) if (cmp?.[f] ?? false) fields[f]++;
      const bad = cmp ? FIELDS.filter((f) => !cmp[f]) : [];
      if (usable && bad.length === 0) exact++;
      else if (usable) wrong.push(...bad);
    }
    // what a person would get
    const model = { name: "trained", proposeBrief: (): string => raw ?? "" };
    const out = raw === undefined ? directScene(c.prompt) : await directSceneWithModel(c.prompt, model);
    if (out.ok) valid++;
    if (raw !== undefined && out.source === "model") usedModel++;
    else fellBack++;
    if (wrong.length > 0 && failures.length < (options.keep ?? 10)) failures.push({ prompt: c.prompt, wrong });
  }
  const n = Math.max(1, cases.length);
  for (const f of FIELDS) fields[f] /= n;
  return { total: cases.length, missing, jsonValid: jsonValid / n, briefValid: briefValid / n, exact: exact / n, fields, throughDirector: { valid: valid / n, usedModel: usedModel / n, fellBack: fellBack / n }, failures };
}

/** The built-in rules' own answers, written as text, so they can be scored by the same code as a model. */
export function rulesAsPredictions(cases: readonly PredictionCase[]): Map<string, string> {
  return new Map(cases.map((c) => [c.prompt, JSON.stringify(directScene(c.prompt).brief)]));
}

export interface GateInput {
  model: { real?: PredictionScore; hand: PredictionScore; generated?: PredictionScore };
  rules: { real?: PredictionScore; hand: PredictionScore; generated?: PredictionScore };
}

export interface GateResult {
  /** Safe to offer as an option next to the rules. */
  pass: boolean;
  /** Clearly better than the rules on real writing: the only reason to ship a model. */
  better: boolean;
  reasons: string[];
}

/**
 * A model earns its place when, on writing it never saw:
 *   1. it produces a JSON Brief nearly every time (99% or more), and
 *   2. on the hand-written descriptions it is at least as exact as the rules, and
 *   3. on real writing from people (when that file exists) it is at least as exact as the rules.
 * It is `better` only when it beats the rules on real writing by at least 2 points. Without a real-writing file it cannot be
 * `better`: the generated sentences cannot show it.
 */
export function modelEarnsItsPlace(input: GateInput): GateResult {
  const reasons: string[] = [];
  const { model, rules } = input;
  const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;
  let pass = true;
  const tests = [model.hand, ...(model.real ? [model.real] : [])];
  for (const t of tests) {
    if (t.jsonValid < 0.99) {
      pass = false;
      reasons.push(`Only ${pct(t.jsonValid)} of answers had a JSON object (needs 99%).`);
    }
  }
  if (model.hand.exact + 1e-9 < rules.hand.exact) {
    pass = false;
    reasons.push(`On the hand-written descriptions the model is ${pct(model.hand.exact)} exact and the rules ${pct(rules.hand.exact)}.`);
  } else reasons.push(`Hand-written: model ${pct(model.hand.exact)}, rules ${pct(rules.hand.exact)}.`);
  let better = false;
  if (model.real && rules.real) {
    if (model.real.exact + 1e-9 < rules.real.exact) {
      pass = false;
      reasons.push(`On real writing the model is ${pct(model.real.exact)} exact and the rules ${pct(rules.real.exact)}.`);
    } else {
      reasons.push(`Real writing: model ${pct(model.real.exact)}, rules ${pct(rules.real.exact)}.`);
      better = pass && model.real.exact >= rules.real.exact + 0.02;
    }
  } else reasons.push("No real-writing file was given, so the model cannot be shown to be better than the rules (generated sentences are too tidy to show it).");
  return { pass, better: pass && better, reasons };
}
