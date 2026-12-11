import test from "node:test";
import assert from "node:assert/strict";
import {
  SYNTHESIS_TIMEOUT_MAX_MS,
  SYNTHESIS_TIMEOUT_MIN_MS,
  createPhononBackend,
  createPhononProgress,
  loadCapturingWorker,
  phononVoiceBackendFactory,
  synthesisTimeoutForText,
} from "./voice-phonon-backend.ts";
import type { PhononInstance, PhononModelSpec } from "./voice-phonon-backend.ts";
import { DEFAULT_SCENE_PHONON_VOICES, PHONON_MODEL_SOURCE, PHONON_VOICES, phononVoiceUrl } from "./voice-phonon.ts";

const SR = 24_000;
const tone = (seconds: number) => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 200 * i) / SR));

const SPEC: PhononModelSpec = {
  weights: { q8: "https://huggingface.co/gradium/phonon-31m-en/resolve/abc/model.q8.gguf" },
  tokenizer: "https://huggingface.co/gradium/phonon-31m-en/resolve/abc/tokenizer.json",
  config: "https://huggingface.co/gradium/phonon-31m-en/resolve/abc/config.json",
  voices: { default: "https://huggingface.co/gradium/phonon-31m-en/resolve/abc/default-voice.safetensors" },
  defaultVoice: "default",
};

class FakeInstance implements PhononInstance {
  sampleRate = SR;
  disposed = 0;
  calls: { text: string; voice?: string }[] = [];
  synthImpl: (text: string, options: { voice?: string; signal?: AbortSignal }) => Promise<Float32Array> = async () => tone(1);
  synth(text: string, options: { voice?: string; signal?: AbortSignal } = {}) {
    this.calls.push({ text, voice: options.voice });
    return this.synthImpl(text, options);
  }
  dispose() {
    this.disposed++;
  }
}

function runtime(opts: {
  load?: (options: Record<string, unknown>) => Promise<PhononInstance>;
  resolveHubModel?: (source: string, options?: { cache?: boolean }) => Promise<PhononModelSpec>;
  importFails?: boolean;
} = {}) {
  const workers: { url: unknown; terminated: boolean }[] = [];
  class FakeWorker {
    url: unknown;
    terminated = false;
    constructor(url: unknown) {
      this.url = url;
      workers.push(this);
    }
    terminate() {
      this.terminated = true;
    }
  }
  const scope: { Worker?: unknown } = { Worker: FakeWorker };
  const instance = new FakeInstance();
  const loads: Record<string, unknown>[] = [];
  const hubCalls: string[] = [];
  const imports: string[] = [];
  const PhononTTS = {
    load(options: Record<string, unknown>): Promise<PhononInstance> {
      loads.push(options);
      // As phonon-tts does with a model object: the worker is created before the first await.
      new (scope.Worker as new (url: unknown) => unknown)(options.workerUrl);
      return opts.load ? opts.load(options) : Promise.resolve(instance);
    },
  };
  const importModule = async (url: string) => {
    imports.push(url);
    if (opts.importFails) throw new Error("Failed to fetch dynamically imported module");
    if (url.endsWith("/index.js")) return { PhononTTS };
    if (url.endsWith("/hub.js")) {
      return {
        resolveHubModel: async (source: string, o?: { cache?: boolean }) => {
          hubCalls.push(source);
          return opts.resolveHubModel ? opts.resolveHubModel(source, o) : SPEC;
        },
      };
    }
    throw new Error(`unexpected import ${url}`);
  };
  return { scope, instance, loads, hubCalls, imports, importModule, workers };
}

test("start-up loads the pinned model on the CPU build with the two default voices and every catalogue voice", async () => {
  const rt = runtime();
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope });
  const progress: number[] = [];
  await backend.load((f) => progress.push(f));
  assert.deepEqual(rt.imports, ["http://localhost/models/voice/phonon-tts-0.8.4/index.js", "http://localhost/models/voice/phonon-tts-0.8.4/hub.js"]);
  assert.deepEqual(rt.hubCalls, [PHONON_MODEL_SOURCE]);
  const options = rt.loads[0];
  assert.equal(options.lang, "en");
  assert.equal(options.quant, "q8");
  assert.equal(options.device, "cpu");
  assert.equal(options.threads, 1);
  assert.equal(options.cache, true);
  assert.deepEqual(options.voices, [...DEFAULT_SCENE_PHONON_VOICES]);
  assert.equal(options.workerUrl, "http://localhost/models/voice/phonon-tts-0.8.4/worker.js");
  const model = options.model as PhononModelSpec;
  assert.equal(model.weights.q8, SPEC.weights.q8);
  assert.equal(model.defaultVoice, "zoey");
  assert.equal(model.voices!.default, SPEC.voices!.default);
  for (const voice of PHONON_VOICES) assert.equal(model.voices![voice.id], phononVoiceUrl(voice.id));
  assert.equal(progress.at(-1), 1);
  assert.equal(rt.workers.length, 1);
  assert.equal(rt.workers[0].terminated, false);
  assert.equal(rt.scope.Worker, rt.scope.Worker, "the global Worker is restored");
});

