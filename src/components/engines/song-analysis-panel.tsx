import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadBlob } from "@/lib/utils";
import { chordAt, mostUsedChords, type TrackAnalysis } from "@/lib/music-studio/analysis/analyze-track";
import {
  beatMarks, capoOptions, chordBlocks, chordSeekTime, confidenceLabel, describeTuning, fitsMetronome, formatClock, inKeyChords, midiFileName, positionAt, tempoChoices, tempoIsClear,
  type BeatMark, type ChordBlock,
} from "@/lib/music-studio/analysis/analysis-view";
import { AnalysisCanceledError } from "@/lib/music-studio/analysis/dsp";
import { melodyToMidi } from "@/lib/music-studio/analysis/melody-export";

type MelodyState =
  | { kind: "idle" }
  | { kind: "working"; progress: number }
  | { kind: "done"; notes: number }
  | { kind: "error"; message: string };

export interface SongAnalysisPanelProps {
  analysis: TrackAnalysis;
  /** Name of the loaded file, used for the downloaded MIDI file name. */
  fileName: string | undefined;
  playheadSeconds: number;
  /** The tempo the studio metronome is set to right now. */
  metronomeBpm: number;
  onUseTempo: (bpm: number) => void;
  onSeek: (seconds: number) => void;
  /** Audio to turn into MIDI: the vocal stem when stems exist, otherwise the whole mix. */
  melodyBuffer: AudioBuffer | null;
  melodyFromStem: boolean;
}

const chipBase = "min-h-9 rounded-lg border px-3 py-1.5 text-xs transition";
const chipIdle = "border-border hover:bg-surface-2";
const chipOn = "border-accent bg-accent-soft text-accent";

function Stat({ label, tag, children }: { label: string; tag?: ReactNode; children: ReactNode }) {
  return <div className="min-w-0 rounded-xl border border-border bg-surface p-3">
    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</div>
    <div className="mt-1 text-lg font-semibold leading-tight">{children}</div>
    {tag ? <div className="mt-1 text-xs text-muted">{tag}</div> : null}
  </div>;
}

/** Chord blocks and beat ticks. Memoised so the moving playhead does not redraw hundreds of elements. */
const Timeline = memo(function Timeline({ blocks, marks, onSeek }: { blocks: ChordBlock[]; marks: BeatMark[]; onSeek: (seconds: number) => void }) {
  return <>
    <div className="relative h-11 overflow-hidden rounded-md border border-border bg-surface-2" role="group" aria-label="Chord timeline">
      {blocks.map((block) => <button
        key={`${block.start}-${block.label}`} type="button" onClick={() => onSeek(chordSeekTime(block))}
        title={`${block.silent ? "No clear chord" : block.label} · ${formatClock(block.start)}`}
        aria-label={`${block.silent ? "No clear chord" : block.label} at ${formatClock(block.start)}`}
        style={{ left: `${block.leftPct}%`, width: `${block.widthPct}%` }}
        className={`absolute inset-y-0 overflow-hidden border-r border-surface px-1 text-left text-[11px] font-medium leading-[2.75rem] ${block.silent ? "bg-surface-2 text-muted" : block.minor ? "bg-violet-500/20 text-violet-900 hover:bg-violet-500/30 dark:text-violet-100" : "bg-cyan-500/20 text-cyan-900 hover:bg-cyan-500/30 dark:text-cyan-100"}`}
      >{block.widthPct >= 2.2 ? (block.silent ? "–" : block.label) : ""}</button>)}
    </div>
    <div className="relative mt-1 h-6 rounded-md border border-border bg-surface-2" aria-hidden="true">
      {marks.map((mark) => <span key={mark.time} style={{ left: `${mark.leftPct}%` }} className={`absolute bottom-0 w-px ${mark.bar ? "h-full bg-fg/70" : "h-2 bg-fg/30"}`} />)}
    </div>
  </>;
});

