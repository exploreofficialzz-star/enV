import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_VOICE_PREFERENCE,
  VoiceController,
  detectVoiceEnvironment,
  parseVoicePreference,
  serializeVoicePreference,
  voiceSupport,
  withDefaultVoice,
} from "./voice-controller.ts";
import type { VoicePreference, VoiceState } from "./voice-controller.ts";
import type { BackendSynthesis, BackendSynthesisRequest, SpeechBackend } from "./voice-kokoro.ts";
import type { VoiceEngine } from "./voice.ts";
import { estimateSpokenLines } from "./captions.ts";

const okSupport = { ok: true as const, path: "wasm" as const };

function backend(opts: { failLoad?: string } = {}): SpeechBackend & { calls: BackendSynthesisRequest[] } {
  const calls: BackendSynthesisRequest[] = [];
  return {
    calls,
    async load(onProgress) {
      onProgress(0.25);
      onProgress(0.75);
      if (opts.failLoad) throw new Error(opts.failLoad);
    },
    async synthesize(req): Promise<BackendSynthesis> {
      calls.push(req);
      return { samples: new Float32Array(240).fill(0.1), sampleRate: 24000 };
    },
    dispose() {},
  };
}

test("voice support explains what is missing, in order, and selects the implemented quantized WASM backend", () => {
  assert.match((voiceSupport({}) as { reason: string }).reason, /secure page/);
  assert.match((voiceSupport({ secureContext: true }) as { reason: string }).reason, /background workers/);
  assert.match((voiceSupport({ secureContext: true, hasWorker: true }) as { reason: string }).reason, /WebAssembly/);
  assert.deepEqual(voiceSupport({ secureContext: true, hasWorker: true, hasWebAssembly: true }), { ok: true, path: "wasm" });
  assert.deepEqual(voiceSupport({ secureContext: true, hasWorker: true, hasWebAssembly: true, hasWebGpu: true }), { ok: true, path: "webgpu" });
});

test("the browser check reads real globals safely", () => {
  assert.deepEqual(detectVoiceEnvironment({ isSecureContext: true, Worker: function () {}, WebAssembly: {}, navigator: { gpu: {} } }), { secureContext: true, hasWorker: true, hasWebAssembly: true, hasWebGpu: true });
  assert.deepEqual(detectVoiceEnvironment({}), { secureContext: false, hasWorker: false, hasWebAssembly: false, hasWebGpu: false });
  assert.equal(detectVoiceEnvironment({ navigator: { gpu: null } }).hasWebGpu, false);
});

test("a saved preference is read strictly and never throws", () => {
  assert.deepEqual(parseVoicePreference(null), DEFAULT_VOICE_PREFERENCE);
  assert.deepEqual(parseVoicePreference("not json"), DEFAULT_VOICE_PREFERENCE);
  assert.deepEqual(parseVoicePreference("[1]"), DEFAULT_VOICE_PREFERENCE);
  assert.deepEqual(parseVoicePreference('{"enabled":true,"voice":"am_adam","installed":true}'), { enabled: true, voice: "am_adam", installed: true, tested: false, installedVoices: ["af_bella"] });
  assert.deepEqual(parseVoicePreference('{"enabled":"yes","voice":"nope","installed":1}'), { enabled: false, voice: "auto", installed: false, tested: false, installedVoices: [] });
  const p: VoicePreference = { enabled: true, voice: "bf_emma", installed: false, tested: false, installedVoices: [] };
  assert.deepEqual(parseVoicePreference(serializeVoicePreference(p)), p);
});

test("voice is enabled by default when Scene Studio opens, and unsupported browsers explain why", () => {
  const initial = new VoiceController({ backendFactory: async () => backend(), support: okSupport });
  assert.equal(DEFAULT_VOICE_PREFERENCE.enabled, true);
  assert.equal(initial.state.status, "not-installed");
  const bad = new VoiceController({ backendFactory: async () => backend(), support: { ok: false, reason: "No workers." }, preference: { enabled: true, voice: "auto", installed: false } });
  assert.deepEqual(bad.state, { status: "unsupported", fraction: 0, message: "No workers." });
  assert.equal(bad.engine(), undefined);
});

test("turning the voice on downloads it once, reports progress, and saves that it is installed", async () => {
  const saved: VoicePreference[] = [];
  const c = new VoiceController({ backendFactory: async () => backend(), support: okSupport, onPreferenceChange: (p) => saved.push(p) });
  const seen: VoiceState[] = [];
  c.subscribe((s) => seen.push(s));
  c.setEnabled(true);
  assert.equal(c.state.status, "installing");
  await c.install();
  assert.equal(c.state.status, "ready");
  assert.ok(seen.some((s) => s.status === "installing" && s.fraction === 0.75));
  assert.deepEqual(saved.at(-1), { enabled: true, voice: "auto", installed: true, tested: false, installedVoices: ["af_bella"] });
  assert.ok(c.engine());
  assert.match(c.state.message, /synthesized in this browser/);
});

