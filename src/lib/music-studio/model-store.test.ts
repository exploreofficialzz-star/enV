import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { MemoryFileStore, Sha256, ensureModel, removeStoredModel, storedModelBytes, type ModelSource } from "./model-store.ts";

function bytes(length: number, seed = 1) { let s = seed >>> 0; const out = new Uint8Array(length); for (let i = 0; i < length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; out[i] = s >>> 24; } return out; }
const hex = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

interface Call { url: string; range: string | null }
/** A fetch that serves `files`, honours Range, and can cut a response short or ignore Range. */
function fakeFetch(files: Record<string, Uint8Array>, options: { ignoreRange?: boolean; cutAfter?: number; calls?: Call[]; chunk?: number } = {}): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const range = (init?.headers as Record<string, string> | undefined)?.Range ?? null;
    options.calls?.push({ url, range });
    const file = files[url];
    if (!file) return new Response("nope", { status: 404 });
    let start = 0, status = 200;
    if (range && !options.ignoreRange) { start = Number(/bytes=(\d+)-/.exec(range)![1]); status = 206; if (start >= file.length) return new Response("", { status: 416 }); }
    const body = file.subarray(start);
    const chunk = options.chunk ?? 64 * 1024;
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (options.cutAfter !== undefined && sent >= options.cutAfter) { controller.error(new Error("connection reset")); return; }
        if (sent >= body.length) { controller.close(); return; }
        const end = Math.min(body.length, sent + chunk, options.cutAfter !== undefined ? Math.max(sent + 1, options.cutAfter) : Infinity);
        controller.enqueue(body.subarray(sent, end)); sent = end;
      },
    });
    return new Response(stream, { status, headers: { "content-length": String(body.length) } });
  }) as typeof fetch;
}

const model = bytes(1_000_003, 9);
const source = (patch: Partial<ModelSource> = {}): ModelSource => ({ id: "toy", version: "1", urls: ["https://a.test/model.onnx"], sizeBytes: null, sha256: null, label: "Toy", license: "test", ...patch });

test("incremental SHA-256 matches the reference at every block boundary and with random chunking", () => {
  for (const length of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 121, 128, 1000, 65537, 300001]) {
    const data = bytes(length, length + 1);
    const whole = new Sha256().update(data).digestHex();
    assert.equal(whole, hex(data), `length ${length}`);
    const pieces = new Sha256();
    let offset = 0, step = 1;
    while (offset < data.length) { const take = Math.min(data.length - offset, (step = (step * 7 + 3) % 97 + 1)); pieces.update(data.subarray(offset, offset + take)); offset += take; }
    assert.equal(pieces.digestHex(), hex(data), `chunked ${length}`);
  }
  assert.equal(new Sha256().digestHex(), createHash("sha256").digest("hex"));
});

test("downloads, stores, verifies and then serves the model with no network", async () => {
  const store = new MemoryFileStore();
  const calls: Call[] = [];
  const fetchImpl = fakeFetch({ "https://a.test/model.onnx": model }, { calls });
  const phases: string[] = [];
  const first = await ensureModel(source({ sha256: hex(model) }), { store, fetchImpl, onProgress: (p) => { if (!phases.includes(p.phase)) phases.push(p.phase); } });
  assert.equal(first.fromCache, false);
  assert.equal(first.sha256, hex(model));
  assert.deepEqual(Array.from(first.bytes.subarray(0, 8)), Array.from(model.subarray(0, 8)));
  assert.equal(first.bytes.length, model.length);
  assert.deepEqual(phases, ["checking", "downloading", "ready"]);
  assert.equal(calls.length, 1);
  assert.equal(await storedModelBytes(source(), store), model.length);

  const again = await ensureModel(source({ sha256: hex(model) }), { store, fetchImpl: async () => { throw new Error("must not touch the network"); } });
  assert.equal(again.fromCache, true);
  assert.equal(again.bytes.length, model.length);
  await removeStoredModel(source(), store);
  assert.equal(await storedModelBytes(source(), store), null);
});

test("an interrupted download resumes with a Range request and fetches only the rest", async () => {
  const store = new MemoryFileStore();
  const cut = 400_000;
  await assert.rejects(ensureModel(source(), { store, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }, { cutAfter: cut, chunk: 50_000 }), commitEveryBytes: 100_000 }));
  const partial = await store.size("env-models/toy/1/model.onnx");
  assert.ok(partial !== null && partial > 0 && partial < model.length, `partial ${partial}`);
  assert.equal(await store.size("env-models/toy/1/meta.json"), null, "an incomplete model must not look complete");
  assert.equal(await storedModelBytes(source(), store), null);

  const calls: Call[] = [];
  const progress: number[] = [];
  const result = await ensureModel(source({ sha256: hex(model) }), { store, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }, { calls }), onProgress: (p) => { if (p.phase === "downloading") progress.push(p.resumedFrom); } });
  assert.equal(calls[0]!.range, `bytes=${partial}-`);
  assert.equal(result.bytes.length, model.length);
  assert.equal(hex(result.bytes), hex(model), "resumed file must be byte-identical");
  assert.ok(progress.every((from) => from === partial));
});

