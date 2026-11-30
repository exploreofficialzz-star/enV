import { EQ_PROFILES, type AmpCharacter, type EqProfileId, type VocalPresetId } from "../engines/vocal-presets.ts";
import { DEFAULT_VOICE_CHAIN_CONFIG, normalizeVoiceChainConfig, type VoiceChainConfig } from "./voice-chain.ts";

export type StudioPresetCategory = "voice" | "instrument" | "speech";

/** What the user is recording decides how the noise reducer and gate behave. */
export interface StudioPresetSettings {
  presetId: VocalPresetId;
  eqProfile: EqProfileId;
  eqBandsDb: number[];
  highPassHz: number | null;
  lowPassHz: number | null;
  compressorThresholdDb: number;
  compressorRatio: number;
  outputGainDb: number;
  reverbAmount: number;
  delayAmount: number;
  ampCharacter: AmpCharacter;
  ampDrive: number;
  ampBassDb: number;
  ampMidDb: number;
  ampTrebleDb: number;
  chain: VoiceChainConfig;
}

export interface StudioPreset {
  id: string;
  label: string;
  category: StudioPresetCategory;
  description: string;
  /** Plain-language tip shown under the picker. */
  tip: string;
  /** True when the preset turns on pitch correction (so the UI can show the key and scale controls). */
  usesAutoPitch: boolean;
  settings: Omit<StudioPresetSettings, "eqBandsDb" | "chain"> & { chain: Partial<{ [K in keyof VoiceChainConfig]: Partial<VoiceChainConfig[K]> }> };
}

type PresetSettings = StudioPreset["settings"];

function sound(partial: Partial<PresetSettings> & Pick<PresetSettings, "presetId" | "eqProfile">): PresetSettings {
  return {
    highPassHz: null, lowPassHz: null, compressorThresholdDb: -22, compressorRatio: 3, outputGainDb: 0,
    reverbAmount: 100, delayAmount: 100, ampCharacter: "clean", ampDrive: 25, ampBassDb: 0, ampMidDb: 0, ampTrebleDb: 0,
    chain: {},
    ...partial,
  };
}

