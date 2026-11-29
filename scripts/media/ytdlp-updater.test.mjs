import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { updateYtdlp, startYtdlpAutoUpdate, ytdlpUpgradeArgs, YTDLP_PIP_SPEC } from "./ytdlp-updater.mjs";

function fakeSpawn({ code = 0, error } = {}) {
  return () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    queueMicrotask(() => {
      if (error) { child.emit("error", Object.assign(new Error("x"), { code: error })); return; }
      child.stdout.emit("data", Buffer.from("Successfully installed yt-dlp-2099.1.1\n"));
      child.emit("close", code);
    });
    return child;
  };
}

test("upgrade keeps the EJS challenge solver and curl-cffi extras and targets nightly builds", () => {
  const args = ytdlpUpgradeArgs();
  assert.ok(args.includes("--pre"));
  assert.ok(args.includes("--upgrade"));
  assert.ok(args.includes(YTDLP_PIP_SPEC));
  assert.match(YTDLP_PIP_SPEC, /yt-dlp\[default,curl-cffi\]/);
});

test("a successful upgrade reports ok, a failed one never throws", async () => {
  assert.equal((await updateYtdlp({ spawnFn: fakeSpawn() })).ok, true);
  assert.equal((await updateYtdlp({ spawnFn: fakeSpawn({ code: 1 }) })).ok, false);
  const missing = await updateYtdlp({ spawnFn: fakeSpawn({ error: "ENOENT" }) });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /ENOENT/);
});

test("auto-update is opt-in: disabled means nothing runs", async () => {
  let ran = false;
  const updater = startYtdlpAutoUpdate({ enabled: false, run: async () => { ran = true; return { ok: true }; } });
  assert.equal(ran, false);
  assert.equal((await updater.runNow()).reason, "disabled");
});

test("enabled auto-update runs at start-up, notifies on success and tolerates failure", async () => {
  const updated = [];
  const logs = [];
  let calls = 0;
  const updater = startYtdlpAutoUpdate({
    enabled: true, schedule: () => ({ unref() {} }),
    run: async () => (++calls === 1 ? { ok: true } : { ok: false, reason: "offline" }),
    onUpdated: (r) => updated.push(r),
    log: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
  });
  await updater.runNow().catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(updated.length, 1);
  assert.ok(logs.some((line) => /upgrade finished/.test(line)));
  const second = await updater.runNow();
  assert.equal(second.ok, false);
  assert.ok(logs.some((line) => /skipped: offline/.test(line)));
});