import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  DEFAULT_FEMALE_PHONON_VOICE,
  DEFAULT_MALE_PHONON_VOICE,
  DEFAULT_PHONON_VOICE,
  DEFAULT_SCENE_PHONON_VOICES,
  PHONON_MODEL_SOURCE,
  PHONON_PROFILE,
  PHONON_RUNTIME_BASE,
  PHONON_VOICES,
  PHONON_VOICE_BASE,
  isPhononVoiceName,
  phononFallbackFor,
  phononVoiceUrl,
  phononVoiceUrls,
  resolvePhononVoice,
} from "./voice-phonon.ts";

const info = (id: string) => PHONON_VOICES.find((v) => v.id === id)!;

test("the catalogue is the 37 English Phonon voices with unique ids and pinned files", () => {
  assert.equal(PHONON_VOICES.length, 37);
  const ids = PHONON_VOICES.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(PHONON_VOICES.map((v) => v.file)).size, ids.length);
  for (const v of PHONON_VOICES) {
    assert.match(v.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, v.id);
    assert.match(v.file, /^[A-Za-z0-9_-]{16}$/, v.file);
    assert.ok(v.label.startsWith(v.name), v.label);
  }
  const count = (accent: string) => PHONON_VOICES.filter((v) => v.accent === accent).length;
  assert.deepEqual([count("american"), count("british"), count("character")], [12, 13, 12]);
  // Ids checked against Gradium's own docs: Zoey in the phonon-tts README, Easton on the model card.
  assert.equal(info("zoey").file, "NbpkqMVS3CJeq2j8");
  assert.equal(info("easton").file, "LMDIYE0Oa377Qh6Z");
  assert.equal(info("elodie-rose").name, "Elodie-Rose");
  assert.equal(info("the-thing-under-the-stairs").gender, "character");
});

test("the two startup voices are one American female and one American male", () => {
  assert.deepEqual(DEFAULT_SCENE_PHONON_VOICES, [DEFAULT_FEMALE_PHONON_VOICE, DEFAULT_MALE_PHONON_VOICE]);
  assert.equal(DEFAULT_PHONON_VOICE, DEFAULT_FEMALE_PHONON_VOICE);
  assert.deepEqual([info("zoey").gender, info("zoey").accent], ["female", "american"]);
  assert.deepEqual([info("easton").gender, info("easton").accent], ["male", "american"]);
  assert.deepEqual(PHONON_PROFILE.startupVoices, DEFAULT_SCENE_PHONON_VOICES);
  assert.equal(PHONON_PROFILE.voices, PHONON_VOICES);
  assert.equal(PHONON_PROFILE.engineId, "phonon");
});

test("an exact id or name is used as is, and the same speaker always gets the same voice", () => {
  assert.equal(resolvePhononVoice("maeve", "ana"), "maeve");
  assert.equal(resolvePhononVoice("  Grub the Ogre ", "ana"), "grub-the-ogre");
  assert.equal(resolvePhononVoice("ELODIE-ROSE"), "elodie-rose");
  assert.equal(resolvePhononVoice("default", "ana"), resolvePhononVoice("default", "ana"));
  assert.equal(resolvePhononVoice(undefined), DEFAULT_PHONON_VOICE);
  assert.equal(resolvePhononVoice("default"), DEFAULT_PHONON_VOICE);
});

test("automatic speakers are spread over both installed voices", () => {
  const names = ["ana", "ben", "carl", "dina", "eli", "fay", "gus", "hana"];
  const used = new Set(names.map((n) => resolvePhononVoice("default", n)));
  assert.deepEqual([...used].sort(), [...DEFAULT_SCENE_PHONON_VOICES].sort());
  assert.equal(resolvePhononVoice("something unknown", "ana"), resolvePhononVoice("default", "ana"));
});

