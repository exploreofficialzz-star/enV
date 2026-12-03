// Downloads the speech-model files Scene Studio needs onto this project's own site (public/models/voice).
//
//   npm run fetch:voice-models              download what is missing; every file must match its pinned hash
//   npm run fetch:voice-models -- --check   only check what is on disk (exit 1 if anything is missing or wrong)
//   npm run fetch:voice-models -- --record  also download files that have no hash yet and write the hash into the
//                                           manifest, so you can review it and commit it (every later run is pinned)
//
// A file that does not match its hash is deleted and the run fails. Nothing is ever served unchecked.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkVoiceManifest, destinationFor, isPinned, recordedFields, totalBytes, verifyFile } from "../src/lib/scene-studio/voice-models.ts";

const root = new URL("../", import.meta.url).pathname;
const manifestPath = join(root, "apps/shared/scene-studio/voice-models.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const args = new Set(process.argv.slice(2));
const checkOnly = args.has("--check");
const record = args.has("--record");

const hashers = {
  sha256: (bytes) => createHash("sha256").update(bytes).digest("hex"),
  // git's blob id: sha1 of "blob <size>\0" followed by the content
  gitSha1: (bytes) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
};

const problems = checkVoiceManifest(manifest, { allowUnpinned: true });
if (problems.length) {
  console.error("The voice model manifest is not sound:");
  for (const p of problems) console.error(`  - ${[p.file, p.message].filter(Boolean).join(": ")}`);
  process.exit(1);
}

const sizeText = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
let failed = 0;
let downloaded = 0;
let recorded = 0;

for (const file of manifest.files) {
  const dest = join(root, destinationFor(manifest, file));
  if (existsSync(dest)) {
    const verdict = verifyFile(file, readFileSync(dest), hashers);
    if (verdict.ok) {
      console.log(`ok       ${file.path}`);
      continue;
    }
    if (!isPinned(file) && !record) {
      console.log(`unpinned ${file.path} (on disk; run with --record to pin it)`);
      if (checkOnly) failed++;
      continue;
    }
    if (checkOnly) {
      console.error(`WRONG    ${file.path}: ${verdict.reason}`);
      failed++;
      continue;
    }
    console.error(`replace  ${file.path}: ${verdict.reason}`);
    rmSync(dest);
  } else if (checkOnly) {
    console.error(`MISSING  ${file.path}`);
    failed++;
    continue;
  }
  if (!isPinned(file) && !record) {
    console.error(`SKIPPED  ${file.path}: no hash in the manifest yet. Run with --record, review the hash it writes, and commit.`);
    failed++;
    continue;
  }
  process.stdout.write(`fetch    ${file.path} (${file.bytes ? sizeText(file.bytes) : "size unknown"}) ... `);
  let bytes;
  try {
    const res = await fetch(file.url, { redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    console.log("FAILED");
    console.error(`         ${e instanceof Error ? e.message : String(e)}`);
    failed++;
    continue;
  }
  let newlyRecorded = false;
  if (isPinned(file)) {
    const verdict = verifyFile(file, bytes, hashers);
    if (!verdict.ok) {
      console.log("REFUSED");
      console.error(`         ${verdict.reason}. The file was not saved.`);
      failed++;
      continue;
    }
  } else {
    Object.assign(file, recordedFields(bytes, hashers));
    recorded++;
    newlyRecorded = true;
  }
  mkdirSync(dirname(dest), { recursive: true });
  const temp = `${dest}.part`;
  writeFileSync(temp, bytes);
  renameSync(temp, dest); // a half-written file is never left under the real name
  downloaded++;
  console.log(newlyRecorded ? "ok (hash recorded)" : "ok");
}

if (recorded > 0) {
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nWrote ${recorded} new hash(es) into apps/shared/scene-studio/voice-models.json. Review them, then commit the manifest.`);
}
console.log(`\n${downloaded} downloaded, ${failed} problem(s). Listed files total about ${sizeText(totalBytes(manifest.files))}.`);
if (manifest.pending?.length) {
  console.log("\nStill to do before the voice works in a real browser:");
  for (const line of manifest.pending) console.log(`  - ${line}`);
}
process.exit(failed ? 1 : 0);
