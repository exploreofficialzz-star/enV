/**
 * Resumable local model storage for on-device separation.
 *
 * Models are downloaded once into the browser's private file system (OPFS), verified, and reused offline.
 * Interrupted downloads resume with HTTP Range requests. When private storage is unavailable the model is
 * still downloaded into memory so the tool keeps working, just without persistence.
 */

/* ------------------------------------------------------------------ */
/* Incremental SHA-256 (SubtleCrypto cannot hash a stream)             */
/* ------------------------------------------------------------------ */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class Sha256 {
  private state = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  private buffer = new Uint8Array(64);
  private buffered = 0;
  private length = 0;
  private words = new Uint32Array(64);
  private finished = false;

  update(data: Uint8Array): this {
    if (this.finished) throw new Error("SHA-256 already finalised.");
    this.length += data.length;
    let offset = 0;
    if (this.buffered > 0) {
      const take = Math.min(64 - this.buffered, data.length);
      this.buffer.set(data.subarray(0, take), this.buffered);
      this.buffered += take; offset = take;
      if (this.buffered === 64) { this.block(this.buffer, 0); this.buffered = 0; }
    }
    while (offset + 64 <= data.length) { this.block(data, offset); offset += 64; }
    if (offset < data.length) { this.buffer.set(data.subarray(offset), 0); this.buffered = data.length - offset; }
    return this;
  }

  digestHex(): string {
    if (!this.finished) {
      const bits = this.length * 8;
      const padLength = (this.buffered < 56 ? 56 : 120) - this.buffered;
      const pad = new Uint8Array(padLength + 8);
      pad[0] = 0x80;
      const view = new DataView(pad.buffer);
      view.setUint32(padLength, Math.floor(bits / 0x100000000), false);
      view.setUint32(padLength + 4, bits >>> 0, false);
      const savedLength = this.length;
      this.update(pad);
      this.length = savedLength;
      this.finished = true;
    }
    return Array.from(this.state, (word) => word.toString(16).padStart(8, "0")).join("");
  }

  private block(data: Uint8Array, offset: number) {
    const w = this.words;
    for (let i = 0; i < 16; i++) w[i] = ((data[offset + i * 4]! << 24) | (data[offset + i * 4 + 1]! << 16) | (data[offset + i * 4 + 2]! << 8) | data[offset + i * 4 + 3]!) >>> 0;
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!, b = w[i - 2]!;
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = this.state as unknown as number[] as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    const s = this.state;
    s[0] = (s[0]! + a) >>> 0; s[1] = (s[1]! + b) >>> 0; s[2] = (s[2]! + c) >>> 0; s[3] = (s[3]! + d) >>> 0;
    s[4] = (s[4]! + e) >>> 0; s[5] = (s[5]! + f) >>> 0; s[6] = (s[6]! + g) >>> 0; s[7] = (s[7]! + h) >>> 0;
  }
}

/* ------------------------------------------------------------------ */
/* File store abstraction (OPFS in the browser, memory in tests)       */
/* ------------------------------------------------------------------ */

