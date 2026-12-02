// enV device helper: background service worker.
//
// It watches the media requests a page makes in this browser, lists what could be saved, and saves it with the
// person's own connection and sign-ins. Nothing is uploaded anywhere. Two kinds of caller can talk to it:
//   - the helper's own popup (any tab the person is looking at), and
//   - enV web pages (https://envtools.store), through bridge.js, which may ask it to open a public page,
//     list what was found there, and save one of the findings. enV never receives the media links or the bytes.
import { classifyResponse, candidateKey, rankCandidates, candidateLabel, humanSize, suggestFilename, isSafeCaptureTarget, isExcludedHost, hostOf } from "./capture-core.js";
import { parseHls, chooseVariant, variantNeedsSeparateAudio, containerFor } from "./hls.js";
import { isTrustedOrigin, devMode, captureTimings } from "./config.js";

const VERSION = chrome.runtime.getManifest().version;
const POPUP_URL = chrome.runtime.getURL("src/popup.html");
const OFFSCREEN_URL = chrome.runtime.getURL("src/offscreen.html");
const MAX_CANDIDATES_PER_TAB = 14;
const MAX_HLS_BYTES = 2 * 1024 ** 3;
const RULE_REFERER = 1001;
const RULE_ORIGIN = 1002;

// ---------------------------------------------------------------------------------------------------------------
// State. The worker can be stopped at any time, so everything that matters is mirrored into storage.session.
// ---------------------------------------------------------------------------------------------------------------
const tabs = new Map(); // tabId -> { pageUrl, title, candidates: [], lastAddedAt }
const sessions = new Map(); // sessionId -> capture session (see captureStart)
const jobs = new Map(); // jobId -> { id, label, status, progress, ... }
const jobListeners = new Map(); // jobId -> callback (never persisted)
const inspections = new Map(); // candidate key -> the look inside its playlist that is still running
const pendingOffscreen = new Map(); // jobId -> { resolve, reject, onProgress }
let loadPromise;

function load() {
  loadPromise ||= (async () => {
    try {
      const data = await chrome.storage.session.get(["tabs", "sessions", "jobs"]);
      for (const [key, value] of Object.entries(data.tabs || {})) tabs.set(Number(key), value);
      for (const [key, value] of Object.entries(data.sessions || {})) sessions.set(key, value);
      for (const [key, value] of Object.entries(data.jobs || {})) jobs.set(key, value);
    } catch { /* storage.session is a convenience; the worker still works from memory */ }
  })();
  return loadPromise;
}

let persistQueued = false;
function persist() {
  if (persistQueued) return;
  persistQueued = true;
  queueMicrotask(async () => {
    persistQueued = false;
    try {
      await chrome.storage.session.set({
        tabs: Object.fromEntries(tabs),
        sessions: Object.fromEntries(sessions),
        jobs: Object.fromEntries([...jobs].slice(-12)),
      });
    } catch { /* ignore */ }
  });
}

const randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const shortHash = (text) => { let h = 5381; for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0; return h.toString(36); };

function tabRecord(tabId) {
  let record = tabs.get(tabId);
  if (!record) { record = { pageUrl: "", title: "", candidates: [], lastAddedAt: 0 }; tabs.set(tabId, record); }
  return record;
}

// ---------------------------------------------------------------------------------------------------------------
// Sniffing
// ---------------------------------------------------------------------------------------------------------------
function header(details, name) {
  const found = (details.responseHeaders || []).find((h) => h.name.toLowerCase() === name);
  return found?.value || "";
}

chrome.webRequest.onHeadersReceived.addListener(
  (details) => { if (details.tabId >= 0) handleResponse(details).catch(() => undefined); },
  { urls: ["http://*/*", "https://*/*"], types: ["media", "xmlhttprequest", "other", "main_frame"] },
  ["responseHeaders"],
);