test("many callers share one install and a second install does nothing", async () => {
  let made = 0;
  const c = new VoiceController({ backendFactory: async () => (made++, backend()), support: okSupport, preference: { enabled: true, voice: "auto", installed: false } });
  await Promise.all([c.install(), c.install(), c.ensureReady()]);
  await c.install();
  assert.equal(made, 1);
});

test("the explicit install action loads only the default voice; alternate voices remain manual", async () => {
  let made = 0;
  const c = new VoiceController({
    backendFactory: async () => (made++, backend()),
    support: okSupport,
  });

  const install = c.install();
  assert.equal(c.state.status, "installing");
  await install;

  assert.equal(c.isPrepared, true);
  assert.equal(c.currentPreference.enabled, true);
  assert.equal(c.state.status, "ready");
  assert.ok(c.engine(), "the default voice is ready for dialogue after opening the Studio");
  assert.equal(c.isVoicePrepared("af_bella"), true);
  assert.equal(c.isVoicePrepared("am_adam"), false);
  assert.equal(c.isVoicePrepared("bf_emma"), false);

  c.setVoice("am_adam");
  assert.equal(c.currentPreference.voice, "am_adam");
  assert.equal(made, 1, "choosing a listed voice must not start another download");

  assert.equal(c.state.status, "ready");
  assert.equal(made, 1, "selecting another voice does not reload the engine");
});

test("optional voices are downloaded only after an explicit user request", async () => {
  let made = 0;
  const b = backend();
  const c = new VoiceController({ backendFactory: async () => (made++, b), support: okSupport });
  await c.preloadVoiceCatalogue();
  assert.equal(c.isVoicePrepared("bf_emma"), false);
  const before = b.calls.length;
  await c.downloadVoice("bf_emma");
  assert.equal(c.isVoicePrepared("bf_emma"), true);
  assert.deepEqual(b.calls.at(-1), { text: "Ready.", voice: "bf_emma", speed: 1 });
  assert.equal(made, 1);
  assert.equal(b.calls.length, before + 1);
  await c.downloadVoice("bf_emma");
  assert.equal(b.calls.length, before + 1, "repeat download must reuse a prepared voice");
});

test("a missing optional voice pack leaves the single female default ready", async () => {
  const b = backend();
  const synthesize = b.synthesize.bind(b);
  b.synthesize = async (request) => {
    if (request.voice === "bf_emma") throw new Error("Voice bf_emma not found");
    return synthesize(request);
  };
  const c = new VoiceController({ backendFactory: async () => b, support: okSupport });
  await c.preloadVoiceCatalogue();
  await assert.rejects(c.downloadVoice("bf_emma"), /not found/i);
  assert.equal(c.state.status, "ready");
  assert.equal(c.isVoicePrepared("af_bella"), true);
  assert.equal(c.isVoicePrepared("am_adam"), false);
  assert.equal(c.isVoicePrepared("bf_emma"), false);
});

test("scene preflight waits for a saved optional voice to finish rehydrating", async () => {
  const b = backend();
  const c = new VoiceController({
    backendFactory: async () => b,
    support: okSupport,
    preference: { enabled: true, voice: "am_adam", installed: true, tested: true, installedVoices: ["af_bella", "am_adam"] },
  });
  await c.install();
  const panelRestore = c.downloadVoice("am_adam");
  await c.ensureVoicePrepared("am_adam");
  await panelRestore;
  assert.equal(c.isVoicePrepared("am_adam"), true);
  assert.deepEqual(b.calls.filter((call) => call.text === "Ready.").map((call) => call.voice), ["af_bella", "am_adam"]);
});

test("scene preflight refuses an optional voice that was never downloaded", async () => {
  const c = new VoiceController({ backendFactory: async () => backend(), support: okSupport });
  await c.install();
  await assert.rejects(c.ensureVoicePrepared("am_adam"), /has not been downloaded.*choose Download/i);
  assert.equal(c.isVoicePrepared("af_bella"), true);
  assert.equal(c.isVoicePrepared("am_adam"), false);
});

test("an uninstalled male scene voice falls back to the installed default voice", async () => {
  const b = backend();
  const c = new VoiceController({ backendFactory: async () => b, support: okSupport });
  await c.install();
  const lines = estimateSpokenLines([{ speaker: "ben", text: "Hello there.", start: 0 }]);
  await c.prepareForScene(lines, { ben: { voice: "bm_lewis", speed: 1 } });
  const engine = c.engine()!;
  await engine.speak({ text: "Use the installed default voice.", voice: "bm_lewis", speed: 1, sampleRate: 24000, speaker: "ben" });
  assert.deepEqual(b.calls.at(-1), { text: "Use the installed female default.", voice: "af_bella", speed: 1 });
  assert.ok((engine.report?.() ?? []).some((note) => note.includes("bm_lewis")));
});

