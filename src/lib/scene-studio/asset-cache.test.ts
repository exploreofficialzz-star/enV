import assert from "node:assert/strict";
import { test } from "node:test";
import { LOW_MEMORY_PHONE_ASSET_PROFILE, ReusableAssetCache } from "./asset-cache.ts";

test("loads lazily and deduplicates concurrent requests", async () => {
  const calls: string[] = [];
  let resolveLoad!: (bytes: Uint8Array) => void;
  const cache = new ReusableAssetCache(async (name) => {
    calls.push(name);
    return new Promise<Uint8Array>((resolve) => { resolveLoad = resolve; });
  });
  const a = cache.acquire("library/boy");
  const b = cache.acquire("library/boy");
  await Promise.resolve();
  assert.deepEqual(calls, ["library/boy"]);
  resolveLoad(new Uint8Array([1, 2, 3]));
  const [left, right] = await Promise.all([a, b]);
  assert.ok(left && right);
  assert.strictEqual(left!.bytes, right!.bytes);
  assert.equal(cache.stats().activeLeases, 2);
  left!.release();
  right!.release();
  assert.equal(cache.stats().activeLeases, 0);
});

test("does not evict an asset while a decoder holds a lease", async () => {
  const cache = new ReusableAssetCache(async (name) => new Uint8Array(name === "a" ? 6 : 4), { maxBytes: 8, maxEntries: 2 });
  const held = await cache.acquire("a");
  assert.ok(held);
  const other = await cache.acquire("b");
  assert.ok(other);
  assert.deepEqual(cache.stats().names, ["a", "b"]);
  other!.release();
  held!.release();
  assert.deepEqual(cache.stats().names, ["a"]);
});

test("evicts released entries by oldest use, with name-independent insertion order", async () => {
  const cache = new ReusableAssetCache(async (name) => new Uint8Array(name === "first" ? 4 : 2), { maxBytes: 4, maxEntries: 3 });
  const first = await cache.acquire("first");
  first!.release();
  const second = await cache.acquire("second");
  second!.release();
  assert.deepEqual(cache.stats().names, ["second"]);
  assert.equal(cache.stats().bytes, 2);
});

test("missing assets are retryable and the phone profile stays bounded", async () => {
  let available = false;
  let calls = 0;
  const cache = new ReusableAssetCache(async () => {
    calls += 1;
    return available ? new Uint8Array([7]) : null;
  }, LOW_MEMORY_PHONE_ASSET_PROFILE);
  assert.equal(await cache.get("missing"), null);
  available = true;
  assert.deepEqual(await cache.get("missing"), new Uint8Array([7]));
  assert.equal(calls, 2);
  assert.equal(cache.profile.maxBytes, 64 * 1024 * 1024);
  assert.equal(cache.profile.maxEntries, 8);
});