export function SongAnalysisPanel({ analysis, fileName, playheadSeconds, metronomeBpm, onUseTempo, onSeek, melodyBuffer, melodyFromStem }: SongAnalysisPanelProps) {
  const choices = useMemo(() => tempoChoices(analysis.tempo), [analysis]);
  const [chosen, setChosen] = useState<number | null>(null);
  const tempo = chosen !== null && choices.includes(chosen) ? chosen : (choices[0] ?? 0);
  const blocks = useMemo(() => chordBlocks(analysis.chords, analysis.durationSeconds), [analysis]);
  const marks = useMemo(() => beatMarks(analysis.beats, analysis.downbeats, analysis.durationSeconds), [analysis]);
  const top = useMemo(() => mostUsedChords(analysis.chords, 6), [analysis]);
  const inKey = useMemo(() => inKeyChords(analysis.key.label, analysis.chords), [analysis]);
  const capo = useMemo(() => capoOptions(analysis.key.label), [analysis]);

  const now = chordAt(analysis.chords, playheadSeconds);
  const position = positionAt(analysis, playheadSeconds);
  const playheadPct = analysis.durationSeconds > 0 ? Math.min(100, Math.max(0, (playheadSeconds / analysis.durationSeconds) * 100)) : 0;
  const tempoFound = choices.length > 0;
  const tempoClear = tempoIsClear(analysis.tempo);
  const outOfTune = Math.abs(analysis.key.tuningCents) >= 5;

  const [melody, setMelody] = useState<MelodyState>({ kind: "idle" });
  const runRef = useRef(0);
  // A new analysis or a different source cancels a conversion that is still running; leaving the page does too.
  useEffect(() => {
    setMelody({ kind: "idle" });
    return () => { runRef.current += 1; };
  }, [analysis, melodyBuffer]);

  async function exportMelody() {
    if (!melodyBuffer) return;
    const run = ++runRef.current;
    setMelody({ kind: "working", progress: 0 });
    try {
      const channels = Array.from({ length: melodyBuffer.numberOfChannels }, (_, index) => melodyBuffer.getChannelData(index));
      const result = await melodyToMidi(channels, melodyBuffer.sampleRate, {
        bpm: tempo > 0 ? tempo : undefined, beatsPerBar: analysis.beatsPerBar, trackName: melodyFromStem ? "enV vocal melody" : "enV melody",
      }, {
        yieldEvery: 64,
        isCanceled: () => runRef.current !== run,
        onProgress: (fraction) => { if (runRef.current === run) setMelody({ kind: "working", progress: fraction }); },
      });
      if (runRef.current !== run) return;
      downloadBlob(new Blob([result.bytes.slice().buffer], { type: "audio/midi" }), midiFileName(fileName));
      setMelody({ kind: "done", notes: result.notes.length });
    } catch (cause) {
      if (cause instanceof AnalysisCanceledError || runRef.current !== run) return;
      setMelody({ kind: "error", message: cause instanceof Error ? cause.message : "Failed" });
    }
  }

  const working = melody.kind === "working";

  return <section aria-label="Song analysis" className="min-w-0 space-y-4">
    <div className="grid grid-cols-2 gap-2">
      <Stat label="Tempo" tag={tempoFound ? (tempoClear ? confidenceLabel(analysis.tempo.confidence) : "Low") : undefined}>
        {tempoFound ? <>{tempoClear ? "" : "~"}{Math.round(tempo * 10) / 10} <span className="text-xs font-normal text-muted">BPM</span></> : "—"}
      </Stat>
      <Stat label="Key" tag={<>{confidenceLabel(analysis.key.confidence)}{outOfTune ? ` · ${describeTuning(analysis.key.tuningCents)}` : ""}</>}>{analysis.key.label}</Stat>
      <Stat label="Time">{tempoFound ? `${analysis.beatsPerBar}/4` : "—"}</Stat>
      <Stat label="Now" tag={position ? `${position.bar} · ${position.beat}` : undefined}>{now && now.label !== "N" ? now.label : "–"}</Stat>
    </div>

    {tempoFound ? <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Tempo readings">
      {choices.map((bpm, index) => <button key={bpm} type="button" aria-pressed={tempo === bpm} onClick={() => setChosen(bpm)} className={`${chipBase} ${tempo === bpm ? chipOn : chipIdle}`}>
        {Math.round(bpm * 10) / 10}{index === 0 ? "" : bpm < choices[0]! ? " ½×" : " 2×"}
      </button>)}
      <Button type="button" size="sm" variant="outline" disabled={!fitsMetronome(tempo) || Math.round(tempo) === Math.round(metronomeBpm)} onClick={() => onUseTempo(tempo)}>
        {Math.round(tempo) === Math.round(metronomeBpm) ? "Metronome ✓" : `Metronome ${Math.round(tempo)}`}
      </Button>
    </div> : null}

    {analysis.key.alternatives.length ? <div className="flex flex-wrap items-center gap-2 text-xs text-muted" aria-label="Other possible keys">
      {analysis.key.alternatives.slice(0, 2).map((alt) => <span key={alt.label} className="rounded-full bg-surface-2 px-2.5 py-1">{alt.label}</span>)}
    </div> : null}

    <div className="space-y-1">
      <div className="flex justify-end text-xs text-muted"><span>{formatClock(analysis.durationSeconds)}</span></div>
      <div className="overflow-x-auto pb-1">
        <div className="relative min-w-[40rem]">
          <Timeline blocks={blocks} marks={marks} onSeek={onSeek} />
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500" style={{ left: `${playheadPct}%` }} aria-hidden="true" />
        </div>
      </div>
    </div>

    {top.length ? <div className="flex flex-wrap gap-2" aria-label="Most used chords">
      {top.map((entry) => <span key={entry.label} className="rounded-lg border border-border px-3 py-1.5 text-xs"><strong>{entry.label}</strong> <span className="text-muted">{Math.round(entry.share * 100)}%</span></span>)}
    </div> : null}

    {inKey.length ? <div className="flex flex-wrap gap-2" aria-label={`Chords in ${analysis.key.label}`}>
      {inKey.map((item) => <span key={item.degree} className={`rounded-lg border px-3 py-1.5 text-xs ${item.heard ? "border-accent bg-accent-soft text-accent" : "border-border text-muted"}`}>
        <span className="font-mono">{item.degree}</span> <strong>{item.label}</strong>
      </span>)}
    </div> : null}
    {capo.length ? <div className="flex flex-wrap gap-2 text-xs text-muted" aria-label="Capo shapes">{capo.map((option) => <span key={option.text} className="rounded-full bg-surface-2 px-2.5 py-1">{option.text}</span>)}</div> : null}

    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" size="sm" variant="outline" disabled={!melodyBuffer || working} onClick={() => void exportMelody()}>
        {working ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}
        {working ? `${Math.round(melody.progress * 100)}%` : "MIDI"}
      </Button>
      <span className="min-w-0 flex-1 text-xs text-muted" role="status">
        {melody.kind === "done" ? `${melody.notes} notes` : melody.kind === "error" ? melody.message : melodyFromStem ? "Vocal stem" : ""}
      </span>
    </div>
  </section>;
}