test("a failed install shows plain words, leaves the voice unusable, and can be retried", async () => {
  let attempt = 0;
  const c = new VoiceController({
    backendFactory: async () => backend({ failLoad: attempt++ === 0 ? "download blocked" : undefined }),
    support: okSupport,
    preference: { enabled: true, voice: "auto", installed: false },
  });
  await assert.rejects(c.install(), /could not start: download blocked/);
  assert.equal(c.state.status, "failed");
  assert.match(c.state.message, /download blocked/);
  assert.equal(c.engine(), undefined);
  await c.install();
  assert.equal(c.state.status, "ready");
});

test("a factory that throws at once cannot leave the controller stuck installing", async () => {
  const c = new VoiceController({
    backendFactory: () => {
      throw new Error("module missing");
    },
    support: okSupport,
    preference: { enabled: true, voice: "auto", installed: false },
  });
  await assert.rejects(c.install(), /module missing/);
  assert.equal(c.state.status, "failed");
  await c.ensureReady(); // never throws
});

test("scene preparation uses the single female default and never downloads optional voices", async () => {
  const b = backend();
  const optionalDownloadAttempts: string[] = [];
  b.prepareVoice = async (voice: string) => { optionalDownloadAttempts.push(voice); };
  let preferredRuntime: string | undefined;
  const c = new VoiceController({
    backendFactory: async (path) => { preferredRuntime = path; return b; },
    support: { ok: true, path: "webgpu" },
    preference: { enabled: true, voice: "af_heart", installed: false },
  });
  const progress: string[] = [];
  const sceneLines = estimateSpokenLines([
    { speaker: "ana", text: "Hello", start: 0 },
    { speaker: "ben", text: "Welcome", start: 2 },
  ]);
  await c.prepareForScene(
    sceneLines,
    { ana: { voice: "default", speed: 1 }, ben: { voice: "bm_lewis", speed: 1 } },
    (_done, _total, voiceId) => progress.push(voiceId),
  );
  assert.equal(preferredRuntime, "webgpu");
  assert.deepEqual(optionalDownloadAttempts, [], "scene builds must never download optional packs implicitly");
  assert.deepEqual(progress, ["af_bella"]);
  assert.deepEqual(b.calls.filter((call) => call.text === "Ready.").map((call) => call.voice), ["af_bella"]);
  assert.equal(c.state.status, "ready");
  assert.ok((c.engine()?.report?.() ?? []).some((note) => note.includes("af_heart")));
  assert.ok((c.engine()?.report?.() ?? []).some((note) => note.includes("bm_lewis")));
});

test("a failed manual voice download closes the failed worker and allows a clean retry", async () => {
  let factories = 0;
  const c = new VoiceController({
    backendFactory: async () => {
      factories++;
      const b = backend();
      const synthesize = b.synthesize.bind(b);
      b.synthesize = async (request) => {
        if (factories === 1 && request.text === "Ready." && request.voice === "bf_emma") {
          throw new Error("voice setup timed out");
        }
        return synthesize(request);
      };
      return b;
    },
    support: okSupport,
    preference: { enabled: true, voice: "auto", installed: true },
  });
  await c.install();
  assert.equal(c.state.status, "ready");
  await assert.rejects(c.downloadVoice("bf_emma"), /voice setup timed out/);
  assert.equal(c.state.status, "failed");
  assert.equal(c.engine(), undefined);
  await c.install();
  assert.equal(c.state.status, "ready");
  assert.equal(factories, 2, "retry must create a fresh HeadTTS backend and worker");
});

test("scene preparation skips unselected catalogue downloads instead of stalling a build", async () => {
  const b = backend();
  const optionalAttempts: string[] = [];
  b.prepareVoice = async (voice: string) => { optionalAttempts.push(voice); };
  const c = new VoiceController({
    backendFactory: async () => b,
    support: okSupport,
    preference: { enabled: true, voice: "auto", installed: true },
  });
  await c.install();
  const lines = estimateSpokenLines([
    { speaker: "ana", text: "First speaker.", start: 0 },
    { speaker: "ben", text: "Second speaker.", start: 2 },
  ]);
  await c.prepareForScene(
    lines,
    { ana: { voice: "bf_emma", speed: 1 }, ben: { voice: "bm_lewis", speed: 1 } },
  );
  assert.deepEqual(optionalAttempts, [], "unprepared options must not trigger downloads during scene construction");
  const engine = c.engine()!;
  await engine.speak({ text: "Female line.", voice: "bf_emma", speed: 1, sampleRate: 24000, speaker: "ana" });
  await engine.speak({ text: "Male line.", voice: "bm_lewis", speed: 1, sampleRate: 24000, speaker: "ben" });
  assert.deepEqual(b.calls.slice(-2).map((call) => call.voice), ["af_bella", "af_bella"]);
  assert.equal(c.state.status, "ready");
});

