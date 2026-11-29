export const ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY = "env.ads.token-first-fallback.v1";
export const ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT = "env:adsterra-token-fallback-changed";

export function getAdsterraTokenFallback(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY) !== "false";
  } catch {
    return true;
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
