import test from "node:test";
import assert from "node:assert/strict";
import { EQ_PROFILES, VOCAL_PRESETS } from "../engines/vocal-presets.ts";
import { STUDIO_PRESETS, STUDIO_PRESET_CATEGORIES, getStudioPreset, resolveStudioPreset } from "./studio-presets.ts";
import { DEFAULT_VOICE_CHAIN_CONFIG, normalizeVoiceChainConfig } from "./voice-chain.ts";

test("every studio preset points at real, available sound presets and valid EQ", () => {
  assert.ok(STUDIO_PRESETS.length >= 16);
  const ids = new Set<string>();
  for (const preset of STUDIO_PRESETS) {
    assert.ok(!ids.has(preset.id), `duplicate ${preset.id}`);
    ids.add(preset.id);
    const sound = VOCAL_PRESETS.find((item) => item.id === preset.settings.presetId);
    assert.ok(sound && sound.available, `${preset.id} uses an unavailable sound preset`);
    assert.ok(preset.settings.eqProfile in EQ_PROFILES, `${preset.id} EQ`);
    assert.ok(preset.description.length > 20 && preset.tip.length > 10, `${preset.id} copy`);
  }
  for (const category of ["voice", "instrument", "speech"] as const) assert.ok(STUDIO_PRESETS.some((preset) => preset.category === category));
  assert.deepEqual(STUDIO_PRESET_CATEGORIES.map((c) => c.id), ["voice", "instrument", "speech", "all"]);
});

test("resolved presets are fully bounded and only tuned presets enable AutoPitch", () => {
  for (const preset of STUDIO_PRESETS) {
    const resolved = resolveStudioPreset(preset);
    assert.deepEqual(resolved.chain, normalizeVoiceChainConfig(resolved.chain), `${preset.id} chain not normalised`);
    assert.equal(resolved.eqBandsDb.length, 10);
    assert.equal(resolved.chain.tune.enabled, preset.usesAutoPitch, `${preset.id} usesAutoPitch flag disagrees with its chain`);
    assert.ok(resolved.compressorRatio >= 1 && resolved.compressorRatio <= 20);
    assert.ok(resolved.compressorThresholdDb <= 0 && resolved.compressorThresholdDb >= -60);
    assert.ok(resolved.reverbAmount >= 0 && resolved.reverbAmount <= 200 && resolved.delayAmount >= 0 && resolved.delayAmount <= 200);
  }
});

test("instrument presets use the gentler instrument noise mode and sustaining instruments are never gated", () => {
  for (const preset of STUDIO_PRESETS.filter((item) => item.category === "instrument")) {
    assert.equal(resolveStudioPreset(preset).chain.noise.mode, "instrument", preset.id);
  }
  for (const id of ["acoustic-guitar", "keys-piano", "violin-strings", "brass-sax"]) assert.equal(resolveStudioPreset(getStudioPreset(id)!).chain.gate.enabled, false, id);
  for (const id of ["electric-clean", "electric-crunch", "bass-di"]) assert.equal(resolveStudioPreset(getStudioPreset(id)!).chain.hum.enabled, true, id);
});

test("applying a preset keeps the user's key, scale and mains choice", () => {
  const base = normalizeVoiceChainConfig({ hum: { mains: 60 }, tune: { rootNote: 9, scale: "minor", refA: 442, voiceRange: "low" } });
  const resolved = resolveStudioPreset(getStudioPreset("electric-clean")!, base);
  assert.equal(resolved.chain.hum.mains, 60);
  assert.equal(resolved.chain.hum.enabled, true);
  const tuned = resolveStudioPreset(getStudioPreset("hard-tune")!, base);
  assert.equal(tuned.chain.tune.rootNote, 9);
  assert.equal(tuned.chain.tune.scale, "minor");
  assert.equal(tuned.chain.tune.refA, 442);
  assert.equal(tuned.chain.tune.voiceRange, "low");
  assert.equal(tuned.chain.tune.retuneMs, 0);
  assert.equal(tuned.chain.tune.humanize, 0);
  assert.equal(resolveStudioPreset(getStudioPreset("pop-polish")!).chain.noise.learnFromPreRoll, DEFAULT_VOICE_CHAIN_CONFIG.noise.learnFromPreRoll);
  assert.equal(getStudioPreset("missing"), undefined);
});