test("a server that ignores Range makes the download start over correctly", async () => {
  const store = new MemoryFileStore();
  await assert.rejects(ensureModel(source(), { store, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }, { cutAfter: 300_000, chunk: 50_000 }), commitEveryBytes: 100_000 }));
  const result = await ensureModel(source({ sha256: hex(model) }), { store, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }, { ignoreRange: true }) });
  assert.equal(hex(result.bytes), hex(model));
});

test("corrupt downloads are rejected and removed, and a pinned hash is enforced", async () => {
  const store = new MemoryFileStore();
  const corrupt = model.slice(); corrupt[500_000] ^= 0xff;
  await assert.rejects(ensureModel(source({ sha256: hex(model), urls: ["https://a.test/m"] }), { store, fetchImpl: fakeFetch({ "https://a.test/m": corrupt }) }), /integrity check|any source/);
  assert.equal(await store.size("env-models/toy/1/model.onnx"), null);
  assert.equal(await store.size("env-models/toy/1/meta.json"), null);
  const trusted = await ensureModel(source({ sha256: hex(model), urls: ["https://a.test/m"] }), { store, fetchImpl: fakeFetch({ "https://a.test/m": model }) });
  assert.equal(trusted.sha256, hex(model));
  // Pinning a different hash later invalidates what is on disk.
  const calls: Call[] = [];
  await assert.rejects(ensureModel(source({ sha256: "0".repeat(64), urls: ["https://a.test/m"] }), { store, fetchImpl: fakeFetch({ "https://a.test/m": model }, { calls }) }), /integrity check|any source/);
  assert.equal(calls.length, 1, "a stored file with a different pinned hash must be re-downloaded");
});

test("stored files are re-checked: wrong size is re-downloaded and tampering is caught when verification is requested", async () => {
  const store = new MemoryFileStore();
  await ensureModel(source(), { store, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }) });
  const path = "env-models/toy/1/model.onnx";
  const truncated = (await store.readAll(path)).slice(0, 1000);
  store.files.set(path, truncated);
  let calls: Call[] = [];
  let result = await ensureModel(source(), { store, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }, { calls }) });
  assert.equal(calls.length, 1);
  assert.equal(hex(result.bytes), hex(model));
  const tampered = model.slice(); tampered[10] ^= 1;
  store.files.set(path, tampered);
  calls = [];
  result = await ensureModel(source(), { store, verifyStored: true, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }, { calls }) });
  assert.equal(calls.length, 1, "tampered same-size file must be replaced when verifying");
  assert.equal(hex(result.bytes), hex(model));
});

test("falls back across mirrors, reports clear errors and honours cancellation", async () => {
  const store = new MemoryFileStore();
  const calls: Call[] = [];
  const result = await ensureModel(source({ urls: ["https://self.test/missing", "https://hf.test/model.onnx"] }), { store, fetchImpl: fakeFetch({ "https://hf.test/model.onnx": model }, { calls }) });
  assert.deepEqual(calls.map((call) => call.url), ["https://self.test/missing", "https://hf.test/model.onnx"]);
  assert.equal(result.sourceUrl, "https://hf.test/model.onnx");
  await assert.rejects(ensureModel(source({ id: "none", urls: ["https://x.test/1", "https://x.test/2"] }), { store: new MemoryFileStore(), fetchImpl: fakeFetch({}) }), /any source/);
  const controller = new AbortController();
  await assert.rejects(ensureModel(source({ id: "abort" }), { store: new MemoryFileStore(), signal: controller.signal, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }, { chunk: 10_000 }), onProgress: (p) => { if (p.phase === "downloading" && p.receivedBytes > 100_000) controller.abort(); } }), /cancel|abort/i);
});

test("an HTML page served in place of the model is never stored", async () => {
  const html = (async () => new Response("<html>not found</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })) as unknown as typeof fetch;
  const store = new MemoryFileStore();
  const calls: Call[] = [];
  const good = fakeFetch({ "https://b.test/model.onnx": model }, { calls });
  const mixed = (async (input: RequestInfo | URL, init?: RequestInit) => (String(input).startsWith("https://self.test") ? html(input, init) : good(input, init))) as typeof fetch;
  const result = await ensureModel(source({ urls: ["https://self.test/models/x.onnx", "https://b.test/model.onnx"] }), { store, fetchImpl: mixed });
  assert.equal(result.sourceUrl, "https://b.test/model.onnx");
  assert.equal(hex(result.bytes), hex(model));
  await assert.rejects(ensureModel(source({ id: "html-only", urls: ["https://self.test/models/x.onnx"] }), { store: new MemoryFileStore(), fetchImpl: html }), /any source/);
});

test("works without any private storage by keeping the model in memory", async () => {
  const result = await ensureModel(source({ sizeBytes: model.length }), { store: null, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }) });
  assert.equal(result.persisted, false);
  assert.equal(hex(result.bytes), hex(model));
  await assert.rejects(ensureModel(source({ sizeBytes: model.length + 5 }), { store: null, fetchImpl: fakeFetch({ "https://a.test/model.onnx": model }) }), /ended early/);
});
