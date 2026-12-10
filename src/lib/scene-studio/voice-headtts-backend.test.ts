import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { HEADTTS_CONNECT_STALL_TIMEOUT_MS, HEADTTS_CONNECT_TIMEOUT_MS, HEADTTS_LOCAL_BASE, HEADTTS_MODEL_ID, HEADTTS_MODEL_REVISION, HEADTTS_PACKAGE_BASE, HEADTTS_RUNTIME_VERSION, KOKORO_VOICE_BASE, TRANSFORMERS_MODULE_URL, VOICE_PUBLIC_BASE, audioToSamples, combineParts, createHeadTtsBackend, resolvePreferredVoiceRuntime, synthesisTimeoutForText, SYNTHESIS_TIMEOUT_MAX_MS, SYNTHESIS_TIMEOUT_MIN_MS, progressFraction } from "./voice-headtts-backend.ts";
import type { HeadTtsPart } from "./voice-headtts-backend.ts";
import { DEFAULT_KOKORO_VOICE, KOKORO_VOICES, KokoroVoiceEngine } from "./voice-kokoro.ts";
import { KOKORO_VOICE_SHA256 } from "./voice-hashes.ts";

const manifest = JSON.parse(readFileSync(new URL("../../../apps/shared/scene-studio/voice-models.json", import.meta.url), "utf8"));

test("every selectable voice has the manifest-pinned SHA-256 used by the browser worker", () => {
  const manifestVoiceHashes = Object.fromEntries(
    manifest.files
      .filter((file: { path: string }) => file.path.startsWith("voices/") && file.path.endsWith(".bin"))
      .map((file: { path: string; sha256: string }) => [file.path.split("/").at(-1)!.slice(0, -4), file.sha256]),
  );
  assert.equal(Object.keys(KOKORO_VOICE_SHA256).length, 28);
  assert.deepEqual(KOKORO_VOICE_SHA256, manifestVoiceHashes);
  assert.deepEqual(Object.keys(KOKORO_VOICE_SHA256).sort(), KOKORO_VOICES.map((voice) => voice.id).sort());
});

test("HeadTTS utilities export every symbol the client and worker require during connect", async () => {
  const utils = await import(fileURLToPath(new URL("../../../public/models/voice/headtts/utils.mjs", import.meta.url)));
  assert.deepEqual(utils.traceMask, {
    connection: 1,
    messages: 2,
    events: 4,
    g2p: 8,
    language: 16,
  });
  assert.equal(typeof utils.isNode, "function");
  assert.equal(typeof utils.isModuleWebWorkers, "function");
  assert.equal(typeof utils.isWebGPU, "function");
  assert.equal(typeof utils.deepCopy, "function");
  assert.equal(typeof utils.trace, "function");
  assert.equal(typeof utils.Deferred, "function");
  assert.equal(typeof utils.b64ToArrayBuffer, "function");
  assert.equal(typeof utils.encodeAudio, "function");
  assert.equal(typeof utils.concatArrayBuffers, "function");
  assert.equal(typeof utils.pcmToAudioBuffer, "function");
  assert.equal(typeof utils.insertSilences, "function");
});