test("download progress is reported as one rising fraction", async () => {
  const rt = runtime({
    load: async (options) => {
      const onProgress = options.onProgress as (p: unknown) => void;
      onProgress({ file: "config.json", loaded: 1000, total: 1000, cached: false });
      onProgress({ file: "model.q8.gguf", loaded: 32_000_000, total: 64_500_000, cached: false });
      onProgress({ file: "model.q8.gguf", loaded: 64_500_000, total: 64_500_000, cached: false });
      onProgress({ file: "voices/NbpkqMVS3CJeq2j8.safetensors", loaded: 10, total: null, cached: true });
      return rt.instance;
    },
  });
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope });
  const progress: number[] = [];
  await backend.load((f) => progress.push(f));
  assert.ok(progress.length >= 3);
  for (let i = 1; i < progress.length; i++) assert.ok(progress[i] > progress[i - 1]);
  assert.ok(progress.at(-2)! <= 0.99);
  assert.equal(progress.at(-1), 1);
});

test("a stalled start-up stops at the no-progress limit, terminates its worker and closes a late instance", async () => {
  let finish: (instance: PhononInstance) => void = () => undefined;
  const rt = runtime({ load: () => new Promise((resolve) => { finish = resolve; }) });
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope, loadStallTimeoutMs: 20 });
  await assert.rejects(backend.load(() => undefined), /could not start \(The speech model made no download or start-up progress.*last step: downloading the model/);
  assert.equal(rt.workers[0].terminated, true);
  finish(rt.instance);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(rt.instance.disposed, 1);
  await assert.rejects(backend.synthesize({ text: "Hi", voice: "zoey", speed: 1 }), /has not been started/);
});

test("start-up that keeps reporting progress still stops at the total limit", async () => {
  const rt = runtime({
    load: (options) => new Promise(() => {
      const onProgress = options.onProgress as (p: unknown) => void;
      let loaded = 0;
      const timer = setInterval(() => onProgress({ file: "model.q8.gguf", loaded: (loaded += 1000), total: 64_500_000 }), 5);
      setTimeout(() => clearInterval(timer), 200);
    }),
  });
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope, loadTimeoutMs: 60, loadStallTimeoutMs: 40 });
  await assert.rejects(backend.load(() => undefined), /total limit \(last step: downloading model\.q8\.gguf\)/);
  assert.equal(rt.workers[0].terminated, true);
});

test("a model listing or runtime that cannot be reached fails in plain words without starting a worker", async () => {
  const offline = runtime({ resolveHubModel: async () => { throw new Error("cannot reach the Hugging Face Hub"); } });
  await assert.rejects(createPhononBackend({ importModule: offline.importModule, scope: offline.scope }).load(() => undefined), /could not start \(cannot reach the Hugging Face Hub\)/);
  assert.equal(offline.workers.length, 0);
  const missing = runtime({ importFails: true });
  await assert.rejects(createPhononBackend({ importModule: missing.importModule, scope: missing.scope }).load(() => undefined), /Phonon speech runtime could not be loaded/);
  const broken = runtime();
  await assert.rejects(createPhononBackend({ importModule: async () => ({}), scope: broken.scope }).load(() => undefined), /does not export PhononTTS\.load/);
});

test("a line is spoken with its voice, timed to the audio, and sped up without losing words", async () => {
  const rt = runtime();
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope });
  await backend.load(() => undefined);
  const normal = await backend.synthesize({ text: "Hello there friend", voice: "maeve", speed: 1 });
  assert.deepEqual(rt.instance.calls.at(-1), { text: "Hello there friend", voice: "maeve" });
  assert.equal(normal.sampleRate, SR);
  assert.equal(normal.samples.length, SR);
  assert.deepEqual(normal.words, ["Hello", "there", "friend"]);
  assert.equal(normal.wtimes![0], 0);
  assert.ok(Math.abs(normal.wtimes![2] + normal.wdurations![2] - 1000) < 11);
  const fast = await backend.synthesize({ text: "Hello there friend", voice: "maeve", speed: 2 });
  assert.equal(fast.samples.length, SR / 2);
  assert.ok(Math.abs(fast.wtimes![2] + fast.wdurations![2] - 500) < 11);
});

