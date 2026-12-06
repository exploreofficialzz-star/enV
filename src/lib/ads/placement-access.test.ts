import assert from "node:assert/strict";
import test from "node:test";
import { ADSTERRA_PLACEMENT_FAILED_EVENT, ADSTERRA_PLACEMENT_LOADED_EVENT, waitForAdsterraPlacement } from "./placement-access.ts";

test("Adsterra access opens only after a placement load event", async () => {
  const target = new EventTarget();
  const pending = waitForAdsterraPlacement(target, 100);
  target.dispatchEvent(new CustomEvent(ADSTERRA_PLACEMENT_LOADED_EVENT, { detail: { placementId: "32202127" } }));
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

test("unknown placement IDs cannot unlock an ad-supported tool", async () => {
  const target = new EventTarget();
  const pending = waitForAdsterraPlacement(target, 5);
  target.dispatchEvent(new CustomEvent(ADSTERRA_PLACEMENT_LOADED_EVENT, { detail: { placementId: "unknown" } }));
  assert.equal(await pending, false);
});

test("a failed known placement is not a successful access load", async () => {
  const target = new EventTarget();
  const pending = waitForAdsterraPlacement(target, 100);
  target.dispatchEvent(new CustomEvent(ADSTERRA_PLACEMENT_FAILED_EVENT, { detail: { placementId: "32202120" } }));
  assert.equal(await pending, false);
});
