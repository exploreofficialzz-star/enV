import assert from "node:assert/strict";
import test from "node:test";
import {
  ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT,
  ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY,
  canUnlockToolWithAdsterra,
  shouldShowAdsterraPlacements,
  getAdsterraTokenFallback,
  setAdsterraTokenFallback,
  shouldAutoFallbackToAdsterra,
} from "./access-mode.ts";

test("Adsterra token fallback is disabled until the visitor opts in", () => {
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
    assert.equal(setAdsterraTokenFallback(true), true);
    assert.equal(values.get(ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY), "true");
    assert.equal(getAdsterraTokenFallback(), true);
    assert.equal(setAdsterraTokenFallback(false), true);
    assert.equal(getAdsterraTokenFallback(), false);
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
    assert.equal(setAdsterraTokenFallback(true), false);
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

test("guest access requires consent, reachability, eligibility and resolved authentication", () => {
  const guest = {
    providerEnabled: true, toolEligible: true, consentGranted: true, online: true,
    authPending: false, authError: false, authenticated: false, adsPreferenceEnabled: false,
  };
  assert.equal(shouldShowAdsterraPlacements(guest), true);
  assert.equal(shouldShowAdsterraPlacements({ ...guest, consentGranted: false }), false);
  assert.equal(shouldShowAdsterraPlacements({ ...guest, online: false }), false);
  assert.equal(shouldShowAdsterraPlacements({ ...guest, authPending: true }), false);
  assert.equal(shouldShowAdsterraPlacements({ ...guest, authError: true }), false);
  assert.equal(shouldShowAdsterraPlacements({ ...guest, toolEligible: false }), false);
});

test("signed-in users see no ads by default but may opt into ads alongside token use", () => {
  const signedIn = {
    providerEnabled: true, toolEligible: true, consentGranted: true, online: true,
    authPending: false, authError: false, authenticated: true, adsPreferenceEnabled: false,
  };
  assert.equal(shouldShowAdsterraPlacements(signedIn), false);
  assert.equal(shouldShowAdsterraPlacements({ ...signedIn, adsPreferenceEnabled: true }), true);
});

test("a loaded ad cannot unlock a priced token tool while its reservation may succeed", () => {
  const signedIn = {
    providerEnabled: true, toolEligible: true, consentGranted: true, online: true,
    authPending: false, authError: false, authenticated: true, adsPreferenceEnabled: true,
    placementLoaded: true, tokenAccessAvailable: true, tokenBalanceInsufficient: false,
  };
  assert.equal(canUnlockToolWithAdsterra(signedIn), false);
  assert.equal(canUnlockToolWithAdsterra({ ...signedIn, tokenBalanceInsufficient: true }), true);
  assert.equal(canUnlockToolWithAdsterra({ ...signedIn, adsPreferenceEnabled: false, tokenBalanceInsufficient: true }), false);
  assert.equal(canUnlockToolWithAdsterra({ ...signedIn, tokenAccessAvailable: false }), true);
  assert.equal(canUnlockToolWithAdsterra({ ...signedIn, authError: true, tokenBalanceInsufficient: true }), false);
  assert.equal(canUnlockToolWithAdsterra({ ...signedIn, placementLoaded: false, tokenBalanceInsufficient: true }), false);
});

test("excluded tools and failed account verification never unlock through ads", () => {
  const base = {
    providerEnabled: true, toolEligible: false, consentGranted: true, online: true,
    authPending: false, authError: false, authenticated: false, adsPreferenceEnabled: true,
    placementLoaded: true, tokenAccessAvailable: false, tokenBalanceInsufficient: false,
  };
  assert.equal(canUnlockToolWithAdsterra(base), false);
  assert.equal(canUnlockToolWithAdsterra({ ...base, toolEligible: true, authPending: true }), false);
  assert.equal(canUnlockToolWithAdsterra({ ...base, toolEligible: true, authError: true }), false);
});
