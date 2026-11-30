import test from "node:test";
import assert from "node:assert/strict";
import {
  beatMarks, capoOptions, chordBlocks, chordSeekTime, confidenceLabel, describeTuning, fitsMetronome, formatClock, inKeyChords, midiFileName, parseChordName, pickMelodySource, positionAt, tempoChoices, tempoIsClear, toTheoryLabel,
} from "./analysis-view.ts";
import { PITCH_CLASSES, type ChordSegment } from "./harmony.ts";

const chord = (start: number, end: number, label: string): ChordSegment => ({ start, end, label, root: label === "N" ? null : 0, minor: label.endsWith("m") });

test("clock text is m:ss and tolerates bad input", () => {
  assert.equal(formatClock(0), "0:00");
  assert.equal(formatClock(59.9), "0:59");
  assert.equal(formatClock(61), "1:01");
  assert.equal(formatClock(600), "10:00");
  for (const bad of [-5, Number.NaN, Number.POSITIVE_INFINITY * -1]) assert.equal(formatClock(bad), "0:00");
});

test("chord blocks cover the track in percent, are clipped, and flag silence", () => {
  const blocks = chordBlocks([chord(0, 10, "Am"), chord(10, 15, "N"), chord(15, 40, "F"), chord(5, 5, "G"), chord(50, 60, "C")], 20);
  assert.deepEqual(blocks.map((b) => b.label), ["Am", "N", "F"]);
  assert.equal(blocks[0]!.leftPct, 0); assert.equal(blocks[0]!.widthPct, 50); assert.equal(blocks[0]!.minor, true);
  assert.equal(blocks[1]!.silent, true); assert.equal(blocks[0]!.silent, false);
  assert.equal(blocks[2]!.end, 20, "a segment past the end is clipped to the track");
  assert.ok(Math.abs(blocks[2]!.leftPct + blocks[2]!.widthPct - 100) < 1e-9);
  assert.deepEqual(chordBlocks([chord(0, 1, "C")], 0), []);
});

test("beat marks mark the first beat of each bar and drop beats outside the track", () => {
  const beats = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 99];
  const marks = beatMarks(beats, [0.5, 2.5], 4);
  assert.equal(marks.length, 8);
  assert.deepEqual(marks.filter((m) => m.bar).map((m) => m.time), [0.5, 2.5]);
  assert.equal(marks[0]!.leftPct, 12.5);
  assert.deepEqual(beatMarks(beats, [], 0), []);
});

test("bar and beat under the playhead, and nothing before the first bar", () => {
  const analysis = { beats: [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7], downbeats: [1, 3, 5], beatsPerBar: 4 as const };
  assert.equal(positionAt(analysis, 0.5), null);
  assert.deepEqual(positionAt(analysis, 1), { bar: 1, beat: 1 });
  assert.deepEqual(positionAt(analysis, 2.6), { bar: 1, beat: 4 });
  assert.deepEqual(positionAt(analysis, 3), { bar: 2, beat: 1 });
  assert.deepEqual(positionAt(analysis, 3.7), { bar: 2, beat: 2 });
  assert.deepEqual(positionAt(analysis, 99), { bar: 3, beat: 4 }, "past the last beat stays inside the bar length");
  assert.equal(positionAt({ beats: [], downbeats: [], beatsPerBar: 4 }, 3), null);
});

test("tuning and confidence read in plain words", () => {
  assert.equal(describeTuning(0), "In tune with A=440");
  assert.equal(describeTuning(-4.9), "In tune with A=440");
  assert.equal(describeTuning(12.4), "12 cents sharp of A=440");
  assert.equal(describeTuning(-30), "30 cents flat of A=440");
  assert.equal(describeTuning(Number.NaN), "In tune with A=440");
  assert.equal(confidenceLabel(0.9), "High"); assert.equal(confidenceLabel(0.5), "Medium"); assert.equal(confidenceLabel(0.11), "Low");
});

test("tempo choices start with the detected tempo, add half and double time, and are empty when none was found", () => {
  assert.deepEqual(tempoChoices({ bpm: 100, confidence: 0.8, alternatives: [50, 200] }), [100, 50, 200]);
  assert.deepEqual(tempoChoices({ bpm: 100, confidence: 0.8, alternatives: [100, 50] }), [100, 50], "no repeats");
  assert.deepEqual(tempoChoices({ bpm: 0, confidence: 0, alternatives: [] }), []);
  assert.equal(fitsMetronome(40), true); assert.equal(fitsMetronome(240), true); assert.equal(fitsMetronome(200.5), true);
  assert.equal(fitsMetronome(39.9), false); assert.equal(fitsMetronome(241), false);
});

test("melody source prefers the vocal stem, falls back to the mix, and is null with nothing loaded", () => {
  const mix = { id: "mix" }, vocals = { id: "vocals" }, drums = { id: "drums" };
  assert.deepEqual(pickMelodySource([{ name: "Drums", buffer: drums }, { name: "Vocals", buffer: vocals }], mix), { buffer: vocals, fromStem: true });
  assert.deepEqual(pickMelodySource([{ name: " vocals ", buffer: vocals }], null), { buffer: vocals, fromStem: true });
  assert.deepEqual(pickMelodySource([{ name: "Drums", buffer: drums }], mix), { buffer: mix, fromStem: false });
  assert.deepEqual(pickMelodySource([], mix), { buffer: mix, fromStem: false });
  assert.equal(pickMelodySource([], null), null);
});

