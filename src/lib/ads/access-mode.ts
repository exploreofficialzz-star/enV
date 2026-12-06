export const ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY = "env.ads.token-first-fallback.v1";
export const ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT = "env:adsterra-token-fallback-changed";

export type AdsterraAccessPolicy = {
  providerEnabled: boolean;
  toolEligible: boolean;
  consentGranted: boolean;
  online: boolean;
  authPending: boolean;
  authError: boolean;
  authenticated: boolean;
  adsPreferenceEnabled: boolean;
};

/** Ads are visible only after consent and a verified account state. Signed-in
 * users must explicitly opt into ads; guests can use the ad-supported path.
 */
export function shouldShowAdsterraPlacements(policy: AdsterraAccessPolicy): boolean {
  return policy.providerEnabled &&
    policy.toolEligible &&
    policy.consentGranted &&
    policy.online &&
    !policy.authPending &&
    !policy.authError &&
    (!policy.authenticated || policy.adsPreferenceEnabled);
}

/** A placement load cannot bypass a token reservation that may still succeed.
 * Signed-in users unlock through ads only without a token price or after a
 * confirmed insufficient-balance result and an explicit Settings choice.
 */
export function canUnlockToolWithAdsterra(input: AdsterraAccessPolicy & {
  placementLoaded: boolean;
  tokenAccessAvailable: boolean;
  tokenBalanceInsufficient: boolean;
}): boolean {
  return shouldShowAdsterraPlacements(input) &&
    input.placementLoaded &&
    (!input.authenticated ||
      (input.adsPreferenceEnabled &&
        (!input.tokenAccessAvailable || input.tokenBalanceInsufficient)));
}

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
