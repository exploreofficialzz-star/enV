// Writes training data for a Scene Studio Director model, made on this machine with no network:
//   director-data/train.jsonl     one {"prompt": ..., "brief": ...} per line
//   director-data/heldout.jsonl   the same, for subject-and-sentence combinations the training file never shows
//   director-data/report.json     how the built-in rules score on the held-out half
//   director-data/brief-guide.txt the Brief language written out for a model (the system prompt a trained model is given)
//   director-data/hand-written.jsonl  the hand-written descriptions with the parts that must be right (the fairer test)
// Usage: node --experimental-strip-types scripts/make-director-data.mjs [--count 5000] [--seed 1] [--out director-data]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateExamples, splitExamples, toJsonl } from "../src/lib/scene-studio/director-data.ts";
import { evaluateDirector, evaluateHandWritten, HAND_WRITTEN } from "../src/lib/scene-studio/director-eval.ts";
import { briefGuide, directScene } from "../src/lib/scene-studio/director.ts";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] !== undefined ? args[at + 1] : fallback;
};
const count = Math.max(10, Math.min(100000, Number(option("count", 5000)) || 5000));
const seed = Number(option("seed", 1)) || 1;
const out = option("out", "director-data");

const examples = generateExamples(count, { seed });
const { train, heldOut } = splitExamples(examples, 0.2);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "train.jsonl"), toJsonl(train));
writeFileSync(join(out, "heldout.jsonl"), toJsonl(heldOut));
writeFileSync(join(out, "brief-guide.txt"), `${briefGuide()}\n`);
writeFileSync(join(out, "hand-written.jsonl"), HAND_WRITTEN.map((h) => JSON.stringify({ prompt: h.prompt, expect: h.expect, check: h.check })).join("\n") + "\n");
const rules = await evaluateDirector((p) => directScene(p), heldOut);
const hand = await evaluateHandWritten((p) => directScene(p));
writeFileSync(join(out, "report.json"), JSON.stringify({ seed, count: examples.length, train: train.length, heldOut: heldOut.length, builtInRulesOnHeldOut: { ...rules, failures: rules.failures.slice(0, 5) }, handWritten: { right: hand.right, total: hand.total, failures: hand.failures } }, null, 2));
console.log(`Wrote ${train.length} training and ${heldOut.length} held-out examples to ${out}/.`);
console.log(`Built-in rules on the held-out half: ${(rules.valid * 100).toFixed(1)}% valid scenes, ${(rules.brief * 100).toFixed(1)}% exact plans. Hand-written: ${hand.right}/${hand.total}.`);
for (const failure of hand.failures) console.log(`Hand-written mismatch: ${JSON.stringify(failure)}`);
console.log("No model was trained. This is the data a model would train on, and the bar it has to beat on these tidy generated sentences (real writing is harder).");
