import test from "node:test";
import assert from "node:assert/strict";
import { createStretchPlayer, floatToInt16 } from "./stretch-player.ts";

function fakeBuffer(channels: Float32Array[], sampleRate = 44100) {
  return { length: channels[0]!.length, sampleRate, duration: channels[0]!.length / sampleRate, numberOfChannels: channels.length, getChannelData: (c: number) => channels[c]! } as unknown as AudioBuffer;
}

function setup() {
  const posted: Array<{ message: Record<string, unknown>; transfer?: Transferable[] }> = [];
  let disconnected = false;
  class FakeNode {
    static lastInstance: FakeNode | null = null;
    port: { onmessage: ((event: { data: unknown }) => void) | null; postMessage: (message: Record<string, unknown>, transfer?: Transferable[]) => void };
    context: unknown; name: string; options: Record<string, unknown>;
    constructor(context: unknown, name: string, options: Record<string, unknown>) {
      this.context = context; this.name = name; this.options = options;
      FakeNode.lastInstance = this;
      this.port = { onmessage: null, postMessage: (message, transfer) => { posted.push({ message, transfer }); if (message.type === "load") queueMicrotask(() => this.port.onmessage?.({ data: { type: "loaded", length: 0, sampleRate: 44100 } })); } };
    }
    connect() { return this; }
    disconnect() { disconnected = true; }
  }
  const globals = globalThis as unknown as Record<string, unknown>;
  const original = globals.AudioWorkletNode;
  globals.AudioWorkletNode = FakeNode;
  const modules: string[] = [];
  const clock = { currentTime: 10 };
  const context = { sampleRate: 44100, get currentTime() { return clock.currentTime; }, audioWorklet: { addModule: async (url: string) => { modules.push(url); } } } as unknown as BaseAudioContext;
  return { posted, modules, clock, context, get node() { return FakeNode.lastInstance!; }, get disconnected() { return disconnected; }, restore: () => { globals.AudioWorkletNode = original; } };
}

test("16-bit conversion clips, rejects bad samples and dithers by at most one step", () => {
  const input = Float32Array.from([0, 0.5, -0.5, 1, -1, 2, -2, Number.NaN, Number.POSITIVE_INFINITY]);
  const out = floatToInt16(input);
  assert.ok(Math.abs(out[0]!) <= 1);
  assert.ok(Math.abs(out[1]! - 16384) <= 1 && Math.abs(out[2]! + 16384) <= 1);
  assert.ok(out[3]! >= 32766 && out[4]! <= -32766 && out[5]! >= 32766 && out[6]! <= -32766);
  assert.ok(Math.abs(out[7]!) <= 1, "NaN becomes silence");
  assert.ok(Math.abs(out[8]!) <= 1, "infinity is treated as a corrupt sample and becomes silence");
  // Dither is zero-mean: a long constant stays close to its value on average.
  const constant = new Float32Array(200000).fill(0.25);
  const converted = floatToInt16(constant);
  let sum = 0; for (const v of converted) sum += v;
  assert.ok(Math.abs(sum / converted.length - 0.25 * 32767) < 0.05);
});

