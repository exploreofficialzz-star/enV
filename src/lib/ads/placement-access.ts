export const ADSTERRA_PLACEMENT_LOADED_EVENT = "env:adsterra-placement-loaded";
export const ADSTERRA_PLACEMENT_FAILED_EVENT = "env:adsterra-placement-failed";
export const ADSTERRA_ACCESS_LOAD_TIMEOUT_MS = 20_000;

/** Require a real, visible iframe inside an enV-owned Adsterra placement. */
export function hasVisibleAdsterraPlacement(documentRef: Document = document): boolean {
  const view = documentRef.defaultView;
  if (!view) return false;

  return Array.from(documentRef.querySelectorAll<HTMLElement>("[data-adsterra-placement]")).some((placement) => {
    return Array.from(placement.querySelectorAll<HTMLIFrameElement>("iframe")).some((frame) => {
      if (!frame.isConnected || !frame.getAttribute("src")) return false;
      let element: HTMLElement | null = frame;
      while (element && placement.contains(element)) {
        const style = view.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
        element = element.parentElement;
      }
      const rect = frame.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1;
    });
  });
}

/** Wait until the provider inserts a visible frame in the actual placement slot. */
export function waitForVisibleAdsterraFrame(
  slot: HTMLElement,
  timeoutMs = 5_000,
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(check);
    const finish = (visible: boolean) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      observer?.disconnect();
      resolve(visible);
    };
    function check() {
      const frame = slot.querySelector<HTMLIFrameElement>("iframe");
      if (!frame || !frame.isConnected || !frame.getAttribute("src")) return;
      const view = slot.ownerDocument.defaultView;
      if (!view) return;
      let element: HTMLElement | null = frame;
      while (element && slot.contains(element)) {
        const style = view.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return;
        element = element.parentElement;
      }
      const rect = frame.getBoundingClientRect();
      if (rect.width > 1 && rect.height > 1) finish(true);
    }
    observer?.observe(slot, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "src", "width", "height"],
    });
    timer = setTimeout(() => finish(false), Math.max(0, timeoutMs));
    check();
  });
}

/**
 * Wait for a placement script to load and for enV to observe its visible frame.
 * A blocked script, hidden iframe, missing frame, or timeout fails closed.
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
    const onLoaded = () => finish(isAlreadyLoaded());
    // A single placement can be blocked while another placement on the page still loads.
    const onFailed = () => { if (isAlreadyLoaded()) finish(true); };
    target.addEventListener(ADSTERRA_PLACEMENT_LOADED_EVENT, onLoaded, { once: true });
    target.addEventListener(ADSTERRA_PLACEMENT_FAILED_EVENT, onFailed, { once: true });
    if (isAlreadyLoaded()) { finish(true); return; }
    timeout = setTimeout(() => finish(isAlreadyLoaded()), Math.max(0, timeoutMs));
  });
}