export const STUDIO_PRESETS: readonly StudioPreset[] = [
  {
    id: "pop-polish", label: "Pop Polish", category: "voice", usesAutoPitch: true,
    description: "Clean, forward lead vocal with gentle tuning, de-essing and room-noise reduction.",
    tip: "Pick your song's key under AutoPitch. If you are unsure, leave Chromatic.",
    settings: sound({ presetId: "pop", eqProfile: "vocal-clarity", compressorThresholdDb: -24, compressorRatio: 3.2, chain: { noise: { enabled: true, strength: 0.55, mode: "voice" }, deEsser: { enabled: true, amount: 0.5 }, tune: { enabled: true, retuneMs: 45, humanize: 0.4, amount: 0.85, maxCents: 150 } } }),
  },
  {
    id: "natural-autopitch", label: "Natural AutoPitch", category: "voice", usesAutoPitch: true,
    description: "Transparent tuning that keeps your vibrato and phrasing while nudging flat or sharp notes.",
    tip: "Slow retune and high humanize keep it natural. Works best on one voice at a time.",
    settings: sound({ presetId: "natural-tune", eqProfile: "vocal-clarity", compressorThresholdDb: -23, compressorRatio: 2.8, chain: { noise: { enabled: true, strength: 0.5, mode: "voice" }, deEsser: { enabled: true, amount: 0.4 }, tune: { enabled: true, retuneMs: 90, humanize: 0.7, amount: 1, maxCents: 150 } } }),
  },
  {
    id: "hard-tune", label: "Hard Tune", category: "voice", usesAutoPitch: true,
    description: "Instant note snapping for the robotic, stepped sound heard in trap and modern pop.",
    tip: "Choose the right key and scale. Notes outside the scale are pulled to the nearest allowed note.",
    settings: sound({ presetId: "hard-tune", eqProfile: "lead-vocal", compressorThresholdDb: -24, compressorRatio: 3.5, reverbAmount: 70, chain: { noise: { enabled: true, strength: 0.6, mode: "voice" }, deEsser: { enabled: true, amount: 0.55 }, tune: { enabled: true, retuneMs: 0, humanize: 0, amount: 1, maxCents: 300 } } }),
  },
  {
    id: "rnb-silk", label: "R&B Silk", category: "voice", usesAutoPitch: true,
    description: "Smooth, close vocal with soft tuning that lets runs and slides through.",
    tip: "Keep humanize high so slides and riffs are not flattened.",
    settings: sound({ presetId: "rnb", eqProfile: "intimate", compressorThresholdDb: -23, compressorRatio: 2.8, reverbAmount: 110, chain: { noise: { enabled: true, strength: 0.5, mode: "voice" }, deEsser: { enabled: true, amount: 0.5 }, tune: { enabled: true, retuneMs: 110, humanize: 0.75, amount: 0.9, maxCents: 150 } } }),
  },
  {
    id: "rap-clean", label: "Rap Clean", category: "voice", usesAutoPitch: false,
    description: "Tight, punchy vocal. The gate removes room noise between lines.",
    tip: "Raise the gate threshold if breaths or room noise leak through between lines.",
    settings: sound({ presetId: "rap", eqProfile: "lead-vocal", highPassHz: 100, compressorThresholdDb: -26, compressorRatio: 4.5, reverbAmount: 60, chain: { noise: { enabled: true, strength: 0.7, mode: "voice" }, gate: { enabled: true, thresholdDb: -48, rangeDb: -45, holdMs: 70, releaseMs: 120 }, deEsser: { enabled: true, amount: 0.6 }, tune: { enabled: false } } }),
  },
  {
    id: "rock-grit", label: "Rock Grit", category: "voice", usesAutoPitch: false,
    description: "Edgy vocal with light crunch and a gate to keep the amp and stage noise down.",
    tip: "Turn the drive down if words become hard to understand.",
    settings: sound({ presetId: "clean", eqProfile: "lead-vocal", compressorThresholdDb: -25, compressorRatio: 4, ampCharacter: "crunch", ampDrive: 28, ampMidDb: 1, reverbAmount: 80, chain: { noise: { enabled: true, strength: 0.5, mode: "voice" }, gate: { enabled: true, thresholdDb: -46, rangeDb: -35, holdMs: 100, releaseMs: 180 }, tune: { enabled: false } } }),
  },
  {
    id: "gospel-lift", label: "Gospel / Choir Lift", category: "voice", usesAutoPitch: true,
    description: "Warm, open vocal with a big room and light tuning that keeps expressive vibrato.",
    tip: "Great for worship and choir leads. Keep the backing level moderate in a big room.",
    settings: sound({ presetId: "arena", eqProfile: "warm", compressorThresholdDb: -24, compressorRatio: 3, reverbAmount: 120, chain: { noise: { enabled: true, strength: 0.45, mode: "voice" }, deEsser: { enabled: true, amount: 0.35 }, tune: { enabled: true, retuneMs: 100, humanize: 0.8, amount: 0.8, maxCents: 120 } } }),
  },
  {
    id: "singer-songwriter", label: "Singer-Songwriter", category: "voice", usesAutoPitch: false,
    description: "Intimate, natural voice. Light noise reduction and no tuning.",
    tip: "Best in a quiet room. Learn the room tone for the cleanest result.",
    settings: sound({ presetId: "acoustic", eqProfile: "intimate", compressorThresholdDb: -22, compressorRatio: 2.2, reverbAmount: 90, chain: { noise: { enabled: true, strength: 0.4, mode: "voice" }, deEsser: { enabled: true, amount: 0.3 }, tune: { enabled: false } } }),
  },
  {
    id: "dream-vocal", label: "Dream Vocal", category: "voice", usesAutoPitch: true,
    description: "Spacious, floating vocal with gentle tuning and a long ambient tail.",
    tip: "Long reverb can blur fast lyrics. Reduce Reverb amount in the sound controls if needed.",
    settings: sound({ presetId: "dream-hall", eqProfile: "air", compressorThresholdDb: -21, compressorRatio: 2.4, reverbAmount: 110, chain: { noise: { enabled: true, strength: 0.5, mode: "voice" }, deEsser: { enabled: true, amount: 0.45 }, tune: { enabled: true, retuneMs: 70, humanize: 0.5, amount: 0.9, maxCents: 150 } } }),
  },
  {
    id: "lofi-bedroom", label: "Lo-Fi Bedroom", category: "voice", usesAutoPitch: false,
    description: "Warm, band-limited vocal with soft saturation for a tape-and-bedroom feel.",
    tip: "Noise reduction is kept light so the character stays intact.",
    settings: sound({ presetId: "lofi", eqProfile: "warm", compressorThresholdDb: -25, compressorRatio: 4, ampCharacter: "tube", ampDrive: 20, reverbAmount: 70, chain: { noise: { enabled: true, strength: 0.3, mode: "voice" }, tune: { enabled: false } } }),
  },
  {
    id: "podcast-voiceover", label: "Podcast / Voice-over", category: "speech", usesAutoPitch: false,
    description: "Spoken-word clarity with strong room-noise removal, gating and de-essing.",
    tip: "Speech tolerates stronger noise reduction than singing. Learn the room tone first.",
    settings: sound({ presetId: "podcast", eqProfile: "podcast", highPassHz: 95, compressorThresholdDb: -25, compressorRatio: 3.4, reverbAmount: 0, delayAmount: 0, chain: { noise: { enabled: true, strength: 0.85, mode: "voice" }, gate: { enabled: true, thresholdDb: -50, rangeDb: -40, holdMs: 120, releaseMs: 200 }, deEsser: { enabled: true, amount: 0.6 }, tune: { enabled: false } } }),
  },
  {
    id: "acoustic-guitar", label: "Acoustic Guitar", category: "instrument", usesAutoPitch: false,
    description: "Natural body and sparkle. Gentle noise reduction that keeps the sustain and string noise natural.",
    tip: "No gate by default so notes can ring out. Use the tuner readout to check tuning before you record.",
    settings: sound({ presetId: "acoustic", eqProfile: "warm", highPassHz: 80, compressorThresholdDb: -20, compressorRatio: 2.2, reverbAmount: 70, chain: { noise: { enabled: true, strength: 0.35, mode: "instrument" }, gate: { enabled: false }, deEsser: { enabled: false }, tune: { enabled: false } } }),
  },
  {
    id: "electric-clean", label: "Electric Guitar (Clean)", category: "instrument", usesAutoPitch: false,
    description: "Clean amp tone with hum filtering for single-coil pickups and a light gate.",
    tip: "Pick 50 Hz or 60 Hz mains under Noise & cleanup to match your country.",
    settings: sound({ presetId: "clean", eqProfile: "bright", highPassHz: 80, compressorThresholdDb: -20, compressorRatio: 2.5, ampCharacter: "tube", ampDrive: 15, reverbAmount: 60, chain: { noise: { enabled: true, strength: 0.45, mode: "instrument" }, hum: { enabled: true }, gate: { enabled: true, thresholdDb: -52, rangeDb: -30, holdMs: 140, releaseMs: 300 }, tune: { enabled: false } } }),
  },
  {
    id: "electric-crunch", label: "Electric Guitar (Crunch)", category: "instrument", usesAutoPitch: false,
    description: "Driven rhythm and lead tone. Hum filter and a tighter gate control amp hiss.",
    tip: "High gain amplifies hum. Keep the gate threshold just above the noise between notes.",
    settings: sound({ presetId: "clean", eqProfile: "lead-vocal", highPassHz: 90, compressorThresholdDb: -22, compressorRatio: 3, ampCharacter: "crunch", ampDrive: 50, ampMidDb: 1.5, reverbAmount: 50, chain: { noise: { enabled: true, strength: 0.5, mode: "instrument" }, hum: { enabled: true }, gate: { enabled: true, thresholdDb: -46, rangeDb: -40, holdMs: 90, releaseMs: 200 }, tune: { enabled: false } } }),
  },
  {
    id: "bass-di", label: "Bass (Direct)", category: "instrument", usesAutoPitch: false,
    description: "Solid low end with firm compression. Keeps the deep notes and trims rumble below the range.",
    tip: "A high-pass near 35 Hz keeps clean sub-bass. Check the tuner for your open strings.",
    settings: sound({ presetId: "clean", eqProfile: "flat", highPassHz: 35, lowPassHz: 9000, compressorThresholdDb: -22, compressorRatio: 4, reverbAmount: 0, delayAmount: 0, chain: { noise: { enabled: true, strength: 0.3, mode: "instrument" }, hum: { enabled: true }, gate: { enabled: false }, tune: { enabled: false } } }),
  },
  {
    id: "keys-piano", label: "Keys / Piano", category: "instrument", usesAutoPitch: false,
    description: "Open, balanced tone with minimal processing so decay and pedal tails are not cut off.",
    tip: "The gate is off so long sustained notes are never chopped.",
    settings: sound({ presetId: "clean", eqProfile: "flat", highPassHz: 40, compressorThresholdDb: -18, compressorRatio: 1.8, reverbAmount: 60, chain: { noise: { enabled: true, strength: 0.3, mode: "instrument" }, gate: { enabled: false }, tune: { enabled: false } } }),
  },
  {
    id: "violin-strings", label: "Violin / Strings", category: "instrument", usesAutoPitch: false,
    description: "Warm, smooth strings with a touch of room and gentle de-essing of bow hiss.",
    tip: "Use the tuner readout while tuning. Noise reduction is light so bowing detail stays.",
    settings: sound({ presetId: "warm", eqProfile: "soft", highPassHz: 120, compressorThresholdDb: -20, compressorRatio: 2, reverbAmount: 90, chain: { noise: { enabled: true, strength: 0.35, mode: "instrument" }, deEsser: { enabled: true, amount: 0.3 }, tune: { enabled: false } } }),
  },
  {
    id: "brass-sax", label: "Brass / Sax", category: "instrument", usesAutoPitch: false,
    description: "Rounded, controlled horn tone with a little air.",
    tip: "Close mics can clip on loud notes. Lower Mic input before recording.",
    settings: sound({ presetId: "clean", eqProfile: "warm", highPassHz: 85, compressorThresholdDb: -21, compressorRatio: 3, reverbAmount: 70, chain: { noise: { enabled: true, strength: 0.35, mode: "instrument" }, deEsser: { enabled: true, amount: 0.25 }, tune: { enabled: false } } }),
  },
  {
    id: "drums-percussion", label: "Drums / Percussion", category: "instrument", usesAutoPitch: false,
    description: "Punchy hits with a fast gate to cut bleed and room noise between strikes.",
    tip: "Lower the gate release for tighter hits. Raise the threshold if cymbals bleed in.",
    settings: sound({ presetId: "clean", eqProfile: "flat", highPassHz: 60, compressorThresholdDb: -20, compressorRatio: 4, reverbAmount: 30, delayAmount: 0, chain: { noise: { enabled: true, strength: 0.25, mode: "instrument" }, gate: { enabled: true, thresholdDb: -40, rangeDb: -50, attackMs: 0.8, holdMs: 25, releaseMs: 90 }, tune: { enabled: false } } }),
  },
];

