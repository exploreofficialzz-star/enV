import test from "node:test";
import assert from "node:assert/strict";
import { createDeviceHelperClient, DeviceHelperError } from "./device-helper.ts";

type Message = { source: string; id: string; type: string; payload: Record<string, unknown> };
type Reply = (message: Record<string, unknown>, overrides?: { origin?: string; source?: unknown; envelope?: string }) => void;

/** A stand-in for the page's window: requests go to `handler`, which answers the way the helper's bridge would. */
function fakeWindow(handler: (message: Message, reply: Reply) => void) {
  const listeners = new Set<(event: unknown) => void>();
  const win: any = {
    location: { origin: "https://envtools.store" },
    listeners,
    addEventListener(_type: string, listener: (event: unknown) => void) { listeners.add(listener); },
    removeEventListener(_type: string, listener: (event: unknown) => void) { listeners.delete(listener); },
    postMessage(message: Message, targetOrigin: string) {
      assert.equal(targetOrigin, "https://envtools.store", "messages are addressed to this page's own origin only");
      queueMicrotask(() => handler(message, (body, overrides = {}) => {
        const event = { source: overrides.source ?? win, origin: overrides.origin ?? win.location.origin, data: { source: overrides.envelope ?? "env-helper", id: message.id, ...body } };
        for (const listener of [...listeners]) listener(event);
      }));
    },
  };
  return win;
}

const candidate = { id: "c1", kind: "direct", mediaType: "video", ext: "mp4", host: "cdn.example", label: "Video MP4", detail: "12.0 MB", size: 12_000_000 };

test("detect returns the helper's details", async () => {
  const win = fakeWindow((m, reply) => reply({ type: `${m.type}.result`, payload: { ok: true, version: "1.0.0", features: { direct: true, hls: true, dash: false }, excludes: ["youtube"] } }));
  const hello = await createDeviceHelperClient(win).detect(200);
  assert.deepEqual(hello, { version: "1.0.0", features: { direct: true, hls: true, dash: false }, excludes: ["youtube"] });
  assert.equal(win.listeners.size, 0, "no listener is left behind");
});

test("detect returns null when nothing answers or the helper refuses the page", async () => {
  assert.equal(await createDeviceHelperClient(fakeWindow(() => undefined)).detect(25), null);
  const refusing = fakeWindow((m, reply) => reply({ type: `${m.type}.result`, payload: { ok: false, error: "This page is not allowed to use the enV device helper." } }));
  assert.equal(await createDeviceHelperClient(refusing).detect(200), null);
});

test("detect retries once so a helper that is still starting is not missed", async () => {
  let calls = 0;
  const win = fakeWindow((m, reply) => { calls += 1; if (calls === 2) reply({ type: `${m.type}.result`, payload: { ok: true, version: "1.0.0", features: { direct: true, hls: true, dash: false } } }); });
  assert.equal((await createDeviceHelperClient(win).detect(25))?.version, "1.0.0");
  assert.equal(calls, 2);
});

test("capture resolves with what the helper found, and the web page never receives media links", async () => {
  const win = fakeWindow((m, reply) => {
    assert.equal(m.type, "capture.start");
    assert.deepEqual(m.payload, { url: "https://site.example/watch/1", title: "Clip" });
    reply({ type: "capture.start.result", payload: { ok: true, sessionId: "s1", status: "ready", title: "Clip", candidates: [candidate] } });
  });
  const result = await createDeviceHelperClient(win).capture("https://site.example/watch/1", { title: "Clip" });
  assert.equal(result.sessionId, "s1");
  assert.equal(result.status, "ready");
  assert.equal(result.candidates[0].label, "Video MP4");
  assert.equal(win.listeners.size, 0);
});

test("capture that needs a click keeps listening and reports the later update once", async () => {
  let reply!: Reply;
  const win = fakeWindow((m, r) => { reply = r; r({ type: "capture.start.result", payload: { ok: true, sessionId: "s2", status: "needs-interaction", title: "", candidates: [] } }); });
  const updates: string[] = [];
  const result = await createDeviceHelperClient(win).capture("https://site.example/p", { onUpdate: (u) => updates.push(`${u.status}:${u.candidates.length}`) });
  assert.equal(result.status, "needs-interaction");
  assert.equal(win.listeners.size, 1, "still listening for the update");
  reply({ type: "capture.update", payload: { sessionId: "s2", status: "ready", candidates: [candidate] } });
  assert.deepEqual(updates, ["ready:1"]);
  assert.equal(win.listeners.size, 0, "stops listening after the final update");
});

