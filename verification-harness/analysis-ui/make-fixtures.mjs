import fs from "node:fs";
import { chordTrack, drumTrack, keyedPiece, melodyTrack } from "/home/claude/work/enV/src/lib/music-studio/analysis/synth.ts";
function wav(samples, rate = 44100) {
  const n = samples.length, buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  let peak = 0; for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 0.8 / peak : 1;
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i] * g)) * 32767), 44 + i * 2);
  return buf;
}
const bpm = 100, bar = (60 / bpm) * 4;
const prog = [];
for (let r = 0; r < 3; r++) prog.push({ root: 9, minor: true }, { root: 5, minor: false }, { root: 0, minor: false }, { root: 7, minor: false });
const chords = chordTrack(prog, bar), drums = drumTrack({ bpm, seconds: prog.length * bar, startOffset: 0, seed: 21 });
const song = new Float32Array(Math.max(chords.audio.length, drums.audio.length));
for (let i = 0; i < song.length; i++) song[i] = (chords.audio[i] ?? 0) + 0.7 * (drums.audio[i] ?? 0);
fs.writeFileSync("song.wav", wav(song));
const notes = [{ start: 0.2, dur: 0.6, midi: 57 }, { start: 0.95, dur: 0.4, midi: 60 }, { start: 1.45, dur: 0.5, midi: 64 }, { start: 2.05, dur: 0.6, midi: 62 }, { start: 2.9, dur: 0.7, midi: 59 }];
fs.writeFileSync("melody.wav", wav(melodyTrack(notes, 4, 44100, 0.005).audio));
console.log("song", (song.length / 44100).toFixed(1), "s,", prog.length, "bars; melody 4.0 s, notes", notes.map((n) => n.midi).join(","));

// F# minor piece (a sharp key: the case that used to return no chord or capo suggestions)
fs.writeFileSync("fsharp-minor.wav", wav(keyedPiece(6, true, 24, 7).audio));
// 173 s track for cancel and timing tests: the song six times over
const long = new Float32Array(song.length * 6); for (let r = 0; r < 6; r++) long.set(song, r * song.length);
fs.writeFileSync("long.wav", wav(long));
// 6 s of silence
fs.writeFileSync("silence.wav", wav(new Float32Array(44100 * 6)));
console.log("also wrote fsharp-minor.wav (24 s), long.wav", (long.length / 44100).toFixed(0), "s, silence.wav");
