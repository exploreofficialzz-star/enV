import assert from "node:assert/strict";
import test from "node:test";
import { MediaJobController, chooseMediaRuntime, detectMediaRuntimes } from "./media-runtime.ts";

const adapter = {
  kind: "browser" as const,
  canHandle: () => true,
  execute: async (_request: unknown, _signal: AbortSignal, onProgress: (value: number) => void) => { onProgress(100); return new Blob(["ok"], { type: "text/plain" }); },
};

const installDomGlobals = () => Object.defineProperties(globalThis, {
  window: { value: {}, configurable: true },
  document: { value: {}, configurable: true },
});

test("media runtime chooses an available browser adapter", async () => {
  installDomGlobals();
  assert.equal(await chooseMediaRuntime({ id: "x", toolId: "test", operation: "noop" }, [adapter]), "browser");
});

test("server media runtime uses the same-origin gateway without a public processor URL", async () => {
  installDomGlobals();
  const serverAdapter = {
    kind: "server" as const,
    canHandle: (request: { operation: string }) => request.operation.startsWith("server-media:"),
    execute: async (_request: unknown, _signal: AbortSignal, onProgress: (value: number) => void) => {
      onProgress(100);
      return new Blob(["processed"], { type: "video/mp4" });
    },
  };

  const serverRuntime = detectMediaRuntimes().find((runtime) => runtime.kind === "server");
  assert.equal(serverRuntime?.available, true);
  assert.match(serverRuntime?.reason ?? "", /same-origin media gateway/i);
  assert.equal(
    await chooseMediaRuntime({ id: "x", toolId: "video-to-mp4", operation: "server-media:video-to-mp4" }, [serverAdapter]),
    "server",
  );

  const controller = new MediaJobController([serverAdapter]);
  const result = await controller.run({ toolId: "video-to-mp4", operation: "server-media:video-to-mp4" });
  assert.equal(result.runtime, "server");
  assert.equal(result.blob.type, "video/mp4");
  assert.equal(controller.get(result.id)?.status, "completed");
});

test("runtime selection skips adapters that cannot handle the requested operation", async () => {
  installDomGlobals();
  const unsupportedBrowserAdapter = { ...adapter, canHandle: () => false };
  const serverAdapter = {
    kind: "server" as const,
    canHandle: () => true,
    execute: async () => new Blob(["ok"]),
  };

  assert.equal(
    await chooseMediaRuntime({ id: "x", toolId: "test", operation: "server-media:video-to-mp4" }, [unsupportedBrowserAdapter, serverAdapter]),
    "server",
  );
});

test("media job controller records browser completion", async () => {
  installDomGlobals();
  const controller = new MediaJobController([adapter]);
  const result = await controller.run({ toolId: "test", operation: "noop" });
  assert.equal(result.runtime, "browser");
  assert.equal(controller.get(result.id)?.status, "completed");
});