async function handleResponse(details) {
  const found = classifyResponse({
    url: details.url, status: details.statusCode,
    contentType: header(details, "content-type"), contentLength: header(details, "content-length"), contentRange: header(details, "content-range"),
  });
  if (!found) return;
  await load();
  await addCandidate(details.tabId, { ...found, url: details.url });
}

async function addCandidate(tabId, found) {
  const record = tabRecord(tabId);
  if (!record.pageUrl) {
    try { const tab = await chrome.tabs.get(tabId); record.pageUrl = tab.url || ""; record.title = tab.title || ""; } catch { /* the tab is gone */ }
  }
  // Pages on excluded sites are never listed, whatever host their media comes from.
  if (isExcludedHost(hostOf(record.pageUrl))) return undefined;
  const key = candidateKey(found);
  const existing = record.candidates.find((c) => c.key === key);
  if (existing) {
    if (found.size && (!existing.size || found.size > existing.size)) existing.size = found.size;
    existing.url = found.url; // the newest signed link is the one most likely to still work
    existing.seenAt = Date.now();
    persist();
    return existing;
  }
  const candidate = { id: shortHash(key), key, url: found.url, kind: found.kind, mediaType: found.mediaType, mime: found.mime, ext: found.ext, size: found.size, seenAt: Date.now() };
  record.candidates.push(candidate);
  record.candidates = rankCandidates(record.candidates).slice(0, MAX_CANDIDATES_PER_TAB);
  record.lastAddedAt = Date.now();
  persist();
  updateBadge(tabId);
  if (candidate.kind === "hls") {
    const inspection = inspectHls(tabId, candidate).catch(() => undefined).finally(() => inspections.delete(candidate.key));
    inspections.set(candidate.key, inspection);
  }
  return candidate;
}

/** Looks inside an HLS playlist once, so the list can say "up to 1080p, 12 min", hide the per-quality playlists of a
 *  master playlist, and flag streams that cannot be saved (live, protected). */
async function inspectHls(tabId, candidate) {
  const record = tabs.get(tabId);
  const release = await acquireHeaders(originOf(record?.pageUrl) || originOf(candidate.url));
  try {
    const response = await fetch(candidate.url, { credentials: "include", signal: AbortSignal.timeout(8000) });
    if (!response.ok) return;
    const text = (await response.text()).slice(0, 2_000_000);
    const parsed = parseHls(text, response.url || candidate.url);
    if (parsed.type === "master") {
      candidate.role = "master";
      candidate.maxHeight = Math.max(0, ...parsed.variants.map((v) => v.height || 0)) || undefined;
      candidate.children = [...parsed.variants.map((v) => v.url), ...parsed.audio.map((a) => a.url).filter(Boolean)].map((u) => candidateKey({ kind: "hls", url: u }));
      // What saving the best quality would produce, so a caller can tell whether it is the file it wants.
      const best = chooseVariant(parsed.variants);
      if (best) {
        candidate.separateAudio = variantNeedsSeparateAudio(best, parsed.audio);
        try {
          const variantResponse = await fetch(best.url, { credentials: "include", signal: AbortSignal.timeout(8000) });
          if (variantResponse.ok) {
            const media = parseHls((await variantResponse.text()).slice(0, 2_000_000), variantResponse.url || best.url);
            if (media.type === "media") {
              candidate.output = containerFor(media);
              if (media.live) candidate.disabled = "This is a live stream. Live streams can only be saved after they end.";
              else if (media.drm) candidate.disabled = "This stream is protected, so it cannot be saved.";
            }
          }
        } catch { /* the output stays unknown, which callers treat as "not sure" */ }
      }
    } else {
      candidate.role = "media";
      candidate.output = containerFor(parsed);
      candidate.separateAudio = false;
      candidate.duration = Math.round(parsed.duration || 0) || undefined;
      if (parsed.live) candidate.disabled = "This is a live stream. Live streams can only be saved after they end.";
      else if (parsed.drm) candidate.disabled = "This stream is protected, so it cannot be saved.";
    }
    persist();
  } finally { release(); }
}