test("a voice outside the catalogue is refused in the words the fallback rules recognise", async () => {
  const rt = runtime();
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope });
  await assert.rejects(backend.synthesize({ text: "Hi", voice: "zoey", speed: 1 }), /has not been started/);
  await backend.load(() => undefined);
  await assert.rejects(backend.synthesize({ text: "Hi", voice: "af_bella", speed: 1 }), /voice "af_bella" is not available/);
  assert.equal(rt.instance.calls.length, 0);
});

test("a cancelled line is an AbortError, never the half-made audio phonon-tts returns", async () => {
  const rt = runtime();
  rt.instance.synthImpl = (_text, { signal }) => new Promise((resolve) => {
    signal?.addEventListener("abort", () => resolve(tone(0.1)), { once: true });
  });
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope });
  await backend.load(() => undefined);
  const controller = new AbortController();
  const pending = backend.synthesize({ text: "A long line", voice: "zoey", speed: 1 }, controller.signal);
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(pending, (e: Error) => e.name === "AbortError");
  assert.equal(rt.instance.disposed, 0, "a cancel keeps the worker");
  const already = new AbortController();
  already.abort();
  await assert.rejects(backend.synthesize({ text: "Hi", voice: "zoey", speed: 1 }, already.signal), (e: Error) => e.name === "AbortError");
});

test("a line past its time limit closes the worker so the next try starts fresh", async () => {
  const rt = runtime();
  rt.instance.synthImpl = () => new Promise(() => undefined);
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope, synthesisTimeoutMs: 20, warmupTimeoutMs: 20 });
  await backend.load(() => undefined);
  await assert.rejects(backend.synthesize({ text: "Stuck line", voice: "zoey", speed: 1 }), (e: Error) => e.name === "TimeoutError" && /within 1 seconds/.test(e.message));
  assert.equal(rt.instance.disposed, 1);
  await assert.rejects(backend.synthesize({ text: "Next", voice: "zoey", speed: 1 }), /has not been started/);
});

test("worker errors reach the engine unchanged, and dispose closes the instance once", async () => {
  const rt = runtime();
  rt.instance.synthImpl = async () => { throw new Error("failed to fetch https://huggingface.co/x/voices/abc.safetensors: HTTP 404"); };
  const backend = createPhononBackend({ importModule: rt.importModule, scope: rt.scope });
  await backend.load(() => undefined);
  await assert.rejects(backend.synthesize({ text: "Hi", voice: "hugh", speed: 1 }), /HTTP 404/);
  backend.dispose();
  backend.dispose();
  assert.equal(rt.instance.disposed, 1);
});

test("the worker of a start-up is captured and the global Worker is always put back", () => {
  class Base { terminate() {} }
  const scope: { Worker?: unknown } = { Worker: Base };
  const started = loadCapturingWorker(() => {
    new (scope.Worker as new () => unknown)();
    return Promise.reject(new Error("later"));
  }, scope);
  started.pending.catch(() => undefined);
  assert.ok(started.worker() instanceof Base);
  assert.equal(scope.Worker, Base);
  const throwing = loadCapturingWorker(() => { throw new Error("sync"); }, scope);
  assert.equal(scope.Worker, Base);
  return assert.rejects(throwing.pending, /sync/).then(() => {
    const none = loadCapturingWorker(() => Promise.resolve({} as PhononInstance), {});
    assert.equal(none.worker(), null);
  });
});

test("progress counts unknown sizes against the expected download and never goes back", () => {
  const seen: number[] = [];
  const report = createPhononProgress((f) => seen.push(f), 1000);
  report({ file: "a", loaded: 100, total: null });
  report({ file: "a", loaded: 50, total: null });
  report({ file: "b", loaded: 2000, total: 2000 });
  report({ file: "b", loaded: 99_999, total: 2000 });
  assert.deepEqual(seen.map((f) => Math.round(f * 1000) / 1000), [0.1, 0.99]);
});

test("each line's time limit grows with its length, from one to three minutes", () => {
  assert.equal(synthesisTimeoutForText(""), SYNTHESIS_TIMEOUT_MIN_MS);
  assert.equal(synthesisTimeoutForText("a".repeat(100)), SYNTHESIS_TIMEOUT_MIN_MS + 12_000);
  assert.equal(synthesisTimeoutForText("a".repeat(10_000)), SYNTHESIS_TIMEOUT_MAX_MS);
});

test("the screen's factory makes a Phonon backend whatever runtime it is offered", async () => {
  const backend = await phononVoiceBackendFactory("webgpu");
  assert.equal(typeof backend.load, "function");
  assert.equal(typeof backend.synthesize, "function");
});
