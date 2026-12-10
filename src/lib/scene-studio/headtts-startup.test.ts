import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createHeadTtsBackend } from "./voice-headtts-backend.ts";

const dir = (name: string) => fileURLToPath(new URL(`../../../public/models/voice/headtts/${name}`, import.meta.url));

type Message = { type: string; data?: Record<string, unknown> };

/** A stand-in for the browser Worker that the test drives by hand. */
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((ev: { data: Message }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: unknown[] = [];
  terminated = false;
  url: unknown;
  options: unknown;
  constructor(url: unknown, options: unknown) {
    this.url = url;
    this.options = options;
    FakeWorker.instances.push(this);
  }
  postMessage(m: unknown) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  emit(message: Message) {
    this.onmessage?.({ data: message });
  }
}
class FakeProgressEvent {
  stage?: string;
  type: string;
  loaded: number;
  total: number;
  constructor(type: string, init: { loaded?: number; total?: number } = {}) {
    this.type = type;
    this.loaded = init.loaded ?? 0;
    this.total = init.total ?? 0;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadHeadTts() {
  (globalThis as Record<string, unknown>).Worker = FakeWorker;
  (globalThis as Record<string, unknown>).ProgressEvent = FakeProgressEvent;
  FakeWorker.instances = [];
  const mod = await import(dir("headtts.mjs"));
  return mod.HeadTTS as new (settings: Record<string, unknown>) => {
    connect(settings: unknown, onprogress?: (e: FakeProgressEvent) => void, onerror?: (e: unknown) => void): Promise<void>;
    isConnected: boolean;
  };
}

const lastWorker = () => FakeWorker.instances.at(-1)!;

test("the start-up watchdog uses the app's limits, so a silent worker is not stopped at 60 seconds", async () => {
  const HeadTTS = await loadHeadTts();
  const tts = new HeadTTS({ endpoints: ["wasm"], audioCtx: {}, workerModule: null, startTimeoutMs: 120, stallTimeoutMs: 120 });
  const errors: unknown[] = [];
  const connecting = tts.connect({}, undefined, (e) => errors.push(e));
  await sleep(10);
  lastWorker().emit({ type: "progress", data: { loaded: 10, total: 100 } });
  await sleep(60); // longer than a 40 ms stall limit would allow, shorter than the 120 ms one
  lastWorker().emit({ type: "ready" });
  await connecting;
  assert.equal(errors.length, 0);
  assert.equal(tts.isConnected, true);
});

test("stage messages keep a healthy worker alive between progress events", async () => {
  const HeadTTS = await loadHeadTts();
  const tts = new HeadTTS({ endpoints: ["wasm"], audioCtx: {}, workerModule: null, startTimeoutMs: 60, stallTimeoutMs: 60 });
  const errors: unknown[] = [];
  const connecting = tts.connect({}, undefined, (e) => errors.push(e));
  for (let i = 0; i < 6; i++) {
    await sleep(30); // 180 ms in total, far over one 60 ms limit
    lastWorker().emit({ type: "stage", data: { stage: `step ${i}` } });
  }
  lastWorker().emit({ type: "ready" });
  await connecting;
  assert.equal(errors.length, 0);
  assert.equal(tts.isConnected, true);
});

test("a worker that goes silent is stopped, and the message names the step it was on", async () => {
  const HeadTTS = await loadHeadTts();
  const tts = new HeadTTS({ endpoints: ["wasm"], audioCtx: {}, workerModule: null, startTimeoutMs: 50, stallTimeoutMs: 50 });
  const errors: Error[] = [];
  const stages: (string | undefined)[] = [];
  const connecting = tts.connect({}, (e) => stages.push(e.stage), (e) => errors.push(e as Error));
  await sleep(5);
  lastWorker().emit({ type: "stage", data: { stage: "downloading the speech runtime file ort-wasm-simd-threaded.asyncify.wasm" } });
  await connecting;
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /Failed to start Module Web Worker: Connection timed out: the speech worker sent no progress for \d+ seconds while downloading the speech runtime file ort-wasm/);
  assert.equal(stages[0], "downloading the speech runtime file ort-wasm-simd-threaded.asyncify.wasm");
  assert.equal(lastWorker().terminated, true);
});

test("a worker error message ends the start immediately with its own detail", async () => {
  const HeadTTS = await loadHeadTts();
  const tts = new HeadTTS({ endpoints: ["wasm"], audioCtx: {}, workerModule: null, startTimeoutMs: 5_000, stallTimeoutMs: 5_000 });
  const errors: Error[] = [];
  const connecting = tts.connect({}, undefined, (e) => errors.push(e as Error));
  await sleep(5);
  lastWorker().emit({ type: "error", data: { error: "Loading models failed: HTTP 404" } });
  await connecting;
  assert.match(errors[0].message, /Loading models failed: HTTP 404/);
});

test("without settings the old limits still apply: 180 seconds to the first message, 60 after each", async (t) => {
  const HeadTTS = await loadHeadTts();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const tts = new HeadTTS({ endpoints: ["wasm"], audioCtx: {}, workerModule: null });
  const errors: Error[] = [];
  const connecting = tts.connect({}, undefined, (e) => errors.push(e as Error));
  await Promise.resolve();
  t.mock.timers.tick(179_999);
  assert.equal(errors.length, 0);
  lastWorker().emit({ type: "progress", data: { loaded: 1, total: 2 } });
  t.mock.timers.tick(59_999);
  assert.equal(errors.length, 0);
  t.mock.timers.tick(1);
  await connecting;
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /no progress for 60 seconds/);
});

test("the backend gives HeadTTS limits just behind its own and reports the last step on a stall", async () => {
  let settings: Record<string, unknown> = {};
  class StallingHeadTTS {
    constructor(s: Record<string, unknown>) {
      settings = s;
    }
    async connect(_s: unknown, onprogress?: (e: { loaded: number; total: number; stage?: string }) => void) {
      onprogress?.({ loaded: 0, total: 0, stage: "downloading the voice model and starting the engine" });
      return new Promise<void>(() => undefined);
    }
    async setup() {}
    async synthesize() {
      return [];
    }
    disconnect() {}
  }
  const backend = createHeadTtsBackend({
    connectTimeoutMs: 1_000,
    connectStallTimeoutMs: 30,
    importModule: async () => ({ HeadTTS: StallingHeadTTS }),
  });
  await assert.rejects(backend.load(() => undefined), /made no model-download or startup progress.*\(last step: downloading the voice model and starting the engine\)/);
  assert.equal(settings.startTimeoutMs, 30 + 15_000);
  assert.equal(settings.stallTimeoutMs, 30 + 15_000);
});

// ---------- ort-prewarm.mjs ----------

const WASM_URL = "https://cdn.example/onnxruntime-web@1/dist/ort-wasm-simd-threaded.asyncify.wasm";
const MJS_URL = "https://cdn.example/onnxruntime-web@1/dist/ort-wasm-simd-threaded.asyncify.mjs";

const makeEnv = () => ({
  cacheKey: "transformers-cache",
  useWasmCache: true,
  backends: { onnx: { wasm: { wasmPaths: { mjs: MJS_URL, wasm: WASM_URL } as unknown } } },
});

function makeCache(failPut = false) {
  const store = new Map<string, Response>();
  return {
    store,
    async match(url: string) {
      return store.get(url);
    },
    async put(url: string, response: Response) {
      if (failPut) throw new Error("QuotaExceededError");
      store.set(url, response);
    },
  };
}
const makeCaches = (cache: ReturnType<typeof makeCache>) => ({ open: async () => cache });

function makeFetch(sizes: Record<string, number>, seen: string[] = [], failFirst = 0) {
  let failures = failFirst;
  return async (url: string) => {
    seen.push(url);
    if (failures > 0) {
      failures--;
      return new Response("nope", { status: 503, statusText: "Service Unavailable" });
    }
    const size = sizes[url];
    const bytes = new Uint8Array(size).fill(7);
    // Deliver in several chunks so progress is real.
    const stream = new ReadableStream({
      start(controller) {
        const step = Math.ceil(size / 4);
        for (let at = 0; at < size; at += step) controller.enqueue(bytes.slice(at, Math.min(size, at + step)));
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { "content-length": String(size) } });
  };
}

test("the runtime files are downloaded with real byte progress and stored where Transformers.js looks", async () => {
  const { prewarmOrtFiles } = await import(dir("ort-prewarm.mjs"));
  const env = makeEnv();
  const cache = makeCache();
  const seen: string[] = [];
  const reports: [string, number, number][] = [];
  const stages: string[] = [];
  let clock = 0;
  const outcome = await prewarmOrtFiles({
    env,
    report: (file: string, loaded: number, total: number) => reports.push([file, loaded, total]),
    stage: (s: string) => stages.push(s),
    fetchFn: makeFetch({ [WASM_URL]: 4000, [MJS_URL]: 800 }, seen),
    cacheStorage: makeCaches(cache),
    now: () => (clock += 1000), // every chunk counts as a new progress interval
  });
  assert.deepEqual(outcome, { "ort-factory": "downloaded", "ort-wasm": "downloaded" });
  assert.deepEqual(seen.sort(), [MJS_URL, WASM_URL].sort());
  assert.ok(cache.store.has(WASM_URL) && cache.store.has(MJS_URL));
  assert.equal((await cache.store.get(WASM_URL)!.arrayBuffer()).byteLength, 4000);
  assert.equal(cache.store.get(WASM_URL)!.headers.get("content-type"), "application/wasm");
  const wasm = reports.filter((r) => r[0] === "ort-wasm");
  assert.ok(wasm.length >= 4, "progress is reported more than once");
  assert.ok(wasm.every((r, i) => i === 0 || r[1] >= wasm[i - 1][1]), "bytes never go backwards");
  assert.deepEqual(wasm.at(-1), ["ort-wasm", 4000, 4000]);
  assert.ok(stages.some((s) => /ort-wasm-simd-threaded\.asyncify\.wasm/.test(s)));
  assert.equal(env.useWasmCache, true, "the normal Transformers.js path stays on");
});

test("files already in the cache are not downloaded again", async () => {
  const { prewarmOrtFiles } = await import(dir("ort-prewarm.mjs"));
  const cache = makeCache();
  cache.store.set(WASM_URL, new Response("x"));
  cache.store.set(MJS_URL, new Response("y"));
  const seen: string[] = [];
  const outcome = await prewarmOrtFiles({ env: makeEnv(), fetchFn: makeFetch({}, seen), cacheStorage: makeCaches(cache) });
  assert.deepEqual(outcome, { "ort-factory": "cached", "ort-wasm": "cached" });
  assert.deepEqual(seen, []);
});

test("when the cache refuses the file the binary is handed to ONNX Runtime so it is not fetched twice", async () => {
  const { prewarmOrtFiles } = await import(dir("ort-prewarm.mjs"));
  const env = makeEnv();
  const outcome = await prewarmOrtFiles({
    env,
    fetchFn: makeFetch({ [WASM_URL]: 1200, [MJS_URL]: 300 }),
    cacheStorage: makeCaches(makeCache(true)),
  });
  assert.equal(outcome["ort-wasm"], "downloaded (not cached)");
  const binary = (env.backends.onnx.wasm as unknown as { wasmBinary: ArrayBuffer }).wasmBinary;
  assert.equal(binary.byteLength, 1200);
  assert.equal(env.useWasmCache, false);
});

test("a failed download is retried, then reported with the file name and the reason", async () => {
  const { prewarmOrtFiles } = await import(dir("ort-prewarm.mjs"));
  const seen: string[] = [];
  const ok = await prewarmOrtFiles({
    env: makeEnv(),
    fetchFn: makeFetch({ [WASM_URL]: 100, [MJS_URL]: 100 }, seen, 2),
    cacheStorage: makeCaches(makeCache()),
    wait: async () => undefined,
  });
  assert.equal(ok["ort-wasm"], "downloaded");
  await assert.rejects(
    prewarmOrtFiles({
      env: makeEnv(),
      fetchFn: makeFetch({}, [], 99),
      cacheStorage: makeCaches(makeCache()),
      wait: async () => undefined,
    }),
    /downloading ort-wasm-simd-threaded\.asyncify\.mjs failed after 3 attempts \(HTTP 503/,
  );
});

test("nothing happens when Transformers.js exposes no runtime paths or a path is a blob URL", async () => {
  const { prewarmOrtFiles } = await import(dir("ort-prewarm.mjs"));
  const seen: string[] = [];
  const fetchFn = makeFetch({}, seen);
  assert.deepEqual(await prewarmOrtFiles({ env: { backends: { onnx: { wasm: {} } } }, fetchFn }), {});
  assert.deepEqual(await prewarmOrtFiles({ env: undefined, fetchFn }), {});
  const env = makeEnv();
  env.backends.onnx.wasm.wasmPaths = { mjs: "blob:https://x/abc", wasm: "data:application/wasm;base64,AA==" };
  assert.deepEqual(await prewarmOrtFiles({ env, fetchFn }), {});
  assert.deepEqual(seen, []);
});
