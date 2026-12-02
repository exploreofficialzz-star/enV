import fs from "node:fs";
import assert from "node:assert/strict";

const read = (path) => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");
const workspace = read("src/components/engines/audio-convert-workspace.tsx");
const studio = read("src/components/engines/audio-music-studio.tsx");
const dispatcher = read("src/components/engines/audio-engine.tsx");
const registry = read("src/lib/registry.ts");
const offline = read("src/lib/offline/local-operation-policy.mjs");
const billing = JSON.parse(read("src/data/billing-profile-runtime-extensions.json"));
const archive = read("src/lib/media/audio-archive.ts");
const batchArchive = read("src/lib/media/audio-convert-archive.ts");

assert.match(workspace, /MAX_TRACKS = 50/);
assert.match(workspace, /MAX_FILE_BYTES = 50 \* 1024 \* 1024/);
for (const format of ["mp3", "wav", "flac", "ogg", "m4a", "opus", "aiff"]) {
  assert.ok(workspace.includes('value: "' + format + '"'), "Missing output format: " + format);
}
assert.match(workspace, /if \(format === "wav"\)/);
assert.match(workspace, /convertWavLocally/);
assert.match(workspace, /OfflineAudioContext/);
assert.match(workspace, /encodeWav/);
assert.match(workspace, /server-media:audio-convert/);
assert.match(workspace, /await convertOne\(item\)/, "Batch jobs must be processed sequentially to protect device memory.");
assert.match(workspace, /processing \\|\\| archiving \\|\\| !queue.length/, "A conversion batch cannot start while its ZIP package is being written.");
assert.match(workspace, /status: "failed"/, "Failures must be isolated to individual songs.");
assert.match(workspace, /Default metadata for all songs/);
assert.match(workspace, /item\.metadata\[key\] === undefined \? metadata\[key\]/, "Blank per-song overrides must not silently inherit shared values.");
assert.match(workspace, /Edit this song's tags/);
for (const field of ["artist", "album", "albumArtist", "year", "genre", "trackNumber", "discNumber", "composer", "publisher", "copyright", "bpm", "comment", "lyrics", "language", "grouping", "description", "encodedBy"]) {
  assert.ok(workspace.includes('key: "' + field + '"'), "Missing editable metadata field: " + field);
}
assert.match(workspace, /outputFormat: format/, "Each result must remember its own extension.");
assert.match(workspace, /writeAudioConvertArchive/);
assert.match(workspace, /showSaveFilePicker/);
assert.match(workspace, /new WritableStream/);
assert.match(workspace, /ready songs as ZIP/);
assert.match(workspace, /archiveProgress/);
assert.ok(!workspace.includes("MAX_ZIP_BYTES"), "The batch ZIP must not fall back to separate downloads at the old 250 MB threshold.");
assert.ok(!workspace.includes("zipSync"), "Batch ZIP output must use a streaming writer.");
assert.match(batchArchive, /new ZipWriter/);
assert.match(batchArchive, /entry\.blob\.stream\(\)/);
assert.match(batchArchive, /compressionMethod: 0/);
assert.match(batchArchive, /entries\.length > 50/);
assert.match(batchArchive, /names\.has\(key\)/);
assert.match(workspace, /<AudioTrackPreview/);
assert.match(workspace, /controls/);
assert.match(workspace, /activePreviewId/);
assert.match(workspace, /accept={AUDIO_INPUT_ACCEPT}/);
assert.match(workspace, /extractAudioFilesFromZip/);
assert.match(workspace, /disabled={processing || importing || archiving || queue.length >= MAX_TRACKS}/);
assert.match(archive, /new Unzip/);
assert.match(archive, /UnzipInflate/);
assert.match(archive, /MAX_FILE_BYTES/);
assert.match(archive, /MAX_ARCHIVE_AUDIO_BYTES/);
assert.match(archive, /skippedBeyondQueueLimit/);
assert.match(studio, /import \{ AudioConvertWorkspace \}/);
assert.match(studio, /studio === "convert"\) return <AudioConvertWorkspace/);
assert.match(studio, /"audio-convert-studio"/, "The Studio route must accept the existing local file handoff.");
assert.ok(!dispatcher.includes("general-audio-converter"), "Old standalone dispatcher must be removed.");
assert.ok(!registry.includes("general-audio-converter"), "Old standalone tool must not remain in the runtime registry.");
assert.ok(!workspace.includes("general-audio-converter"), "Batch jobs must use the Audio Convert Studio identity.");
assert.ok(!offline.includes("general-audio-converter"), "Old standalone tool must not remain in offline policy.");
assert.ok(!billing.profiles.some((profile) => profile.toolId === "general-audio-converter"), "Old standalone billing profile must be removed.");
console.log("Audio Convert Studio checks passed: per-song players, ZIP imports, 50-song queue, streamed batch ZIP export, local WAV conversion, online formats, editable metadata and no standalone converter registry.");
