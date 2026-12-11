/**
 * Phonon voice for Scene Studio: the voice catalogue, voice choice and model location for Gradium's Phonon 31m
 * (`gradium/phonon-31m-en`), run by the official `phonon-tts` browser runtime. Everything here is plain data and pure
 * functions, so it is tested in Node; the browser side is voice-phonon-backend.ts.
 *
 * Why Phonon: 31M parameters, a 64.5 MB q8 download, Apache-2.0 weights, and a Rust/WebAssembly runtime
 * (MIT OR Apache-2.0) with its own worker, cache, cancellation and text normalization. It reads plain text (a SentencePiece tokenizer), so no pronunciation dictionary is downloaded.
 * Read from the model card, the `phonon-tts` package and Gradium's release notes on 10 Dec 2026.
 *
 * Phonon does not report word timing. voice-align.ts lines the caption words up with the pauses in the audio it
 * returns, and mouth shapes are then estimated from those words (lip-sync.ts), as they already were for any line
 * without engine timing.
 *
 * Voices: the 37 English voices of `gradium/phonon-voices` (12 American, 13 British, 12 characters), each pinned by
 * file id at one commit. A voice that cannot be fetched is swapped for an installed default of the same gender with a
 * plain-words note, never a failure (voice-engine.ts does that for every profile).
 */
import type { CatalogueVoice, VoiceProfile } from "./voice-engine.ts";
import { fnv1a } from "./voice-engine.ts";

export const PHONON_SAMPLE_RATE = 24_000;
/** The vendored `phonon-tts` release under public/models/voice/ (see its README.md and VENDOR.json). */
export const PHONON_RUNTIME_VERSION = "0.8.4";
export const PHONON_RUNTIME_BASE = `/models/voice/phonon-tts-${PHONON_RUNTIME_VERSION}/`;
/** The checkpoint `phonon-tts` 0.8.4 ships as its DEFAULT_MODEL; the package's tests hold the two together. */
export const PHONON_MODEL_REPO = "gradium/phonon-31m-en";
export const PHONON_MODEL_REVISION = "92741c5b07d085ff840e26fea8ce43110b87852f";
export const PHONON_MODEL_SOURCE = `hf://${PHONON_MODEL_REPO}@${PHONON_MODEL_REVISION}`;
export const PHONON_VOICES_REPO = "gradium/phonon-voices";
export const PHONON_VOICES_REVISION = "0ee17205f254b5abc43b266c8a0f215565c352f7";
export const PHONON_VOICE_BASE = `https://huggingface.co/${PHONON_VOICES_REPO}/resolve/${PHONON_VOICES_REVISION}/voices/`;
/** About what the first install downloads (q8 weights, tokenizer, config, two voices), for progress when a size is unknown. */
export const PHONON_EXPECTED_DOWNLOAD_BYTES = 66_000_000;

export type PhononGender = "female" | "male" | "character";
export type PhononAccent = "american" | "british" | "character";

export interface PhononVoiceInfo extends CatalogueVoice {
  /** Lower-case id used in scene files ("zoey", "grub-the-ogre"). */
  id: string;
  /** The name Gradium gives the voice. */
  name: string;
  /** The file id in `gradium/phonon-voices/voices/`. */
  file: string;
  gender: PhononGender;
  accent: PhononAccent;
}

const voice = (name: string, file: string, gender: PhononGender, accent: PhononAccent): PhononVoiceInfo => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
  name,
  file,
  gender,
  accent,
  label: accent === "character" ? `${name} (character)` : `${name} (${accent === "american" ? "American" : "British"}, ${gender})`,
});