export interface ModelFileWriter {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface ModelFileStore {
  size(path: string): Promise<number | null>;
  readAll(path: string): Promise<Uint8Array>;
  /** Reads [start, end) in slices so large files can be hashed without one giant allocation. */
  readSlice(path: string, start: number, end: number): Promise<Uint8Array>;
  openWriter(path: string, mode: "truncate" | "append"): Promise<ModelFileWriter>;
  remove(path: string): Promise<void>;
}

export class MemoryFileStore implements ModelFileStore {
  readonly files = new Map<string, Uint8Array>();
  async size(path: string) { return this.files.get(path)?.length ?? null; }
  async readAll(path: string) { const file = this.files.get(path); if (!file) throw new Error(`Missing file ${path}`); return file.slice(); }
  async readSlice(path: string, start: number, end: number) { const file = this.files.get(path); if (!file) throw new Error(`Missing file ${path}`); return file.slice(start, end); }
  async openWriter(path: string, mode: "truncate" | "append"): Promise<ModelFileWriter> {
    let current = mode === "append" ? this.files.get(path) ?? new Uint8Array(0) : new Uint8Array(0);
    const files = this.files;
    return {
      async write(chunk) { const next = new Uint8Array(current.length + chunk.length); next.set(current); next.set(chunk, current.length); current = next; },
      async close() { files.set(path, current); },
    };
  }
  async remove(path: string) { this.files.delete(path); }
}

/** Origin-private file system store, or null when the browser does not provide it. */
export function createOpfsFileStore(): ModelFileStore | null {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (!storage || typeof storage.getDirectory !== "function") return null;
  const root = () => storage.getDirectory();
  async function locate(path: string, create: boolean): Promise<{ directory: FileSystemDirectoryHandle; name: string }> {
    const parts = path.split("/").filter(Boolean);
    let directory = await root();
    for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part, { create });
    return { directory, name: parts.at(-1)! };
  }
  async function fileOf(path: string): Promise<File | null> {
    try { const { directory, name } = await locate(path, false); return await (await directory.getFileHandle(name)).getFile(); }
    catch { return null; }
  }
  return {
    async size(path) { return (await fileOf(path))?.size ?? null; },
    async readAll(path) { const file = await fileOf(path); if (!file) throw new Error(`Missing file ${path}`); return new Uint8Array(await file.arrayBuffer()); },
    async readSlice(path, start, end) { const file = await fileOf(path); if (!file) throw new Error(`Missing file ${path}`); return new Uint8Array(await file.slice(start, end).arrayBuffer()); },
    async openWriter(path, mode) {
      const { directory, name } = await locate(path, true);
      const handle = await directory.getFileHandle(name, { create: true });
      const writable = await handle.createWritable({ keepExistingData: mode === "append" });
      if (mode === "append") await writable.seek((await handle.getFile()).size);
      return { write: (chunk) => writable.write(chunk as unknown as BufferSource), close: () => writable.close() };
    },
    async remove(path) { try { const { directory, name } = await locate(path, false); await directory.removeEntry(name); } catch { /* Already gone. */ } },
  };
}

/* ------------------------------------------------------------------ */
/* Model download and verification                                     */
/* ------------------------------------------------------------------ */

export interface ModelSource {
  id: string;
  version: string;
  /** Tried in order: self-hosted copy first, public mirror after. */
  urls: readonly string[];
  /** Exact size when known; otherwise the server's content length is used. */
  sizeBytes: number | null;
  /** Pin the file. When null the hash of the first verified download is recorded and enforced afterwards. */
  sha256: string | null;
  label: string;
  license: string;
}

export interface ModelProgress {
  phase: "checking" | "downloading" | "verifying" | "ready";
  receivedBytes: number;
  totalBytes: number | null;
  /** Bytes that were already on the device when this download resumed. */
  resumedFrom: number;
  persisted: boolean;
}

export interface EnsureModelOptions {
  store?: ModelFileStore | null;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (progress: ModelProgress) => void;
  /** Re-hash a stored model before use (otherwise only its size is checked). */
  verifyStored?: boolean;
  /** Commit partial data this often so a crash loses little. */
  commitEveryBytes?: number;
}

export interface ModelResult {
  bytes: Uint8Array;
  fromCache: boolean;
  persisted: boolean;
  sha256: string | null;
  sourceUrl: string | null;
}

interface StoredMeta { sizeBytes: number; sha256: string | null; url: string; completedAt: number }

const SLICE = 4 * 1024 * 1024;

function directoryOf(source: ModelSource) { return `env-models/${source.id}/${source.version}`; }
const decoder = new TextDecoder();
const encoder = new TextEncoder();

async function readMeta(store: ModelFileStore, path: string): Promise<StoredMeta | null> {
  try {
    if ((await store.size(path)) === null) return null;
    const parsed = JSON.parse(decoder.decode(await store.readAll(path))) as Partial<StoredMeta>;
    if (typeof parsed.sizeBytes === "number" && parsed.sizeBytes > 0) return { sizeBytes: parsed.sizeBytes, sha256: typeof parsed.sha256 === "string" ? parsed.sha256 : null, url: String(parsed.url ?? ""), completedAt: Number(parsed.completedAt) || 0 };
  } catch { /* Treat unreadable metadata as missing. */ }
  return null;
}

