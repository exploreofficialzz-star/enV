/**
 * enV addition (not part of upstream HeadTTS).
 *
 * Transformers.js creates the model session only after the model file has finished downloading, and just before that
 * it fetches the ONNX Runtime files (the .wasm alone is about 27 MB) without reporting any progress. A startup
 * watchdog that only counts progress messages therefore sees a long silence and stops a healthy worker on a slow
 * connection. This helper downloads those runtime files first, reports real byte progress, and stores them in the
 * same Cache Storage entry Transformers.js reads, so its own later fetch is a cache hit and nothing is downloaded twice.
 *
 * Every step is optional: if the paths, the cache or the download are unavailable the function returns what it did
 * and Transformers.js carries on exactly as it would have without it.
 */

const PROGRESS_INTERVAL_MS = 200;

const toUrl = (value) => {
  const raw = typeof value === "string" ? value : value?.href;
  if (typeof raw !== "string" || raw.length === 0 || raw.startsWith("blob:") || raw.startsWith("data:")) return null;
  const base = globalThis.location?.href ?? "http://localhost/";
  try {
    return new URL(raw, base).href;
  } catch {
    return null;
  }
};

const fileLabel = (url) => url.split("?")[0].split("/").pop() || url;

async function download(url, { fetchFn, report, attempts, wait, now }) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetchFn(url);
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText ?? ""}`.trim());
      const declared = Number(response.headers?.get?.("content-length")) || 0;
      const reader = response.body?.getReader?.();
      if (!reader) {
        const blob = await response.blob();
        report(blob.size, blob.size, true);
        return blob;
      }
      const chunks = [];
      let loaded = 0;
      let lastReport = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        const t = now();
        if (t - lastReport >= PROGRESS_INTERVAL_MS) {
          lastReport = t;
          // A compressed response can deliver more bytes than its declared length; never report loaded > total.
          report(loaded, Math.max(declared, loaded), false);
        }
      }
      report(loaded, Math.max(declared, loaded), true);
      return new Blob(chunks);
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await wait(500 * attempt);
    }
  }
  throw new Error(`downloading ${fileLabel(url)} failed after ${attempts} attempts (${lastError?.message ?? String(lastError)})`);
}

/**
 * @param {object} options
 * @param {object} options.env             Transformers.js `env` (reads backends.onnx.wasm.wasmPaths, cacheKey, useBrowserCache).
 * @param {(file: string, loaded: number, total: number) => void} [options.report]  Called with real byte counts.
 * @param {(text: string) => void} [options.stage]  Called with a plain-words step name.
 * @returns {Promise<Record<string, string>>} What happened to each file: "cached", "downloaded", "downloaded (not cached)".
 */
export async function prewarmOrtFiles({
  env,
  report = () => undefined,
  stage = () => undefined,
  fetchFn = globalThis.fetch?.bind(globalThis),
  cacheStorage = globalThis.caches,
  attempts = 3,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
} = {}) {
  const outcome = {};
  const paths = env?.backends?.onnx?.wasm?.wasmPaths;
  if (!paths || typeof paths !== "object" || typeof fetchFn !== "function") return outcome;

  const wanted = [
    ["ort-factory", toUrl(paths.mjs)],
    ["ort-wasm", toUrl(paths.wasm)],
  ].filter(([, url]) => url !== null);
  if (wanted.length === 0) return outcome;

  let cache = null;
  if (env.useBrowserCache !== false && typeof cacheStorage?.open === "function") {
    try {
      cache = await cacheStorage.open(env.cacheKey || "transformers-cache");
    } catch {
      cache = null;
    }
  }

  for (const [key, url] of wanted) {
    if (cache) {
      try {
        if (await cache.match(url)) {
          outcome[key] = "cached";
          continue;
        }
      } catch {
        // an unreadable cache is treated as empty
      }
    }
    stage(`downloading the speech runtime file ${fileLabel(url)}`);
    const blob = await download(url, {
      fetchFn,
      report: (loaded, total) => report(key, loaded, total),
      attempts,
      wait,
      now,
    });
    let stored = false;
    if (cache) {
      try {
        await cache.put(url, new Response(blob, { status: 200, headers: { "content-type": url.endsWith(".wasm") ? "application/wasm" : "text/javascript" } }));
        stored = true;
      } catch {
        stored = false; // quota or private mode: fall back below
      }
    }
    if (!stored && key === "ort-wasm") {
      // The binary is already in hand, so give it straight to ONNX Runtime and stop Transformers.js fetching it again.
      env.backends.onnx.wasm.wasmBinary = await blob.arrayBuffer();
      env.useWasmCache = false;
    }
    outcome[key] = stored ? "downloaded" : "downloaded (not cached)";
  }
  return outcome;
}