test("a failed dialogue synthesis invalidates the worker instead of leaving a false Ready state", async () => {
  const b = backend();
  const synthesize = b.synthesize.bind(b);
  b.synthesize = async (request) => {
    if (request.text === "Ready.") return synthesize(request);
    throw new Error("speech worker did not respond");
  };
  const c = new VoiceController({
    backendFactory: async () => b,
    support: okSupport,
    preference: { enabled: true, voice: "auto", installed: true },
  });
  await c.install();
  const engine = c.engine()!;
  await assert.rejects(engine.speak({
    text: "A real dialogue line",
    voice: "default",
    speed: 1,
    sampleRate: 24000,
  }), /speech worker did not respond/);
  assert.equal(c.state.status, "failed");
  assert.equal(c.engine(), undefined);
});

test("ensureReady does nothing when the voice is off, and never throws when it fails", async () => {
  let made = 0;
  const off = new VoiceController({ backendFactory: async () => (made++, backend()), support: okSupport, preference: { enabled: false, voice: "auto", installed: false } });
  await off.ensureReady();
  assert.equal(made, 0);
  const failing = new VoiceController({ backendFactory: async () => backend({ failLoad: "x" }), support: okSupport, preference: { enabled: true, voice: "auto", installed: true } });
  await failing.ensureReady();
  assert.equal(failing.state.status, "failed");
  assert.equal(failing.engine(), undefined);
});

test("a previously installed voice reinitializes its cached worker as soon as the user enables it", async () => {
  let made = 0;
  const c = new VoiceController({ backendFactory: async () => (made++, backend()), support: okSupport, preference: { enabled: false, voice: "auto", installed: true } });
  assert.equal(c.state.status, "off");
  c.setEnabled(true);
  await c.install();
  assert.equal(made, 1);
  assert.equal(c.state.status, "ready");
});

test("the chosen voice replaces only default lines, while manually downloaded scene voices remain explicit", async () => {
  const c = new VoiceController({ backendFactory: async () => backend(), support: okSupport, preference: { enabled: true, voice: "am_adam", installed: false } });
  await c.install();
  await c.downloadVoice("am_adam");
  await c.downloadVoice("bf_emma");
  assert.equal(c.isVoicePrepared("bf_emma"), true);
  const calls = (c as unknown as { kokoro: { backend: ReturnType<typeof backend> } }).kokoro.backend.calls;
  const engine = c.engine()!;
  await engine.speak({ text: "plain", voice: "default", speed: 1, sampleRate: 1000, speaker: "ana" });
  await engine.speak({ text: "own", voice: "bf_emma", speed: 1, sampleRate: 1000, speaker: "ana" });
  assert.equal(calls.find((x) => x.text === "plain")!.voice, "am_adam");
  assert.equal(calls.find((x) => x.text === "own")!.voice, "bf_emma");
  c.setVoice("not-a-voice");
  assert.equal(c.currentPreference.voice, "auto");
});

test("first-run playback confirmation is persisted only after the female default is ready", async () => {
  const c = new VoiceController({ backendFactory: async () => backend(), support: okSupport });
  assert.equal(c.currentPreference.tested, false);
  assert.throws(() => c.markTested(), /default voice/);
  await c.install(); c.markTested();
  assert.equal(c.currentPreference.tested, true);
  assert.equal(parseVoicePreference(serializeVoicePreference(c.currentPreference)).tested, true);
});
test("releasing runtime memory retains installed files and recreates the worker when needed", async () => {
  let created = 0;
  const c = new VoiceController({ backendFactory: async () => (created++, backend()), support: okSupport });
  await c.install(); assert.equal(c.isPrepared, true);
  c.releaseRuntime();
  assert.equal(c.isPrepared, false); assert.equal(c.currentPreference.installed, true);
  assert.equal(c.state.status, "not-installed");
  await c.install(); assert.equal(created, 2); assert.equal(c.state.status, "ready");
});
test("withDefaultVoice leaves the engine alone for the automatic choice", () => {
  const engine: VoiceEngine = { id: "e", async speak() { return null; } };
  assert.equal(withDefaultVoice(engine, "auto"), engine);
});

test("turning the voice off releases its runtime and stops handing out an engine", async () => {
  const c = new VoiceController({ backendFactory: async () => backend(), support: okSupport, preference: { enabled: true, voice: "auto", installed: false } });
  await c.install();
  assert.ok(c.engine());
  c.setEnabled(false);
  assert.equal(c.state.status, "off");
  assert.equal(c.engine(), undefined);
  assert.equal(c.isPrepared, false);
  assert.equal(c.currentPreference.installed, true);
});
