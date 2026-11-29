import assert from "node:assert/strict";
import test from "node:test";
import {
  ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT,
  ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY,
  getAdsterraTokenFallback,
  setAdsterraTokenFallback,
  shouldAutoFallbackToAdsterra,
} from "./access-mode.ts";

test("advertising fallback is off until the user explicitly opts in", () => {
  const values = new Map<string, string>();
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
      },
      dispatchEvent: (event: Event) => event.type === ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT,
    },
  });
  try {
    assert.equal(getAdsterraTokenFallback(), false);
    assert.equal(setAdsterraTokenFallback(false), true);
    assert.equal(values.get(ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY), "false");
    assert.equal(getAdsterraTokenFallback(), false);
    assert.equal(setAdsterraTokenFallback(true), true);
    assert.equal(getAdsterraTokenFallback(), true);
  } finally {
    Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
  }
});

test("Adsterra fallback preference fails safely when browser storage is unavailable", () => {
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: () => { throw new Error("storage blocked"); },
        setItem: () => { throw new Error("storage blocked"); },
      },
    },
  });
  try {
    assert.equal(getAdsterraTokenFallback(), false);
    assert.equal(setAdsterraTokenFallback(false), false);
  } finally {
    Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
  }
});


test("automatic Adsterra fallback is limited to confirmed insufficient token balances", () => {
  assert.equal(shouldAutoFallbackToAdsterra("INSUFFICIENT_CREDITS", true, false), true);
  assert.equal(shouldAutoFallbackToAdsterra("INSUFFICIENT_CREDITS", false, false), false);
  assert.equal(shouldAutoFallbackToAdsterra("INSUFFICIENT_CREDITS", true, true), false);
  assert.equal(shouldAutoFallbackToAdsterra("INTERNAL_ERROR", true, false), false);
  assert.equal(shouldAutoFallbackToAdsterra("AUTH_REQUIRED", true, false), false);
  assert.equal(shouldAutoFallbackToAdsterra(undefined, true, false), false);
});
