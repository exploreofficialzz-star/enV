import test from "node:test";
import assert from "node:assert/strict";
import { CLOSED_MOUTH, MOUTH_BLEND_SECONDS, MOUTH_SHAPES, VISEMES, estimateVisemes, isViseme, mouthAt, mouthsAt, parseViseme, speakerForObject, visemesForWord } from "./lip-sync.ts";
import type { VisemeEvent } from "./lip-sync.ts";
import { estimateSpokenLines } from "./captions.ts";

test("every viseme has a mouth shape inside 0 to 1, lips closed for P/B/M and open widest for aa", () => {
  assert.equal(VISEMES.length, 15);
  for (const v of VISEMES) {
    const s = MOUTH_SHAPES[v];
    assert.ok(s.open >= 0 && s.open <= 1 && s.wide >= 0 && s.wide <= 1, v);
  }
  assert.equal(MOUTH_SHAPES.PP.open, 0);
  assert.equal(MOUTH_SHAPES.sil.open, 0);
  assert.equal(Math.max(...VISEMES.map((v) => MOUTH_SHAPES[v].open)), MOUTH_SHAPES.aa.open);
  assert.ok(MOUTH_SHAPES.O.wide < MOUTH_SHAPES.I.wide, "round O is narrower than a spread I");
});

test("viseme names and Oculus numbers are read; anything else is refused", () => {
  assert.equal(parseViseme("aa"), "aa");
  assert.equal(parseViseme("AA"), "aa");
  assert.equal(parseViseme(0), "sil");
  assert.equal(parseViseme(10), "aa");
  assert.equal(parseViseme(14), "U");
  assert.equal(parseViseme(15), null);
  assert.equal(parseViseme(-1), null);
  assert.equal(parseViseme(1.5), null);
  assert.equal(parseViseme("banana"), null);
  assert.equal(parseViseme(undefined), null);
  assert.equal(isViseme("PP"), true);
  assert.equal(isViseme("pp"), false);
});

test("letters become mouth shapes: closed lips on m, open jaw on a, rounded on oo", () => {
  const names = (w: string) => visemesForWord(w).map((p) => p.viseme);
  assert.deepEqual(names("map"), ["PP", "aa", "PP"]);
  assert.deepEqual(names("food"), ["FF", "U", "DD"]);
  assert.deepEqual(names("the"), ["TH", "E"]);
  assert.deepEqual(names("ship"), ["CH", "I", "PP"]);
  assert.deepEqual(names("cent"), ["SS", "E", "nn", "DD"]);
  assert.deepEqual(names("cat"), ["kk", "aa", "DD"]);
  assert.deepEqual(names("!!!"), []);
  // vowels hold longer than consonants
  const [p, a] = visemesForWord("pa");
  assert.ok(a.weight > p.weight);
});

test("estimated mouths cover each word and leave gaps closed between words", () => {
  const lines = estimateSpokenLines([{ speaker: "ana", text: "Hello there", start: 1 }]);
  const track = estimateVisemes(lines);
  const events = track.ana;
  assert.ok(events.length > 4);
  for (let i = 1; i < events.length; i++) assert.ok(events[i].start >= events[i - 1].start);
  const first = lines[0].words[0];
  assert.ok(Math.abs(events[0].start - first.start) < 1e-9);
  // inside the first word the mouth is moving, well before the line starts it is closed
  assert.deepEqual(mouthAt(events, 0), CLOSED_MOUTH);
  let max = 0;
  for (let t = first.start; t < first.end; t += 0.01) max = Math.max(max, mouthAt(events, t).open);
  assert.ok(max > 0.3, `the mouth opens during "Hello" (max ${max})`);
  // long after the line it is closed again
  assert.deepEqual(mouthAt(events, 60), CLOSED_MOUTH);
});

test("the mouth blends between shapes instead of jumping", () => {
  const events: VisemeEvent[] = [
    { viseme: "PP", start: 0, end: 0.2 },
    { viseme: "aa", start: 0.2, end: 0.4 },
  ];
  const at = (t: number) => mouthAt(events, t).open;
  assert.equal(at(0.2), MOUTH_SHAPES.PP.open); // the instant the next shape starts, the old one is still held
  assert.ok(at(0.2 + MOUTH_BLEND_SECONDS / 2) > 0.4 && at(0.2 + MOUTH_BLEND_SECONDS / 2) < MOUTH_SHAPES.aa.open);
  assert.ok(Math.abs(at(0.2 + MOUTH_BLEND_SECONDS + 1e-9) - MOUTH_SHAPES.aa.open) < 1e-6);
  // after the last event it eases closed
  const mid = at(0.4 + MOUTH_BLEND_SECONDS / 2);
  assert.ok(mid > 0 && mid < MOUTH_SHAPES.aa.open);
  assert.ok(Math.abs(at(0.4 + MOUTH_BLEND_SECONDS + 1e-9)) < 1e-6);
  assert.deepEqual(mouthAt([], 1), CLOSED_MOUTH);
  assert.deepEqual(mouthAt(events, Number.NaN), CLOSED_MOUTH);
});

test("sampling is order-independent: the same time always gives the same mouth", () => {
  const lines = estimateSpokenLines([{ speaker: "ana", text: "one two three four five", start: 0 }]);
  const events = estimateVisemes(lines).ana;
  const times = [0.3, 1.1, 0.05, 2.4, 0.9, 1.1, 0.3];
  const forward = times.map((t) => mouthAt(events, t));
  const again = [...times].reverse().map((t) => mouthAt(events, t)).reverse();
  assert.deepEqual(forward, again);
});

test("each speaker has their own mouth, and an object matches its speaker by id", () => {
  const track = { Ana: [{ viseme: "aa" as const, start: 0, end: 1 }], ben: [{ viseme: "PP" as const, start: 0, end: 1 }] };
  const m = mouthsAt(track, 0.5);
  assert.equal(m.Ana.open, MOUTH_SHAPES.aa.open);
  assert.equal(m.ben.open, 0);
  assert.equal(speakerForObject(track, "Ana"), "Ana");
  assert.equal(speakerForObject(track, "ana"), "Ana");
  assert.equal(speakerForObject(track, "BEN"), "ben");
  assert.equal(speakerForObject(track, "carl"), undefined);
  assert.equal(speakerForObject(track, "toString"), undefined);
});
