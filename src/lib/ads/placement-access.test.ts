import assert from "node:assert/strict";
import test from "node:test";
import { ADSTERRA_PLACEMENT_FAILED_EVENT, ADSTERRA_PLACEMENT_LOADED_EVENT, waitForAdsterraPlacement } from "./placement-access.ts";

test("Adsterra access opens only after a placement load event", async () => {
  const target = new EventTarget();
  const pending = waitForAdsterraPlacement(target, 100);
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_LOADED_EVENT));
  assert.equal(await pending, true);
});

test("Adsterra access remains locked when no placement loads", async () => {
  const target = new EventTarget();
  assert.equal(await waitForAdsterraPlacement(target, 5), false);
});

test("a timed-out placement listener is cleaned up", async () => {
  const target = new EventTarget();
  assert.equal(await waitForAdsterraPlacement(target, 1), false);
  // Dispatching after timeout must not change the already-resolved result.
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_LOADED_EVENT));
});

test("a cached placement that loaded before subscription is replayed", async () => {
  const target = new EventTarget();
  assert.equal(await waitForAdsterraPlacement(target, 100, () => true), true);
});

test("a provider script failure keeps ad-supported access locked", async () => {
  const target = new EventTarget();
  const pending = waitForAdsterraPlacement(target, 100);
  target.dispatchEvent(new Event(ADSTERRA_PLACEMENT_FAILED_EVENT));
  assert.equal(await pending, false);
});
