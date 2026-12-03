import { useMemo, useState, type ReactNode } from "react";
import { Camera, Check, Gauge, Mic, Music2, SlidersHorizontal, Sparkles } from "lucide-react";
import { Segmented } from "@/components/engines/music-ui";
import { STUDIO_PRESETS, type StudioPresetCategory } from "@/lib/live-studio/studio-presets";
import { NOTE_NAMES, SCALES, formatCents, noteName, readTuner } from "@/lib/live-studio/music-theory";
import { LOOK_ASPECTS, LOOK_GRADES, LOOK_SCENES, type LookSettings } from "@/lib/live-studio/compositor";
import type { VoiceChainConfig, VoiceChainMeters } from "@/lib/live-studio/voice-chain";

const ACCENT_SWATCHES = ["#22d3ee", "#a78bfa", "#f472b6", "#fb923c", "#34d399", "#facc15", "#f87171", "#60a5fa"] as const;

function Panel({ id, children }: { id?: string; icon?: ReactNode; title?: string; description?: string; children: ReactNode }) {
  return <div id={id} className="min-w-0 space-y-3">{children}</div>;
}

function Toggle({ label, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 shrink-0" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} /><span className="font-medium">{label}</span></label>;
}

function Slider({ label, value, min, max, step, disabled, format, onChange }: { label: string; value: number; min: number; max: number; step: number; disabled?: boolean; format?: (value: number) => string; onChange: (value: number) => void }) {
  return <label className="block text-sm">{label}: <span className="font-mono text-xs">{format ? format(value) : value}</span><input aria-label={label} className="mt-2 block w-full" type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

/* ------------------------------------------------------------------ */

const PRESET_GROUPS: ReadonlyArray<{ id: Exclude<StudioPresetCategory, "all">; label: string }> = [
  { id: "voice", label: "Voice" }, { id: "instrument", label: "Instrument" }, { id: "speech", label: "Talking" },
];

/** What are you recording, then one row of cards to swipe through. Names only. */
export function StudioPresetPicker({ selectedId, disabled, onSelect }: { selectedId: string; disabled: boolean; onSelect: (id: string) => void }) {
  const selected = STUDIO_PRESETS.find((preset) => preset.id === selectedId);
  const [group, setGroup] = useState<Exclude<StudioPresetCategory, "all">>(() => selected?.category ?? "voice");
  const visible = useMemo(() => STUDIO_PRESETS.filter((preset) => preset.category === group), [group]);
  return <div id="live-studio-presets" className="min-w-0 space-y-3">
    <Segmented label="What are you recording?" options={PRESET_GROUPS} value={group} onChange={setGroup} />
    <div role="radiogroup" aria-label="Sound style" className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-2">
      {visible.map((preset) => {
        const on = selectedId === preset.id;
        return <button key={preset.id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onSelect(preset.id)}
          className={`flex min-h-20 w-[8.5rem] shrink-0 snap-start flex-col justify-between rounded-xl border p-3 text-left transition disabled:opacity-60 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface hover:bg-surface-2"}`}>
          <span className="flex items-start justify-between gap-2"><strong className="text-sm leading-tight">{preset.label}</strong>{on ? <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" /> : null}</span>
          {preset.usesAutoPitch ? <Sparkles size={14} aria-label="Auto-tune" className="mt-2 text-muted" /> : <span className="mt-2 h-3.5" />}
        </button>;
      })}
    </div>
  </div>;
}

/* ------------------------------------------------------------------ */

export function NoiseCleanupPanel({ config, disabled, meters, onChange }: { config: VoiceChainConfig; disabled: boolean; meters: VoiceChainMeters | null; onChange: (next: VoiceChainConfig) => void }) {
  const set = <K extends keyof VoiceChainConfig>(key: K, patch: Partial<VoiceChainConfig[K]>) => onChange({ ...config, [key]: { ...config[key], ...patch } });
  const reduction = meters && meters.noiseReductionDb < -0.5 ? `${meters.noiseReductionDb.toFixed(0)} dB` : "—";
  return <Panel id="live-noise-panel" icon={<Mic size={18} />} title="Noise & cleanup">
    <Toggle label="Reduce background noise" checked={config.noise.enabled} disabled={disabled} onChange={(enabled) => set("noise", { enabled })} />
    {config.noise.enabled ? <div className="space-y-3 border-l-2 border-border pl-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="What are you recording">
        {([["voice", "Voice"], ["instrument", "Instrument"]] as const).map(([mode, label]) => <button key={mode} type="button" disabled={disabled} aria-pressed={config.noise.mode === mode} onClick={() => set("noise", { mode })} className={`min-h-9 rounded-lg border px-3 py-2 text-xs ${config.noise.mode === mode ? "border-accent bg-accent-soft font-semibold" : "border-border hover:bg-surface-2"}`}>{label}</button>)}
      </div>
      <Slider label="Strength" value={Math.round(config.noise.strength * 100)} min={0} max={100} step={5} disabled={disabled} format={(value) => `${value}%`} onChange={(value) => set("noise", { strength: value / 100 })} />

      <Toggle label="Learn the room first (recommended)" checked={config.noise.learnFromPreRoll} disabled={disabled} onChange={(learnFromPreRoll) => set("noise", { learnFromPreRoll })} />
      <label className="block text-sm">Processing<select className="mt-2 block min-h-10 w-full rounded-lg border border-border bg-bg px-2" value={config.noise.quality} disabled={disabled} onChange={(event) => set("noise", { quality: event.target.value === "fast" ? "fast" : "balanced" })}><option value="balanced">Best quality (about 19 ms delay)</option><option value="fast">Lowest delay (about 8 ms)</option></select></label>
    </div> : null}
    <Toggle label="Remove mains hum" checked={config.hum.enabled} disabled={disabled} onChange={(enabled) => set("hum", { enabled })} />
    {config.hum.enabled ? <div className="flex flex-wrap gap-2 border-l-2 border-border pl-3" role="group" aria-label="Mains frequency">{([50, 60] as const).map((mains) => <button key={mains} type="button" disabled={disabled} aria-pressed={config.hum.mains === mains} onClick={() => set("hum", { mains })} className={`min-h-9 rounded-lg border px-3 py-2 text-xs ${config.hum.mains === mains ? "border-accent bg-accent-soft font-semibold" : "border-border hover:bg-surface-2"}`}>{mains} Hz</button>)}</div> : null}
    <Toggle label="Noise gate" checked={config.gate.enabled} disabled={disabled} onChange={(enabled) => set("gate", { enabled })} />
    {config.gate.enabled ? <div className="space-y-3 border-l-2 border-border pl-3">
      <Slider label="Gate threshold" value={config.gate.thresholdDb} min={-80} max={-20} step={1} disabled={disabled} format={(value) => `${value} dB`} onChange={(thresholdDb) => set("gate", { thresholdDb })} />
      <Slider label="Release" value={config.gate.releaseMs} min={20} max={800} step={10} disabled={disabled} format={(value) => `${value} ms`} onChange={(releaseMs) => set("gate", { releaseMs })} />

    </div> : null}
    <Toggle label="De-esser" checked={config.deEsser.enabled} disabled={disabled} onChange={(enabled) => set("deEsser", { enabled })} />
    {config.deEsser.enabled ? <div className="border-l-2 border-border pl-3"><Slider label="De-esser amount" value={Math.round(config.deEsser.amount * 100)} min={0} max={100} step={5} disabled={disabled} format={(value) => `${value}%`} onChange={(value) => set("deEsser", { amount: value / 100 })} /></div> : null}
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-surface-2/60 p-3 text-xs" role="status" aria-live="polite">
      <span className="inline-flex items-center gap-1"><Gauge size={14} aria-hidden="true" /> Noise removed: <strong className="font-mono">{reduction}</strong></span>
      <span>Room profile: <strong>{meters?.noiseLearned ? "learned" : config.noise.enabled ? "adaptive" : "off"}</strong></span>
      {config.gate.enabled ? <span>Gate: <strong>{meters ? (meters.gateOpen ? "open" : "closed") : "—"}</strong></span> : null}
    </div>
  </Panel>;
}

/* ------------------------------------------------------------------ */

export function AutoPitchPanel({ config, disabled, meters, onChange }: { config: VoiceChainConfig; disabled: boolean; meters: VoiceChainMeters | null; onChange: (next: VoiceChainConfig) => void }) {
  const tune = config.tune;
  const set = (patch: Partial<VoiceChainConfig["tune"]>) => onChange({ ...config, tune: { ...tune, ...patch } });
  const reading = meters && meters.voiced ? readTuner(meters.f0, tune.refA) : null;
  const target = meters && meters.voiced && tune.enabled && meters.targetMidi !== null ? noteName(meters.targetMidi) : null;
  const scale = SCALES.find((item) => item.id === tune.scale);
  return <Panel id="live-autopitch-panel" icon={<Music2 size={18} />} title="Pitch & AutoPitch">
    <Toggle label="AutoPitch (tune while recording)" checked={tune.enabled} disabled={disabled} onChange={(enabled) => set({ enabled })} />
    {tune.enabled ? <div className="space-y-3 border-l-2 border-border pl-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Key<select className="mt-2 block min-h-10 w-full rounded-lg border border-border bg-bg px-2" value={tune.rootNote} disabled={disabled} onChange={(event) => set({ rootNote: Number(event.target.value) })}>{NOTE_NAMES.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>
        <label className="block text-sm">Scale<select className="mt-2 block min-h-10 w-full rounded-lg border border-border bg-bg px-2" value={tune.scale} disabled={disabled} onChange={(event) => set({ scale: SCALES.find((item) => item.id === event.target.value)?.id ?? "chromatic" })}>{SCALES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      </div>
      {scale ? <p className="text-xs text-muted">{scale.hint}</p> : null}
      <Slider label="Retune speed" value={tune.retuneMs} min={0} max={300} step={5} disabled={disabled} format={(value) => (value === 0 ? "instant (hard tune)" : `${value} ms`)} onChange={(retuneMs) => set({ retuneMs })} />
      <Slider label="Keep natural vibrato" value={Math.round(tune.humanize * 100)} min={0} max={100} step={5} disabled={disabled} format={(value) => `${value}%`} onChange={(value) => set({ humanize: value / 100 })} />
      <Slider label="Amount" value={Math.round(tune.amount * 100)} min={0} max={100} step={5} disabled={disabled} format={(value) => `${value}%`} onChange={(value) => set({ amount: value / 100 })} />
      <label className="block text-sm">Voice range<select className="mt-2 block min-h-10 w-full rounded-lg border border-border bg-bg px-2" value={tune.voiceRange} disabled={disabled} onChange={(event) => set({ voiceRange: event.target.value === "low" ? "low" : event.target.value === "high" ? "high" : "mid" })}><option value="low">Low (bass, baritone, bass guitar)</option><option value="mid">Middle (most voices and guitar)</option><option value="high">High (soprano, violin, flute)</option></select></label>

    </div> : null}
    <div className="rounded-lg bg-surface-2/60 p-3" role="status" aria-live="polite" aria-label="Live tuner">
      <div className="flex items-end justify-between gap-3"><div><span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Tuner</span><div className="text-3xl font-semibold leading-none">{reading ? reading.note : "—"}</div></div><div className="text-right text-xs"><div>{reading ? `${reading.frequency.toFixed(1)} Hz · ${formatCents(reading.cents)}` : "Sing or play a note"}</div>{target ? <div className="text-muted">Target {target}</div> : null}</div></div>
      <div className="relative mt-3 h-2 rounded-full bg-border" aria-hidden="true"><span className="absolute left-1/2 top-[-3px] h-[14px] w-px bg-foreground/40" />{reading ? <span className={`absolute top-[-3px] h-[14px] w-1.5 -translate-x-1/2 rounded-full ${Math.abs(reading.cents) < 8 ? "bg-emerald-500" : "bg-amber-500"}`} style={{ left: `${50 + Math.max(-50, Math.min(50, reading.cents))}%` }} /> : null}</div>
    </div>
  </Panel>;
}

/* ------------------------------------------------------------------ */

export function StudioLookPanel({ enabled, look, lyricsText, secondsPerLine, disabled, onEnabledChange, onLookChange, onLyricsChange, onSecondsPerLineChange }: {
  enabled: boolean; look: LookSettings; lyricsText: string; secondsPerLine: number; disabled: boolean;
  onEnabledChange: (value: boolean) => void; onLookChange: (next: LookSettings) => void; onLyricsChange: (value: string) => void; onSecondsPerLineChange: (value: number) => void;
}) {
  const set = (patch: Partial<LookSettings>) => onLookChange({ ...look, ...patch });
  return <Panel id="live-look-panel" icon={<Camera size={18} />} title="Studio look">
    <Toggle label="Use studio look" checked={enabled} disabled={disabled} onChange={onEnabledChange} />
    {enabled ? <div className="space-y-3 border-l-2 border-border pl-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {LOOK_SCENES.map((scene) => <button key={scene.id} type="button" disabled={disabled} aria-pressed={look.scene === scene.id} onClick={() => set({ scene: scene.id })} className={`min-h-14 rounded-lg border p-2.5 text-left text-xs transition disabled:opacity-60 ${look.scene === scene.id ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2"}`}><strong className="block text-sm">{scene.label}</strong></button>)}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Video shape">{LOOK_ASPECTS.map((aspect) => <button key={aspect.id} type="button" disabled={disabled} aria-pressed={look.aspect === aspect.id} onClick={() => set({ aspect: aspect.id })} className={`min-h-9 rounded-lg border px-3 py-2 text-xs ${look.aspect === aspect.id ? "border-accent bg-accent-soft font-semibold" : "border-border hover:bg-surface-2"}`}>{aspect.label}<span className="ml-1 text-muted">· {aspect.hint}</span></button>)}</div>
      <div><span className="text-sm">Accent colour</span><div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Accent colour">{ACCENT_SWATCHES.map((color) => <button key={color} type="button" disabled={disabled} aria-label={`Accent ${color}`} aria-pressed={look.accent === color} onClick={() => set({ accent: color })} className={`h-8 w-8 rounded-full border-2 ${look.accent === color ? "border-foreground" : "border-transparent"}`} style={{ backgroundColor: color }} />)}<input type="color" aria-label="Custom accent colour" className="h-8 w-10 rounded" value={look.accent} disabled={disabled} onChange={(event) => set({ accent: event.target.value })} /></div></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Colour grade">{LOOK_GRADES.map((grade) => <button key={grade.id} type="button" disabled={disabled} aria-pressed={look.grade === grade.id} onClick={() => set({ grade: grade.id })} className={`min-h-9 rounded-lg border px-3 py-2 text-xs ${look.grade === grade.id ? "border-accent bg-accent-soft font-semibold" : "border-border hover:bg-surface-2"}`}>{grade.label}</button>)}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Song title<input className="mt-2 block min-h-10 w-full rounded-lg border border-border bg-bg px-2" maxLength={60} value={look.title} disabled={disabled} onChange={(event) => set({ title: event.target.value })} placeholder="Lower third" /></label>
        <label className="block text-sm">Artist or subtitle<input className="mt-2 block min-h-10 w-full rounded-lg border border-border bg-bg px-2" maxLength={80} value={look.subtitle} disabled={disabled} onChange={(event) => set({ subtitle: event.target.value })} /></label>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <Toggle label="Pitch ribbon" checked={look.showPitch} disabled={disabled} onChange={(showPitch) => set({ showPitch })} />
        <Toggle label="Level & tuner" checked={look.showMeters} disabled={disabled} onChange={(showMeters) => set({ showMeters })} />
        <Toggle label="Lyrics" checked={look.showLyrics} disabled={disabled} onChange={(showLyrics) => set({ showLyrics })} />
        <Toggle label="Mirror camera" checked={look.mirrorCamera} disabled={disabled} onChange={(mirrorCamera) => set({ mirrorCamera })} />
      </div>
      <label className="block text-sm">Lyrics (optional)<textarea className="mt-2 block min-h-28 w-full rounded-lg border border-border bg-bg p-2 text-sm" maxLength={20000} value={lyricsText} disabled={disabled} onChange={(event) => onLyricsChange(event.target.value)} placeholder={"Paste lyrics, one line per row.\nOr use timed LRC lines such as:\n[00:12.50] First line"} /></label>
      <Slider label="Seconds per lyric line" value={secondsPerLine} min={1} max={12} step={0.5} disabled={disabled} format={(value) => `${value} s`} onChange={onSecondsPerLineChange} />

    </div> : null}
  </Panel>;
}

/* ------------------------------------------------------------------ */

export function CaptureOptionsPanel({ saveLossless, monitorMic, monitorDry, disabled, onSaveLossless, onMonitorMic, onMonitorDry }: {
  saveLossless: boolean; monitorMic: boolean; monitorDry: boolean; disabled: boolean;
  onSaveLossless: (value: boolean) => void; onMonitorMic: (value: boolean) => void; onMonitorDry: (value: boolean) => void;
}) {
  return <Panel id="live-capture-options" icon={<Sparkles size={18} />} title="Capture options">
    <Toggle label="Lossless WAV (24-bit)" checked={saveLossless} disabled={disabled} onChange={onSaveLossless} />
    <Toggle label="Monitor in headphones" checked={monitorMic} disabled={disabled} onChange={onMonitorMic} />
    {monitorMic ? <div className="border-l-2 border-border pl-3"><Toggle label="Use direct monitoring (no delay)" checked={monitorDry} disabled={disabled} onChange={onMonitorDry} /></div> : null}
  </Panel>;
}
