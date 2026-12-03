import test from "node:test";
import assert from "node:assert/strict";
import { directScene } from "./director.ts";
import { HAND_WRITTEN } from "./director-eval.ts";
import { modelEarnsItsPlace, rulesAsPredictions, scorePredictions } from "./director-predictions.ts";
import type { PredictionCase, PredictionScore } from "./director-predictions.ts";

const hand: PredictionCase[] = HAND_WRITTEN.map((h) => ({ prompt: h.prompt, expect: h.expect, check: h.check }));

test("the rules, written as text and scored by the same code, get all 12 hand-written cases right", async () => {
  const s = await scorePredictions(rulesAsPredictions(hand), hand);
  assert.equal(s.total, 12);
  assert.equal(s.jsonValid, 1);
  assert.equal(s.briefValid, 1);
  assert.equal(s.exact, 1);
  assert.equal(s.missing, 0);
  assert.equal(s.throughDirector.valid, 1);
  assert.equal(s.throughDirector.usedModel, 1);
  assert.deepEqual(s.failures, []);
});

test("a wrong look is found, named, and costs exactly one case", async () => {
  const p = rulesAsPredictions(hand);
  const first = hand[0].prompt;
  const brief = JSON.parse(p.get(first)!);
  brief.look = "ink";
  p.set(first, JSON.stringify(brief));
  const s = await scorePredictions(p, hand);
  assert.equal(s.exact, 11 / 12);
  assert.equal(s.failures.length, 1);
  assert.deepEqual(s.failures[0].wrong, ["look"]);
  assert.ok(s.fields.look < 1 && s.fields.subjects === 1);
});

test("text with no JSON, and JSON that is not a usable Brief, are told apart; both fall back to the rules for the person", async () => {
  const p = rulesAsPredictions(hand);
  p.set(hand[0].prompt, "I think the user wants a girl and a dog.");
  p.set(hand[1].prompt, '{"subjects": "lots of people"}');
  const s = await scorePredictions(p, hand);
  assert.equal(s.total, 12);
  assert.ok(Math.abs(s.jsonValid - 11 / 12) < 1e-9);
  assert.ok(s.briefValid <= 10 / 12 + 1e-9);
  assert.ok(Math.abs(s.exact - 10 / 12) < 1e-9);
  assert.equal(s.throughDirector.valid, 1, "the person still gets a scene");
  assert.ok(s.throughDirector.fellBack > 0 && s.throughDirector.usedModel < 1);
  const why = s.failures.map((f) => f.wrong.join(","));
  assert.ok(why.some((w) => w.includes("no JSON object")));
  assert.ok(why.some((w) => w.includes("not a usable Brief")));
});

test("a case with no answer is counted wrong, and the person still gets the rules' scene", async () => {
  const p = rulesAsPredictions(hand);
  p.delete(hand[2].prompt);
  const s = await scorePredictions(p, hand);
  assert.equal(s.missing, 1);
  assert.ok(Math.abs(s.exact - 11 / 12) < 1e-9);
  assert.equal(s.throughDirector.valid, 1);
});

test("JSON inside a code fence or after chatter is still read, like the Director reads it", async () => {
  const p = rulesAsPredictions(hand);
  p.set(hand[0].prompt, "Sure! Here is the plan:\n```json\n" + p.get(hand[0].prompt) + "\n```");
  const s = await scorePredictions(p, hand);
  assert.equal(s.exact, 1);
});

const score = (exact: number, jsonValid = 1): PredictionScore => ({
  total: 100,
  missing: 0,
  jsonValid,
  briefValid: jsonValid,
  exact,
  fields: {} as PredictionScore["fields"],
  throughDirector: { valid: 1, usedModel: 1, fellBack: 0 },
  failures: [],
});

test("gate: a model that only matches the rules, with no real writing to test on, passes but is not better", () => {
  const g = modelEarnsItsPlace({ model: { hand: score(1) }, rules: { hand: score(1) } });
  assert.equal(g.pass, true);
  assert.equal(g.better, false);
  assert.ok(g.reasons.some((r) => r.includes("cannot be shown to be better")));
});

test("gate: beating the rules by 2 points or more on real writing makes it better; 1 point does not", () => {
  const rules = { hand: score(1), real: score(0.7) };
  assert.equal(modelEarnsItsPlace({ model: { hand: score(1), real: score(0.9) }, rules }).better, true);
  const near = modelEarnsItsPlace({ model: { hand: score(1), real: score(0.71) }, rules });
  assert.equal(near.pass, true);
  assert.equal(near.better, false);
});

test("gate: worse than the rules on real writing, worse on hand-written, or answering without JSON all fail", () => {
  const rules = { hand: score(1), real: score(0.7) };
  assert.equal(modelEarnsItsPlace({ model: { hand: score(1), real: score(0.6) }, rules }).pass, false);
  assert.equal(modelEarnsItsPlace({ model: { hand: score(0.9), real: score(0.95) }, rules }).pass, false);
  const noJson = modelEarnsItsPlace({ model: { hand: score(1, 0.95), real: score(0.95) }, rules });
  assert.equal(noJson.pass, false);
  assert.ok(noJson.reasons.some((r) => r.includes("JSON")));
});

test("the rules are deterministic, so the baseline never moves between runs", async () => {
  const a = await scorePredictions(rulesAsPredictions(hand), hand);
  const b = await scorePredictions(rulesAsPredictions(hand), hand);
  assert.deepEqual(a, b);
  assert.equal(directScene(hand[0].prompt).text, directScene(hand[0].prompt).text);
});
