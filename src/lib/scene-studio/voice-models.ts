/**
 * The list of speech-model files Scene Studio needs on its own site, and the checks that keep that list honest.
 *
 * Nothing here downloads anything. scripts/fetch-voice-models.mjs does the downloading with these rules:
 *  - every file has a licence written down and comes from a host on the allow-list;
 *  - every file is pinned by a hash (SHA-256, or a git blob SHA-1 for files read straight from GitHub) and a file that
 *    does not match is refused and removed, so a changed or tampered file can never be served;
 *  - a file without a hash yet may be downloaded only by an explicit `--record` run, which writes the hash it saw so a
 *    person can review it and then every later download is pinned.
 *
 * Hash functions are passed in so this file stays free of Node-only imports.
 */
import { KOKORO_VOICES } from "./voice-kokoro.ts";

export interface VoiceModelFile {
  /** Where the file lives under the voice folder, e.g. "voices/af_bella.bin". Never absolute, never ".." . */
  path: string;
  url: string;
  licence: string;
  bytes?: number | null;
  /** 64 hex characters. */
  sha256?: string | null;
  /** 40 hex characters: the git blob id GitHub shows for the file. */
  gitSha1?: string | null;
}

export interface VoiceModelManifest {
  version: number;
  checkedOn: string;
  /** Folder (relative to the project) the files are written to. */
  baseDir: string;
  /** Where the site serves that folder. */
  publicBase: string;
  runner: { name: string; licence: string; repo: string; commit: string };
  model: { id: string; licence: string; dtypeWasm: string };
  /** Things known to be missing before this works in a real browser, in plain words. */
  pending: string[];
  files: VoiceModelFile[];
}

export const ALLOWED_HOSTS: readonly string[] = ["raw.githubusercontent.com", "huggingface.co", "cdn.jsdelivr.net"];

/** Licences these files may carry. The same idea as the Scene Studio asset allow-list: permissive and redistributable. */
export const ALLOWED_LICENCES: readonly string[] = ["MIT", "Apache-2.0"];

const HEX64 = /^[0-9a-f]{64}$/;
const HEX40 = /^[0-9a-f]{40}$/;

export interface ManifestProblem {
  file?: string;
  message: string;
}

