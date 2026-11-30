/**
 * Monophonic melody to MIDI: YIN pitch tracking, note segmentation and a Standard MIDI File writer.
 * It follows ONE voice or instrument at a time (a vocal stem, a lead line, a bass), not chords or full mixes.
 */
import { decimate, maybeYield, toMono, type AnalysisControl } from "./dsp.ts";

export interface PitchFrame { time: number; hz: number; voiced: boolean; rms: number; confidence: number }

export interface PitchOptions { minHz?: number; maxHz?: number; threshold?: number; hopSeconds?: number; silenceRms?: number }

export async function trackPitch(channels: readonly Float32Array[], sampleRate: number, options: PitchOptions = {}, control?: AnalysisControl): Promise<PitchFrame[]> {
  const minHz = options.minHz ?? 65, maxHz = options.maxHz ?? 1100, threshold = options.threshold ?? 0.15;
  const factor = Math.max(1, Math.round(sampleRate / 11025));
  const mono = decimate(toMono(channels), factor);
  const rate = sampleRate / factor;
  const tauMax = Math.ceil(rate / minHz) + 2, tauMin = Math.max(2, Math.floor(rate / maxHz));
  const window = Math.max(512, Math.ceil(tauMax * 1.5));
  const step = Math.max(1, Math.round((options.hopSeconds ?? 0.02) * rate));
  const frames = Math.max(0, Math.floor((mono.length - window - tauMax) / step) + 1);
  const silence = options.silenceRms ?? 0.006;
  const diff = new Float64Array(tauMax + 1), cmnd = new Float64Array(tauMax + 1);
  const out: PitchFrame[] = [];
  for (let f = 0; f < frames; f++) {
    const start = f * step;
    let energy = 0;
    for (let i = 0; i < window; i++) energy += mono[start + i]! * mono[start + i]!;
    const rms = Math.sqrt(energy / window);
    const time = (start + (window + tauMax) / 2) / rate;
    if (rms < silence) { out.push({ time, hz: 0, voiced: false, rms, confidence: 0 }); await maybeYield(control, f, frames); continue; }
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let j = 0; j < window; j++) { const d = mono[start + j]! - mono[start + j + tau]!; sum += d * d; }
      diff[tau] = sum;
    }
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= tauMax; tau++) { running += diff[tau]!; cmnd[tau] = running > 0 ? (diff[tau]! * tau) / running : 1; }
    let found = -1;
    for (let tau = tauMin; tau < tauMax - 1; tau++) {
      if (cmnd[tau]! < threshold) { while (tau + 1 < tauMax - 1 && cmnd[tau + 1]! < cmnd[tau]!) tau++; found = tau; break; }
    }
    if (found < 0) { out.push({ time, hz: 0, voiced: false, rms, confidence: 0 }); await maybeYield(control, f, frames); continue; }
    const a = cmnd[found - 1]!, b = cmnd[found]!, c = cmnd[found + 1]!;
    const denominator = a - 2 * b + c;
    const tau = denominator > 1e-12 ? found + (a - c) / (2 * denominator) : found;
    out.push({ time, hz: rate / tau, voiced: true, rms, confidence: Math.max(0, 1 - b) });
    await maybeYield(control, f, frames);
  }
  return out;
}

export interface MidiNote { start: number; end: number; midi: number; velocity: number }

export interface SegmentOptions { minNoteSeconds?: number; maxGapSeconds?: number; splitSemitones?: number; minMidi?: number; maxMidi?: number }

const hzToMidiFloat = (hz: number) => 69 + 12 * Math.log2(hz / 440);
const medianOf = (values: number[]) => { const s = [...values].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };

