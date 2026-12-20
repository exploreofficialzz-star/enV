import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateReadabilityMetrics } from "./accessibility-text.ts";

test("empty or non-English-only input has no English readability estimate", () => {
  assert.equal(calculateReadabilityMetrics("   "), null);
  assert.equal(calculateReadabilityMetrics("你好世界"), null);
});

test("readability metrics report Flesch, Flesch-Kincaid and the approximate Gunning Fog estimate", () => {
  const result = calculateReadabilityMetrics("The cat sat on the mat.");
  assert.ok(result);
  assert.equal(result.words, 6);
  assert.equal(result.sentences, 1);
  assert.equal(result.syllables, 6);
  assert.equal(result.complexWords, 0);
  assert.equal(result.gunningFog, 2.4);
  assert.ok(Number.isFinite(result.ease));
  assert.ok(Number.isFinite(result.grade));
});

test("Gunning Fog estimate increases when the sample contains more estimated complex words", () => {
  const simple = calculateReadabilityMetrics("The cat sat on the mat.");
  const complex = calculateReadabilityMetrics(
    "Organizational accessibility considerations require comprehensive documentation."
  );
  assert.ok(simple && complex);
  assert.ok(complex.complexWords > simple.complexWords);
  assert.ok(complex.gunningFog > simple.gunningFog);
});

test("sentence counting and estimates remain finite for multi-sentence text", () => {
  const result = calculateReadabilityMetrics(
    "Clear labels help people use forms. Useful error messages explain how to recover."
  );
  assert.ok(result);
  assert.equal(result.sentences, 2);
  assert.ok(result.words > 10);
  assert.ok(Number.isFinite(result.gunningFog));
});
