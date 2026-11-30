import test from "node:test";
import assert from "node:assert/strict";
import { segmentNotes, trackPitch, writeMidiFile, type MidiNote } from "./melody.ts";
import { melodyTrack, type MelodyNote } from "./synth.ts";

/** Independent reader for the subset of Standard MIDI File this app writes. */
function readMidi(bytes: Uint8Array) {
  const text = (o: number, n: number) => String.fromCharCode(...bytes.slice(o, o + n));
  assert.equal(text(0, 4), "MThd");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(4), 6);
  const format = view.getUint16(8), tracks = view.getUint16(10), ppq = view.getUint16(12);
  assert.equal(text(14, 4), "MTrk");
  const length = view.getUint32(18);
  assert.equal(14 + 8 + length, bytes.length, "track length must cover the rest of the file exactly");
  let o = 22, tick = 0, running = 0, tempo = 0, name = "";
  const on = new Map<number, { tick: number; velocity: number }[]>(), notes: Array<{ startTick: number; endTick: number; midi: number; velocity: number }> = [];
  let ended = false;
  while (o < bytes.length) {
    let delta = 0, b: number;
    do { b = bytes[o++]!; delta = (delta << 7) | (b & 0x7f); } while (b & 0x80);
    tick += delta;
    const status = bytes[o]!;
    if (status === 0xff) {
      const type = bytes[o + 1]!, len = bytes[o + 2]!;
      if (type === 0x51) tempo = (bytes[o + 3]! << 16) | (bytes[o + 4]! << 8) | bytes[o + 5]!;
      if (type === 0x03) name = text(o + 3, len);
      if (type === 0x2f) { ended = true; o += 3; break; }
      o += 3 + len;
    } else {
      running = status;
      const kind = status & 0xf0;
      if (kind === 0x90 && bytes[o + 2]! > 0) { const list = on.get(bytes[o + 1]!) ?? []; list.push({ tick, velocity: bytes[o + 2]! }); on.set(bytes[o + 1]!, list); o += 3; }
      else if (kind === 0x80 || kind === 0x90) { const list = on.get(bytes[o + 1]!); const started = list?.shift(); assert.ok(started, "note-off without a matching note-on"); notes.push({ startTick: started.tick, endTick: tick, midi: bytes[o + 1]!, velocity: started.velocity }); o += 3; }
      else if (kind === 0xc0) o += 2;
      else assert.fail(`unexpected status ${status.toString(16)}`);
    }
  }
  assert.ok(ended, "missing end-of-track");
  assert.equal(o, bytes.length);
  for (const list of on.values()) assert.equal(list.length, 0, "every note-on needs a note-off");
  return { format, tracks, ppq, tempo, name, notes, running };
}

const noYield = { yieldEvery: 0 };

test("pitch is tracked across the vocal range and silence is unvoiced", async () => {
  for (const hz of [98, 196, 440, 880]) {
    const midi = 69 + 12 * Math.log2(hz / 440);
    const { audio, sampleRate } = melodyTrack([{ start: 0.1, dur: 1.5, midi }], 1.8, 44100, 0);
    const frames = await trackPitch([audio], sampleRate, {}, noYield);
    const voiced = frames.filter((f) => f.voiced && f.time > 0.3 && f.time < 1.4);
    assert.ok(voiced.length > 40, `${hz} Hz: only ${voiced.length} voiced frames`);
    for (const f of voiced) assert.ok(Math.abs(1200 * Math.log2(f.hz / hz)) < 12, `${hz} Hz read as ${f.hz.toFixed(1)}`);
  }
  const quiet = await trackPitch([new Float32Array(44100)], 44100, {}, noYield);
  assert.ok(quiet.every((f) => !f.voiced));
});

