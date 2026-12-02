// Runs on enV pages only. Relays a small, fixed set of requests between the page and the helper.
// The page cannot make the helper do anything outside this list, and the helper checks the page's origin again.
const REQUESTS = new Set(["hello", "capture.start", "capture.download", "capture.cancel", "direct.download"]);
const post = (message) => window.postMessage({ source: "env-helper", ...message }, window.location.origin);

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data || data.source !== "env-web" || typeof data.id !== "string" || !REQUESTS.has(data.type)) return;
  try {
    chrome.runtime.sendMessage({ type: `bridge.${data.type}`, id: data.id, payload: data.payload }, (response) => {
      const failed = chrome.runtime.lastError;
      post({ id: data.id, type: `${data.type}.result`, payload: failed ? { ok: false, error: "The enV device helper did not respond." } : response || { ok: false, error: "No response." } });
    });
  } catch {
    post({ id: data.id, type: `${data.type}.result`, payload: { ok: false, error: "The enV device helper was reloaded. Refresh this page." } });
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === "bridge.event" && typeof message.id === "string") post({ id: message.id, type: String(message.eventType), payload: message.payload });
});

post({ id: "announce", type: "ready", payload: { version: chrome.runtime.getManifest().version } });