function visibleCandidates(record) {
  if (!record) return [];
  const hidden = new Set(record.candidates.flatMap((c) => c.children || []));
  return rankCandidates(record.candidates.filter((c) => !hidden.has(c.key)));
}

function publicCandidate(c) {
  const bits = [];
  if (c.kind === "hls" && c.maxHeight) bits.push(`up to ${c.maxHeight}p`);
  if (c.duration) bits.push(formatDuration(c.duration));
  if (c.size) bits.push(humanSize(c.size));
  return {
    id: c.id, kind: c.kind, mediaType: c.mediaType, ext: c.ext, host: hostOf(c.url),
    label: candidateLabel(c), detail: bits.join(" · "), size: c.size, disabled: c.kind === "dash" ? "DASH streams are not supported yet." : c.disabled,
    // What a save would produce: the file's own type for plain files, the assembled container for streams.
    output: c.kind === "direct" ? c.ext : c.output, separateAudio: c.kind === "hls" ? c.separateAudio : false,
  };
}

function formatDuration(seconds) {
  const s = Math.round(seconds); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

function updateBadge(tabId) {
  const n = visibleCandidates(tabs.get(tabId)).filter((c) => !c.disabled && c.kind !== "dash").length;
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#2563eb" }).catch(() => undefined);
  chrome.action.setBadgeText({ tabId, text: n ? String(n) : "" }).catch(() => undefined);
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  load().then(() => {
    // A new page in the tab starts a new list. Same-page updates (title, loading spinner) keep it.
    if (change.url && tabs.has(tabId) && change.url !== tabs.get(tabId).pageUrl) {
      const record = tabs.get(tabId);
      record.candidates = []; record.pageUrl = change.url; record.lastAddedAt = 0;
      updateBadge(tabId); persist();
    }
    const record = tabs.get(tabId);
    if (record) { if (tab.url) record.pageUrl = tab.url; if (tab.title) record.title = tab.title; }
  }).catch(() => undefined);
});
chrome.tabs.onRemoved.addListener((tabId) => { load().then(() => { tabs.delete(tabId); persist(); }).catch(() => undefined); });

// ---------------------------------------------------------------------------------------------------------------
// Request headers. Many sites only serve media to requests that look like they come from their own page.
// One rule set at a time; callers that need the same page's headers share it.
// ---------------------------------------------------------------------------------------------------------------
const originOf = (url) => { try { return new URL(url).origin; } catch { return ""; } };
const headerLock = { origin: "", count: 0, waiters: [], chain: Promise.resolve() };

function acquireHeaders(origin) {
  const run = async () => {
    while (headerLock.count > 0 && headerLock.origin !== origin) await new Promise((resolve) => headerLock.waiters.push(resolve));
    if (headerLock.count === 0) await installHeaderRules(origin);
    headerLock.origin = origin; headerLock.count += 1;
    let released = false;
    return () => {
      if (released) return; released = true;
      headerLock.count -= 1;
      if (headerLock.count === 0) {
        headerLock.origin = "";
        const waiters = headerLock.waiters.splice(0);
        removeHeaderRules().catch(() => undefined).then(() => waiters.forEach((wake) => wake()));
      }
    };
  };
  const result = headerLock.chain.then(run, run);
  headerLock.chain = result.then(() => undefined, () => undefined);
  return result;
}

async function installHeaderRules(origin) {
  if (!origin) { await removeHeaderRules(); return; }
  const common = { tabIds: [-1] };
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_REFERER, RULE_ORIGIN],
    addRules: [
      { id: RULE_REFERER, priority: 1, action: { type: "modifyHeaders", requestHeaders: [{ header: "referer", operation: "set", value: `${origin}/` }] }, condition: { ...common, resourceTypes: ["xmlhttprequest", "media", "other"] } },
      { id: RULE_ORIGIN, priority: 1, action: { type: "modifyHeaders", requestHeaders: [{ header: "origin", operation: "set", value: origin }] }, condition: { ...common, resourceTypes: ["xmlhttprequest"] } },
    ],
  });
}
async function removeHeaderRules() { await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE_REFERER, RULE_ORIGIN] }); }