test("capture errors from the helper become DeviceHelperError", async () => {
  const win = fakeWindow((m, reply) => reply({ type: "capture.start.result", payload: { ok: false, error: "The device helper does not capture from this site." } }));
  await assert.rejects(createDeviceHelperClient(win).capture("https://www.youtube.com/watch?v=1"), (error: unknown) => error instanceof DeviceHelperError && /does not capture/.test(error.message));
  assert.equal(win.listeners.size, 0);
});

test("download relays progress and resolves with the saved files", async () => {
  const win = fakeWindow((m, reply) => {
    assert.equal(m.type, "capture.download");
    assert.deepEqual(m.payload, { sessionId: "s1", candidateId: "c1", title: "Clip", audioOnly: true, maxHeight: undefined });
    reply({ type: "capture.progress", payload: { status: "downloading", progress: 0.4 } });
    reply({ type: "capture.progress", payload: { status: "saving", progress: 0.98 } });
    reply({ type: "capture.download.result", payload: { ok: true, files: [{ filename: "Clip.ts", bytes: 10 }], note: "Saved as published." } });
  });
  const seen: number[] = [];
  const result = await createDeviceHelperClient(win).download("s1", "c1", { title: "Clip", audioOnly: true, onProgress: (p) => seen.push(p.progress ?? 0) });
  assert.deepEqual(seen, [0.4, 0.98]);
  assert.deepEqual(result, { files: [{ filename: "Clip.ts", bytes: 10 }], note: "Saved as published." });
});

test("messages from another window, another origin or another sender are ignored", async () => {
  const win = fakeWindow((m, reply) => {
    reply({ type: "capture.start.result", payload: { ok: true, sessionId: "evil", status: "ready", candidates: [] } }, { origin: "https://evil.example" });
    reply({ type: "capture.start.result", payload: { ok: true, sessionId: "evil", status: "ready", candidates: [] } }, { source: {} });
    reply({ type: "capture.start.result", payload: { ok: true, sessionId: "evil", status: "ready", candidates: [] } }, { envelope: "someone-else" });
    reply({ type: "capture.start.result", payload: { ok: true, sessionId: "real", status: "ready", candidates: [] } });
  });
  assert.equal((await createDeviceHelperClient(win).capture("https://site.example/p")).sessionId, "real");
});

test("aborting a capture rejects with AbortError and stops listening", async () => {
  const win = fakeWindow(() => undefined);
  const controller = new AbortController();
  const pending = createDeviceHelperClient(win).capture("https://site.example/p", { signal: controller.signal });
  queueMicrotask(() => controller.abort());
  await assert.rejects(pending, (error: Error) => error.name === "AbortError");
  assert.equal(win.listeners.size, 0);
});

test("an automatic capture asks the helper not to wait for a person, and capped", async () => {
  const win = fakeWindow((m, reply) => {
    assert.equal(m.type, "capture.start");
    assert.deepEqual(m.payload, { url: "https://site.example/a", title: "A", interactive: false, maxWaitMs: 8000 });
    reply({ type: "capture.start.result", payload: { ok: true, sessionId: "s2", status: "none", title: "A", candidates: [] } });
  });
  const result = await createDeviceHelperClient(win).capture("https://site.example/a", { title: "A", interactive: false, maxWaitMs: 8000 });
  assert.equal(result.status, "none");
  assert.equal(win.listeners.size, 0);
});

test("downloadLink saves a media link with progress, and the reply carries only file names and sizes", async () => {
  const win = fakeWindow((m, reply) => {
    assert.equal(m.type, "direct.download");
    assert.deepEqual(m.payload, { url: "https://cdn.example/a.mp4", title: "A" });
    reply({ type: "capture.progress", payload: { status: "downloading", progress: 0.4, received: 4, total: 10 } });
    reply({ type: "direct.download.result", payload: { ok: true, files: [{ filename: "A.mp4", bytes: 10 }] } });
  });
  const seen: unknown[] = [];
  const saved = await createDeviceHelperClient(win).downloadLink("https://cdn.example/a.mp4", { title: "A", onProgress: (p) => seen.push(p) });
  assert.deepEqual(saved, { files: [{ filename: "A.mp4", bytes: 10 }], note: undefined });
  assert.deepEqual(seen, [{ status: "downloading", progress: 0.4, received: 4, total: 10 }]);
});

test("downloadLink rejects with the helper's reason when it cannot save the link", async () => {
  const win = fakeWindow((m, reply) => reply({ type: "direct.download.result", payload: { ok: false, error: "This link is not a media file the helper can save directly." } }));
  await assert.rejects(createDeviceHelperClient(win).downloadLink("https://x.example/page"), (e: Error) => e instanceof DeviceHelperError && /not a media file/.test(e.message));
});