test("the vendored runtime starts a direct same-origin module worker and awaits every voice pack", () => {
  const core = readFileSync(new URL("../../../public/models/voice/headtts/headtts.mjs", import.meta.url), "utf8");
  const worker = readFileSync(new URL("../../../public/models/voice/headtts/worker-tts.mjs", import.meta.url), "utf8");
  const utils = readFileSync(new URL("../../../public/models/voice/headtts/utils.mjs", import.meta.url), "utf8");

  // Regex assertions cannot detect malformed JavaScript in a vendored module.
  // Parse every local entrypoint and worker dependency exactly as Node's module parser does.
  const vendoredModules = [
    ["HeadTTS entrypoint", "../../../public/models/voice/headtts/headtts.mjs"],
    ["HeadTTS worker", "../../../public/models/voice/headtts/worker-tts.mjs"],
    ["HeadTTS utilities", "../../../public/models/voice/headtts/utils.mjs"],
    ["HeadTTS language loader", "../../../public/models/voice/headtts/language.mjs"],
    ["HeadTTS English language", "../../../public/models/voice/headtts/language-en-us.mjs"],
  ] as const;
  for (const [label, relativePath] of vendoredModules) {
    const modulePath = fileURLToPath(new URL(relativePath, import.meta.url));
    assert.doesNotThrow(
      () => execFileSync(process.execPath, ["--check", modulePath], { encoding: "utf8" }),
      `${label} must be valid JavaScript before the browser starts the voice worker.`,
    );
  }

  assert.match(core, /new URL\("\.\/worker-tts\.mjs\?v=20261209-voice-runtime-4", import\.meta\.url\)/);
  assert.match(core, /const traceMask = utils\.traceMask \?\?/);
  assert.match(core, /traceMask\.connection/);
  assert.doesNotMatch(core, /traceMask\.connect\b/);
  assert.match(core, /ev\.data\?\.type === "error"/);
  assert.match(worker, /void connect\(\)\.catch/);
  assert.match(worker, /type: "error"/);
  assert.match(worker, /utils\.mjs\?v=20261209-voice-runtime-4/);
  assert.match(core, /audio decoding failed/);
  assert.match(core, /new Worker\(url, \{ type: ['"]module['"] \}\)/);
  assert.match(utils, /export const traceMask\s*=/);
  assert.match(utils, /return typeof Worker === "function"/);
  assert.doesNotMatch(utils, /new Worker\(["']blob:/);
  assert.match(worker, /voicePreloadConcurrency = 4/);
  assert.match(worker, /await loadVoice\(voiceId\)/);
  assert.match(worker, /cache: "force-cache"/);
  assert.match(worker, /voiceHashes/);
  assert.match(worker, /revision: settings\.revision/);
  assert.match(core, /"revision"/);
  assert.match(worker, /verifyVoiceHash/);
  assert.match(worker, /crypto.*subtle/);
  assert.match(worker, /SHA-256 does not match/);
  assert.match(worker, /after \$\{maxAttempts\} attempts/);
  assert.match(worker, /Speech synthesis failed:/);
  assert.match(worker, /finally \{[\s\S]*isProcessing = false/);
});

const audioBuffer = (channels: number[][], sampleRate = 24000) => ({
  sampleRate,
  numberOfChannels: channels.length,
  length: channels[0].length,
  getChannelData: (c: number) => Float32Array.from(channels[c]),
});

test("constants match the manifest", () => {
  assert.equal(HEADTTS_MODEL_ID, manifest.model.id);
  assert.equal(VOICE_PUBLIC_BASE, manifest.publicBase);
});

test("audio is copied to mono from an AudioBuffer, Float32Array, or raw PCM buffer", () => {
  const stereo = audioToSamples(audioBuffer([[1, 0, 0.5], [0, 1, 0.5]]))!;
  assert.deepEqual([...stereo.samples], [0.5, 0.5, 0.5]);
  assert.equal(stereo.sampleRate, 24000);
  const f = Float32Array.of(0.1, 0.2);
  const copy = audioToSamples(f)!;
  assert.notEqual(copy.samples, f);
  assert.equal(copy.sampleRate, 24000);
  const pcm = new ArrayBuffer(4);
  const pcmView = new DataView(pcm);
  pcmView.setInt16(0, 0x7fff, true);
  pcmView.setInt16(2, -0x8000, true);
  assert.deepEqual([...audioToSamples(pcm)!.samples], [1, -1]);
  assert.equal(audioToSamples("nope"), null);
  assert.equal(audioToSamples(null), null);
});

test("sentences are joined and their word and mouth times move by the length of those before", () => {
  const first: HeadTtsPart = { type: "audio", data: { audio: audioBuffer([new Array(2400).fill(0.1)]), words: ["hi"], wtimes: [0], wdurations: [80], visemes: ["aa"], vtimes: [0], vdurations: [90] } };
  const second: HeadTtsPart = { type: "audio", data: { audio: audioBuffer([new Array(4800).fill(0.2)]), words: ["there", "you"], wtimes: [0, 100], wdurations: [90, 90], visemes: ["E", "O"], vtimes: [0, 100], vdurations: [90, 90] } };
  const joined = combineParts([first, second]);
  assert.equal(joined.samples.length, 7200);
  assert.equal(joined.samples[0], Float32Array.of(0.1)[0]);
  assert.equal(joined.samples[2400], Float32Array.of(0.2)[0]);
  assert.deepEqual(joined.words, ["hi", "there", "you"]);
  assert.deepEqual(joined.wtimes, [0, 100, 200]); // the first part is 100 ms long
  assert.deepEqual(joined.wdurations, [80, 90, 90]);
  assert.deepEqual(joined.vtimes, [0, 100, 200]);
  assert.deepEqual(joined.visemes, ["aa", "E", "O"]);
});

test("timing is dropped entirely when any sentence lacks it, so it is never half right", () => {
  const timed: HeadTtsPart = { data: { audio: audioBuffer([new Array(240).fill(0.1)]), words: ["a"], wtimes: [0] } };
  const untimed: HeadTtsPart = { data: { audio: audioBuffer([new Array(240).fill(0.1)]) } };
  const joined = combineParts([timed, untimed]);
  assert.equal(joined.words, undefined);
  assert.equal(joined.wtimes, undefined);
  assert.equal(joined.samples.length, 480);
});

test("worker synthesis errors are reported immediately instead of timing out", () => {
  assert.throws(() => combineParts([{ type: "error", data: { error: "ONNX inference failed: out of memory" } }]), /ONNX inference failed: out of memory/);
  assert.throws(() => combineParts([{ type: "audio", data: { audio: audioBuffer([[0.1]]) } }, { type: "error", data: { error: "second chunk failed" } }]), /second chunk failed/);
});

test("parts that are not audio or have none are skipped, and no audio at all is a clear error", () => {
  const ok: HeadTtsPart = { type: "audio", data: { audio: audioBuffer([[0.3, 0.3]]) } };
  assert.equal(combineParts([{ type: "progress" }, ok, { type: "audio", data: {} }]).samples.length, 2);
  assert.throws(() => combineParts([{ type: "audio", data: {} }]), /no audio/);
  assert.throws(() => combineParts([]), /no audio/);
});

test("parts at different sample rates are brought to the first one's rate", () => {
  const a: HeadTtsPart = { data: { audio: audioBuffer([new Array(240).fill(0.1)], 24000) } };
  const b: HeadTtsPart = { data: { audio: audioBuffer([new Array(120).fill(0.1)], 12000) } };
  assert.equal(combineParts([a, b]).samples.length, 480);
});

test("WebGPU is selected only when requestAdapter returns a usable adapter", async () => {
  assert.equal(await resolvePreferredVoiceRuntime("wasm", {
    requestAdapter: async () => ({})
  }), "wasm", "an explicitly selected WASM runtime must stay on WASM");
  assert.equal(await resolvePreferredVoiceRuntime("webgpu", null), "wasm",
    "missing navigator.gpu must fall back to q8 WASM");
  assert.equal(await resolvePreferredVoiceRuntime("webgpu", {
    requestAdapter: async () => null,
  }), "wasm", "an exposed GPU API without an adapter must fall back to q8 WASM");
  assert.equal(await resolvePreferredVoiceRuntime("webgpu", {
    requestAdapter: async () => { throw new Error("GPU access is blocked"); },
  }), "wasm", "adapter probing failures must not block speech startup");
  assert.equal(await resolvePreferredVoiceRuntime("webgpu", {
    requestAdapter: async () => ({ name: "usable adapter" }),
  }), "webgpu", "a usable adapter may use the faster GPU endpoint");
});

test("short dialogue gets at least 60 seconds and long dialogue is capped at three minutes", () => {
  assert.ok(synthesisTimeoutForText("Hello.") >= SYNTHESIS_TIMEOUT_MIN_MS);
  assert.equal(synthesisTimeoutForText("   "), SYNTHESIS_TIMEOUT_MIN_MS);
  assert.equal(synthesisTimeoutForText("x".repeat(1_000)), SYNTHESIS_TIMEOUT_MIN_MS + 120_000);
  assert.equal(synthesisTimeoutForText("x".repeat(10_000)), SYNTHESIS_TIMEOUT_MAX_MS);
});

test("download progress is read only when a real size is given", () => {
  assert.equal(progressFraction({ loaded: 50, total: 200 }), 0.25);
  assert.equal(progressFraction({ loaded: 5, total: 0 }), null);
  assert.equal(progressFraction({}), null);
  assert.equal(progressFraction({ loaded: 300, total: 200 }), 1);
});

class FakeHeadTTS {
  static last: FakeHeadTTS | null = null;
  settings: Record<string, unknown>;
  setups: Record<string, unknown>[] = [];
  synthesizedInputs: string[] = [];
  disconnected = false;
  constructor(settings: Record<string, unknown>) {
    this.settings = settings;
    FakeHeadTTS.last = this;
  }
  async connect(_s: unknown, onprogress?: (e: { loaded: number; total: number }) => void) {
    onprogress?.({ loaded: 10, total: 100 });
    onprogress?.({ loaded: 5, total: 100 }); // a smaller one (a second file starting) must not move progress backwards
    onprogress?.({ loaded: 100, total: 100 });
  }
  async setup(s: Record<string, unknown>) {
    this.setups.push(s);
  }
  async synthesize(req: { input: string }): Promise<HeadTtsPart[]> {
    this.synthesizedInputs.push(req.input);
    return [{ type: "audio", data: { audio: audioBuffer([new Array(2400).fill(0.1)]), words: req.input.split(" "), wtimes: req.input.split(" ").map((_, i) => i * 50), wdurations: req.input.split(" ").map(() => 45) } }];
  }
  disconnect() {
    this.disconnected = true;
  }
}

test("voice startup has a bounded total time and a separate longer no-progress limit", () => {
  assert.equal(HEADTTS_CONNECT_TIMEOUT_MS, 15 * 60_000);
  assert.equal(HEADTTS_CONNECT_STALL_TIMEOUT_MS, 5 * 60_000);
});

test("a slow but progressing model download can exceed the old three-minute deadline", async () => {
  class SlowProgressHeadTTS extends FakeHeadTTS {
    async connect(_settings: unknown, onprogress?: (e: { loaded: number; total: number }) => void) {
      onprogress?.({ loaded: 10, total: 100 });
      await new Promise((resolve) => setTimeout(resolve, 200));
      onprogress?.({ loaded: 55, total: 100 });
      await new Promise((resolve) => setTimeout(resolve, 200));
      onprogress?.({ loaded: 100, total: 100 });
    }
  }
  const backend = createHeadTtsBackend({
    connectTimeoutMs: 1_000,
    connectStallTimeoutMs: 350,
    importModule: async () => ({ HeadTTS: SlowProgressHeadTTS }),
  });
  await backend.load(() => undefined);
  assert.equal(FakeHeadTTS.last!.disconnected, false);
  backend.dispose();
});

test("a stalled model download is stopped and its worker is cleaned up", async () => {
  class StalledConnectHeadTTS extends FakeHeadTTS {
    async connect() {
      return new Promise<void>(() => undefined);
    }
  }
  const backend = createHeadTtsBackend({
    connectTimeoutMs: 1_000,
    connectStallTimeoutMs: 20,
    importModule: async () => ({ HeadTTS: StalledConnectHeadTTS }),
  });
  await assert.rejects(
    backend.load(() => undefined),
    /made no model-download or startup progress/,
  );
  assert.equal(FakeHeadTTS.last!.disconnected, true);
});

test("worker startup still has a hard upper bound even when no progress watchdog is longer", async () => {
  class HangingConnectHeadTTS extends FakeHeadTTS {
    async connect() {
      return new Promise<void>(() => undefined);
    }
  }
  const backend = createHeadTtsBackend({
    connectTimeoutMs: 25,
    connectStallTimeoutMs: 1_000,
    importModule: async () => ({ HeadTTS: HangingConnectHeadTTS }),
  });
  await assert.rejects(backend.load(() => undefined), /total limit/);
  assert.equal(FakeHeadTTS.last!.disconnected, true);
});

test("a worker error during startup rejects immediately instead of waiting for the timeout", async () => {
  class BrokenConnectHeadTTS extends FakeHeadTTS {
    async connect(_settings: unknown, _onprogress?: (e: { loaded: number; total: number }) => void, onerror?: (e: unknown) => void) {
      onerror?.(new Error("module worker boot failed"));
      return new Promise<void>(() => undefined);
    }
  }
  const backend = createHeadTtsBackend({
    connectTimeoutMs: 1_000,
    connectStallTimeoutMs: 1_000,
    importModule: async () => ({ HeadTTS: BrokenConnectHeadTTS }),
  });
  await assert.rejects(backend.load(() => undefined), /module worker boot failed/);
  assert.equal(FakeHeadTTS.last!.disconnected, true);
});

test("the self-hosted override loads the matching HeadTTS module, worker and dictionaries, and speaks", async () => {
  const urls: string[] = [];
  const backend = createHeadTtsBackend({ base: "/models/voice/headtts/", importModule: async (u) => (urls.push(u), { HeadTTS: FakeHeadTTS }) });
  const progress: number[] = [];
  await backend.load((f) => progress.push(f));
  assert.deepEqual(urls, [`http://localhost/models/voice/headtts/headtts.mjs?v=${HEADTTS_RUNTIME_VERSION}`]);
  assert.deepEqual(progress, [0.1, 0.99, 1]);
  const s = FakeHeadTTS.last!.settings;
  assert.equal(s.model, HEADTTS_MODEL_ID);
  assert.equal(s.revision, HEADTTS_MODEL_REVISION, "model and tokenizer downloads must use an immutable model snapshot");
  assert.equal(s.voiceURL, KOKORO_VOICE_BASE);
  assert.deepEqual(s.voices, ["af_bella", "am_adam"], "Scene Studio preloads exactly one female and one male voice");
  assert.deepEqual(s.voiceHashes, KOKORO_VOICE_SHA256, "every voice download must be checked against its pinned manifest hash");
  assert.equal(s.workerModule, null, "the local HeadTTS entrypoint resolves its same-origin worker from import.meta.url");
  assert.equal(s.transformersModule, TRANSFORMERS_MODULE_URL);
  assert.equal(s.dictionaryURL, new URL("dictionaries/", HEADTTS_PACKAGE_BASE).href);
  assert.deepEqual(s.endpoints, ["wasm"]);
  assert.equal(s.dtypeWasm, "q8", "WASM must use the documented 92.4 MB model_quantized.onnx artifact");
  assert.equal(s.dtypeWebgpu, "q8");
  assert.equal(s.splitLength, 500);
  const out = await backend.synthesize({ text: "hello big world", voice: "af_bella", speed: 1.25 });
  assert.deepEqual(FakeHeadTTS.last!.setups.at(-1), { voice: "af_bella", language: "en-us", speed: 1.25, audioEncoding: "pcm" });
  const setupCount = FakeHeadTTS.last!.setups.length;
  await backend.synthesize({ text: "again", voice: "af_bella", speed: 1.25 });
  assert.equal(FakeHeadTTS.last!.setups.length, setupCount, "identical voice settings should not be queued repeatedly");
  assert.equal(typeof backend.prepareVoice, "function");
  await backend.prepareVoice?.("am_adam");
  assert.deepEqual(FakeHeadTTS.last!.setups.at(-1), { voice: "am_adam", language: "en-us", speed: 1, audioEncoding: "pcm" });
  assert.equal(FakeHeadTTS.last!.synthesizedInputs.at(-1), "Ready.", "the selected voice embedding must be fetched and warmed before rendering starts");
  assert.deepEqual(out.words, ["hello", "big", "world"]);
  backend.dispose();
  assert.equal(FakeHeadTTS.last!.disconnected, true);
});

test("a voice setup request that never resolves is timed out and its worker is closed", async () => {
  class HangingSetupHeadTTS extends FakeHeadTTS {
    async setup(_settings: Record<string, unknown>) {
      return new Promise<void>(() => undefined);
    }
  }
  const backend = createHeadTtsBackend({
    importModule: async () => ({ HeadTTS: HangingSetupHeadTTS }),
    setupTimeoutMs: 5,
  });
  await backend.load(() => undefined);
  let workerTerminated = false;
  let queuesCleared = false;
  const internals = FakeHeadTTS.last as unknown as {
    ww?: { terminate?: () => void } | null;
    clear?: () => void;
  };
  internals.ww = { terminate: () => { workerTerminated = true; } };
  internals.clear = () => { queuesCleared = true; };
  assert.equal(typeof backend.prepareVoice, "function");
  await assert.rejects(backend.prepareVoice!.call(backend, "af_bella"), /did not finish preparing the af_bella voice/i);
  assert.equal(workerTerminated, true, "the actual HeadTTS module worker must be terminated");
  assert.equal(queuesCleared, true, "pending HeadTTS queue items must be cleared");
  assert.equal(FakeHeadTTS.last!.disconnected, true, "optional adapter cleanup is still invoked");
  await assert.rejects(backend.synthesize({ text: "hello", voice: "af_bella", speed: 1 }), /not been started/i);
});

test("cold-start Ready synthesis gets its own longer timeout and warms the default voice only once", async () => {
  class SlowWarmupHeadTTS extends FakeHeadTTS {
    async synthesize(req: { input: string }): Promise<HeadTtsPart[]> {
      if (req.input === "Ready.") await new Promise((resolve) => setTimeout(resolve, 15));
      return super.synthesize(req);
    }
  }
  const backend = createHeadTtsBackend({
    importModule: async () => ({ HeadTTS: SlowWarmupHeadTTS }),
    synthesisTimeoutMs: 5,
    warmupTimeoutMs: 80,
  });
  await backend.load(() => undefined);
  await backend.synthesize({ text: "Ready.", voice: DEFAULT_KOKORO_VOICE, speed: 1 });
  await backend.prepareVoice?.(DEFAULT_KOKORO_VOICE);
  assert.deepEqual(FakeHeadTTS.last!.synthesizedInputs, ["Ready."]);
  backend.dispose();
});

test("a synthesis request that never resolves is timed out and cannot hold a later video build", async () => {
  class HangingSynthesisHeadTTS extends FakeHeadTTS {
    async synthesize(_request: { input: string }): Promise<HeadTtsPart[]> {
      return new Promise<HeadTtsPart[]>(() => undefined);
    }
  }
  const backend = createHeadTtsBackend({
    importModule: async () => ({ HeadTTS: HangingSynthesisHeadTTS }),
    synthesisTimeoutMs: 5,
  });
  await backend.load(() => undefined);
  let workerTerminated = false;
  let queuesCleared = false;
  const internals = FakeHeadTTS.last as unknown as {
    ww?: { terminate?: () => void } | null;
    clear?: () => void;
  };
  internals.ww = { terminate: () => { workerTerminated = true; } };
  internals.clear = () => { queuesCleared = true; };
  await assert.rejects(
    backend.synthesize({ text: "a spoken line", voice: "af_bella", speed: 1 }),
    /did not finish synthesizing this dialogue/i,
  );
  assert.equal(workerTerminated, true, "the actual HeadTTS module worker must be terminated");
  assert.equal(queuesCleared, true, "pending HeadTTS queue items must be cleared");
  assert.equal(FakeHeadTTS.last!.disconnected, true, "optional adapter cleanup is still invoked");
  await assert.rejects(backend.synthesize({ text: "another line", voice: "af_bella", speed: 1 }), /not been started/i);
});

test("WebGPU is preferred with a quantized WASM fallback", async () => {
  const backend = createHeadTtsBackend({ preferredRuntime: "webgpu", importModule: async () => ({ HeadTTS: FakeHeadTTS }) });
  await backend.load(() => undefined);
  assert.deepEqual(FakeHeadTTS.last!.settings.endpoints, ["webgpu", "wasm"]);
  assert.equal(FakeHeadTTS.last!.settings.dtypeWebgpu, "q8");
  assert.equal(FakeHeadTTS.last!.settings.dtypeWasm, "q8");
});

test("a worker onerror during connect is treated as a failed install, not a false ready state", async () => {
  class BrokenWorkerHeadTTS extends FakeHeadTTS {
    async connect(_settings: unknown, _onprogress?: (e: { loaded: number; total: number }) => void, onerror?: (e: unknown) => void) {
      onerror?.(new Error("worker boot failed"));
    }
  }
  const backend = createHeadTtsBackend({ importModule: async () => ({ HeadTTS: BrokenWorkerHeadTTS }) });
  await assert.rejects(backend.load(() => undefined), /speech worker failed to connect.*worker boot failed/i);
  assert.equal(FakeHeadTTS.last!.disconnected, true);
  await assert.rejects(backend.synthesize({ text: "hello", voice: "af_bella", speed: 1 }), /not been started/i);
});

test("the default browser runner uses one pinned CDN release and the compatible Transformers.js version", async () => {
  const urls: string[] = [];
  const backend = createHeadTtsBackend({ importModule: async (u) => (urls.push(u), { HeadTTS: FakeHeadTTS }) });
  await backend.load(() => undefined);
  const s = FakeHeadTTS.last!.settings;
  assert.deepEqual(urls, [new URL(`${HEADTTS_LOCAL_BASE}headtts.mjs?v=${HEADTTS_RUNTIME_VERSION}`, "http://localhost/").href]);
  assert.equal(s.workerModule, null);
  assert.equal(s.dictionaryURL, new URL("dictionaries/", HEADTTS_PACKAGE_BASE).href);
  assert.equal(s.transformersModule, TRANSFORMERS_MODULE_URL);
  assert.equal(s.voiceURL, KOKORO_VOICE_BASE);
  assert.match(String(s.transformersModule), /transformers@4\.3\.2\/dist\/transformers\.min\.js$/);
  assert.equal(s.workerModule, null, "worker code is served locally, not imported through a Blob worker");
});

test("an unavailable optional male voice falls back to the prepared male default", async () => {
  const backend = createHeadTtsBackend({ installedVoices: ["af_bella", "am_adam"], importModule: async () => ({ HeadTTS: FakeHeadTTS }) });
  await backend.load(() => undefined);
  await assert.rejects(backend.synthesize({ text: "x", voice: "bm_lewis", speed: 1 }), /voice bm_lewis is not available in the selected voice catalogue/i);
  const engine = new KokoroVoiceEngine(backend);
  const audio = await engine.speak({ text: "hello there", voice: "bm_lewis", speed: 1, sampleRate: 24000 });
  assert.ok(audio && audio.words!.length === 2);
  assert.deepEqual(FakeHeadTTS.last!.synthesizedInputs.slice(-3), ["Ready.", "Ready.", "hello there"]);
  assert.match(engine.report()[0], /bm_lewis.*am_adam/);
});

test("a missing or wrong remote runner gives a plain network or version error", async () => {
  await assert.rejects(createHeadTtsBackend({ importModule: async () => { throw new Error("404"); } }).load(() => undefined), /pinned speech runner.*network connection/i);
  await assert.rejects(createHeadTtsBackend({ importModule: async () => ({}) }).load(() => undefined), /did not export the expected runner/);
  await assert.rejects(createHeadTtsBackend().synthesize({ text: "x", voice: "af_bella", speed: 1 }), /not been started/);
});