chrome.runtime.onInstalled.addListener(() => { removeHeaderRules().catch(() => undefined); });
chrome.runtime.onStartup.addListener(() => { removeHeaderRules().catch(() => undefined); });

// ---------------------------------------------------------------------------------------------------------------
// Downloading
// ---------------------------------------------------------------------------------------------------------------
const DOWNLOAD_ERRORS = {
  SERVER_FORBIDDEN: "The site refused the download. The link may have expired or may need you to be signed in. Open the video, press play, and try again.",
  SERVER_UNAUTHORIZED: "The site asked for a sign-in. Sign in to the site in this browser and try again.",
  SERVER_BAD_CONTENT: "The site no longer has this file.",
  NETWORK_FAILED: "The connection dropped while downloading.", NETWORK_TIMEOUT: "The connection timed out while downloading.", NETWORK_DISCONNECTED: "You went offline while downloading.",
  FILE_NO_SPACE: "There is not enough free disk space to save this file.", FILE_ACCESS_DENIED: "The file could not be written to your Downloads folder.",
  USER_CANCELED: "Download cancelled.",
};

function updateJob(job, patch) {
  Object.assign(job, patch);
  persist();
  chrome.runtime.sendMessage({ type: "job.update", job: { ...job } }).catch(() => undefined);
  jobListeners.get(job.id)?.({ ...job });
}

async function waitForDownload(job, downloadId, { fromPercent = 0, spanPercent = 1 } = {}) {
  for (;;) {
    const [item] = await chrome.downloads.search({ id: downloadId });
    if (!item) throw new Error("The download disappeared.");
    if (item.state === "complete") return item;
    if (item.state === "interrupted") throw new Error(DOWNLOAD_ERRORS[item.error] || `The download was interrupted (${item.error || "unknown reason"}).`);
    const total = item.totalBytes > 0 ? item.totalBytes : 0;
    if (total) updateJob(job, { status: "downloading", progress: fromPercent + spanPercent * Math.min(0.99, item.bytesReceived / total), received: item.bytesReceived, total });
    else updateJob(job, { status: "downloading", received: item.bytesReceived });
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

/** Asks for one byte, with or without the page's headers, to learn how the site treats this request. */
async function probeStatus(url, origin) {
  const release = await acquireHeaders(origin);
  const stop = new AbortController();
  try {
    const response = await fetch(url, { headers: { Range: "bytes=0-0" }, credentials: "include", signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8000)]) });
    stop.abort();
    return response.status;
  } catch { return 0; } finally { release(); }
}