test("loads stems as transferable 16-bit data and drives the transport", async () => {
  const t = setup();
  try {
    const left = Float32Array.from({ length: 44100 }, (_, i) => Math.sin(i / 20) * 0.5);
    const player = await createStretchPlayer(t.context);
    assert.deepEqual(t.modules, ["/worklets/env-stretch.js"]);
    await player.load([fakeBuffer([left, left]), fakeBuffer([left.slice()])]);
    const load = t.posted.find((entry) => entry.message.type === "load")!;
    const sources = load.message.sources as Array<{ channels: Int16Array[] }>;
    assert.equal(sources.length, 2);
    assert.equal(sources[0]!.channels.length, 2);
    assert.equal(sources[1]!.channels.length, 1, "a mono stem stays mono; the player plays it on both sides");
    assert.ok(sources[0]!.channels[0] instanceof Int16Array);
    assert.equal(load.transfer!.length, 3, "audio is transferred, not copied again");
    assert.equal(player.durationSeconds, 1);

    player.setParams({ tempo: 5, semitones: 3 });
    assert.deepEqual(t.posted.at(-1)!.message, { type: "params", params: { tempo: 2, semitones: 3 } });
    player.setGains([1, 0.5], 0.8);
    assert.deepEqual(t.posted.at(-1)!.message, { type: "gains", gains: [1, 0.5], master: 0.8 });
    player.seek(0.5);
    assert.equal(player.getPosition(), 0.5);
    player.play();
    t.clock.currentTime += 0.2;
    assert.ok(Math.abs(player.getPosition() - 0.9) < 1e-9, "position moves at the chosen speed (2x here), independent of key");
    t.node.port.onmessage?.({ data: { type: "position", seconds: 0.62, playing: true } });
    assert.ok(Math.abs(player.getPosition() - 0.62) < 1e-9);
    player.setLoop(0.2, 0.7);
    t.clock.currentTime += 0.25;
    const looped = player.getPosition();
    assert.ok(looped >= 0.2 && looped < 0.7, `extrapolated position ${looped} must stay inside the loop`);
    let ended = 0; player.onEnded = () => { ended++; };
    t.node.port.onmessage?.({ data: { type: "ended" } });
    assert.equal(ended, 1);
    assert.equal(player.playing, false);
    player.pause();
    assert.equal(t.posted.at(-1)!.message.type, "pause");
    player.setLoop(null, null);
    assert.equal(Number.isNaN(t.posted.at(-1)!.message.start), true);
    player.dispose(); player.dispose();
    assert.equal(t.disconnected, true);
    assert.equal(t.posted.filter((entry) => entry.message.type === "dispose").length, 1);
  } finally { t.restore(); }
});

test("stems of different lengths and sample rates are all accepted, converting rates when needed", async () => {
  const t = setup();
  const globals = globalThis as unknown as Record<string, unknown>;
  const originalOffline = globals.OfflineAudioContext;
  const conversions: Array<{ channels: number; length: number; rate: number }> = [];
  globals.OfflineAudioContext = class {
    channels: number; length: number; rate: number;
    constructor(channels: number, length: number, rate: number) { this.channels = channels; this.length = length; this.rate = rate; conversions.push({ channels, length, rate }); }
    createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
    get destination() { return {}; }
    async startRendering() { return fakeBuffer([new Float32Array(this.length)], this.rate); }
  };
  try {
    const context = { ...t.context, sampleRate: 48000, currentTime: 0, audioWorklet: (t.context as unknown as { audioWorklet: unknown }).audioWorklet } as unknown as BaseAudioContext;
    const player = await createStretchPlayer(context);
    await player.load([fakeBuffer([new Float32Array(44100)], 44100), fakeBuffer([new Float32Array(96000), new Float32Array(96000)], 48000)]);
    assert.equal(conversions.length, 1, "only the 44.1 kHz stem needs converting");
    assert.deepEqual(conversions[0], { channels: 1, length: 48000, rate: 48000 });
    assert.equal(player.durationSeconds, 2, "duration follows the longest stem at the context rate");
    const load = t.posted.find((entry) => entry.message.type === "load")!;
    const lengths = (load.message.sources as Array<{ channels: Int16Array[] }>).map((source) => source.channels[0]!.length);
    assert.deepEqual(lengths, [48000, 96000]);
  } finally { globals.OfflineAudioContext = originalOffline; t.restore(); }
});

test("rejects empty sources and missing AudioWorklet support", async () => {
  const t = setup();
  try {
    const player = await createStretchPlayer(t.context);
    await assert.rejects(player.load([]), /no audio/);
  } finally { t.restore(); }
  const globals = globalThis as unknown as Record<string, unknown>;
  const original = globals.AudioWorkletNode;
  globals.AudioWorkletNode = undefined;
  try { await assert.rejects(createStretchPlayer({} as unknown as BaseAudioContext), /AudioWorklet is unavailable/); } finally { globals.AudioWorkletNode = original; }
});
