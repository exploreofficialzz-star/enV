// Scores what a trained Director model said, next to the built-in rules, on the same descriptions.
//
//   node --experimental-strip-types scripts/eval-director-predictions.mjs \
//     --hand director-data/hand-written.jsonl --hand-predictions training/runs/v1/hand-predictions.jsonl \
//     [--real training/director/build/real-heldout.jsonl --real-predictions training/runs/v1/real-predictions.jsonl] \
//     [--generated training/director/build/heldout.jsonl --generated-predictions training/runs/v1/heldout-predictions.jsonl] \
//     [--report training/runs/v1/report.json] [--gate]
//
//   node --experimental-strip-types scripts/eval-director-predictions.mjs --self-test
//     checks the whole path with the built-in rules standing in for the model (no model needed).
//
// A predictions file has one {"prompt": ..., "raw": "<what the model said>"} per line (training/director/predict.py writes it).
// With --gate the exit code is 1 unless the model earned its place (see modelEarnsItsPlace in director-predictions.ts).
import { readFileSync, writeFileSync } from "node:fs";
import { modelEarnsItsPlace, rulesAsPredictions, scorePredictions } from "../src/lib/scene-studio/director-predictions.ts";
import { HAND_WRITTEN } from "../src/lib/scene-studio/director-eval.ts";

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] !== undefined ? args[at + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);
const lines = (path) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l, i) => {
      try {
        return JSON.parse(l);
      } catch {
        throw new Error(`${path}:${i + 1} is not valid JSON`);
      }
    });
const predictionsOf = (path) => new Map(lines(path).filter((r) => typeof r.prompt === "string").map((r) => [r.prompt, typeof r.raw === "string" ? r.raw : ""]));
const pct = (x) => `${(x * 100).toFixed(1)}%`;

const handCases = flag("self-test") || !option("hand") ? HAND_WRITTEN.map((h) => ({ prompt: h.prompt, expect: h.expect, check: h.check })) : lines(option("hand")).map((h) => ({ prompt: h.prompt, expect: h.expect ?? {}, check: h.check }));
const generatedCases = option("generated") ? lines(option("generated")).map((r) => ({ prompt: r.prompt, expect: r.brief })) : undefined;
const realCases = option("real") ? lines(option("real")).map((r) => ({ prompt: r.prompt, expect: r.brief })) : undefined;

const sets = [["hand-written", handCases, option("hand-predictions"), "hand"]];
if (realCases) sets.push(["real writing", realCases, option("real-predictions"), "real"]);
if (generatedCases) sets.push(["generated (tidy)", generatedCases, option("generated-predictions"), "generated"]);

const model = {};
const rules = {};
for (const [label, cases, predFile, key] of sets) {
  if (!flag("self-test") && !predFile) {
    console.error(`Missing --${key}-predictions for the ${label} set.`);
    process.exit(2);
  }
  rules[key] = await scorePredictions(rulesAsPredictions(cases), cases);
  model[key] = await scorePredictions(flag("self-test") ? rulesAsPredictions(cases) : predictionsOf(predFile), cases);
  const m = model[key];
  const r = rules[key];
  console.log(`\n${label} (${cases.length} descriptions)`);
  console.log(`  model alone      JSON ${pct(m.jsonValid)}  usable Brief ${pct(m.briefValid)}  exact ${pct(m.exact)}   missing ${m.missing}`);
  console.log(`  built-in rules   exact ${pct(r.exact)}`);
  console.log(`  through Director valid ${pct(m.throughDirector.valid)}  model's own answer used ${pct(m.throughDirector.usedModel)}  fell back to rules ${pct(m.throughDirector.fellBack)}`);
  for (const f of m.failures.slice(0, 5)) console.log(`    wrong: ${JSON.stringify(f.prompt)} -> ${f.wrong.join(", ")}`);
}

const gate = modelEarnsItsPlace({ model, rules });
console.log(`\nVerdict: ${gate.better ? "BETTER than the rules on real writing" : gate.pass ? "as good as the rules, not shown to be better" : "NOT good enough yet"}`);
for (const reason of gate.reasons) console.log(`  - ${reason}`);
if (!flag("self-test")) console.log("\nA model is only worth shipping if it is better on real writing. Generated sentences are tidier than people's own.");
if (option("report")) writeFileSync(option("report"), JSON.stringify({ model, rules, gate }, null, 2));
if (flag("gate") && !gate.pass) process.exit(1);
