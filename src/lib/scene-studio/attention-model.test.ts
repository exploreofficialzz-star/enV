import test from "node:test";
import assert from "node:assert/strict";
import * as A from "./attention-model.ts";

const near = (a: number, b: number, eps: number, what = "") => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} vs ${b}`);

test("C1 fixation budget reproduces the dossier's table (0.9, 2.4, 4.5, 5.4, 8.4, 29.4)", () => {
  const expected: Array<[number, number]> = [[0.5, 0.9], [1.0, 2.4], [1.7, 4.5], [2.0, 5.4], [3.0, 8.4], [10, 29.4]];
  for (const [t, n] of expected) near(A.fixationBudget(t), n, 0.06, `t=${t}`);
  assert.equal(A.fixationBudget(0.1), 0, "nothing is seen before the first eye movement");
});

test("C2 cut ceiling: T/3 unrelated cuts (20 for 60 s, 30 for 90 s, 40 for 120 s)", () => {
  assert.deepEqual([60, 90, 120, 30, 2].map(A.maxUnrelatedCuts), [20, 30, 40, 10, 0]);
});

test("C3 habituation: half-life, uses to 40%, response after 5 uses, and rotation for 12 uses", () => {
  const rows: Array<[number, number, number, number]> = [[0.15, 4.6, 6.1, 0.47], [0.3, 2.3, 3.1, 0.22], [0.5, 1.4, 1.8, 0.08]];
  for (const [lambda, half, to40, after5] of rows) {
    near(A.habituationHalfLife(lambda), half, 0.06, `half-life ${lambda}`);
    near(A.usesUntil(0.4, lambda), to40, 0.06, `to 40% ${lambda}`);
    near(A.habituatedResponse(5, lambda), after5, 0.006, `after 5 ${lambda}`);
  }
  assert.equal(A.deviceClassesNeeded(12, 0.3), 4);
  assert.equal(A.deviceClassesNeeded(3, 0.3), 1);
});

test("C4 retention: hazards 0.0615 and 0.0184, 16.6 s extra viewing, and a better hook is worth +17%", () => {
  near(A.hazardBetween(1, 0.65, 3, 10), 0.0615, 0.0001);
  near(A.hazardBetween(0.65, 0.45, 10, 30), 0.0184, 0.0001);
  near(A.expectedViewAfterThree(30), 16.6, 0.06);
  near(A.expectedWatchTime(0.5), 10.5, 0.1);
  near(A.expectedWatchTime(0.6), 12.3, 0.1);
  near(A.expectedWatchTime(0.6) / A.expectedWatchTime(0.5) - 1, 0.17, 0.01);
  assert.ok(A.expectedViewAfterThree(8) < A.expectedViewAfterThree(30));
});

test("C5 foraging: refresh interval tau ln(r0 / r_bar)", () => {
  near(A.refreshInterval(6, 3), 6.6, 0.05);
  near(A.refreshInterval(10, 3), 11.0, 0.05);
  near(A.refreshInterval(6, 2), 4.2, 0.05);
  assert.equal(A.refreshesToHold(30, A.refreshInterval(6, 3)), 4);
  assert.equal(A.refreshesToHold(30, A.refreshInterval(10, 3)), 2);
  // The dossier's table prints 6 for the weaker-hook row; its own formula (30 / 4.16 s) gives 7. We follow the formula.
  assert.equal(A.refreshesToHold(30, A.refreshInterval(6, 2)), 7);
});

test("C6 curiosity and uncertainty", () => {
  near(A.curiosityGain(0.5), 1, 1e-9);
  near(A.curiosityGain(0.2), 0.64, 1e-9);
  near(A.curiosityGain(0.9), 0.36, 1e-9);
  near(A.outcomeUncertainty(0.5), 0.25, 1e-9);
  near(A.outcomeUncertainty(0.25), 0.1875, 1e-9);
  near(A.outcomeUncertainty(0.1), 0.09, 1e-9);
  near(A.outcomeUncertainty(0.35), 0.2275, 1e-9);
  assert.ok(A.inCuriosityWindow(0.5) && A.inCuriosityWindow(0.35) && A.inCuriosityWindow(0.65));
  assert.ok(!A.inCuriosityWindow(0.2) && !A.inCuriosityWindow(0.9));
});

test("C7 Bayesian surprise in bits: 1.97, 0.06, 0.28 and the 7x / 31x readings", () => {
  const twist = A.surpriseBits(0.9, 0.2);
  const hint = A.surpriseBits(0.9, 0.8);
  const weak = A.surpriseBits(0.5, 0.2);
  near(twist, 1.97, 0.01);
  near(hint, 0.06, 0.005);
  near(weak, 0.28, 0.005);
  near(twist / weak, 7, 0.2);
  near(twist / hint, 31, 1.5);
  assert.equal(A.surpriseBits(0.5, 0.5), 0);
  assert.ok(Number.isFinite(A.surpriseBits(0.9999999999, 0)));
});

test("C8 drive and hazard: h = 0.044 / 64.5% at A = 0.5 and h = 0.013 / 87.6% at A = 1.5", () => {
  const h1 = A.hazardFromDrive(0.5);
  const h2 = A.hazardFromDrive(1.5);
  near(h1, 0.044, 0.0005);
  near(A.survivalAt(h1, 10), 0.645, 0.001);
  near(h2, 0.013, 0.0005);
  near(A.survivalAt(h2, 10), 0.876, 0.001);
  const t = { salience: 1, surprise: 0, curiosity: 0.5, emotion: 0.5, face: 1, overload: 0.2, habituation: 0.1, fatigue: 0 };
  near(A.engagementDrive(t), 2.7, 1e-9);
  near(A.engagementDrive(t, { ...A.EQUAL_WEIGHTS, overload: 0 }), 2.9, 1e-9);
});

test("C9 inter-subject correlation: identical viewers give 1, opposite pairs -1, noise near 0; 16 viewers make 120 pairs", () => {
  const wave = Array.from({ length: 40 }, (_v, i) => Math.sin(i / 3));
  near(A.interSubjectCorrelation([wave, wave, wave]), 1, 1e-9);
  near(A.interSubjectCorrelation([wave, wave.map((v) => -v)]), -1, 1e-9);
  assert.equal(A.interSubjectCorrelation([wave]), 0);
  assert.equal(A.interSubjectCorrelation([wave, wave.map(() => 1)]), 0, "a flat signal has no correlation");
  assert.equal((16 * 15) / 2, 120);
});

test("C10 hook test size: about 1,560 / 1,470 / 385 impressions per arm", () => {
  near(A.abSampleSize(0.5, 0.55), 1560, 5);
  near(A.abSampleSize(0.6, 0.65), 1470, 5);
  near(A.abSampleSize(0.5, 0.6), 385, 2);
  assert.equal(A.abSampleSize(0.5, 0.5), Infinity);
});

test("the constants match the dossier", () => {
  near(A.FIXATIONS_PER_SECOND, 3.33, 0.01);
  assert.equal(A.MAX_UNRELATED_CUTS_PER_30S, 10);
  assert.deepEqual(A.BLINK_WINDOW, [0.2, 0.5]);
  assert.equal(A.MIN_PAYLOAD_GAP, 0.6);
  assert.equal(A.MAX_ACTIVE_ENTITIES, 4);
});
