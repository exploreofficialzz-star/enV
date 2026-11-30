import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LOOK, FrameDelayLine, LOOK_ASPECTS, LOOK_SCENES, LevelFollower, PitchTrail, canvasSize, coverRect, createCompositorState,
  normalizeLook, renderFrame, sceneLayout, spectrumBarLevels, withAlpha, type FrameInputs, type OffscreenLike, type Rect,
} from "./compositor.ts";
import { EMPTY_METERS } from "./voice-chain.ts";

/** Minimal 2D context that records calls and refuses non-finite numbers. */
function mockContext() {
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const state: Record<string, unknown> = { font: "10px sans", fillStyle: "", strokeStyle: "" };
  let saves = 0, restores = 0;
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(_target, prop: string) {
      if (prop in state) return state[prop];
      if (prop === "measureText") return (text: string) => ({ width: text.length * (parseFloat(String(state.font).match(/(\d+(?:\.\d+)?)px/)?.[1] ?? "10") * 0.5) });
      if (prop === "createLinearGradient" || prop === "createRadialGradient") return (...args: unknown[]) => { check(prop, args); return gradient; };
      return (...args: unknown[]) => {
        if (prop === "save") saves++;
        if (prop === "restore") restores++;
        check(prop, args);
        calls.push({ name: prop, args });
      };
    },
    set(_target, prop: string, value) { state[prop] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  function check(name: string, args: unknown[]) {
    for (const arg of args) if (typeof arg === "number") assert.ok(Number.isFinite(arg), `${name} received a non-finite number`);
  }
  return { ctx, calls, balance: () => ({ saves, restores }) };
}

function offscreen(width: number, height: number): OffscreenLike & { draws: number } {
  const mock = mockContext();
  return { width, height, draws: 0, getContext() { return mock.ctx; } };
}

const sampleSpectrum = Uint8Array.from({ length: 1024 }, (_, i) => Math.round(255 * Math.exp(-i / 200)));
const sampleWave = Uint8Array.from({ length: 1024 }, (_, i) => 128 + Math.round(60 * Math.sin(i / 8)));

function inputs(overrides: Partial<FrameInputs> = {}): FrameInputs {
  return {
    nowMs: 5000, camera: { source: {} as CanvasImageSource, width: 1280, height: 720 }, spectrum: sampleSpectrum, waveform: sampleWave,
    meters: { ...EMPTY_METERS, inputPeakDb: -14, noiseReductionDb: -12, voiced: true, f0: 221, confidence: 0.9, targetMidi: 57, deviationCents: 8, correctionCents: -8 },
    tuneEnabled: true,
    lyrics: { index: 1, previous: "Previous line", current: "Singing this line right now", next: "Next line coming", progress: 0.4 },
    recording: true, elapsedSeconds: 75, presetLabel: "Pop Polish", keyLabel: "A minor", referenceA: 440, ...overrides,
  };
}

test("cover crop fills the target without distortion", () => {
  const wide = coverRect(1920, 1080, 500, 500);
  assert.ok(Math.abs(wide.sw / wide.sh - 1) < 1e-9);
  assert.equal(wide.sh, 1080);
  assert.ok(Math.abs(wide.sx - (1920 - 1080) / 2) < 1e-9);
  const tall = coverRect(720, 1280, 1280, 720);
  assert.ok(Math.abs(tall.sw / tall.sh - 1280 / 720) < 1e-9);
  assert.deepEqual(coverRect(0, 0, 10, 10), { sx: 0, sy: 0, sw: 1, sh: 1 });
});

test("look settings are validated and never carry control characters", () => {
  const look = normalizeLook({ scene: "nope", aspect: "9:16", accent: "red", grade: "noir", title: " My Song\u0000\n ", subtitle: "x".repeat(500), showPitch: "yes" });
  assert.equal(look.scene, DEFAULT_LOOK.scene);
  assert.equal(look.aspect, "9:16");
  assert.equal(look.accent, DEFAULT_LOOK.accent);
  assert.equal(look.grade, "noir");
  assert.equal(look.title, "My Song");
  assert.equal(look.subtitle.length, 80);
  assert.equal(look.showPitch, true);
  assert.equal(normalizeLook({ accent: "#FFAA00" }).accent, "#ffaa00");
  assert.deepEqual(normalizeLook(null), DEFAULT_LOOK);
  assert.equal(withAlpha("#ff0000", 2), "rgba(255,0,0,1)");
  assert.match(withAlpha("garbage", 0.5), /^rgba\(34,211,238,0\.5\)$/);
});

test("layouts keep every panel inside the canvas and panels never overlap", () => {
  const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
  for (const aspect of LOOK_ASPECTS.map((item) => item.id)) {
    const { width, height } = canvasSize(aspect);
    const layout = sceneLayout(aspect, width, height);
    const panels = [layout.stage, layout.pitch, layout.meters, layout.spectrum, layout.lyrics];
    for (const panel of [...panels, layout.badge]) {
      assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.w <= width + 0.5 && panel.y + panel.h <= height + 0.5, `${aspect} panel outside canvas`);
    }
    for (let i = 0; i < panels.length; i++) for (let j = i + 1; j < panels.length; j++) assert.equal(overlap(panels[i]!, panels[j]!), false, `${aspect} panels ${i}/${j} overlap`);
  }
});

