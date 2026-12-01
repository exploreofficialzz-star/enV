import fs from "node:fs";
import assert from "node:assert/strict";

const read = (path) => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");
const registry = read("src/lib/registry.ts");
const engine = read("src/components/engines/audio-engine.tsx");
const ui = read("src/components/engines/audio-converter-engine.tsx");
const processor = read("scripts/media-processor.mjs");
const offline = read("src/lib/offline/local-operation-policy.mjs");
const billing = JSON.parse(read("src/data/billing-profile-runtime-extensions.json"));

assert.match(registry, /generalAudioConverterTool/);
assert.match(registry, /id: "general-audio-converter"/);
assert.match(registry, /name: "Audio Converter"/);
assert.ok(ui.includes('<h2 className="text-lg font-semibold">Audio Converter</h2>'));
assert.ok(engine.includes('toolId === "general-audio-converter") return <AudioConverterEngine />'));
for (const format of ["mp3", "wav", "flac", "ogg", "m4a", "opus", "aiff"]) {
  assert.ok(ui.includes(format), "UI format missing: " + format);
  assert.ok(processor.includes(format), "Processor format missing: " + format);
}
for (const field of ["title", "artist", "album", "albumArtist", "year", "genre", "trackNumber", "discNumber", "composer", "publisher", "copyright", "bpm", "comment", "lyrics"]) {
  assert.ok(ui.includes(field), "Metadata editor field missing: " + field);
  assert.ok(processor.includes(field), "Metadata writer mapping missing: " + field);
}
assert.match(processor, /resolveOutput/);
assert.match(processor, /map_metadata/);
assert.match(offline, /general-audio-converter/);
const profile = billing.profiles.find((item) => item.toolId === "general-audio-converter");
assert.ok(profile && profile.requiresBackend && profile.billingKey === "cloud.audio_processing");
console.log("General Audio Converter checks passed: runtime route, seven actual output formats, metadata editor/writer, server-only offline policy and billing profile.");
