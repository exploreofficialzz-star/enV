import assert from "node:assert/strict";
import { File } from "node:buffer";
import { strToU8, zipSync } from "fflate";
import { extractAudioFilesFromZip } from "../src/lib/media/audio-archive.ts";

const bytes = zipSync({
  "album/01-first.mp3": strToU8("first audio fixture"),
  "album/02-second.flac": strToU8("second audio fixture"),
  "album/cover.jpg": strToU8("not audio"),
  "README.txt": strToU8("not audio"),
});
const archive = new File([bytes], "album.zip", { type: "application/zip", lastModified: 1_700_000_000_000 });

const allSongs = await extractAudioFilesFromZip(archive, 50);
assert.equal(allSongs.files.length, 2);
assert.deepEqual(allSongs.files.map((file) => file.name), ["01-first.mp3", "02-second.flac"]);
assert.equal(allSongs.files[0].type, "audio/mpeg");
assert.equal(allSongs.files[1].type, "audio/flac");

const oneSlot = await extractAudioFilesFromZip(archive, 1);
assert.equal(oneSlot.files.length, 1);
assert.equal(oneSlot.skippedBeyondQueueLimit, 1);

await assert.rejects(
  extractAudioFilesFromZip(new File([strToU8("not a zip")], "broken.zip"), 50),
  /ZIP archive|supported audio files/i,
);

console.log("Audio archive checks passed: ZIP extraction, nested folders, audio-only filtering, MIME detection and 50-song queue limits.");