export const STUDIO_PRESET_CATEGORIES: ReadonlyArray<{ id: StudioPresetCategory | "all"; label: string }> = [
  { id: "voice", label: "Vocals" },
  { id: "instrument", label: "Instruments" },
  { id: "speech", label: "Speech" },
  { id: "all", label: "All" },
];

export function getStudioPreset(id: string): StudioPreset | undefined {
  return STUDIO_PRESETS.find((preset) => preset.id === id);
}

/**
 * Resolve a preset into complete settings. `base` supplies the user's persistent chain choices
 * (for example 50 Hz vs 60 Hz mains and the chosen key) which a preset must not overwrite.
 */
export function resolveStudioPreset(preset: StudioPreset, base: VoiceChainConfig = DEFAULT_VOICE_CHAIN_CONFIG): StudioPresetSettings {
  const { chain, ...rest } = preset.settings;
  const merged = {
    noise: { ...base.noise, ...(chain.noise ?? {}) },
    hum: { ...base.hum, ...(chain.hum ?? {}) },
    gate: { ...DEFAULT_VOICE_CHAIN_CONFIG.gate, ...(chain.gate ?? {}) },
    deEsser: { ...DEFAULT_VOICE_CHAIN_CONFIG.deEsser, ...(chain.deEsser ?? {}) },
    tune: { ...base.tune, ...(chain.tune ?? {}) },
  };
  return {
    ...rest,
    eqBandsDb: [...EQ_PROFILES[rest.eqProfile].bandsDb],
    chain: normalizeVoiceChainConfig(merged),
  };
}