export const PHONON_VOICES: readonly PhononVoiceInfo[] = [
  voice("Zoey", "NbpkqMVS3CJeq2j8", "female", "american"),
  voice("Juniper", "NIWIOv5vTi5eRMj8", "female", "american"),
  voice("Everly", "vjFyp2BcCyTlUmYb", "female", "american"),
  voice("Harper", "4SZHfMpw-p46Ywgs", "female", "american"),
  voice("Hadley", "bXwrkHhURL1VFJdG", "female", "american"),
  voice("Delia", "nGzMHMPAWGaJFHOo", "female", "american"),
  voice("Easton", "LMDIYE0Oa377Qh6Z", "male", "american"),
  voice("Micah", "40QrMVgAxFiUnP9f", "male", "american"),
  voice("Trevor", "0zLApsZfVLLNaEGl", "male", "american"),
  voice("Russell", "_6Aslh2DxfmnRLmP", "male", "american"),
  voice("Preston", "qIxlZ7Ei8KvWlyQH", "male", "american"),
  voice("Miles", "d9XCyhjo4JhkHF1d", "male", "american"),
  voice("Maeve", "6PWnV0Nq4wu7RVBT", "female", "british"),
  voice("Freya", "GgfEkEJtxZR7gnpy", "female", "british"),
  voice("Pippa", "uem82D50GRv2Dwma", "female", "british"),
  voice("Elodie-Rose", "y9bQqIDnyxwqK01t", "female", "british"),
  voice("Imogen", "gDT1nz7Ie36ZhL-C", "female", "british"),
  voice("Lottie", "m9MxpY6IUGXtWp76", "female", "british"),
  voice("Bryony", "gfP44RlHwr2kEwk7", "female", "british"),
  voice("Alfie", "X6NceqF285Gr04gb", "male", "british"),
  voice("Hugh", "YyKcxPG7iIgS3jsK", "male", "british"),
  voice("Edwin", "zUCxzrOrugTSis03", "male", "british"),
  voice("Spencer", "JOW0vchyswkQUMDS", "male", "british"),
  voice("Toby", "dME3IWyZBvmh1n1q", "male", "british"),
  voice("Teddy", "Zn7g6NxLqXlJb7Qi", "male", "british"),
  voice("Captain Silas Blackwater", "xPDpsV3F592srkjA", "character", "character"),
  voice("Morwenna of the Deep", "nOykTmcH9ydsGGIc", "character", "character"),
  voice("Old Mortlake", "lX3LavMNdlIbgEHH", "character", "character"),
  voice("Azgorath", "dGyGDKo2osj7h3s7", "character", "character"),
  voice("Fennick the Young Elf", "cXoIXJ2llS8S0WOW", "character", "character"),
  voice("The Thing Under the Stairs", "GXaSqMEmOg12OIYb", "character", "character"),
  voice("Vyrmathrax the Ancient", "xO8xQo3BrB8FuI6J", "character", "character"),
  voice("Grub the Ogre", "cYtsRSxV5q9IMehn", "character", "character"),
  voice("Master Aldric", "gSgG5Tor0GPEnqzC", "character", "character"),
  voice("The Snow Queen", "NIWoEurJHMJjyUTe", "character", "character"),
  voice("Sir Bramwell", "y2eiKxtQo2B67deU", "character", "character"),
  voice("Fairy Godmother", "QXNr0SvkukLB4wPq", "character", "character"),
];

export const DEFAULT_FEMALE_PHONON_VOICE = "zoey";
export const DEFAULT_MALE_PHONON_VOICE = "easton";
/** Installed during first-run setup and verified with audible speech before the voice reports ready. */
export const DEFAULT_SCENE_PHONON_VOICES: readonly string[] = [DEFAULT_FEMALE_PHONON_VOICE, DEFAULT_MALE_PHONON_VOICE];
export const DEFAULT_PHONON_VOICE = DEFAULT_FEMALE_PHONON_VOICE;

const BY_ID = new Map(PHONON_VOICES.map((v) => [v.id, v]));
const BY_NAME = new Map(PHONON_VOICES.map((v) => [v.name.toLowerCase(), v.id]));

