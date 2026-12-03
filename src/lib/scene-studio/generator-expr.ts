/**
 * A small, safe reader for maths formulas in x, such as "x^2 - 3", "sin(x) / x" or "2(x + 1)", used by the graph
 * generator. It is NOT code: the text is split into numbers, operators and a short list of known names and turned into a
 * plain tree of arithmetic. Nothing is ever evaluated as a program, so a pasted formula cannot do anything but add,
 * multiply and call the maths functions listed here. Kotlin and Swift read the same grammar
 * (apps/shared/scene-studio/generator-vectors.json holds formulas and their values).
 *
 *   formula  := term  (("+" | "-") term)*
 *   term     := signed (("*" | "/" | <nothing>) signed)*     "2x", "3(x+1)" and "(x+1)(x-1)" multiply
 *   signed   := ("-" | "+") signed | power
 *   power    := atom ("^" signed)?                           right to left: 2^3^2 = 2^9, and -x^2 = -(x^2)
 *   atom     := number | "x" | "pi" | "e" | name "(" formula ")" | "(" formula ")"
 *
 * Names: sin cos tan asin acos atan sqrt abs exp ln (natural log) log (base 10) floor ceil round sign.
 * Angles are in radians. A value that is not a number (sqrt(-1), 1/0) comes out as NaN or Infinity; the plot leaves it out.
 */

export const MAX_FORMULA_LENGTH = 80;
const MAX_DEPTH = 24;

const FUNCTIONS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

/** The names a formula may use, for messages. */
export const FORMULA_FUNCTIONS: readonly string[] = Object.keys(FUNCTIONS);

/** `evaluate(x)` for a formula in x; formulas read with `allowY` also take `evaluate(x, y)` (y is 0 when not given). */
export type ParsedFormula = { ok: true; evaluate: (x: number, y?: number) => number } | { ok: false; reason: string };

type Token = { kind: "num"; value: number } | { kind: "name"; name: string } | { kind: "op"; op: string };
type Node = (x: number, y: number) => number;

class FormulaError extends Error {}

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === " " || c === "\t") {
      i++;
    } else if ((c >= "0" && c <= "9") || c === ".") {
      const m = /^(?:\d+\.?\d*|\.\d+)/.exec(text.slice(i));
      if (!m) throw new FormulaError(`"${c}" is not a number`);
      out.push({ kind: "num", value: Number(m[0]) });
      i += m[0].length;
    } else if (c >= "a" && c <= "z") {
      const m = /^[a-z]+/.exec(text.slice(i))!;
      out.push({ kind: "name", name: m[0] });
      i += m[0].length;
    } else if ("+-*/^()".includes(c)) {
      out.push({ kind: "op", op: c });
      i++;
    } else {
      throw new FormulaError(`the character "${c}" cannot be used (use numbers, x, + - * / ^, brackets and the names ${FORMULA_FUNCTIONS.join(", ")})`);
    }
  }
  return out;
}

/** Reads a formula. Never throws. With `allowY` the name y can be used as well (for surfaces z = f(x, y)); without it y is not known, as before. */
export function parseFormula(source: string, allowY = false): ParsedFormula {
  const text = source.trim().toLowerCase();
  if (text === "") return { ok: false, reason: "the formula is empty" };
  if (text.length > MAX_FORMULA_LENGTH) return { ok: false, reason: `the formula is longer than ${MAX_FORMULA_LENGTH} characters` };
  try {
    const tokens = tokenize(text);
    let at = 0;
    const peek = (): Token | undefined => tokens[at];
    const isOp = (t: Token | undefined, op: string): boolean => t !== undefined && t.kind === "op" && t.op === op;

    const formula = (depth: number): Node => {
      if (depth > MAX_DEPTH) throw new FormulaError("the formula has too many brackets inside each other");
      let left = term(depth);
      for (let t = peek(); isOp(t, "+") || isOp(t, "-"); t = peek()) {
        at++;
        const right = term(depth);
        const l = left;
        left = t!.kind === "op" && t!.op === "+" ? (x, y) => l(x, y) + right(x, y) : (x, y) => l(x, y) - right(x, y);
      }
      return left;
    };

    // does the next token start a factor (so that "2x" and "3(x+1)" multiply without a sign)?
    const startsFactor = (t: Token | undefined): boolean => t !== undefined && (t.kind === "name" || (t.kind === "op" && t.op === "("));

    const term = (depth: number): Node => {
      let left = signed(depth);
      for (;;) {
        const t = peek();
        if (isOp(t, "*") || isOp(t, "/")) {
          at++;
          const right = signed(depth);
          const l = left;
          left = isOp(t, "*") ? (x, y) => l(x, y) * right(x, y) : (x, y) => l(x, y) / right(x, y);
        } else if (startsFactor(t)) {
          const right = signed(depth);
          const l = left;
          left = (x, y) => l(x, y) * right(x, y);
        } else {
          return left;
        }
      }
    };

    const signed = (depth: number): Node => {
      const t = peek();
      if (isOp(t, "-")) {
        at++;
        const inner = signed(depth);
        return (x, y) => -inner(x, y);
      }
      if (isOp(t, "+")) {
        at++;
        return signed(depth);
      }
      return power(depth);
    };

    const power = (depth: number): Node => {
      const base = atom(depth);
      if (isOp(peek(), "^")) {
        at++;
        const exponent = signed(depth);
        return (x, y) => Math.pow(base(x, y), exponent(x, y));
      }
      return base;
    };

    const atom = (depth: number): Node => {
      const t = peek();
      if (t === undefined) throw new FormulaError("the formula ends too soon");
      at++;
      if (t.kind === "num") {
        const v = t.value;
        return () => v;
      }
      if (t.kind === "op") {
        if (t.op === "(") {
          const inner = formula(depth + 1);
          if (!isOp(peek(), ")")) throw new FormulaError('a bracket "(" is never closed');
          at++;
          return inner;
        }
        throw new FormulaError(`"${t.op}" is not expected here`);
      }
      if (t.name === "x") return (x) => x;
      if (allowY && t.name === "y") return (_x, y) => y;
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, t.name)) {
        const constant = CONSTANTS[t.name];
        return () => constant;
      }
      const fn = Object.prototype.hasOwnProperty.call(FUNCTIONS, t.name) ? FUNCTIONS[t.name] : undefined;
      if (fn === undefined) throw new FormulaError(`"${t.name}" is not known (the names are ${allowY ? "x, y" : "x"}, pi, e and ${FORMULA_FUNCTIONS.join(", ")})`);
      if (!isOp(peek(), "(")) throw new FormulaError(`"${t.name}" needs brackets after it, like ${t.name}(x)`);
      at++;
      const inner = formula(depth + 1);
      if (!isOp(peek(), ")")) throw new FormulaError(`the bracket after "${t.name}" is never closed`);
      at++;
      return (x, y) => fn(inner(x, y));
    };

    const root = formula(0);
    if (at < tokens.length) {
      const t = tokens[at];
      throw new FormulaError(t.kind === "op" && t.op === ")" ? 'a bracket ")" has no matching "("' : "two numbers are next to each other with nothing between them");
    }
    return { ok: true, evaluate: (x, y = 0) => root(x, y) };
  } catch (error) {
    if (error instanceof FormulaError) return { ok: false, reason: error.message };
    return { ok: false, reason: "the formula could not be read" };
  }
}
