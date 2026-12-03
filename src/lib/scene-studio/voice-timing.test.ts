import test from "node:test";
import assert from "node:assert/strict";
import { estimateSpokenLines, retimeFromDurations, retimeFromWordTimes } from "./captions.ts";
import { buildSpeechTimeline, mouthTrackFor } from "./voice.ts";
import type { SpokenAudio, VoiceEngine } from "./voice.ts";
import { mouthAt } from "./lip-sync.ts";
import { MOUTH_SHAPES } from "./lip-sync.ts";
import type { DialogueLine } from "./types.ts";

const line = (speaker: string, text: string, start: number): DialogueLine => ({ speaker, text, start });

test("captions follow real word times one for one when the counts match", () => {
  const [spoken] = estimateSpokenLines([line("ana", "one two three", 2)]);
  const real = [
    { text: "one", start: 0.1, end: 0.5 },
    { text: "two", start: 0.7, end: 1.0 },
    { text: "three", start: 1.6, end: 2.4 },
  ];
  const out = retimeFromWordTimes(spoken, real, 2.6);
  assert.deepEqual(
    out.words.map((w) => [w.text, +(w.start - 2).toFixed(6), +(w.end - 2).toFixed(6)]),
    [["one", 0.1, 0.5], ["two", 0.7, 1.0], ["three", 1.6, 2.4]],
  );
  assert.ok(Math.abs(out.end - 4.6) < 1e-9);
  assert.equal(out.start, 2);
});

test("when the engine splits words differently, captions still land by letters inside the real spans", () => {
  const [spoken] = estimateSpokenLines([line("ana", "cats sleep", 0)]);
  // the engine heard 3 words: "cat", "s", "sleep" (4 + 5 caption letters = 9 engine letters: 3 + 1 + 5)
  const real = [
    { text: "cat", start: 0, end: 0.3 },
    { text: "s", start: 0.3, end: 0.4 },
    { text: "sleep", start: 0.6, end: 1.4 },
  ];
  const out = retimeFromWordTimes(spoken, real, 1.5);
  assert.equal(out.words.length, 2);
  const [a, b] = out.words;
  assert.ok(a.start >= 0 && a.end <= b.end);
  assert.ok(a.end > 0.3 && a.end <= 0.6, `"cats" ends inside the quiet gap or its own letters (${a.end})`);
  assert.ok(b.start >= a.start);
  assert.ok(b.end <= 1.5 + 1e-9);
  assert.ok(b.end > 1.0, `"sleep" ends near the engine's last word (${b.end})`);
});

test("unusable real times fall back to an even stretch over the audio", () => {
  const [spoken] = estimateSpokenLines([line("ana", "aa bb", 1)]);
  const stretched = retimeFromDurations([spoken], [2])[0];
  assert.deepEqual(retimeFromWordTimes(spoken, [], 2), stretched);
  assert.deepEqual(retimeFromWordTimes(spoken, [{ start: -1, end: 0 }], 2), stretched);
  assert.deepEqual(retimeFromWordTimes(spoken, [{ start: Number.NaN, end: 1 }], 2), stretched);
});

test("real word times never go past the audio or backwards", () => {
  const [spoken] = estimateSpokenLines([line("ana", "a b c", 0)]);
  const out = retimeFromWordTimes(spoken, [{ start: 0.5, end: 0.9 }, { start: 0.2, end: 0.4 }, { start: 0.9, end: 9 }], 1);
  let last = 0;
  for (const w of out.words) {
    assert.ok(w.start >= last - 1e-12 && w.end >= w.start && w.end <= 1 + 1e-9);
    last = w.start;
  }
});

function timedEngine(): VoiceEngine {
  return {
    id: "timed",
    async speak(req) {
      const words = req.text.split(/\s+/);
      const rate = 1000;
      const per = 0.3;
      const audio: SpokenAudio = {
        samples: new Float32Array(Math.round(words.length * per * rate)).fill(0.1),
        sampleRate: rate,
        words: words.map((w, i) => ({ text: w, start: i * per + 0.02, end: (i + 1) * per - 0.02 })),
        visemes: [
          { viseme: "PP", start: 0, end: 0.1 },
          { viseme: "aa", start: 0.1, end: 0.3 },
        ],
      };
      return audio;
    },
  };
}