/** True for a Phonon voice id ("grub-the-ogre") or its name in any case ("Grub the Ogre"). */
export function isPhononVoiceName(value: string): boolean {
  const wanted = value.trim().toLowerCase();
  return BY_ID.has(wanted) || BY_NAME.has(wanted);
}

/** The pinned download address of a catalogue voice, or null for an unknown id. */
export function phononVoiceUrl(id: string): string | null {
  const v = BY_ID.get(id);
  return v ? `${PHONON_VOICE_BASE}${v.file}.safetensors` : null;
}

/** Every catalogue voice by id, as `phonon-tts`'s ModelSpec `voices` map wants it. */
export function phononVoiceUrls(): Record<string, string> {
  return Object.fromEntries(PHONON_VOICES.map((v) => [v.id, `${PHONON_VOICE_BASE}${v.file}.safetensors`]));
}

const poolFor = (gender: "female" | "male" | null, accent: "american" | "british" | null): string[] =>
  PHONON_VOICES.filter((v) => v.accent !== "character" && (!gender || v.gender === gender) && (!accent || v.accent === accent)).map((v) => v.id);

/**
 * The Phonon voice for a scene's `voice` value and the speaker's name.
 *  - A Phonon id ("zoey") or name ("Grub the Ogre") is used as is.
 *  - A voice id from older scene files ("am_adam", "bf_emma": a/b = American/British, f/m = female/male) is read
 *    as its gender and accent, so saved scenes keep sensible voices.
 *  - "female", "male" or "american female/male" give the installed defaults; "british" words pick a British voice per speaker.
 *  - "default" or anything unknown spreads speakers over the installed defaults by name.
 * No speaker name gives the default voice.
 */
export function resolvePhononVoice(requested: string | undefined, speaker?: string): string {
  const wanted = (requested ?? "default").trim().toLowerCase();
  if (BY_ID.has(wanted)) return wanted;
  const named = BY_NAME.get(wanted);
  if (named) return named;
  const key = speaker ? fnv1a(speaker.toLowerCase()) : 0;
  const legacy = /^([ab])([fm])_[a-z]+$/.exec(wanted);
  const words = legacy
    ? [legacy[1] === "b" ? "british" : "american", legacy[2] === "f" ? "female" : "male"]
    : wanted.split(/[\s_,/-]+/).filter(Boolean);
  const has = (...names: string[]) => words.some((w) => names.includes(w));
  const gender = has("female", "woman", "girl", "lady", "f") ? "female" : has("male", "man", "boy", "guy", "m") ? "male" : null;
  const accent = has("british", "uk", "english") ? "british" : has("american", "us") ? "american" : null;
  if (gender && (!accent || accent === "american")) {
    return gender === "male" ? DEFAULT_MALE_PHONON_VOICE : DEFAULT_FEMALE_PHONON_VOICE;
  }
  if (gender || accent) {
    const pool = poolFor(gender, accent);
    if (pool.length > 0) return speaker ? pool[key % pool.length] : pool[0];
  }
  return speaker ? DEFAULT_SCENE_PHONON_VOICES[key % DEFAULT_SCENE_PHONON_VOICES.length] : DEFAULT_PHONON_VOICE;
}

/** The installed default to speak with while `voiceId` is not downloaded: a male voice for a male voice, else the female one. */
export function phononFallbackFor(voiceId: string): string {
  return BY_ID.get(voiceId)?.gender === "male" ? DEFAULT_MALE_PHONON_VOICE : DEFAULT_FEMALE_PHONON_VOICE;
}

export const PHONON_PROFILE: VoiceProfile = {
  engineId: "phonon",
  note: "Speech is made on this device with the Phonon voice.",
  voices: PHONON_VOICES,
  startupVoices: DEFAULT_SCENE_PHONON_VOICES,
  resolve: resolvePhononVoice,
  fallbackFor: phononFallbackFor,
};
