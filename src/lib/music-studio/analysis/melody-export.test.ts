import test from "node:test";
import assert from "node:assert/strict";
import { melodyToMidi, NoMelodyFoundError } from "./melody-export.ts";
import { melodyTrack, type MelodyNote } from "./synth.ts";

const noYield = { yieldEvery: 0 };

/** Minimal independent reader: tempo, time signature numerator and note-on pitches of the file this app writes. */
function readNotes(bytes: Uint8Array) {
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), "MThd");
  assert.equal(String.fromCharCode(...bytes.slice(14, 18)), "MTrk");
  let o = 22, tempo = 0, perBar = 0; const pitches: number[] = [];
  while (o < bytes.length) {
    let b: number; do { b = bytes[o++]!; } while (b & 0x80);
    const status = bytes[o]!;
    if (status === 0xff) {
      const type = bytes[o + 1]!, len = bytes[o + 2]!;
      if (type === 0x51) tempo = (bytes[o + 3]! << 16) | (bytes[o + 4]! << 8) | bytes[o + 5]!;
      if (type === 0x58) perBar = bytes[o + 3]!;
      o += 3 + len;
      if (type === 0x2f) break;
    } else if ((status & 0xf0) === 0x90) { if (bytes[o + 2]! > 0) pitches.push(bytes[o + 1]!); o += 3; }
    else if ((status & 0xf0) === 0x80) o += 3;
    else if ((status & 0xf0) === 0xc0) o += 2;
    else assert.fail(`unexpected status ${status.toString(16)}`);
  }
  return { bpm: Math.round(60_000_000 / tempo), perBar, pitches };
}

test("a sung phrase becomes a MIDI file with the song's tempo and bar length", async () => {
  const notes: MelodyNote[] = [{ start: 0.2, dur: 0.6, midi: 57 }, { start: 0.95, dur: 0.4, midi: 60 }, { start: 1.45, dur: 0.5, midi: 64 }, { start: 2.05, dur: 0.6, midi: 62 }];
  const { audio, sampleRate } = melodyTrack(notes, 3, 44100, 0.005);
  const result = await melodyToMidi([audio, audio.slice()], sampleRate, { bpm: 96, beatsPerBar: 3 }, noYield);
  assert.deepEqual(result.notes.map((n) => n.midi), [57, 60, 64, 62]);
  const read = readNotes(result.bytes);
  assert.deepEqual(read.pitches, [57, 60, 64, 62]);
  assert.equal(read.bpm, 96); assert.equal(read.perBar, 3);
});

test("without a tempo the file defaults to 120 BPM in 4/4", async () => {
  const { audio, sampleRate } = melodyTrack([{ start: 0.2, dur: 0.8, midi: 60 }], 1.5, 44100, 0.003);
  const read = readNotes((await melodyToMidi([audio], sampleRate, {}, noYield)).bytes);
  assert.equal(read.bpm, 120); assert.equal(read.perBar, 4);
});

test("silence and noise report that no melody was found, and empty audio is rejected", async () => {
  await assert.rejects(melodyToMidi([new Float32Array(44100 * 2)], 44100, {}, noYield), NoMelodyFoundError);
  const noise = new Float32Array(44100 * 3); let s = 7; for (let i = 0; i < noise.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; noise[i] = (s / 4294967296 - 0.5) * 0.4; }
  await assert.rejects(melodyToMidi([noise], 44100, {}, noYield), NoMelodyFoundError);
  await assert.rejects(melodyToMidi([], 44100), /no audio/);
  await assert.rejects(melodyToMidi([new Float32Array(0)], 44100), /no audio/);
});

test("analysis can be canceled part way", async () => {
  const { audio, sampleRate } = melodyTrack([{ start: 0.2, dur: 3, midi: 60 }], 4, 44100, 0.003);
  let calls = 0;
  await assert.rejects(melodyToMidi([audio], sampleRate, {}, { yieldEvery: 20, isCanceled: () => ++calls > 4 }), /cancel/i);
});
