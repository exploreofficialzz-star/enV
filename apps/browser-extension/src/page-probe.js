// Injected only into a page that enV asked the helper to open (capture session). Starts muted playback so the
// page requests its media, and reports plain file sources found in the page. It reads nothing else.
(() => {
  if (globalThis.__envProbe) return;
  globalThis.__envProbe = true;
  const PLAY_BUTTONS = [".vjs-big-play-button", "button[aria-label*='play' i]", "[class*='play-button' i]", "[class*='PlayButton']", ".jw-icon-display", ".plyr__control--overlaid", "[data-testid*='play' i]"];
  const start = () => {
    for (const media of document.querySelectorAll("video, audio")) {
      try { media.muted = true; const p = media.play(); if (p && p.catch) p.catch(() => undefined); } catch { /* ignore */ }
    }
    for (const selector of PLAY_BUTTONS) {
      const el = document.querySelector(selector);
      if (el && el.offsetParent !== null) { try { el.click(); } catch { /* ignore */ } break; }
    }
  };
  const report = () => {
    const urls = new Set();
    for (const el of document.querySelectorAll("video[src], audio[src], source[src]")) {
      const src = el.currentSrc || el.src;
      if (src && /^https?:/i.test(src)) urls.add(src);
    }
    if (urls.size) chrome.runtime.sendMessage({ type: "probe.sources", urls: [...urls], title: document.title }).catch?.(() => undefined);
  };
  start(); report();
  setTimeout(() => { start(); report(); }, 1500);
  setTimeout(() => { start(); report(); }, 4000);
})();
