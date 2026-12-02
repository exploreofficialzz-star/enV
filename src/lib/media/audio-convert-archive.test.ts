import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync } from "fflate";
import { writeAudioConvertArchive } from "./audio-convert-archive.ts";

test("writes every converted batch output into one readable ZIP", async () => {
  const entries = [
    { name: "Song 01.mp3", blob: new Blob(["first audio output"], { type: "audio/mpeg" }) },
    { name: "Song 02.wav", blob: new Blob(["second audio output"], { type: "audio/wav" }) },
    { name: "Song 03.flac", blob: new Blob(["third audio output"], { type: "audio/flac" }) },
  ];
  const chunks: ArrayBuffer[] = [];
  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      const copy = new Uint8Array(chunk.byteLength);
      copy.set(chunk);
      chunks.push(copy.buffer as ArrayBuffer);
    },
  });
  const progress: Array<{ completed: number; total: number; name: string }> = [];

  await writeAudioConvertArchive(entries, sink, (completed, total, name) => {
    progress.push({ completed, total, name });
  });

  const archiveBlob = new Blob(chunks, { type: "application/zip" });
  const files = unzipSync(new Uint8Array(await archiveBlob.arrayBuffer()));
  assert.deepEqual(Object.keys(files).sort(), ["Song 01.mp3", "Song 02.wav", "Song 03.flac"]);
  assert.equal(new TextDecoder().decode(files["Song 01.mp3"]), "first audio output");
  assert.equal(new TextDecoder().decode(files["Song 02.wav"]), "second audio output");
  assert.equal(new TextDecoder().decode(files["Song 03.flac"]), "third audio output");
  assert.equal(progress.at(-1)?.completed, entries.reduce((sum, entry) => sum + entry.blob.size, 0));
  assert.equal(progress.at(-1)?.total, entries.reduce((sum, entry) => sum + entry.blob.size, 0));
});

test("rejects unsafe and duplicate output names before writing an archive", async () => {
  const sink = new WritableStream<Uint8Array>({ write() {} });
  const blob = new Blob(["audio"]);
  await assert.rejects(
    writeAudioConvertArchive([{ name: "../outside.mp3", blob }], sink),
    /invalid ZIP file name/i,
  );
  await assert.rejects(
    writeAudioConvertArchive([
      { name: "same.mp3", blob },
      { name: "SAME.MP3", blob },
    ], sink),
    /same ZIP file name/i,
  );
});

test("rejects a batch larger than the supported 50-song queue", async () => {
  const sink = new WritableStream<Uint8Array>({ write() {} });
  const blob = new Blob(["audio"]);
  const entries = Array.from({ length: 51 }, (_, index) => ({
    name: "Song " + index + ".mp3",
    blob,
  }));
  await assert.rejects(writeAudioConvertArchive(entries, sink), /up to 50/i);
});