/** A path that stays inside the voice folder: no "..", no leading slash or drive, no backslashes, no empty parts. */
export function isSafeRelativePath(path: string): boolean {
  if (typeof path !== "string" || path.length === 0 || path.length > 300) return false;
  if (path.startsWith("/") || path.includes("\\") || /^[a-zA-Z]:/.test(path) || path.includes("\0")) return false;
  return path.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

export function isPinned(file: VoiceModelFile): boolean {
  return (typeof file.sha256 === "string" && HEX64.test(file.sha256)) || (typeof file.gitSha1 === "string" && HEX40.test(file.gitSha1));
}

/** Every rule a manifest must meet. Returns problems in plain words; an empty list means it is sound. */
export function checkVoiceManifest(m: VoiceModelManifest, options: { allowUnpinned?: boolean } = {}): ManifestProblem[] {
  const problems: ManifestProblem[] = [];
  const add = (message: string, file?: string) => problems.push({ file, message });
  if (m.version !== 1) add(`Unknown manifest version ${String(m.version)}.`);
  if (!ALLOWED_LICENCES.includes(m.runner?.licence)) add(`The runner licence "${String(m.runner?.licence)}" is not on the allow-list.`);
  if (!ALLOWED_LICENCES.includes(m.model?.licence)) add(`The model licence "${String(m.model?.licence)}" is not on the allow-list.`);
  if (!/^[0-9a-f]{40}$/.test(m.runner?.commit ?? "")) add("The runner must be pinned to a full commit id.");
  if (!isSafeRelativePath(m.baseDir)) add("baseDir must be a safe relative path.");
  if (!/^\/[A-Za-z0-9._/-]*\/$/.test(m.publicBase ?? "")) add('publicBase must start and end with "/".');
  const seen = new Set<string>();
  for (const f of m.files) {
    if (!isSafeRelativePath(f.path)) {
      add("The path is not a safe relative path.", f.path);
      continue;
    }
    if (seen.has(f.path)) add("The path is listed twice.", f.path);
    seen.add(f.path);
    let host = "";
    try {
      const u = new URL(f.url);
      host = u.hostname;
      if (u.protocol !== "https:") add("The address must be https.", f.path);
    } catch {
      add("The address is not a valid URL.", f.path);
    }
    if (host && !ALLOWED_HOSTS.includes(host)) add(`The host ${host} is not on the allow-list.`, f.path);
    if (!ALLOWED_LICENCES.includes(f.licence)) add(`The licence "${String(f.licence)}" is not on the allow-list.`, f.path);
    if (f.sha256 != null && !HEX64.test(f.sha256)) add("sha256 must be 64 lowercase hex characters.", f.path);
    if (f.gitSha1 != null && !HEX40.test(f.gitSha1)) add("gitSha1 must be 40 lowercase hex characters.", f.path);
    if (f.bytes != null && !(Number.isInteger(f.bytes) && f.bytes > 0)) add("bytes must be a positive whole number.", f.path);
    if (!options.allowUnpinned && !isPinned(f)) add("The file has no hash yet. Run the fetch script with --record, review what it wrote, and commit the manifest.", f.path);
  }
  // Every voice the catalogue offers must be in the list, or the voice picker would offer voices that do not exist on disk.
  for (const v of KOKORO_VOICES) if (!seen.has(`voices/${v.id}.bin`)) add(`The catalogue offers the voice "${v.id}" but its file is not listed.`, `voices/${v.id}.bin`);
  // The runner's folders mirror its repository (modules/ -> headtts/, dictionaries/ beside it), so its default "../dictionaries" still resolves.
  for (const must of ["headtts/headtts.mjs", "headtts/worker-tts.mjs", "headtts/utils.mjs", "headtts/language.mjs", "headtts/language-en-us.mjs", "dictionaries/en-us.txt", "transformers/transformers.min.js"]) {
    if (!seen.has(must)) add("A file the runner needs is not listed.", must);
  }
  if (![...seen].some((p) => p.endsWith(".onnx"))) add("No model file (.onnx) is listed.");
  return problems;
}

export interface Hashers {
  sha256(bytes: Uint8Array): string;
  gitSha1(bytes: Uint8Array): string;
}

export type FileVerdict = { ok: true } | { ok: false; reason: string };

/** Does `bytes` match what the manifest says about `file`? A file with no hash never matches. */
export function verifyFile(file: VoiceModelFile, bytes: Uint8Array, hashers: Hashers): FileVerdict {
  if (file.bytes != null && bytes.length !== file.bytes) return { ok: false, reason: `expected ${file.bytes} bytes but got ${bytes.length}` };
  if (!isPinned(file)) return { ok: false, reason: "the manifest has no hash for this file" };
  if (file.sha256 && hashers.sha256(bytes) !== file.sha256) return { ok: false, reason: "the SHA-256 does not match" };
  if (file.gitSha1 && hashers.gitSha1(bytes) !== file.gitSha1) return { ok: false, reason: "the git blob SHA-1 does not match" };
  return { ok: true };
}

/** What a `--record` run writes for a file it just downloaded: the sizes and hashes it saw. */
export function recordedFields(bytes: Uint8Array, hashers: Hashers): Pick<VoiceModelFile, "bytes" | "sha256"> {
  return { bytes: bytes.length, sha256: hashers.sha256(bytes) };
}

/** Where a file goes on disk, from the manifest's base folder. Throws on a path that would leave the folder. */
export function destinationFor(manifest: Pick<VoiceModelManifest, "baseDir">, file: Pick<VoiceModelFile, "path">): string {
  const base = manifest.baseDir.replace(/\/+$/, "");
  if (!isSafeRelativePath(base) || !isSafeRelativePath(file.path)) throw new Error(`Unsafe path: ${manifest.baseDir} / ${file.path}`);
  return `${base}/${file.path}`;
}

export function totalBytes(files: readonly VoiceModelFile[]): number {
  return files.reduce((sum, f) => sum + (f.bytes ?? 0), 0);
}
