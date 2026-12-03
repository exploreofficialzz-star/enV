#!/usr/bin/env node
/**
 * Real-browser check of the parts of Scene Studio that need a browser but not the Babylon 3D engine.
 *
 *   npm run check:scene-studio-browser            (needs the `playwright` browser: npx playwright install chromium)
 *   node scripts/browser-check.mjs --out some/dir  where the contact sheets go (default docs/scene-studio/screens)
 *   node scripts/browser-check.mjs --no-images     do not write the contact sheets
 *   node scripts/browser-check.mjs --keep-mp4      also keep the test video next to the sheets
 *
 * What it does: serves the engine's own `.ts` files from a private localhost server (turned into JavaScript on the fly with the
 * `typescript` package, so the browser runs the code the tests run), opens them in headless Chromium and checks
 *   1. every generator draws something, in the plain, pencil and line looks (and writes a contact sheet of each);
 *   2. the committed generator vectors (apps/shared/scene-studio/generator-vectors.json) come out the same in the browser;
 *   3. the look shader compiles on the graphics card, every look runs on it, and the paper shows through the see-through parts;
 *   4. a real MP4 is made with WebCodecs (video, and sound when the browser can encode AAC), its boxes are read back, and it is
 *      played in a <video> element where a moving square must be where it was drawn.
 * NOT covered (they need the Babylon package and the running app, so they are on the manual list in ARTBOARD-STUDIO-NOTE.md,
 * phase 1): the looks drawn by Babylon itself, the physics replay in the 3D view, the Director box, the Viewer Check panel and
 * the voice self-hosting. Exit code: 1 when any check fails, 0 otherwise (a SKIP is not a failure, but it is printed).
 */
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name, fallback) => {
  const at = argv.indexOf(name);
  return at >= 0 && argv[at + 1] ? argv[at + 1] : fallback;
};
const outDir = resolve(root, option("--out", "docs/scene-studio/screens"));

let ts;
let playwright;
try {
  ts = require("typescript");
} catch {
  console.error("This check needs the `typescript` package (it is a dependency of the project): run `npm install` first.");
  process.exit(2);
}
try {
  playwright = require("playwright");
} catch {
  console.error("This check needs the `playwright` package (a dev dependency of the project): run `npm install`, then `npx playwright install chromium`.");
  process.exit(2);
}

// ---- a small private server ---------------------------------------------------------------------------------------------------------

/** Only these folders can be read, and only .ts, .json and the check's own page. */
const SERVED = [resolve(root, "src/lib/scene-studio"), resolve(root, "apps/shared/scene-studio")];
const compiled = new Map();

function transpile(file) {
  const stamp = statSync(file).mtimeMs;
  const hit = compiled.get(file);
  if (hit && hit.stamp === stamp) return hit.code;
  const out = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, isolatedModules: true, sourceMap: false },
  });
  compiled.set(file, { stamp, code: out.outputText });
  return out.outputText;
}

const PAGE = '<!doctype html><meta charset="utf-8"><title>Scene Studio browser check</title><body><script type="module" src="/__check.js"></script></body>';

const server = createServer((req, res) => {
  const send = (status, type, body) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
  };
  try {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (pathname === "/") return send(200, "text/html; charset=utf-8", PAGE);
    if (pathname === "/__check.js") return send(200, "text/javascript; charset=utf-8", readFileSync(resolve(root, "scripts/browser-check-page.mjs"), "utf8"));
    const file = resolve(root, "." + decodeURIComponent(pathname));
    const inside = SERVED.some((dir) => file.startsWith(dir + sep));
    if (!inside || !(file.endsWith(".ts") || file.endsWith(".json"))) return send(404, "text/plain", "not found");
    if (file.endsWith(".json")) return send(200, "application/json", readFileSync(file));
    return send(200, "text/javascript; charset=utf-8", transpile(file));
  } catch (e) {
    return send(500, "text/plain", String(e && e.message ? e.message : e));
  }
});

// ---- run ---------------------------------------------------------------------------------------------------------------------------

const NAMES = [
  ["generatorSheets", "every generator draws, in three looks"],
  ["vectors", "committed generator vectors match in this browser"],
  ["lookShader", "look shader compiles and runs (WebGL2)"],
  ["mp4Video", "MP4 export (WebCodecs H.264), read back and played"],
  ["mp4Audio", "MP4 export with sound (AAC)"],
];

async function main() {
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const port = server.address().port;
  let browser;
  try {
    browser = await playwright.chromium.launch();
  } catch (e) {
    console.error(`Could not start Chromium: ${e.message}\nRun \`npx playwright install chromium\` and try again.`);
    return 2;
  }
  const results = [];
  const pageProblems = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on("pageerror", (e) => pageProblems.push(`page error: ${e.message}`));
    page.on("requestfailed", (r) => pageProblems.push(`request failed: ${r.url()}`));
    page.on("response", (r) => {
      if (r.status() >= 400) pageProblems.push(`${r.status()} for ${r.url()}`);
    });
    await page.goto(`http://localhost:${port}/`);
    try {
      await page.waitForFunction(() => window.__checkReady === true, null, { timeout: 30000 });
    } catch {
      console.error("The engine files did not load in the browser:\n  " + (pageProblems.join("\n  ") || "no details"));
      return 1;
    }
    for (const [name, title] of NAMES) {
      const started = Date.now();
      const r = await page.evaluate((n) => window.__check[n](), name);
      results.push({ name, title, ms: Date.now() - started, ...r });
    }
  } finally {
    await browser.close();
    server.close();
  }

  if (!flag("--no-images")) {
    mkdirSync(outDir, { recursive: true });
    const sheets = results.find((r) => r.name === "generatorSheets")?.images ?? {};
    for (const [look, dataUrl] of Object.entries(sheets)) writeFileSync(resolve(outDir, `generators-${look}.png`), Buffer.from(dataUrl.split(",")[1], "base64"));
    const mp4 = results.find((r) => r.name === "mp4Video")?.base64;
    if (flag("--keep-mp4") && mp4) writeFileSync(resolve(outDir, "export-check.mp4"), Buffer.from(mp4, "base64"));
  }

  let failed = 0;
  for (const r of results) {
    const mark = r.status === "pass" ? "PASS" : r.status === "skip" ? "SKIP" : "FAIL";
    if (r.status === "fail") failed++;
    console.log(`${mark}  ${r.title} (${r.ms} ms)\n      ${r.detail}`);
  }
  if (pageProblems.length > 0) console.log(`NOTE  the page reported:\n      ${pageProblems.join("\n      ")}`);
  if (!flag("--no-images")) console.log(`Contact sheets written to ${outDir}`);
  console.log(`\n${results.length - failed - results.filter((r) => r.status === "skip").length} passed, ${failed} failed, ${results.filter((r) => r.status === "skip").length} skipped.`);
  return failed > 0 ? 1 : 0;
}

process.exit(await main());
