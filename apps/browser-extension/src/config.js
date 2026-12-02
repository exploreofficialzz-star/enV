/** Which pages may talk to the helper, and the development switch used by the automated tests. */
export const ENV_ORIGIN = /^https:\/\/(?:[a-z0-9-]+\.)*envtools\.store$/i;
const DEV_ORIGIN = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i;

export async function devMode() {
  try { return Boolean((await chrome.storage.local.get("devMode")).devMode); } catch { return false; }
}

export async function isTrustedOrigin(origin) {
  if (ENV_ORIGIN.test(origin)) return true;
  return DEV_ORIGIN.test(origin) && (await devMode());
}

/** Capture timings. Automated tests shorten them through chrome.storage.local; people never see this. */
export async function captureTimings() {
  const defaults = { waitMs: 20_000, quietMs: 3_000, minMs: 1_500, interactiveMs: 3 * 60_000 };
  try {
    const stored = (await chrome.storage.local.get("devTimings")).devTimings;
    return stored && (await devMode()) ? { ...defaults, ...stored } : defaults;
  } catch { return defaults; }
}