async function writeMeta(store: ModelFileStore, path: string, meta: StoredMeta) {
  const writer = await store.openWriter(path, "truncate");
  await writer.write(encoder.encode(JSON.stringify(meta)));
  await writer.close();
}

async function hashStored(store: ModelFileStore, path: string, length: number, hasher = new Sha256()): Promise<Sha256> {
  for (let offset = 0; offset < length; offset += SLICE) hasher.update(await store.readSlice(path, offset, Math.min(length, offset + SLICE)));
  return hasher;
}

class ModelDownloadError extends Error {
  readonly retryNextUrl: boolean;
  constructor(message: string, retryNextUrl: boolean) { super(message); this.name = "ModelDownloadError"; this.retryNextUrl = retryNextUrl; }
}

export async function ensureModel(source: ModelSource, options: EnsureModelOptions = {}): Promise<ModelResult> {
  const store = options.store === undefined ? createOpfsFileStore() : options.store;
  const fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
  const progress = (partial: Partial<ModelProgress> & Pick<ModelProgress, "phase">, base: ModelProgress) => options.onProgress?.({ ...base, ...partial });
  const base: ModelProgress = { phase: "checking", receivedBytes: 0, totalBytes: source.sizeBytes, resumedFrom: 0, persisted: false };
  progress({ phase: "checking" }, base);

  const dir = directoryOf(source);
  const modelPath = `${dir}/model.onnx`, metaPath = `${dir}/meta.json`;

  // 1. Already on the device?
  if (store) {
    const meta = await readMeta(store, metaPath);
    const stored = await store.size(modelPath);
    if (meta && stored === meta.sizeBytes && (source.sizeBytes === null || source.sizeBytes === stored)) {
      let ok = true;
      const expectedHash = source.sha256 ?? meta.sha256;
      if (options.verifyStored && expectedHash) {
        progress({ phase: "verifying", receivedBytes: stored, totalBytes: stored }, base);
        ok = (await hashStored(store, modelPath, stored)).digestHex() === expectedHash;
      }
      if (ok && (source.sha256 === null || meta.sha256 === source.sha256)) {
        const bytes = await store.readAll(modelPath);
        progress({ phase: "ready", receivedBytes: stored, totalBytes: stored, persisted: await requestPersistence() }, base);
        return { bytes, fromCache: true, persisted: true, sha256: meta.sha256, sourceUrl: meta.url || null };
      }
      await store.remove(modelPath); await store.remove(metaPath);
    }
  }

  // 2. Download, resuming where possible, trying each URL in turn.
  let lastError: unknown = null;
  for (const url of source.urls) {
    try {
      return await downloadFrom(url);
    } catch (error) {
      if (options.signal?.aborted || (error instanceof ModelDownloadError && !error.retryNextUrl)) throw error;
      lastError = error;
    }
  }
  throw new Error(`Could not download the local separation model from any source. ${lastError instanceof Error ? lastError.message : ""}`.trim());

  async function downloadFrom(url: string): Promise<ModelResult> {
    let resumeFrom = 0;
    let hasher = new Sha256();
    if (store) {
      const partial = await store.size(modelPath);
      const hasMeta = (await store.size(metaPath)) !== null;
      if (partial && !hasMeta) {
        progress({ phase: "verifying", receivedBytes: partial }, base);
        hasher = await hashStored(store, modelPath, partial);
        resumeFrom = partial;
      } else if (partial) { await store.remove(modelPath); await store.remove(metaPath); }
    }
    const headers: Record<string, string> = {};
    if (resumeFrom > 0) headers.Range = `bytes=${resumeFrom}-`;
    let response: Response;
    try { response = await fetchImpl(url, { headers, signal: options.signal }); }
    catch (error) { if (options.signal?.aborted) throw error; throw new ModelDownloadError(`Network error while contacting ${url}.`, true); }
    if (resumeFrom > 0 && response.status === 200) { resumeFrom = 0; hasher = new Sha256(); } // Server ignored Range: start over.
    else if (resumeFrom > 0 && response.status === 416) { if (store) { await store.remove(modelPath); } throw new ModelDownloadError("The stored partial download no longer matches the server; it was cleared. Try again.", false); }
    else if (!response.ok) throw new ModelDownloadError(`Download failed (HTTP ${response.status}) from ${url}.`, true);
    if (resumeFrom > 0 && response.status !== 206) throw new ModelDownloadError(`Unexpected HTTP ${response.status} while resuming.`, true);
    // Some hosts answer a missing file with their home page and a 200; never store that as a model.
    if (/text\/html/i.test(response.headers.get("content-type") ?? "")) throw new ModelDownloadError(`${url} returned a web page instead of a model file.`, true);

    const lengthHeader = Number(response.headers.get("content-length")) || 0;
    const total = source.sizeBytes ?? (lengthHeader ? resumeFrom + lengthHeader : null);
    let received = resumeFrom;
    base.resumedFrom = resumeFrom; base.totalBytes = total;
    const memory: Uint8Array[] = [];
    let writer = store ? await store.openWriter(modelPath, resumeFrom > 0 ? "append" : "truncate") : null;
    let sinceCommit = 0;
    const commitEvery = options.commitEveryBytes ?? 16 * 1024 * 1024;
    const reader = response.body?.getReader();
    try {
      if (reader) {
        for (;;) {
          if (options.signal?.aborted) throw new DOMException("Download canceled.", "AbortError");
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          hasher.update(value); received += value.length; sinceCommit += value.length;
          if (writer) await writer.write(value); else memory.push(value);
          if (writer && store && sinceCommit >= commitEvery) { await writer.close(); writer = await store.openWriter(modelPath, "append"); sinceCommit = 0; }
          progress({ phase: "downloading", receivedBytes: received, totalBytes: total }, base);
        }
      } else {
        const whole = new Uint8Array(await response.arrayBuffer());
        hasher.update(whole); received += whole.length;
        if (writer) await writer.write(whole); else memory.push(whole);
      }
    } finally {
      // Always commit what arrived so an interrupted download can resume.
      try { await writer?.close(); } catch { /* Storage may have been cleared meanwhile. */ }
    }

    if (total !== null && received !== total) throw new ModelDownloadError(`The download ended early (${received} of ${total} bytes). Run it again to resume.`, false);
    const sha256 = hasher.digestHex();
    if (source.sha256 && sha256 !== source.sha256) {
      if (store) await store.remove(modelPath);
      throw new ModelDownloadError("The downloaded model failed its integrity check and was discarded. Try again, or tell support if it keeps happening.", true);
    }
    let bytes: Uint8Array;
    if (store) {
      await writeMeta(store, metaPath, { sizeBytes: received, sha256, url, completedAt: Date.now() });
      bytes = await store.readAll(modelPath);
    } else {
      bytes = new Uint8Array(received);
      let offset = 0; for (const chunk of memory) { bytes.set(chunk, offset); offset += chunk.length; }
    }
    const persisted = store ? await requestPersistence() : false;
    progress({ phase: "ready", receivedBytes: received, totalBytes: received, persisted }, base);
    return { bytes, fromCache: false, persisted, sha256, sourceUrl: url };
  }
}

async function requestPersistence(): Promise<boolean> {
  try {
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!storage?.persist) return false;
    return (await storage.persisted?.()) || (await storage.persist());
  } catch { return false; }
}

/** Remove a stored model (for a "free up space" control). */
export async function removeStoredModel(source: ModelSource, store: ModelFileStore | null = createOpfsFileStore()): Promise<void> {
  if (!store) return;
  const dir = directoryOf(source);
  await store.remove(`${dir}/model.onnx`); await store.remove(`${dir}/meta.json`);
}

/** Size of the stored model in bytes, or null when it is not (fully) on the device. */
export async function storedModelBytes(source: ModelSource, store: ModelFileStore | null = createOpfsFileStore()): Promise<number | null> {
  if (!store) return null;
  const dir = directoryOf(source);
  const meta = await readMeta(store, `${dir}/meta.json`);
  const size = await store.size(`${dir}/model.onnx`);
  return meta && size === meta.sizeBytes ? size : null;
}
