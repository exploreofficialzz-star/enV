/** Deterministic synthetic music for analysis tests: drums, chord pads and melodies with known ground truth. */

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export interface DrumOptions {
  bpm: number;
  seconds: number;
  sampleRate?: number;
  startOffset?: number;
  jitterSeconds?: number;
  beatsPerBar?: number;
  withPad?: boolean;
  seed?: number;
}

/** Kick on the bar's first beat (and the third in 4/4), snare on the even beats, hats on eighths. Returns audio and true beat times. */
export function drumTrack(options: DrumOptions) {
  const sampleRate = options.sampleRate ?? 44100, perBar = options.beatsPerBar ?? 4, offset = options.startOffset ?? 0.3;
  const random = rng(options.seed ?? 1);
  const n = Math.round(sampleRate * options.seconds), out = new Float32Array(n);
  const beat = 60 / options.bpm, beats: number[] = [];
  const add = (start: number, length: number, fn: (t: number) => number, gain: number) => {
    const s0 = Math.round(start * sampleRate);
    for (let i = 0; i < length * sampleRate && s0 + i < n; i++) if (s0 + i >= 0) out[s0 + i] = out[s0 + i]! + gain * fn(i / sampleRate);
  };
  const kick = (t: number) => Math.sin(2 * Math.PI * (55 * t + 60 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 14);
  const snare = (t: number) => (random() * 2 - 1) * Math.exp(-t * 22) + 0.4 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 30);
  const hat = (t: number) => (random() * 2 - 1) * Math.exp(-t * 90);
  for (let k = 0; k * beat + offset < options.seconds; k++) {
    const jitter = (random() - 0.5) * 2 * (options.jitterSeconds ?? 0);
    const t = offset + k * beat + jitter;
    beats.push(offset + k * beat);
    const inBar = k % perBar;
    if (inBar === 0) add(t, 0.3, kick, 0.95); else if (perBar === 4 && inBar === 2) add(t, 0.3, kick, 0.6);
    if (perBar === 4 ? inBar === 1 || inBar === 3 : inBar === 1 || inBar === 2) add(t, 0.2, snare, 0.5);
    add(t, 0.05, hat, 0.18); add(t + beat / 2, 0.05, hat, 0.12);
  }
  if (options.withPad) {
    for (let i = 0; i < n; i++) { const t = i / sampleRate; out[i] = out[i]! + 0.04 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.2 * t) + Math.sin(2 * Math.PI * 329.6 * t)); }
  }
  return { audio: out, beats, sampleRate };
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const midiToHz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** A voice with a few harmonics so partials behave like a real instrument. */
function addVoice(out: Float32Array, sampleRate: number, startSec: number, durSec: number, hz: number, gain: number, vibrato = 0) {
  const s0 = Math.round(startSec * sampleRate), len = Math.round(durSec * sampleRate);
  let phase = 0;
  for (let i = 0; i < len && s0 + i < out.length; i++) {
    const t = i / sampleRate;
    const f = hz * (1 + vibrato * Math.sin(2 * Math.PI * 5.5 * t));
    phase += (2 * Math.PI * f) / sampleRate;
    const env = Math.min(1, t / 0.015) * Math.min(1, (durSec - t) / 0.03);
    let v = 0; for (let h = 1; h <= 5; h++) v += Math.sin(h * phase) / h;
    out[s0 + i] = out[s0 + i]! + gain * env * v;
  }
}

export interface ChordSpec { root: number; minor: boolean }
export const chordName = (c: ChordSpec) => `${NOTE_NAMES[c.root % 12]}${c.minor ? "m" : ""}`;

/** Block chords, one per `secondsEach`, with a gentle arpeggio on top. Detune is in cents. */
export function chordTrack(chords: ChordSpec[], secondsEach: number, sampleRate = 44100, detuneCents = 0) {
  const n = Math.round(chords.length * secondsEach * sampleRate), out = new Float32Array(n);
  const shift = Math.pow(2, detuneCents / 1200);
  chords.forEach((chord, index) => {
    const base = 48 + chord.root; // C3 region
    const tones = [base, base + (chord.minor ? 3 : 4), base + 7];
    for (const midi of tones) addVoice(out, sampleRate, index * secondsEach, secondsEach, midiToHz(midi) * shift, 0.12);
    addVoice(out, sampleRate, index * secondsEach, secondsEach, midiToHz(base - 12) * shift, 0.1); // bass root
    tones.forEach((midi, j) => addVoice(out, sampleRate, index * secondsEach + j * secondsEach / 3, secondsEach / 3, midiToHz(midi + 12) * shift, 0.05));
  });
  return { audio: out, sampleRate, truth: chords.map((chord, i) => ({ start: i * secondsEach, end: (i + 1) * secondsEach, label: chordName(chord) })) };
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];

/** A tonal piece in a key: a tonic-heavy random walk with held tonic and dominant, in 2-second phrases. */
export function keyedPiece(tonic: number, minor: boolean, seconds: number, seed: number, sampleRate = 44100, detuneCents = 0) {
  const random = rng(seed), scale = minor ? MINOR : MAJOR, n = Math.round(seconds * sampleRate), out = new Float32Array(n);
  const shift = Math.pow(2, detuneCents / 1200);
  let degree = 0, t = 0;
  while (t < seconds) {
    const dur = 0.25 + random() * 0.5;
    const r = random();
    degree = r < 0.22 ? 0 : r < 0.38 ? 4 : Math.max(0, Math.min(13, degree + Math.round((random() - 0.5) * 4)));
    const midi = 60 + tonic + scale[degree % 7]! + (degree >= 7 ? 12 : 0);
    addVoice(out, sampleRate, t, dur, midiToHz(midi) * shift, 0.18);
    if (Math.floor(t / 2) !== Math.floor((t + dur) / 2)) { addVoice(out, sampleRate, Math.floor((t + dur) / 2) * 2, 2, midiToHz(48 + tonic) * shift, 0.12); addVoice(out, sampleRate, Math.floor((t + dur) / 2) * 2, 2, midiToHz(48 + tonic + (minor ? 3 : 4)) * shift, 0.08); addVoice(out, sampleRate, Math.floor((t + dur) / 2) * 2, 2, midiToHz(48 + tonic + 7) * shift, 0.08); }
    t += dur;
  }
  return { audio: out, sampleRate };
}

export interface MelodyNote { start: number; dur: number; midi: number }
export function melodyTrack(notes: MelodyNote[], seconds: number, sampleRate = 44100, vibrato = 0.004) {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (const note of notes) addVoice(out, sampleRate, note.start, note.dur, midiToHz(note.midi), 0.3, vibrato);
  return { audio: out, sampleRate };
}
