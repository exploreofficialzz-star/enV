export const ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY = "env.ads.token-first-fallback.v1";
export const ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT = "env:adsterra-token-fallback-changed";

export function getAdsterraTokenFallback(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function shouldAutoFallbackToAdsterra(errorCode: string | undefined, enabled: boolean, tokenOnlyAccess: boolean): boolean {
  return errorCode === "INSUFFICIENT_CREDITS" && enabled && !tokenOnlyAccess;
}

export function setAdsterraTokenFallback(enabled: boolean): boolean {
  if (typeof window === "undefined") return false;
  try {
    const value = enabled ? "true" : "false";
    window.localStorage.setItem(ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY, value);
    if (window.localStorage.getItem(ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY) !== value) return false;
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT));
  return true;
}

/** Signed-in access uses ads only with explicit opt-in: after a balance failure, or when no token price is approved. */
export function shouldUseAdsterraForAccess(
  signedIn: boolean,
  fallbackEnabled: boolean,
  hasApprovedTokenPrice: boolean,
  forceFallback: boolean,
): boolean {
  return !signedIn || (fallbackEnabled && (!hasApprovedTokenPrice || forceFallback));
}