test("spectrum bars, level follower and pitch trail behave", () => {
  const bars = spectrumBarLevels(sampleSpectrum, 32);
  assert.equal(bars.length, 32);
  assert.ok(bars.every((value) => value >= 0 && value <= 1));
  assert.ok(bars[0]! > bars[31]!, "low bins are louder in this sample");
  assert.deepEqual(spectrumBarLevels(null, 4), [0, 0, 0, 0]);
  const rise = new LevelFollower(), fall = new LevelFollower();
  rise.update(0, 20);
  fall.value = 0; fall.update(-60, 20);
  assert.ok(rise.value - -90 > 0 - fall.value + 60 - 1e-9 || rise.value > -50, "attack must be quicker than release");
  assert.ok(fall.value > -30, "release should be slow");
  const trail = new PitchTrail(1000);
  for (let t = 0; t < 3000; t += 50) trail.push(t, 57 + Math.sin(t / 300), null, 57);
  assert.ok(trail.points.every((point) => point.t >= 2950 - 1000), "points older than the window are dropped");
  assert.ok(trail.points.length >= 15 && trail.points.length <= 21);
  for (let i = 0; i < 40; i++) trail.updateRange();
  assert.ok(trail.high - trail.low >= 11.5);
  trail.clear();
  assert.equal(trail.points.length, 0);
});

test("frame delay line returns a frame old enough to match audio latency", () => {
  const made: Array<OffscreenLike & { label?: number }> = [];
  const line = new FrameDelayLine((w, h) => { const o = offscreen(w, h); made.push(o); return o; }, 4);
  const source = {} as CanvasImageSource;
  assert.equal(line.pick(0, 40), null);
  for (let t = 0; t < 10; t++) { line.push(source, 64, 36, t * 33); made[(t) % 4]!.label = t * 33; }
  // Frames were stamped at 0,33,...,297 but only the last four remain: 198, 231, 264, 297.
  const picked = line.pick(300, 60) as (OffscreenLike & { label?: number }) | null;
  assert.equal(picked?.label, 231);
  assert.equal((line.pick(300, 0) as { label?: number }).label, 297);
  assert.equal((line.pick(300, 5000) as { label?: number }).label, 198, "falls back to the oldest during start-up");
  line.push(source, 0, 0, 400);
});

test("every scene renders at every aspect ratio without errors or invalid numbers", () => {
  for (const scene of LOOK_SCENES.map((item) => item.id)) {
    for (const aspect of LOOK_ASPECTS.map((item) => item.id)) {
      for (const variant of ["full", "no-camera", "idle"] as const) {
        const { width, height } = canvasSize(aspect);
        const { ctx, calls, balance } = mockContext();
        const state = createCompositorState((w, h) => offscreen(w, h));
        const look = normalizeLook({ scene, aspect, title: "Song title", subtitle: "Artist", grade: "warm" });
        const frame = variant === "full" ? inputs() : variant === "no-camera" ? inputs({ camera: null, lyrics: null }) : inputs({ meters: null, spectrum: null, waveform: null, lyrics: null, recording: false, tuneEnabled: false });
        for (let i = 0; i < 3; i++) renderFrame(ctx, width, height, look, { ...frame, nowMs: frame.nowMs + i * 33 }, state);
        const { saves, restores } = balance();
        assert.equal(saves, restores, `${scene}/${aspect}/${variant}: unbalanced save/restore`);
        assert.ok(calls.length > 20, `${scene}/${aspect}/${variant}: barely drew anything`);
        const drewCamera = calls.some((call) => call.name === "drawImage");
        if (variant === "full") assert.ok(drewCamera, `${scene}/${aspect}: camera was not drawn`);
      }
    }
  }
});

test("pitch history only records when the pitch ribbon is on, and shows corrected and target notes with AutoPitch", () => {
  const { ctx } = mockContext();
  const hidden = createCompositorState();
  renderFrame(ctx, 1280, 720, normalizeLook({ showPitch: false }), inputs(), hidden);
  assert.equal(hidden.trail.points.length, 0);
  const shown = createCompositorState();
  renderFrame(ctx, 1280, 720, normalizeLook({ showPitch: true }), inputs(), shown);
  assert.equal(shown.trail.points.length, 1);
  const point = shown.trail.points[0]!;
  assert.ok(point.sung !== null && Math.abs(point.sung - (69 + 12 * Math.log2(221 / 440))) < 1e-9);
  assert.ok(Math.abs(point.out! - (point.sung! - 0.08)) < 1e-9, "corrected pitch = sung + correction");
  assert.equal(point.target, 57);
  const untuned = createCompositorState();
  renderFrame(ctx, 1280, 720, normalizeLook({}), inputs({ tuneEnabled: false }), untuned);
  assert.equal(untuned.trail.points[0]!.target, null);
  assert.equal(untuned.trail.points[0]!.out, untuned.trail.points[0]!.sung);
});