test("a sung phrase with vibrato becomes the right notes at the right times", async () => {
  const notes: MelodyNote[] = [
    { start: 0.2, dur: 0.6, midi: 57 }, { start: 0.95, dur: 0.4, midi: 60 }, { start: 1.45, dur: 0.5, midi: 64 }, { start: 2.05, dur: 0.3, midi: 64 },
    { start: 2.5, dur: 0.8, midi: 62 }, { start: 3.45, dur: 0.35, midi: 59 }, { start: 3.9, dur: 0.7, midi: 55 }, { start: 4.75, dur: 0.5, midi: 67 },
  ];
  const { audio, sampleRate } = melodyTrack(notes, 5.5, 44100, 0.006);
  const found = segmentNotes(await trackPitch([audio], sampleRate, {}, noYield));
  assert.equal(found.length, notes.length, `found ${found.length}: ${found.map((n) => `${n.midi}@${n.start.toFixed(2)}`).join(" ")}`);
  notes.forEach((truth, i) => {
    assert.equal(found[i]!.midi, truth.midi, `note ${i} pitch`);
    assert.ok(Math.abs(found[i]!.start - truth.start) < 0.08, `note ${i} start ${found[i]!.start.toFixed(3)} vs ${truth.start}`);
    assert.ok(Math.abs(found[i]!.end - (truth.start + truth.dur)) < 0.1, `note ${i} end`);
    assert.ok(found[i]!.velocity >= 25 && found[i]!.velocity <= 115);
  });
});

test("the same note played twice with a gap stays two notes, and noise produces none", async () => {
  const twice: MelodyNote[] = [{ start: 0.2, dur: 0.5, midi: 60 }, { start: 0.85, dur: 0.5, midi: 60 }];
  const { audio, sampleRate } = melodyTrack(twice, 1.6, 44100, 0.004);
  assert.equal(segmentNotes(await trackPitch([audio], sampleRate, {}, noYield)).length, 2);
  const noise = new Float32Array(44100 * 3); let s = 11; for (let i = 0; i < noise.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; noise[i] = (s / 4294967296 - 0.5) * 0.4; }
  assert.equal(segmentNotes(await trackPitch([noise], 44100, {}, noYield)).length, 0, "broadband noise must not turn into notes");
});

test("MIDI files are valid, carry tempo, name and exactly the notes given", () => {
  const notes: MidiNote[] = [
    { start: 0.0, end: 0.5, midi: 60, velocity: 80 }, { start: 0.5, end: 1.0, midi: 62, velocity: 90 },
    { start: 0.5, end: 1.25, midi: 64, velocity: 70 }, { start: 2.0, end: 2.0001, midi: 130, velocity: 300 },
  ];
  const bytes = writeMidiFile(notes, { bpm: 90, ppq: 480, trackName: "Lead vocal", program: 52 });
  const parsed = readMidi(bytes);
  assert.equal(parsed.format, 0); assert.equal(parsed.tracks, 1); assert.equal(parsed.ppq, 480);
  assert.equal(Math.round(60_000_000 / parsed.tempo), 90);
  assert.equal(parsed.name, "Lead vocal");
  assert.equal(parsed.notes.length, 4);
  const ticksPerSecond = (90 * 480) / 60;
  const byPitch = (midi: number) => parsed.notes.find((n) => n.midi === midi)!;
  assert.equal(byPitch(60).startTick, 0);
  assert.ok(Math.abs(byPitch(60).endTick - 0.5 * ticksPerSecond) <= 1);
  assert.ok(Math.abs(byPitch(64).endTick - 1.25 * ticksPerSecond) <= 1);
  assert.equal(byPitch(127).velocity, 127, "pitch and velocity are clamped into MIDI range");
  assert.ok(byPitch(127).endTick > byPitch(127).startTick, "even a tiny note gets a positive length");
  // Back-to-back notes: the earlier note ends on the same tick the next begins, off before on.
  assert.equal(byPitch(60).endTick, byPitch(62).startTick);
  assert.deepEqual(Array.from(writeMidiFile([], { bpm: 120 }).slice(0, 4)), [0x4d, 0x54, 0x68, 0x64]);
  assert.doesNotThrow(() => readMidi(writeMidiFile([], {})));
});