test("MIDI file names are safe and never empty", () => {
  assert.equal(midiFileName("My Song (final).mp3"), "My Song final-melody.mid");
  assert.equal(midiFileName("../../etc/passwd.wav"), "etc passwd-melody.mid");
  assert.equal(midiFileName(""), "song-melody.mid");
  assert.equal(midiFileName(undefined), "song-melody.mid");
  assert.equal(midiFileName("🎵🎵.m4a"), "song-melody.mid");
  assert.ok(midiFileName("x".repeat(300) + ".mp3").length <= 60 + "-melody.mid".length);
});

test("a tempo is only acted on when it stands out, and weak guesses are not", () => {
  assert.equal(tempoIsClear({ bpm: 99.4, confidence: 0.79 }), true);
  assert.equal(tempoIsClear({ bpm: 80, confidence: 0.23 }), false, "a solo melody scored 0.23 on test audio");
  assert.equal(tempoIsClear({ bpm: 115, confidence: 0.03 }), false, "noise");
  assert.equal(tempoIsClear({ bpm: 0, confidence: 0.9 }), false, "no tempo at all");
  assert.equal(tempoIsClear({ bpm: 100, confidence: 0.25 }), true, "the threshold itself counts as clear");
});

test("jumping to a chord lands just inside it, even for very short chords", () => {
  assert.ok(Math.abs(chordSeekTime({ start: 2.4149, end: 4.8 }) - 2.4349) < 1e-9);
  assert.ok(Math.abs(chordSeekTime({ start: 10, end: 10.02 }) - 10.01) < 1e-9, "never past the middle of a short chord");
  assert.ok(chordSeekTime({ start: 0, end: 5 }) > 0);
});

test("chord names are read by pitch class whatever the spelling", () => {
  assert.deepEqual(parseChordName("C#m"), { root: 1, minor: true, diminished: false });
  assert.deepEqual(parseChordName("C♯m"), { root: 1, minor: true, diminished: false });
  assert.deepEqual(parseChordName("B♭"), { root: 10, minor: false, diminished: false });
  assert.deepEqual(parseChordName("Bb"), { root: 10, minor: false, diminished: false });
  assert.deepEqual(parseChordName("A♭°"), { root: 8, minor: false, diminished: true });
  assert.deepEqual(parseChordName("Cb"), { root: 11, minor: false, diminished: false });
  for (const bad of ["N", "", "H", "Am7", "m", "C##"]) assert.equal(parseChordName(bad), null, bad);
  assert.equal(toTheoryLabel("C# minor"), "C♯ minor");
  assert.equal(toTheoryLabel("A major"), "A major");
});

test("every one of the 24 keys the analyser can report gets seven chords and a capo suggestion, in one spelling", () => {
  for (const mode of ["major", "minor"] as const) {
    PITCH_CLASSES.forEach((name, tonic) => {
      const label = `${name} ${mode}`;
      const chords = inKeyChords(label, []);
      assert.equal(chords.length, 7, `${label} has ${chords.length} chords`);
      assert.equal(chords[0]!.label, `${name}${mode === "minor" ? "m" : ""}`, `${label} starts on its own chord`);
      for (const chord of chords) assert.ok(!/[♯♭]/.test(chord.label), `${label}: ${chord.label} uses the other spelling`);
      assert.ok(chords.every((chord) => !chord.heard), "nothing is heard when no chords were detected");
      const capo = capoOptions(label);
      assert.ok(capo.length >= 1 && capo.length <= 3, `${label}: ${capo.length} capo options`);
      assert.ok(capo.every((option, i) => i === 0 || option.fret >= capo[i - 1]!.fret), `${label}: lowest capo first`);
      assert.ok(tonic >= 0);
    });
  }
});

test("known keys give the right chords, and heard chords match across spellings", () => {
  assert.equal(inKeyChords("A major", []).map((c) => c.label).join(" "), "A Bm C#m D E F#m G#°");
  assert.equal(inKeyChords("C minor", []).map((c) => c.label).join(" "), "Cm D° D# Fm Gm G# A#");
  const heard = inKeyChords("A major", [{ start: 0, end: 5, label: "C#m", root: 1, minor: true }, { start: 5, end: 9, label: "E", root: 4, minor: false }, { start: 9, end: 12, label: "N", root: null, minor: false }, { start: 12, end: 14, label: "Cm", root: 0, minor: true }]);
  assert.deepEqual(heard.filter((c) => c.heard).map((c) => c.label), ["C#m", "E"]);
  assert.equal(heard.find((c) => c.label === "G#°")!.heard, false, "a diminished chord is never reported as heard");
  assert.deepEqual(inKeyChords("not a key", []), []);
  assert.equal(capoOptions("C major")[0]!.text, "No capo: C shapes");
  assert.equal(capoOptions("A major")[0]!.text, "No capo: A shapes");
  assert.match(capoOptions("F# minor")[0]!.text, /^Capo \d: (Am|Em|Dm) shapes$/);
});
