import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FEMALE_KOKORO_VOICE,
  DEFAULT_KOKORO_VOICE,
  DEFAULT_MALE_KOKORO_VOICE,
  DEFAULT_SCENE_KOKORO_VOICES,
  KOKORO_VOICES,
  KokoroVoiceEngine,
  LEAD_SILENCE_SECONDS,
  fnv1a,
  resampleLinear,
  resolveKokoroVoice,
  toSpokenAudio,
  visemeTimesFrom,
  wordTimesFrom,
} from "./voice-kokoro.ts";
import type { BackendSynthesis, BackendSynthesisRequest, SpeechBackend } from "./voice-kokoro.ts";

test("an exact Kokoro id is used as is, and the same speaker always gets the same voice", () => {
  assert.equal(resolveKokoroVoice("am_adam", "ana"), "am_adam");
  assert.equal(resolveKokoroVoice("AM_ADAM", "ana"), "am_adam");
  assert.equal(resolveKokoroVoice("default", "ana"), resolveKokoroVoice("default", "ana"));
  assert.equal(resolveKokoroVoice(undefined), DEFAULT_KOKORO_VOICE);
  assert.equal(resolveKokoroVoice("default"), DEFAULT_KOKORO_VOICE);
});

test("automatic speakers use the single installed female voice", () => {
  const names = ["ana", "ben", "carl", "dina", "eli", "fay", "gus", "hana"];
  const used = new Set(names.map((n) => resolveKokoroVoice("default", n)));
  assert.deepEqual([...used], [DEFAULT_FEMALE_KOKORO_VOICE]);
  assert.deepEqual([...used].sort(), [...DEFAULT_SCENE_KOKORO_VOICES].sort());
});

test("words like female, man and british pick matching voices", () => {
  const info = (id: string) => KOKORO_VOICES.find((v) => v.id === id)!;
  for (const speaker of ["ana", "ben", "carl", "dina"]) {
    assert.equal(info(resolveKokoroVoice("female", speaker)).gender, "female");
    assert.equal(info(resolveKokoroVoice("a deep male voice", speaker)).gender, "male");
    assert.equal(info(resolveKokoroVoice("british", speaker)).accent, "british");
    const both = info(resolveKokoroVoice("british woman", speaker));
    assert.deepEqual([both.gender, both.accent], ["female", "british"]);
  }
});

test("prepareVoices synthesizes each distinct optional voice once and reports progress", async () => {
  const backend = new FakeBackend();
  const engine = new KokoroVoiceEngine(backend);
  const progress: string[] = [];
  await engine.prepareVoices(["am_adam", "am_adam", "bf_emma"], (_done, _total, voice) => progress.push(voice));
  assert.deepEqual(backend.calls.filter((call) => call.text === "Ready.").map((call) => call.voice), [
    "af_bella", "am_adam", "bf_emma",
  ]);
  assert.deepEqual(progress, ["am_adam", "bf_emma"]);
});

test("the automatic startup voices are one female and one male catalogue entry", () => {
  const female = KOKORO_VOICES.find((voice) => voice.id === DEFAULT_FEMALE_KOKORO_VOICE);
  const male = KOKORO_VOICES.find((voice) => voice.id === DEFAULT_MALE_KOKORO_VOICE);
  assert.equal(female?.gender, "female");
  assert.equal(male?.gender, "male");
  assert.deepEqual(DEFAULT_SCENE_KOKORO_VOICES, [DEFAULT_FEMALE_KOKORO_VOICE]);
});

test("every catalogue voice id is unique and the default is in the list", () => {
  const ids = KOKORO_VOICES.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes(DEFAULT_KOKORO_VOICE));
  assert.equal(KOKORO_VOICES.length, 28);
  for (const v of KOKORO_VOICES) assert.match(v.id, /^[ab][fm]_[a-z]+$/, v.id);
});

test("fnv1a matches the published reference values", () => {
  assert.equal(fnv1a(""), 0x811c9dc5);
  assert.equal(fnv1a("a"), 0xe40c292c);
  assert.equal(fnv1a("foobar"), 0xbf9cf968);
});

