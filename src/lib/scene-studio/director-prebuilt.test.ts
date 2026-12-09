import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateExamples, splitExamples, toJsonl } from "./director-data.ts";
import { HAND_WRITTEN } from "./director-eval.ts";
import { briefGuide } from "./director.ts";

// training/director/prebuilt/ is the training data made ahead of time (seed 1, 5000 examples, the defaults of
// `npm run make:director-data`) so a GPU notebook needs neither node nor this project. If the Director's plan (the Brief), its
// words or the generator change and this copy does not, a model would be trained on out-of-date answers without anyone noticing.
const folder = new URL("../../../training/director/prebuilt/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, folder), "utf8");
const FIX = "Run `npm run make:director-data -- --out training/director/prebuilt`, delete report.json from that folder, rebuild the kit (`python3 training/tools/make_kit.py`) and say the old training run no longer matches.";

// The generator draws its examples one after another, so the first 300 are the start of the 5000 (the split into training and
// held-out keeps their order). Checking those 300 takes about 3 s; regenerating all 5000 takes about 45 s, so that is opt-in:
//   FULL_PREBUILT_CHECK=1 npm run -s test:scene-studio
const lines = (text: string) => text.split("\n").filter((l) => l.trim() !== "");
const full = process.env.FULL_PREBUILT_CHECK === "1";

test(`the pre-built training data is what the generator makes now (${full ? "all 5000 examples" : "the first 300; FULL_PREBUILT_CHECK=1 checks all 5000"})`, () => {
  const { train, heldOut } = splitExamples(generateExamples(full ? 5000 : 300, { seed: 1 }), 0.2);
  const trainLines = lines(toJsonl(train));
  const heldLines = lines(toJsonl(heldOut));
  assert.equal(trainLines.length > 150, true);
  assert.deepEqual(lines(read("train.jsonl")).slice(0, trainLines.length), trainLines, `train.jsonl is out of date. ${FIX}`);
  assert.deepEqual(lines(read("heldout.jsonl")).slice(0, heldLines.length), heldLines, `heldout.jsonl is out of date. ${FIX}`);
  if (full) {
    assert.equal(lines(read("train.jsonl")).length, trainLines.length, "train.jsonl has a different number of examples");
    assert.equal(lines(read("heldout.jsonl")).length, heldLines.length, "heldout.jsonl has a different number of examples");
  }
});

test("the pre-built guide (the system message) and hand-written set are what the Director has now", () => {
  assert.ok(briefGuide().includes('"voice"?: female|male|british female'), "the Director guide must describe per-speaker voice choices");
  assert.equal(read("brief-guide.txt"), `${briefGuide()}\n`, `brief-guide.txt is out of date. ${FIX}`);
  const handWritten = HAND_WRITTEN.map((h) => JSON.stringify({ prompt: h.prompt, expect: h.expect, check: h.check })).join("\n") + "\n";
  assert.equal(read("hand-written.jsonl"), handWritten, `hand-written.jsonl is out of date. ${FIX}`);
});

test("no sentence is both in training and in the held-out file (the leak check, on the committed copy)", () => {
  const prompts = (name: string) => read(name).split("\n").filter((l) => l.trim() !== "").map((l) => (JSON.parse(l) as { prompt: string }).prompt);
  const trained = new Set(prompts("train.jsonl"));
  const leaked = prompts("heldout.jsonl").filter((p) => trained.has(p));
  assert.deepEqual(leaked.slice(0, 5), []);
});