async function downloadDirect(job, candidate, { name, title, origin }) {
  // chrome.downloads streams straight to disk but cannot send a Referer. When the site only serves the file with one
  // (a plain request is refused, one with the page's headers works), fetch it with the page's headers instead.
  const plain = await probeStatus(candidate.url, "");
  if (plain === 401 || plain === 403) {
    const withPage = origin ? await probeStatus(candidate.url, origin) : 0;
    if (withPage === 200 || withPage === 206) return downloadDirectViaPage(job, candidate, { title, origin });
    throw new Error(DOWNLOAD_ERRORS[plain === 401 ? "SERVER_UNAUTHORIZED" : "SERVER_FORBIDDEN"]);
  }
  const release = await acquireHeaders(origin);
  let downloadId;
  try {
    downloadId = await chrome.downloads.download({ url: candidate.url, filename: name, conflictAction: "uniquify", saveAs: false });
    // The request headers only matter while the request is being made.
    for (let i = 0; i < 150; i += 1) {
      const [item] = await chrome.downloads.search({ id: downloadId });
      if (!item || item.state !== "in_progress" || item.bytesReceived > 0 || item.totalBytes > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } finally { release(); }
  const item = await waitForDownload(job, downloadId);
  return [{ filename: item.filename.split(/[\\/]/).pop(), bytes: item.fileSize || item.totalBytes || 0 }];
}

async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts?.({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (existing && existing.length) return;
  try {
    await chrome.offscreen.createDocument({ url: "src/offscreen.html", reasons: ["BLOBS"], justification: "Assemble the pieces of a stream into one file on this device." });
  } catch (error) {
    if (!/single offscreen|already exists/i.test(String(error?.message))) throw error;
  }
}

function runOffscreen(job, payload) {
  return new Promise((resolve, reject) => {
    pendingOffscreen.set(job.id, {
      resolve, reject,
      onProgress: (p) => updateJob(job, { status: "downloading", progress: p.total ? Math.min(0.97, p.done / p.total) : 0, received: p.bytes }),
    });
    chrome.runtime.sendMessage({ target: "offscreen", type: "job.start", jobId: job.id, ...payload }).catch((error) => { pendingOffscreen.delete(job.id); reject(error); });
  });
}

async function downloadHls(job, candidate, { title, audioOnly, maxHeight, origin }) {
  await ensureOffscreen();
  const release = await acquireHeaders(origin);
  let outputs;
  try { outputs = await runOffscreen(job, { action: "hls", url: candidate.url, audioOnly: Boolean(audioOnly), maxHeight, maxBytes: MAX_HLS_BYTES }); } finally { release(); }
  return saveOutputs(job, outputs, title);
}

/** The file is fetched here, with the page's Referer and Origin, and joined in memory, because chrome.downloads cannot send those headers. */
async function downloadDirectViaPage(job, candidate, { title, origin }) {
  await ensureOffscreen();
  const release = await acquireHeaders(origin);
  let outputs;
  try { outputs = await runOffscreen(job, { action: "file", url: candidate.url, ext: candidate.ext, maxBytes: MAX_HLS_BYTES }); } finally { release(); }
  return saveOutputs(job, outputs, title);
}

async function saveOutputs(job, outputs, title) {
  updateJob(job, { status: "saving", progress: 0.98 });
  const files = [];
  try {
    for (const out of outputs) {
      const suffix = out.role === "audio" && outputs.length > 1 ? " (audio)" : "";
      const base = suggestFilename(title, "", "enV-media");
      const name = `${base}${suffix}.${out.ext}`;
      const downloadId = await chrome.downloads.download({ url: out.blobUrl, filename: name, conflictAction: "uniquify", saveAs: false });
      const item = await waitForDownload(job, downloadId, { fromPercent: 0.98, spanPercent: 0.02 });
      files.push({ filename: item.filename.split(/[\\/]/).pop(), bytes: out.bytes });
    }
  } finally {
    for (const out of outputs) chrome.runtime.sendMessage({ target: "offscreen", type: "blob.release", blobUrl: out.blobUrl }).catch(() => undefined);
  }
  if (outputs.length > 1) job.note = "This stream keeps its sound in a separate file, so enV saved the video and the audio as two files.";
  return files;
}

async function startJob({ candidate, title, audioOnly, maxHeight, referer, onUpdate }) {
  await load();
  const job = { id: randomId(), label: title || hostOf(candidate.url), kind: candidate.kind, status: "starting", progress: 0 };
  jobs.set(job.id, job);
  if (onUpdate) jobListeners.set(job.id, onUpdate);
  updateJob(job, {});
  const origin = originOf(referer) || originOf(candidate.url);
  try {
    let files;
    if (candidate.kind === "direct") files = await downloadDirect(job, candidate, { name: suggestFilename(title, candidate.ext), title, origin });
    else if (candidate.kind === "hls") files = await downloadHls(job, candidate, { title, audioOnly, maxHeight, origin });
    else throw new Error("This kind of stream is not supported yet.");
    updateJob(job, { status: "done", progress: 1, files, note: job.note });
    return { ok: true, files, note: job.note };
  } catch (error) {
    const message = String(error?.message || error);
    updateJob(job, { status: "error", error: message });
    return { ok: false, error: message };
  } finally { jobListeners.delete(job.id); }
}

// ---------------------------------------------------------------------------------------------------------------
// Capture sessions: enV asks for a public page to be opened and its media listed
// ---------------------------------------------------------------------------------------------------------------
async function emit(session, eventType, payload) {
  if (!session.requesterTabId) return;
  try { await chrome.tabs.sendMessage(session.requesterTabId, { type: "bridge.event", id: session.requestId, eventType, payload }); } catch { /* the enV tab was closed */ }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function windowOpen(windowId) { try { await chrome.windows.get(windowId); return true; } catch { return false; } }

async function snapshotSession(session) {
  const record = tabs.get(session.tabId);
  if (record) {
    session.pageUrl = record.pageUrl || session.pageUrl;
    session.title = record.title || session.title;
    const list = visibleCandidates(record).filter((c) => c.kind !== "dash");
    if (list.length) session.candidates = list;
    session.lastAddedAt = record.lastAddedAt;
  }
  persist();
}

async function closeSessionWindow(session) {
  if (!session.windowId) return;
  const id = session.windowId; session.windowId = undefined;
  try { await chrome.windows.remove(id); } catch { /* already closed */ }
}

async function captureStart({ url, title, interactive = true, maxWaitMs }, sender, requestId) {
  const allowLocal = await devMode();
  const safe = isSafeCaptureTarget(url, { allowLocal });
  if (!safe.ok) return { ok: false, error: safe.reason };
  for (const old of sessions.values()) if (old.requesterTabId === sender.tab.id && old.status !== "done") await endSession(old);

  const created = await chrome.windows.create({ url, type: "popup", focused: false, width: 640, height: 460 });
  const tab = created.tabs?.[0];
  if (!tab) return { ok: false, error: "The helper could not open the page." };
  const session = { id: randomId(), requestId, requesterTabId: sender.tab.id, tabId: tab.id, windowId: created.id, pageUrl: url, title: String(title || "").slice(0, 200), startedAt: Date.now(), status: "capturing", candidates: [] };
  sessions.set(session.id, session);
  const record = tabRecord(tab.id); record.candidates = []; record.pageUrl = url; record.lastAddedAt = 0;
  persist();

  injectProbe(session).catch(() => undefined);
  session.timings = await captureTimings();
  // enV runs a capture automatically before it uses its server: it must finish on its own, so it can cap the wait.
  const cap = Number(maxWaitMs);
  if (cap > 0) session.timings.waitMs = Math.min(session.timings.waitMs, Math.max(3000, Math.min(cap, 20_000)));
  let decision = await waitForDecision(session);
  if (decision === "needs-interaction" && interactive === false) decision = "none";
  // A stream's quality and container come from reading its playlists; let that finish so the answer is complete.
  if (inspections.size) { await Promise.race([Promise.allSettled([...inspections.values()]), sleep(6000)]); await snapshotSession(session); }
  if (decision === "ready" || decision === "none") {
    session.status = "done";
    await closeSessionWindow(session);
  } else {
    session.status = "interactive";
    try { await chrome.windows.update(session.windowId, { focused: true, drawAttention: true }); } catch { /* ignore */ }
    watchInteractive(session).catch(() => undefined);
  }
  persist();
  return { ok: true, sessionId: session.id, status: decision, title: session.title, candidates: session.candidates.map(publicCandidate) };
}

async function injectProbe(session) {
  // Wait for the page to finish loading, then give the page a nudge to start its player.
  for (let i = 0; i < 60; i += 1) {
    try {
      const tab = await chrome.tabs.get(session.tabId);
      if (tab.status === "complete") break;
    } catch { return; }
    await sleep(250);
  }
  try { await chrome.scripting.executeScript({ target: { tabId: session.tabId, allFrames: true }, files: ["src/page-probe.js"] }); } catch { /* some frames cannot be scripted */ }
}

async function waitForDecision(session) {
  const started = Date.now();
  for (;;) {
    await sleep(400);
    await snapshotSession(session);
    const elapsed = Date.now() - started;
    const usable = session.candidates.some((c) => !c.disabled);
    if (!(await windowOpen(session.windowId))) { session.windowId = undefined; return session.candidates.length ? "ready" : "none"; }
    if (usable && elapsed >= session.timings.minMs && Date.now() - (session.lastAddedAt || 0) >= session.timings.quietMs) return "ready";
    if (elapsed >= session.timings.waitMs) return session.candidates.length ? "ready" : "needs-interaction";
  }
}

async function watchInteractive(session) {
  const started = Date.now();
  let announced = 0;
  while (Date.now() - started < session.timings.interactiveMs && session.status === "interactive") {
    await sleep(600);
    await snapshotSession(session);
    const open = await windowOpen(session.windowId);
    if (session.candidates.length && session.candidates.length !== announced && Date.now() - (session.lastAddedAt || 0) >= 1500) {
      announced = session.candidates.length;
      session.status = "done";
      await closeSessionWindow(session);
      await emit(session, "capture.update", { sessionId: session.id, status: "ready", candidates: session.candidates.map(publicCandidate) });
      return;
    }
    if (!open) { session.windowId = undefined; break; }
  }
  if (session.status === "interactive") {
    session.status = "done";
    await closeSessionWindow(session);
    await emit(session, "capture.update", { sessionId: session.id, status: session.candidates.length ? "ready" : "none", candidates: session.candidates.map(publicCandidate) });
  }
}

async function endSession(session) {
  session.status = "done";
  await closeSessionWindow(session);
  sessions.delete(session.id);
  persist();
}

chrome.windows.onRemoved.addListener((windowId) => {
  for (const session of sessions.values()) if (session.windowId === windowId) session.windowId = undefined;
});

// ---------------------------------------------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------------------------------------------
async function trustedBridgeSender(sender) {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0) return false;
  return isTrustedOrigin(originOf(sender.url));
}
const fromExtensionPage = (sender, url) => sender.id === chrome.runtime.id && typeof sender.url === "string" && sender.url.startsWith(url);

async function handleMessage(message, sender) {
  await load();
  const type = String(message?.type || "");

  if (type.startsWith("bridge.")) {
    if (!(await trustedBridgeSender(sender))) return { ok: false, error: "This page is not allowed to use the enV device helper." };
    const payload = message.payload || {};
    switch (type) {
      case "bridge.hello": return { ok: true, version: VERSION, features: { direct: true, hls: true, dash: false, auto: true }, excludes: ["youtube"] };
      case "bridge.capture.start": return captureStart(payload, sender, message.id);
      case "bridge.capture.download": {
        const session = sessions.get(String(payload.sessionId));
        if (!session || session.requesterTabId !== sender.tab.id) return { ok: false, error: "That capture is no longer available. Capture the page again." };
        const candidate = session.candidates.find((c) => c.id === payload.candidateId);
        if (!candidate) return { ok: false, error: "That item is no longer available. Capture the page again." };
        if (candidate.disabled) return { ok: false, error: candidate.disabled };
        const safe = isSafeCaptureTarget(candidate.url, { allowLocal: await devMode() });
        if (!safe.ok) return { ok: false, error: safe.reason };
        const requestId = message.id;
        return startJob({
          candidate, title: String(payload.title || session.title || "").slice(0, 200), audioOnly: Boolean(payload.audioOnly), maxHeight: Number(payload.maxHeight) || undefined, referer: session.pageUrl,
          onUpdate: (job) => emit({ requesterTabId: sender.tab.id, requestId }, "capture.progress", { status: job.status, progress: job.progress, received: job.received, total: job.total }),
        });
      }
      case "bridge.direct.download": {
        // A link to a media file itself: no page to open, nothing to list. Same safety rules as a capture.
        const safe = isSafeCaptureTarget(String(payload.url || ""), { allowLocal: await devMode() });
        if (!safe.ok) return { ok: false, error: safe.reason };
        const found = classifyResponse({ url: String(payload.url), status: 200, contentType: "" });
        if (!found || found.kind === "dash") return { ok: false, error: "This link is not a media file the helper can save directly." };
        const candidate = { id: shortHash(candidateKey(found)), key: candidateKey(found), url: String(payload.url), kind: found.kind, mediaType: found.mediaType, mime: found.mime, ext: found.ext, size: found.size, seenAt: Date.now() };
        const requestId = message.id;
        return startJob({
          candidate, title: String(payload.title || "").slice(0, 200), audioOnly: Boolean(payload.audioOnly), maxHeight: Number(payload.maxHeight) || undefined, referer: "",
          onUpdate: (job) => emit({ requesterTabId: sender.tab.id, requestId }, "capture.progress", { status: job.status, progress: job.progress, received: job.received, total: job.total }),
        });
      }
      case "bridge.capture.cancel": {
        const session = sessions.get(String(payload.sessionId));
        if (session && session.requesterTabId === sender.tab.id) await endSession(session);
        return { ok: true };
      }
      default: return { ok: false, error: "Unknown request." };
    }
  }

  if (type.startsWith("popup.")) {
    if (!fromExtensionPage(sender, POPUP_URL)) return { ok: false, error: "Not allowed." };
    if (type === "popup.state") {
      const record = tabs.get(message.tabId);
      let live = {}; try { live = await chrome.tabs.get(message.tabId); } catch { /* ignore */ }
      if (record && live.title) record.title = live.title;
      const host = hostOf(live.url || record?.pageUrl || "");
      const excluded = isExcludedHost(host);
      return { ok: true, version: VERSION, host, excluded, title: live.title || record?.title || "", candidates: excluded ? [] : visibleCandidates(record).map(publicCandidate), jobs: [...jobs.values()].slice(-5).reverse() };
    }
    if (type === "popup.download") {
      const record = tabs.get(message.tabId);
      const candidate = record?.candidates.find((c) => c.id === message.candidateId);
      if (!candidate) return { ok: false, error: "That item is no longer available. Play the video again." };
      if (candidate.disabled) return { ok: false, error: candidate.disabled };
      startJob({ candidate, title: record.title, audioOnly: Boolean(message.audioOnly), maxHeight: Number(message.maxHeight) || undefined, referer: record.pageUrl });
      return { ok: true };
    }
    if (type === "popup.clear") { const record = tabs.get(message.tabId); if (record) { record.candidates = []; updateBadge(message.tabId); persist(); } return { ok: true }; }
    return { ok: false, error: "Unknown request." };
  }

  if (type === "probe.sources") {
    if (sender.id !== chrome.runtime.id || !sender.tab) return { ok: false };
    for (const url of (message.urls || []).slice(0, 8)) {
      const found = classifyResponse({ url: String(url), status: 200, contentType: "" });
      if (found && found.kind === "direct") await addCandidate(sender.tab.id, { ...found, url: String(url) });
    }
    return { ok: true };
  }

  if (type.startsWith("offscreen.") && fromExtensionPage(sender, OFFSCREEN_URL)) {
    const pending = pendingOffscreen.get(message.jobId);
    if (!pending) return { ok: true };
    if (type === "offscreen.progress") pending.onProgress(message);
    else if (type === "offscreen.done") { pendingOffscreen.delete(message.jobId); pending.resolve(message.outputs); }
    else if (type === "offscreen.error") { pendingOffscreen.delete(message.jobId); pending.reject(new Error(message.error || "The stream could not be downloaded.")); }
    return { ok: true };
  }
  return undefined;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target === "offscreen" || message.type === "job.update" || message.type === "bridge.event") return false;
  handleMessage(message, sender).then((response) => sendResponse(response ?? { ok: false }), (error) => sendResponse({ ok: false, error: String(error?.message || error) }));
  return true;
});

// Test hook: the automated browser test reads and sets development flags through the worker's global scope.
self.__envHelper = { tabs, sessions, jobs, version: VERSION };