test("resampling keeps the length in time and the shape of a ramp", () => {
  const ramp = Float32Array.from({ length: 240 }, (_, i) => i / 240);
  const up = resampleLinear(ramp, 24000, 48000);
  assert.equal(up.length, 480);
  assert.ok(Math.abs(up[240] - ramp[120]) < 1e-6);
  const down = resampleLinear(ramp, 24000, 8000);
  assert.equal(down.length, 80);
  assert.ok(Math.abs(down[40] - ramp[120]) < 1e-6);
  assert.deepEqual([...resampleLinear(Float32Array.of(1, Number.NaN, 0.5), 100, 100)], [1, 0, 0.5]);
  assert.equal(resampleLinear(new Float32Array(0), 100, 200).length, 0);
  assert.equal(resampleLinear(ramp, 0, 200).length, 0);
});

test("word and mouth timing arrive in seconds and are refused when they do not line up", () => {
  const good: BackendSynthesis = { samples: new Float32Array(10), sampleRate: 100, words: ["hi", "there"], wtimes: [0, 400], wdurations: [350, 500], visemes: ["aa", 0, "bogus"], vtimes: [0, 100, 200], vdurations: [100, 100, 100] };
  assert.deepEqual(wordTimesFrom(good), [
    { text: "hi", start: 0, end: 0.35 },
    { text: "there", start: 0.4, end: 0.9 },
  ]);
  assert.deepEqual(wordTimesFrom(good, 0.5)![1], { text: "there", start: 0.9, end: 1.4 });
  // missing durations: a word ends where the next starts
  assert.deepEqual(wordTimesFrom({ ...good, wdurations: undefined }), [
    { text: "hi", start: 0, end: 0.4 },
    { text: "there", start: 0.4, end: 0.4 },
  ]);
  assert.equal(wordTimesFrom({ ...good, wtimes: [0] }), null);
  assert.equal(wordTimesFrom({ ...good, wtimes: [0, -5] }), null);
  assert.equal(wordTimesFrom({ ...good, words: undefined }), null);
  const v = visemeTimesFrom(good)!;
  assert.equal(v.length, 3);
  assert.deepEqual(v[1], { viseme: "0", start: 0.1, end: 0.2 }); // numbers are kept; lip-sync parses them
  assert.equal(visemeTimesFrom({ ...good, vdurations: [0, 0, 0] }), null);
});

test("toSpokenAudio resamples, adds the lead silence and shifts timing with it", () => {
  const body = new Float32Array(2400).fill(0.5); // 0.1 s at 24 kHz
  const audio = toSpokenAudio({ samples: body, sampleRate: 24000, words: ["hi"], wtimes: [0], wdurations: [100] }, 1000)!;
  const pad = Math.round(LEAD_SILENCE_SECONDS * 1000);
  assert.equal(audio.sampleRate, 1000);
  assert.equal(audio.samples.length, pad + 100);
  assert.ok(audio.samples.slice(0, pad).every((x) => x === 0));
  assert.equal(audio.samples[pad], 0.5);
  assert.ok(Math.abs(audio.words![0].start - LEAD_SILENCE_SECONDS) < 1e-9);
  assert.ok(Math.abs(audio.words![0].end - (LEAD_SILENCE_SECONDS + 0.1)) < 1e-9);
  assert.equal(toSpokenAudio({ samples: new Float32Array(0), sampleRate: 24000 }, 1000), null);
});

class FakeBackend implements SpeechBackend {
  loads = 0;
  disposed = false;
  calls: BackendSynthesisRequest[] = [];
  failLoad: string | null = null;
  missingVoices = new Set<string>();
  prepareVoice: (voice: string) => Promise<void> = async (voice) => {
    if (this.missingVoices.has(voice)) throw new Error(`Voice ${voice} not found`);
  };
  async load(onProgress: (f: number) => void) {
    this.loads++;
    onProgress(0.5);
    if (this.failLoad) throw new Error(this.failLoad);
    onProgress(1);
  }
  async synthesize(req: BackendSynthesisRequest): Promise<BackendSynthesis> {
    this.calls.push(req);
    if (this.missingVoices.has(req.voice)) throw new Error(`Voice ${req.voice} not found`);
    return { samples: new Float32Array(2400).fill(0.2), sampleRate: 24000, words: req.text.split(" "), wtimes: req.text.split(" ").map((_, i) => i * 50), wdurations: req.text.split(" ").map(() => 45) };
  }
  dispose() {
    this.disposed = true;
  }
}