export function segmentNotes(frames: readonly PitchFrame[], options: SegmentOptions = {}): MidiNote[] {
  const minNote = options.minNoteSeconds ?? 0.08, maxGap = options.maxGapSeconds ?? 0.06, split = options.splitSemitones ?? 0.65;
  const minMidi = options.minMidi ?? 28, maxMidi = options.maxMidi ?? 100;
  if (frames.length < 2) return [];
  const hop = frames[1]!.time - frames[0]!.time;
  const notes: MidiNote[] = [];
  let i = 0;
  while (i < frames.length) {
    if (!frames[i]!.voiced) { i++; continue; }
    let j = i; while (j < frames.length && frames[j]!.voiced) j++;
    // One run of consecutive voiced frames: smooth the pitch, then split where it moves to a new note.
    const run = frames.slice(i, j);
    const raw = run.map((frame) => hzToMidiFloat(frame.hz));
    const smooth = raw.map((_, k) => medianOf(raw.slice(Math.max(0, k - 2), Math.min(raw.length, k + 3))));
    let startIndex = 0, centre = smooth[0]!, away = 0;
    const closeNote = (from: number, to: number) => {
      const pitches = smooth.slice(from, to); if (!pitches.length) return;
      const midi = Math.round(medianOf(pitches));
      const rms = run.slice(from, to).reduce((a, f) => a + f.rms, 0) / pitches.length;
      const velocity = Math.max(25, Math.min(115, Math.round(30 + ((20 * Math.log10(Math.max(rms, 1e-4)) + 40) / 30) * 80)));
      notes.push({ start: run[from]!.time - hop / 2, end: run[to - 1]!.time + hop / 2, midi, velocity });
    };
    for (let k = 1; k < smooth.length; k++) {
      if (Math.abs(smooth[k]! - centre) > split) {
        away++;
        if (away >= 2) { closeNote(startIndex, k - away + 1); startIndex = k - away + 1; centre = medianOf(smooth.slice(startIndex, k + 1)); away = 0; }
      } else { away = 0; centre = centre * 0.8 + smooth[k]! * 0.2; }
    }
    closeNote(startIndex, smooth.length);
    i = j;
  }
  // Join notes of the same pitch split by a tiny dropout, then drop anything too short or out of range.
  const merged: MidiNote[] = [];
  for (const note of notes) {
    const last = merged[merged.length - 1];
    if (last && last.midi === note.midi && note.start - last.end <= maxGap) { last.end = note.end; last.velocity = Math.max(last.velocity, note.velocity); }
    else merged.push({ ...note });
  }
  return merged.filter((n) => n.end - n.start >= minNote && n.midi >= minMidi && n.midi <= maxMidi).map((n) => ({ ...n, start: Math.max(0, n.start) }));
}

/* ---------------- Standard MIDI File (format 0) ---------------- */

function variableLength(value: number): number[] {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) bytes.unshift((v & 0x7f) | 0x80);
  return bytes;
}

export interface MidiFileOptions { bpm?: number; ppq?: number; trackName?: string; beatsPerBar?: number; program?: number }

export function writeMidiFile(notes: readonly MidiNote[], options: MidiFileOptions = {}): Uint8Array {
  const bpm = Math.max(20, Math.min(400, options.bpm ?? 120)), ppq = options.ppq ?? 480, perBar = options.beatsPerBar ?? 4;
  const toTicks = (seconds: number) => Math.round((seconds * bpm * ppq) / 60);
  const events: Array<{ tick: number; order: number; bytes: number[] }> = [];
  const microseconds = Math.round(60_000_000 / bpm);
  events.push({ tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (microseconds >> 16) & 0xff, (microseconds >> 8) & 0xff, microseconds & 0xff] });
  events.push({ tick: 0, order: 1, bytes: [0xff, 0x58, 0x04, perBar, 2, 24, 8] });
  const name = Array.from(new TextEncoder().encode((options.trackName ?? "enV melody").slice(0, 60)));
  events.push({ tick: 0, order: 2, bytes: [0xff, 0x03, name.length, ...name] });
  if (options.program !== undefined) events.push({ tick: 0, order: 3, bytes: [0xc0, Math.max(0, Math.min(127, options.program))] });
  for (const note of notes) {
    const on = toTicks(note.start), off = Math.max(on + 1, toTicks(note.end));
    const pitch = Math.max(0, Math.min(127, Math.round(note.midi))), velocity = Math.max(1, Math.min(127, Math.round(note.velocity)));
    events.push({ tick: on, order: 5, bytes: [0x90, pitch, velocity] });
    events.push({ tick: off, order: 4, bytes: [0x80, pitch, 0] }); // note-off sorts before a note-on on the same tick
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let previous = 0;
  for (const event of events) { body.push(...variableLength(event.tick - previous), ...event.bytes); previous = event.tick; }
  body.push(0x00, 0xff, 0x2f, 0x00);
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (ppq >> 8) & 0xff, ppq & 0xff];
  const length = body.length;
  return Uint8Array.from([...header, 0x4d, 0x54, 0x72, 0x6b, (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff, ...body]);
}
