import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, LoaderCircle, Music2 } from "lucide-react";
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

function Stat({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return <div className="min-w-0 rounded-lg border border-border p-3">
    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</div>
    <div className="mt-1 text-lg font-semibold leading-tight">{children}</div>
    {note ? <div className="mt-1 text-xs leading-snug text-muted">{note}</div> : null}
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
  const keyConfidence = confidenceLabel(analysis.key.confidence);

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
      setMelody({ kind: "error", message: cause instanceof Error ? cause.message : "Could not turn this audio into MIDI." });
    }
  }

  const working = melody.kind === "working";

  return <section aria-label="Song analysis" className="min-w-0 space-y-4 rounded-xl border border-border p-4">
    <div className="flex items-start gap-2">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><Music2 size={18} /></div>
      <div className="min-w-0">
        <h3 className="font-semibold">Song analysis</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">Worked out on this device from the audio; nothing is uploaded. These are estimates, so check them by ear, especially on live, dense or heavily processed music.</p>
      </div>
    </div>

    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <Stat label="Tempo" note={!tempoFound ? "No steady beat was found, so there is no tempo or bar grid." : tempoClear ? `${confidenceLabel(analysis.tempo.confidence)} confidence` : "Weak guess: no steady beat stood out, so the bar grid may be off."}>
        {tempoFound ? <>{tempoClear ? "" : "~"}{Math.round(tempo * 10) / 10} <span className="text-xs font-normal text-muted">BPM</span></> : "—"}
      </Stat>
      <Stat label="Key" note={`${keyConfidence} confidence · ${describeTuning(analysis.key.tuningCents)}`}>{analysis.key.label}</Stat>
      <Stat label="Time" note={tempoFound ? (!tempoClear || analysis.meterConfidence < 0.33 ? "Bar starts are a rough guess" : "Bar starts marked on the grid") : undefined}>
        {tempoFound ? `${analysis.beatsPerBar}/4` : "—"}
      </Stat>
      <Stat label="Now playing" note={position ? `Bar ${position.bar} · beat ${position.beat}` : tempoFound ? "Before the first bar" : undefined}>
        {now && now.label !== "N" ? now.label : "–"}
      </Stat>
    </div>

    {tempoFound ? <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Tempo readings">
        <span className="text-xs text-muted">Feels different? Try</span>
        {choices.map((bpm, index) => <button key={bpm} type="button" aria-pressed={tempo === bpm} onClick={() => setChosen(bpm)} className={`${chipBase} ${tempo === bpm ? chipOn : chipIdle}`}>
          {Math.round(bpm * 10) / 10}{index === 0 ? " (detected)" : bpm < choices[0]! ? " half time" : " double time"}
        </button>)}
        <Button type="button" size="sm" variant="outline" disabled={!fitsMetronome(tempo) || Math.round(tempo) === Math.round(metronomeBpm)} onClick={() => onUseTempo(tempo)}>
          {Math.round(tempo) === Math.round(metronomeBpm) ? "Metronome matches" : fitsMetronome(tempo) ? `Set metronome to ${Math.round(tempo)}` : "Outside metronome range"}
        </Button>
      </div>
    </div> : null}

    {analysis.key.alternatives.length ? <p className="text-xs text-muted">
      Also close: {analysis.key.alternatives.slice(0, 2).map((alt) => alt.label).join(", ")}. A key and its relative (for example C major and A minor) share the same notes, so they are easy to mix up.
    </p> : null}

    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs text-muted"><span>Chords and beats (tap a chord to jump there)</span><span>{formatClock(analysis.durationSeconds)}</span></div>
      <div className="overflow-x-auto pb-1">
        <div className="relative min-w-[40rem]">
          <Timeline blocks={blocks} marks={marks} onSeek={onSeek} />
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500" style={{ left: `${playheadPct}%` }} aria-hidden="true" />
        </div>
      </div>
    </div>

    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Most used chords</h4>
        {top.length ? <div className="mt-2 flex flex-wrap gap-2">
          {top.map((entry) => <span key={entry.label} className="rounded-lg border border-border px-3 py-1.5 text-xs"><strong>{entry.label}</strong> <span className="text-muted">{Math.round(entry.share * 100)}%</span></span>)}
        </div> : <p className="mt-2 text-xs text-muted">No clear chords were found.</p>}
        <p className="mt-2 text-xs text-muted">Major and minor chords only. Seventh, suspended and other colours are read as the nearest plain chord.</p>
      </div>
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Chords that fit {analysis.key.label}</h4>
        {inKey.length ? <div className="mt-2 flex flex-wrap gap-2">
          {inKey.map((item) => <span key={item.degree} className={`rounded-lg border px-3 py-1.5 text-xs ${item.heard ? "border-accent bg-accent-soft text-accent" : "border-border text-muted"}`}>
            <span className="font-mono">{item.degree}</span> <strong>{item.label}</strong>
          </span>)}
        </div> : null}
        <p className="mt-2 text-xs text-muted">Highlighted chords were also heard in the song.</p>
        {capo.length ? <p className="mt-2 text-xs text-muted"><span className="font-semibold">Easy guitar shapes:</span> {capo.map((option) => option.text).join(" · ")}</p> : null}
      </div>
    </div>

    <div className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" variant="outline" disabled={!melodyBuffer || working} onClick={() => void exportMelody()}>
          {working ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}
          {working ? `Reading melody… ${Math.round(melody.progress * 100)}%` : "Download melody as MIDI"}
        </Button>
        <span className="min-w-0 flex-1 text-xs text-muted" role="status">
          {melody.kind === "done" ? `Saved ${melody.notes} notes. Import the file at 0:00 in your music software to line it up with the song.`
            : melody.kind === "error" ? melody.message
            : melodyFromStem ? "Uses the vocal stem."
            : "Works best on one voice or instrument. Split stems first and it will use the vocal stem; for now it would read the whole mix."}
        </span>
      </div>
    </div>
  </section>;
}
