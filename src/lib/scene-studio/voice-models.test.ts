import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { checkVoiceManifest, destinationFor, isPinned, isSafeRelativePath, recordedFields, totalBytes, verifyFile } from "./voice-models.ts";
import type { VoiceModelManifest } from "./voice-models.ts";
import { KOKORO_VOICES } from "./voice-kokoro.ts";

const hashers = {
  sha256: (b: Uint8Array) => createHash("sha256").update(b).digest("hex"),
  gitSha1: (b: Uint8Array) => createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex"),
};

const manifest: VoiceModelManifest = JSON.parse(readFileSync(new URL("../../../apps/shared/scene-studio/voice-models.json", import.meta.url), "utf8"));

test("the shipped manifest is sound, and exactly the known files still wait for a recorded hash", () => {
  assert.deepEqual(checkVoiceManifest(manifest, { allowUnpinned: true }), []);
  const unpinned = manifest.files.filter((f) => !isPinned(f)).map((f) => f.path).sort();
  assert.deepEqual(unpinned, [
    "hf/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/config.json",
    "hf/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/tokenizer.json",
    "hf/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/tokenizer_config.json",
    "transformers/transformers.min.js",
  ]);
  // strict mode says so in plain words
  const strict = checkVoiceManifest(manifest).map((p) => p.file);
  assert.deepEqual([...strict].sort(), unpinned);
});

test("every voice the picker offers has a pinned file, and no pinned voice file is unused", () => {
  const listed = new Set(manifest.files.filter((f) => f.path.startsWith("voices/")).map((f) => f.path));
  assert.equal(listed.size, KOKORO_VOICES.length);
  for (const v of KOKORO_VOICES) {
    const f = manifest.files.find((x) => x.path === `voices/${v.id}.bin`)!;
    assert.ok(f && f.sha256 && f.bytes === 522240, v.id);
  }
});

test("the HeadTTS files are pinned to a commit and a git blob hash", () => {
  const runner = manifest.files.filter((f) => f.path.startsWith("headtts/") || f.path.startsWith("dictionaries/"));
  assert.ok(runner.length >= 6);
  for (const f of runner) {
    assert.ok(f.url.includes(manifest.runner.commit), `${f.path} is not tied to the pinned commit`);
    assert.match(f.gitSha1 ?? "", /^[0-9a-f]{40}$/, f.path);
    assert.equal(f.licence, "MIT");
  }
});

test("the manifest rules catch the mistakes that would make it unsafe", () => {
  const base = (files: VoiceModelManifest["files"]): VoiceModelManifest => ({ ...manifest, files: [...manifest.files, ...files] });
  const sha = "a".repeat(64);
  const bad = (f: object) => checkVoiceManifest(base([f as never]), { allowUnpinned: true }).map((p) => p.message).join(" | ");
  assert.match(bad({ path: "../evil", url: "https://huggingface.co/x", licence: "MIT", sha256: sha }), /safe relative path/);
  assert.match(bad({ path: "/abs", url: "https://huggingface.co/x", licence: "MIT", sha256: sha }), /safe relative path/);
  assert.match(bad({ path: "x/y", url: "http://huggingface.co/x", licence: "MIT", sha256: sha }), /https/);
  assert.match(bad({ path: "x/y", url: "https://evil.example/x", licence: "MIT", sha256: sha }), /not on the allow-list/);
  assert.match(bad({ path: "x/y", url: "https://huggingface.co/x", licence: "GPL-3.0", sha256: sha }), /licence/);
  assert.match(bad({ path: "x/y", url: "https://huggingface.co/x", licence: "MIT", sha256: "XYZ" }), /64 lowercase hex/);
  assert.match(bad({ path: "x/y", url: "https://huggingface.co/x", licence: "MIT", gitSha1: "abc" }), /40 lowercase hex/);
  assert.match(bad({ path: "x/y", url: "https://huggingface.co/x", licence: "MIT", bytes: -4, sha256: sha }), /bytes/);
  assert.match(bad({ path: manifest.files[0].path, url: "https://huggingface.co/x", licence: "MIT", sha256: sha }), /listed twice/);
  assert.match(bad({ path: "x/y", url: "not a url", licence: "MIT", sha256: sha }), /not a valid URL/);
  const noVoice = { ...manifest, files: manifest.files.filter((f) => f.path !== "voices/af_bella.bin") };
  assert.match(checkVoiceManifest(noVoice, { allowUnpinned: true }).map((p) => p.message).join(" "), /af_bella/);
  const noModel = { ...manifest, files: manifest.files.filter((f) => !f.path.endsWith(".onnx")) };
  assert.match(checkVoiceManifest(noModel, { allowUnpinned: true }).map((p) => p.message).join(" "), /No model file/);
  assert.match(checkVoiceManifest({ ...manifest, runner: { ...manifest.runner, commit: "main" } }, { allowUnpinned: true }).map((p) => p.message).join(" "), /full commit id/);
});

test("path safety", () => {
  for (const ok of ["a", "voices/af_bella.bin", "hf/x/y/z.json"]) assert.equal(isSafeRelativePath(ok), true, ok);
  for (const no of ["", "/a", "a/../b", "..", "a//b", "a\\b", "C:/x", "./a", "a/\0b"]) assert.equal(isSafeRelativePath(no), false, no);
  assert.equal(destinationFor({ baseDir: "public/models/voice/" }, { path: "voices/a.bin" }), "public/models/voice/voices/a.bin");
  assert.throws(() => destinationFor({ baseDir: "public/models/voice" }, { path: "../x" }), /Unsafe path/);
});

test("a file is accepted only when its size and hash match, and a file without a hash never is", () => {
  const bytes = new TextEncoder().encode("hello world");
  assert.equal(hashers.sha256(bytes), "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9");
  const file = { path: "a", url: "https://huggingface.co/a", licence: "MIT", bytes: 11, sha256: hashers.sha256(bytes) };
  assert.deepEqual(verifyFile(file, bytes, hashers), { ok: true });
  assert.deepEqual(verifyFile({ ...file, bytes: 12 }, bytes, hashers), { ok: false, reason: "expected 12 bytes but got 11" });
  assert.match((verifyFile({ ...file, sha256: "0".repeat(64) }, bytes, hashers) as { reason: string }).reason, /SHA-256/);
  assert.match((verifyFile({ ...file, sha256: null }, bytes, hashers) as { reason: string }).reason, /no hash/);
  // git blob id of "hello world" (11 bytes, no newline) is a well-known value
  assert.equal(hashers.gitSha1(bytes), "95d09f2b10159347eece71399a7e2e907ea3df4f");
  assert.deepEqual(verifyFile({ path: "a", url: "https://huggingface.co/a", licence: "MIT", gitSha1: "95d09f2b10159347eece71399a7e2e907ea3df4f" }, bytes, hashers), { ok: true });
  assert.match((verifyFile({ path: "a", url: "https://huggingface.co/a", licence: "MIT", gitSha1: "1".repeat(40) }, bytes, hashers) as { reason: string }).reason, /SHA-1/);
});

test("recording notes the size and hash seen, and sizes add up", () => {
  const bytes = new TextEncoder().encode("abc");
  assert.deepEqual(recordedFields(bytes, hashers), { bytes: 3, sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" });
  assert.equal(totalBytes([{ path: "a", url: "", licence: "MIT", bytes: 5 }, { path: "b", url: "", licence: "MIT" }]), 5);
  assert.ok(totalBytes(manifest.files) > 100_000_000, "the model alone is about 92 MB");
});