test("the engine loads once, warms up, speaks with the chosen voice and returns timed audio", async () => {
  const backend = new FakeBackend();
  const engine = new KokoroVoiceEngine(backend);
  const progress: number[] = [];
  await engine.prepare((f) => progress.push(f));
  await engine.prepare();
  assert.equal(backend.loads, 1);
  assert.deepEqual(progress, [0.5, 1]);
  await engine.prepareExactVoice("am_adam"); // simulate the explicit Download action before selection
  assert.deepEqual(backend.calls.slice(0, 2).map(({ text, voice }) => [text, voice]), [
    ["Ready.", "af_bella"],
    ["Ready.", "am_adam"],
  ]);
  const audio = (await engine.speak({ text: "hello world", voice: "am_adam", speed: 1.2, sampleRate: 44100, speaker: "ben" }))!;
  assert.deepEqual(backend.calls[2], { text: "hello world", voice: "am_adam", speed: 1.2 });
  assert.equal(audio.sampleRate, 44100);
  assert.equal(audio.words!.length, 2);
  assert.ok(audio.words![0].start >= LEAD_SILENCE_SECONDS - 1e-9);
  assert.equal(engine.id, "kokoro");
  assert.deepEqual(engine.report(), []);
  engine.dispose();
  assert.equal(backend.disposed, true);
});

test("the voice is not marked ready when the first model warm-up cannot synthesize", async () => {
  const backend = new FakeBackend();
  backend.synthesize = async (request) => {
    backend.calls.push(request);
    throw new Error("the ONNX model did not finish loading");
  };
  const engine = new KokoroVoiceEngine(backend);
  await assert.rejects(engine.prepare(), /The voice could not start: the ONNX model did not finish loading/);
  await assert.rejects(engine.prepare(), /The voice could not start: the ONNX model did not finish loading/);
  assert.equal(backend.loads, 1);
  assert.deepEqual(backend.calls.map((call) => call.text), ["Ready."]);
  await assert.rejects(engine.speak({ text: "hello", voice: "default", speed: 1, sampleRate: 24000 }), /ONNX model did not finish loading/);
  assert.match(engine.report()[0], /ONNX model did not finish loading/);
});

test("speed is held to 0.5 to 2 and blank text is not spoken", async () => {
  const backend = new FakeBackend();
  const engine = new KokoroVoiceEngine(backend);
  await engine.speak({ text: "fast", voice: "default", speed: 9, sampleRate: 1000 });
  await engine.speak({ text: "slow", voice: "default", speed: 0.01, sampleRate: 1000 });
  assert.equal(backend.calls.find((c) => c.text === "fast")!.speed, 2);
  assert.equal(backend.calls.find((c) => c.text === "slow")!.speed, 0.5);
  assert.equal(await engine.speak({ text: "   ", voice: "default", speed: 1, sampleRate: 1000 }), null);
});

test("an optional male voice is never fetched during synthesis and uses the installed female default", async () => {
  const backend = new FakeBackend();
  backend.missingVoices.add("bm_lewis");
  const engine = new KokoroVoiceEngine(backend);
  const a = await engine.speak({ text: "one", voice: "bm_lewis", speed: 1, sampleRate: 1000 });
  const b = await engine.speak({ text: "two", voice: "bm_lewis", speed: 1, sampleRate: 1000 });
  assert.ok(a && b);
  assert.deepEqual(backend.calls.filter((c) => c.text === "one").map((c) => c.voice), [DEFAULT_FEMALE_KOKORO_VOICE]);
  assert.equal(backend.calls.some((call) => call.voice === "bm_lewis"), false);
  const notes = engine.report();
  assert.equal(notes.length, 1);
  assert.match(notes[0], /bm_lewis.*not been downloaded.*af_bella/);
});

test("other synthesis errors are not hidden", async () => {
  const backend = new FakeBackend();
  backend.synthesize = async () => {
    throw new Error("out of memory");
  };
  const engine = new KokoroVoiceEngine(backend);
  await assert.rejects(engine.speak({ text: "hi", voice: "default", speed: 1, sampleRate: 1000 }), /out of memory/);
});

test("when the model cannot start, every line returns null and one plain-words note explains why", async () => {
  const backend = new FakeBackend();
  backend.failLoad = "the model files are missing";
  const engine = new KokoroVoiceEngine(backend);
  assert.equal(await engine.speak({ text: "hi", voice: "default", speed: 1, sampleRate: 1000 }), null);
  assert.equal(await engine.speak({ text: "again", voice: "default", speed: 1, sampleRate: 1000 }), null);
  assert.equal(backend.loads, 1, "a failed load is not retried for every line");
  assert.deepEqual(engine.report(), ["The voice could not start: the model files are missing"]);
  await assert.rejects(engine.prepare(), /could not start/);
});
