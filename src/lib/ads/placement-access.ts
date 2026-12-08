export const ADSTERRA_PLACEMENT_LOADED_EVENT = "env:adsterra-placement-loaded";
export const ADSTERRA_PLACEMENT_FAILED_EVENT = "env:adsterra-placement-failed";
export const ADSTERRA_ACCESS_LOAD_TIMEOUT_MS = 15_000;

/**
 * Wait for a placement script to load before unlocking ad-supported access.
 * Replays cached loads and fails closed on script errors or timeout. A load
 * signal is not a verified impression or rewarded-view completion.
 */
export function waitForAdsterraPlacement(
  target: EventTarget,
  timeoutMs = ADSTERRA_ACCESS_LOAD_TIMEOUT_MS,
  isAlreadyLoaded: () => boolean = () => false,
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      if (timeout !== null) clearTimeout(timeout);
      target.removeEventListener(ADSTERRA_PLACEMENT_LOADED_EVENT, onLoaded);
      target.removeEventListener(ADSTERRA_PLACEMENT_FAILED_EVENT, onFailed);
      resolve(loaded);
    };
    const onLoaded = () => finish(true);
    const onFailed = () => finish(false);
    target.addEventListener(ADSTERRA_PLACEMENT_LOADED_EVENT, onLoaded, { once: true });
    target.addEventListener(ADSTERRA_PLACEMENT_FAILED_EVENT, onFailed, { once: true });
    if (isAlreadyLoaded()) { finish(true); return; }
    timeout = setTimeout(() => finish(false), Math.max(0, timeoutMs));
  });
}
