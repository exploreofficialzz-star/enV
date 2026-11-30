/** One call that turns a single voice or instrument into a Standard MIDI File. Runs on this device. */
import { type AnalysisControl } from "./dsp.ts";
import { segmentNotes, trackPitch, writeMidiFile, type MidiNote } from "./melody.ts";

export interface MelodyMidiOptions {
  /** Tempo written into the file, so a DAW grid matches the song. */
  bpm?: number;
  beatsPerBar?: number;
  trackName?: string;
}

export interface MelodyMidi { bytes: Uint8Array; notes: MidiNote[] }

export class NoMelodyFoundError extends Error {
  constructor() { super("No clear melody was found. This works best on one voice or one instrument, such as a vocal stem."); this.name = "NoMelodyFoundError"; }
}

/**
 * Note times are kept in seconds from the start of the audio, so importing the file at 0:00 in a DAW lines the notes up
 * with the recording. Only the tempo and bar length come from the analysis.
 */
export async function melodyToMidi(channels: readonly Float32Array[], sampleRate: number, options: MelodyMidiOptions = {}, control?: AnalysisControl): Promise<MelodyMidi> {
  if (!channels.length || !channels[0]!.length) throw new Error("There is no audio to analyse.");
  const frames = await trackPitch(channels, sampleRate, {}, control);
  const notes = segmentNotes(frames);
  if (!notes.length) throw new NoMelodyFoundError();
  const bytes = writeMidiFile(notes, {
    ...(options.bpm && options.bpm > 0 ? { bpm: options.bpm } : {}),
    ...(options.beatsPerBar ? { beatsPerBar: options.beatsPerBar } : {}),
    trackName: options.trackName ?? "enV melody",
  });
  return { bytes, notes };
}
