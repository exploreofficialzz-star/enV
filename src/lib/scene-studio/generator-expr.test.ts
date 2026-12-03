import test from "node:test";
import assert from "node:assert/strict";
import { FORMULA_FUNCTIONS, MAX_FORMULA_LENGTH, parseFormula } from "./generator-expr.ts";

const value = (text: string, x = 0): number => {
  const r = parseFormula(text);
  assert.ok(r.ok, `${text}: ${r.ok ? "" : r.reason}`);
  return r.evaluate(x);
};
const near = (a: number, b: number, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const refused = (text: string): string => {
  const r = parseFormula(text);
  assert.ok(!r.ok, `${text} should be refused`);
  return r.ok ? "" : r.reason;
};

test("arithmetic follows the usual order, and brackets change it", () => {
  assert.equal(value("1 + 2 * 3"), 7);
  assert.equal(value("(1 + 2) * 3"), 9);
  assert.equal(value("10 - 4 - 3"), 3); // left to right
  assert.equal(value("100 / 10 / 5"), 2);
  assert.equal(value("2 + 3 * 4 ^ 2"), 50);
  assert.equal(value("x * x", 7), 49);
  assert.equal(value("  X  +  1 ", 4), 5); // spaces and capitals do not matter
  assert.equal(value("1.5 + .5"), 2);
});

test("powers go right to left, and a minus sign binds looser than a power", () => {
  assert.equal(value("2 ^ 3 ^ 2"), 512);
  assert.equal(value("-2 ^ 2"), -4);
  assert.equal(value("(-2) ^ 2"), 4);
  assert.equal(value("2 ^ -1"), 0.5);
  assert.equal(value("- - 3"), 3);
  assert.equal(value("+3"), 3);
  assert.equal(value("x ^ 2 - 3", 3), 6);
});

test("numbers, x, brackets and names next to each other multiply", () => {
  assert.equal(value("2x", 5), 10);
  assert.equal(value("3(x + 1)", 1), 6);
  assert.equal(value("(x + 1)(x - 1)", 4), 15);
  assert.equal(value("x(x + 1)", 2), 6);
  near(value("2pi"), 2 * Math.PI);
  near(value("3sin(x)", Math.PI / 2), 3);
  assert.equal(value("1/2x", 4), 2); // (1/2) · x, left to right
});

test("constants and every function give the right values", () => {
  near(value("pi"), Math.PI);
  near(value("e"), Math.E);
  const expected: Record<string, (v: number) => number> = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign };
  assert.deepEqual([...FORMULA_FUNCTIONS].sort(), Object.keys(expected).sort());
  for (const name of FORMULA_FUNCTIONS) near(value(`${name}(x)`, 0.37), expected[name](0.37));
  near(value("sin(x) / x", 1), Math.sin(1));
  assert.equal(value("log(1000)"), 3);
  near(value("ln(e ^ 2)"), 2);
  assert.equal(value("abs(x - 10)", 4), 6);
});

test("values that are not numbers come out as NaN or Infinity, never as an error", () => {
  assert.ok(Number.isNaN(value("sqrt(x)", -1)));
  assert.equal(value("1 / x", 0), Infinity);
  assert.ok(Number.isNaN(value("ln(x)", -5)));
  assert.ok(Number.isNaN(value("0 / 0")));
});

test("a bad formula is refused with a reason in plain words", () => {
  assert.match(refused(""), /empty/);
  assert.match(refused("   "), /empty/);
  assert.match(refused("x +"), /ends too soon/);
  assert.match(refused("(x + 1"), /never closed/);
  assert.match(refused("x + 1)"), /no matching/);
  assert.match(refused("sin(x"), /never closed/);
  assert.match(refused("sin x"), /needs brackets/);
  assert.match(refused("foo(x)"), /"foo" is not known/);
  assert.match(refused("y + 1"), /"y" is not known/);
  assert.match(refused("2 3"), /next to each other/);
  assert.match(refused("x $ 2"), /character "\$"/);
  assert.match(refused("* 3"), /not expected/);
  assert.match(refused("x".repeat(MAX_FORMULA_LENGTH + 1)), /longer than/);
  assert.match(refused("(".repeat(30) + "x" + ")".repeat(30)), /too many brackets/);
});

test("it is not code: names that code could use are just unknown, and nothing but arithmetic runs", () => {
  for (const evil of ["constructor", "__proto__", "process", "require('fs')", "alert(1)", "globalThis", "x; y", "x = 1", "x ? 1 : 2", "`x`", "{}", "[1]", "toString(x)", "hasOwnProperty(x)", "valueOf"]) {
    refused(evil);
  }
  assert.match(refused("constructor(x)"), /not known/);
  assert.match(refused("toString(x)"), /not known/);
});

test("the same formula gives the same numbers every time", () => {
  const f = parseFormula("sin(x) * x ^ 2 / (1 + abs(x))");
  assert.ok(f.ok);
  const a = [-3, -0.5, 0, 1.25, 8].map(f.evaluate);
  const b = [-3, -0.5, 0, 1.25, 8].map(f.evaluate);
  assert.deepEqual(a, b);
});