test("buildSpeechTimeline uses the engine's real word timing for captions", async () => {
  const lines = estimateSpokenLines([line("ana", "alpha beta gamma", 4)]);
  const timeline = await buildSpeechTimeline(lines, {}, timedEngine(), 1000);
  const w = timeline.lines[0].words;
  assert.ok(Math.abs(w[0].start - 4.02) < 1e-9);
  assert.ok(Math.abs(w[1].start - 4.32) < 1e-9);
  assert.ok(Math.abs(w[2].end - 4.88) < 1e-9);
  assert.ok(Math.abs(timeline.lines[0].end - 4.9) < 1e-9);
});

test("buildSpeechTimeline tells the engine who is speaking", async () => {
  const seen: (string | undefined)[] = [];
  const engine: VoiceEngine = {
    id: "spy",
    async speak(req) {
      seen.push(req.speaker);
      return { samples: new Float32Array(100).fill(0.1), sampleRate: 100 };
    },
  };
  await buildSpeechTimeline(estimateSpokenLines([line("ana", "hi", 0), line("ben", "yo", 2)]), {}, engine, 100);
  assert.deepEqual(seen, ["ana", "ben"]);
});

test("notes the engine collects while speaking are added to the timeline", async () => {
  const engine: VoiceEngine = {
    id: "noted",
    async speak() {
      return { samples: new Float32Array(50).fill(0.1), sampleRate: 100 };
    },
    report: () => ["A voice was swapped."],
  };
  const timeline = await buildSpeechTimeline(estimateSpokenLines([line("ana", "hi", 0)]), {}, engine, 100);
  assert.deepEqual(timeline.notes, ["A voice was swapped."]);
  const broken: VoiceEngine = { id: "broken", async speak() { return null; }, report() { throw new Error("nope"); } };
  const quiet = await buildSpeechTimeline(estimateSpokenLines([line("ana", "hi", 0)]), {}, broken, 100);
  assert.ok(!quiet.notes.some((n) => /nope/.test(n)));
});

test("the mouth follows real mouth shapes where the engine gave them, estimates elsewhere", async () => {
  const lines = estimateSpokenLines([line("ana", "alpha beta", 1), line("ben", "no timing here", 6)]);
  // ana's voice reports mouth shapes; ben's engine answer has none
  const engine: VoiceEngine = {
    id: "mixed",
    async speak(req) {
      if (req.speaker === "ana") return (await timedEngine().speak(req)) as SpokenAudio;
      return { samples: new Float32Array(900).fill(0.1), sampleRate: 1000 };
    },
  };
  const timeline = await buildSpeechTimeline(lines, {}, engine, 1000);
  const track = mouthTrackFor(timeline);
  // ana: line starts at 1 s, so her PP (closed) is held 1.0-1.1 and her aa (open) 1.1-1.3
  assert.equal(mouthAt(track.ana, 1.05).open, MOUTH_SHAPES.PP.open);
  assert.ok(Math.abs(mouthAt(track.ana, 1.2).open - MOUTH_SHAPES.aa.open) < 1e-9);
  // ben: estimated from his retimed words, so the mouth opens somewhere inside his line and is closed before it
  assert.equal(mouthAt(track.ben, 5).open, 0);
  let max = 0;
  for (let t = 6; t < 7; t += 0.01) max = Math.max(max, mouthAt(track.ben, t).open);
  assert.ok(max > 0.3);
});

test("a silent scene still gets a moving mouth from the estimated words", async () => {
  const lines = estimateSpokenLines([line("ana", "Hello there friend", 0)]);
  const { SilentVoiceEngine } = await import("./voice.ts");
  const timeline = await buildSpeechTimeline(lines, {}, SilentVoiceEngine, 1000);
  const track = mouthTrackFor(timeline);
  let max = 0;
  for (let t = 0; t < 2; t += 0.01) max = Math.max(max, mouthAt(track.ana, t).open);
  assert.ok(max > 0.3);
});

test("bad mouth shapes from an engine are skipped without failing the line", async () => {
  const engine: VoiceEngine = {
    id: "messy",
    async speak() {
      return {
        samples: new Float32Array(500).fill(0.1),
        sampleRate: 1000,
        visemes: [
          { viseme: "banana", start: 0, end: 0.1 },
          { viseme: "aa", start: 0.2, end: 0.2 },
          { viseme: "aa", start: Number.NaN, end: 0.4 },
          { viseme: "O", start: 0.3, end: 0.5 },
        ],
      };
    },
  };
  const timeline = await buildSpeechTimeline(estimateSpokenLines([line("ana", "hi", 0)]), {}, engine, 1000);
  assert.deepEqual(mouthTrackFor(timeline).ana, [{ viseme: "O", start: 0.3, end: 0.5 }]);
});
