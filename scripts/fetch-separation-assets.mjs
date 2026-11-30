#!/usr/bin/env node
/**
 * Download the on-device separation runtime (and optionally the model) into public/ so the Music Studio
 * can run without third-party hosts and offline after the first use.
 *
 *   node scripts/fetch-separation-assets.mjs                       # ONNX Runtime Web files into public/ort
 *   node scripts/fetch-separation-assets.mjs --model               # also the model into public/models
 *   node scripts/fetch-separation-assets.mjs --model-url https://host/htdemucs_fp16weights.onnx --model
 *
 * Hosting note: many static hosts cap a single file below the model's ~166 MB. If yours does, upload the
 * model to object storage and set VITE_SEPARATION_MODEL_URL instead of using --model.
 * Printed SHA-256 values can be pinned in `DEMUCS_MODEL.sha256` (src/components/engines/audio-music-studio.tsx).
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULTS = {
  ortVersion: "1.22.0",
  cdn: "https://cdn.jsdelivr.net",
  dataApi: "https://data.jsdelivr.com",
  modelUrl: "https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/main/htdemucs_fp16weights.onnx",
  out: path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public"),
};
const WANTED = /^\/dist\/(ort\.(?:wasm|webgpu)\.min\.mjs|ort-wasm-simd-threaded(?:\.jsep)?\.(?:wasm|mjs))$/;

export function parseArgs(argv) {
  const options = { ...DEFAULTS, model: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--model") options.model = true;
    else if (arg === "--ort-version") options.ortVersion = argv[++i];
    else if (arg === "--cdn") options.cdn = argv[++i];
    else if (arg === "--data-api") options.dataApi = argv[++i];
    else if (arg === "--model-url") { options.modelUrl = argv[++i]; options.model = true; }
    else if (arg === "--out") options.out = path.resolve(argv[++i]);
    else throw new Error(`Unknown option ${arg}`);
  }
  return options;
}

async function download(url, destination, log) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  if (/text\/html/i.test(response.headers.get("content-type") ?? "")) throw new Error(`${url} returned a web page instead of a file`);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const hash = createHash("sha256");
  const temp = `${destination}.part`;
  const stream = fs.createWriteStream(temp);
  let size = 0;
  for await (const chunk of response.body) { hash.update(chunk); size += chunk.length; if (!stream.write(chunk)) await new Promise((resolve) => stream.once("drain", resolve)); }
  await new Promise((resolve, reject) => stream.end((error) => (error ? reject(error) : resolve())));
  fs.renameSync(temp, destination);
  log(`  ${path.basename(destination)}  ${(size / 1_000_000).toFixed(2)} MB  sha256 ${hash.digest("hex")}`);
  return { size, sha256: undefined };
}

export async function main(argv = process.argv.slice(2), log = console.log) {
  const options = parseArgs(argv);
  const files = [];
  log(`ONNX Runtime Web ${options.ortVersion} -> ${path.join(options.out, "ort")}`);
  const listing = await fetch(`${options.dataApi}/v1/package/npm/onnxruntime-web@${options.ortVersion}/flat`);
  if (!listing.ok) throw new Error(`Could not list onnxruntime-web@${options.ortVersion} (HTTP ${listing.status}).`);
  const names = (await listing.json()).files.map((file) => file.name).filter((name) => WANTED.test(name));
  if (!names.some((name) => /ort\.wasm\.min\.mjs$/.test(name))) throw new Error("The package listing has no ort.wasm.min.mjs; the file layout may have changed in this version.");
  for (const name of names) {
    const file = path.basename(name);
    const destination = path.join(options.out, "ort", file);
    await download(`${options.cdn}/npm/onnxruntime-web@${options.ortVersion}${name}`, destination, log);
    files.push({ name: file, size: fs.statSync(destination).size, sha256: createHash("sha256").update(fs.readFileSync(destination)).digest("hex") });
  }
  fs.writeFileSync(path.join(options.out, "ort", "manifest.json"), `${JSON.stringify({ package: "onnxruntime-web", version: options.ortVersion, files }, null, 2)}\n`);
  if (options.model) {
    log(`Model -> ${path.join(options.out, "models")}`);
    const destination = path.join(options.out, "models", "htdemucs_fp16weights.onnx");
    await download(options.modelUrl, destination, log);
  }
  log("Done. Rebuild the app so the new files are served from your own origin.");
  return files;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
