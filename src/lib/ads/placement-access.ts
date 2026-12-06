export const ADSTERRA_PLACEMENT_LOADED_EVENT = "env:adsterra-placement-loaded";
export const ADSTERRA_PLACEMENT_FAILED_EVENT = "env:adsterra-placement-failed";
export const ADSTERRA_ACCESS_LOAD_TIMEOUT_MS = 15_000;

/** Only publisher-configured placements may satisfy an ad-supported tool gate. */
export const ADSTERRA_ACCESS_PLACEMENT_IDS = [
  "32202120",
  "32202127",
  "32202130",
  "32202131",
] as const;

export function isKnownAdsterraPlacementEvent(event: Event): boolean {
  const detail = (event as CustomEvent<{ placementId?: unknown }>).detail;
  return typeof detail?.placementId === "string" &&
    (ADSTERRA_ACCESS_PLACEMENT_IDS as readonly string[]).includes(detail.placementId);
}

/** A placement-load event is not a verified impression, click or reward. */
export function waitForAdsterraPlacement(
  target: EventTarget,
  timeoutMs = ADSTERRA_ACCESS_LOAD_TIMEOUT_MS,
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout>;

    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      target.removeEventListener(ADSTERRA_PLACEMENT_LOADED_EVENT, onLoaded);
      target.removeEventListener(ADSTERRA_PLACEMENT_FAILED_EVENT, onFailed);
      resolve(loaded);
    };

    const onLoaded = (event: Event) => {
      if (isKnownAdsterraPlacementEvent(event)) finish(true);
    };
    const onFailed = (event: Event) => {
      if (isKnownAdsterraPlacementEvent(event)) finish(false);
    };
    timeout = setTimeout(() => finish(false), Math.max(0, timeoutMs));
    target.addEventListener(ADSTERRA_PLACEMENT_LOADED_EVENT, onLoaded);
    target.addEventListener(ADSTERRA_PLACEMENT_FAILED_EVENT, onFailed);
  });
}