test("words like female, man and british pick matching voices; character voices are only chosen by name", () => {
  for (const speaker of ["ana", "ben", "carl", "dina"]) {
    assert.equal(resolvePhononVoice("female", speaker), DEFAULT_FEMALE_PHONON_VOICE);
    assert.equal(resolvePhononVoice("a deep male voice", speaker), DEFAULT_MALE_PHONON_VOICE);
    assert.equal(info(resolvePhononVoice("british", speaker)).accent, "british");
    const both = info(resolvePhononVoice("british woman", speaker));
    assert.deepEqual([both.gender, both.accent], ["female", "british"]);
    const man = info(resolvePhononVoice("british male", speaker));
    assert.deepEqual([man.gender, man.accent], ["male", "british"]);
  }
  const all = new Set(["ana", "ben", "carl", "dina", "eli"].flatMap((s) => ["british", "female", "male", "default"].map((w) => resolvePhononVoice(w, s))));
  assert.ok([...all].every((id) => info(id).accent !== "character"));
});

test("voice ids from older scene files keep their gender and accent", () => {
  assert.equal(resolvePhononVoice("am_adam", "ben"), DEFAULT_MALE_PHONON_VOICE);
  assert.equal(resolvePhononVoice("af_bella", "ana"), DEFAULT_FEMALE_PHONON_VOICE);
  const emma = info(resolvePhononVoice("bf_emma", "ana"));
  assert.deepEqual([emma.gender, emma.accent], ["female", "british"]);
  const lewis = info(resolvePhononVoice("bm_lewis", "ben"));
  assert.deepEqual([lewis.gender, lewis.accent], ["male", "british"]);
});

test("a voice that is not downloaded falls back to the installed voice of its gender", () => {
  assert.equal(phononFallbackFor("hugh"), DEFAULT_MALE_PHONON_VOICE);
  assert.equal(phononFallbackFor("micah"), DEFAULT_MALE_PHONON_VOICE);
  assert.equal(phononFallbackFor("maeve"), DEFAULT_FEMALE_PHONON_VOICE);
  assert.equal(phononFallbackFor("grub-the-ogre"), DEFAULT_FEMALE_PHONON_VOICE);
  assert.equal(phononFallbackFor("nope"), DEFAULT_FEMALE_PHONON_VOICE);
});

test("names are recognised in any case, and voice files are pinned to one commit", () => {
  assert.equal(isPhononVoiceName("zoey"), true);
  assert.equal(isPhononVoiceName("Captain Silas Blackwater"), true);
  assert.equal(isPhononVoiceName("captain-silas-blackwater"), true);
  assert.equal(isPhononVoiceName("am_adam"), false);
  assert.equal(isPhononVoiceName("female"), false);
  assert.match(PHONON_VOICE_BASE, /^https:\/\/huggingface\.co\/gradium\/phonon-voices\/resolve\/[0-9a-f]{40}\/voices\/$/);
  assert.equal(phononVoiceUrl("zoey"), `${PHONON_VOICE_BASE}NbpkqMVS3CJeq2j8.safetensors`);
  assert.equal(phononVoiceUrl("nope"), null);
  const urls = phononVoiceUrls();
  assert.equal(Object.keys(urls).length, PHONON_VOICES.length);
  assert.equal(urls.easton, `${PHONON_VOICE_BASE}LMDIYE0Oa377Qh6Z.safetensors`);
});

test("the model checkpoint is the one the vendored runtime was released with", async () => {
  assert.match(PHONON_MODEL_SOURCE, /^hf:\/\/gradium\/phonon-31m-en@[0-9a-f]{40}$/);
  const hub = await readFile(new URL(`../../../public${PHONON_RUNTIME_BASE}hub.js`, import.meta.url), "utf8");
  assert.ok(hub.includes(`export const DEFAULT_MODEL = '${PHONON_MODEL_SOURCE}';`), "PHONON_MODEL_SOURCE must match hub.js DEFAULT_MODEL");
});
