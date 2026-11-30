import { chromium } from "/home/claude/.npm-global/lib/node_modules/playwright/index.mjs";
import { start } from "/tmp/browser/server.mjs";
const server = await start(4173);
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const context = await browser.newContext({ viewport: { width: 1100, height: 3000 } });
const page = await context.newPage();
const issues = []; page.on("pageerror", (e) => issues.push("pageerror: " + e.message)); page.on("console", (m) => { if (m.type() === "error" && !/music-practice|same key/.test(m.text())) issues.push("console.error: " + m.text().slice(0, 200)); });
await page.addInitScript(() => { window.__buffers = []; const orig = AudioContext.prototype.createBuffer; AudioContext.prototype.createBuffer = function (...a) { const b = orig.apply(this, a); window.__buffers.push(b); return b; }; });
const log = (s) => console.log("•", s);
async function reqs() { return (await (await fetch("http://localhost:4173/__requests")).json()); }
async function runOnce(label) {
  await fetch("http://localhost:4173/__reset");
  await page.goto("http://localhost:4173/__e2e/index-sep.html");
  await page.locator('input[type="file"]').first().setInputFiles("/tmp/browser/backing.wav");
  await page.waitForTimeout(2500);
  const seen = new Set();
  const watcher = setInterval(async () => { try { const t = await page.locator('[role="status"]').allTextContents(); for (const x of t) { const m = x.match(/Downloading local model[^.]*\.|Model ready[^.]*\.|Checking for the stem model[^.]*\.|Verifying the stored model[^.]*\./); if (m && !seen.has(m[0].slice(0, 30))) { seen.add(m[0].slice(0, 30)); log(label + " status: " + m[0].slice(0, 110)); } } } catch {} }, 60);
  await page.getByRole("button", { name: /Separate into 4 stems/ }).click();
  await page.waitForFunction(() => /Four broad stems created/.test(document.body.innerText), null, { timeout: 60000 });
  clearInterval(watcher);
  const info = await page.evaluate(async () => {
    const ctx = new AudioContext(); const orig = await ctx.decodeAudioData(await (await fetch("/__test/backing.wav")).arrayBuffer());
    const stems = window.__buffers.filter((b) => b.length === orig.length * 1 || Math.abs(b.length - Math.round(orig.duration * 44100)) < 2).slice(-4);
    const n = stems[0].length; let maxErr = 0, peak = 0;
    const o = orig.getChannelData(0); const resampled = orig.sampleRate === 44100;
    for (let i = 0; i < n; i++) { let sum = 0; for (const s of stems) sum += s.getChannelData(0)[i]; const ref = resampled ? o[i] : null; if (ref !== null) maxErr = Math.max(maxErr, Math.abs(sum - ref)); peak = Math.max(peak, Math.abs(sum)); }
    const dir = await navigator.storage.getDirectory(); let files = {};
    try { const d1 = await (await (await dir.getDirectoryHandle("env-models")).getDirectoryHandle("htdemucs-fp16")).getDirectoryHandle("1"); for await (const [name, h] of d1.entries()) files[name] = (await h.getFile()).size; } catch (e) { files = { error: String(e) }; }
    return { stems: stems.length, frames: n, maxErr, peak, runs: window.__fakeOrt.runs, modelBytes: window.__fakeOrt.modelBytes, base: window.__fakeOrt.base, opfs: files };
  });
  const r = await reqs();
  info.modelRequests = r.filter((x) => x.path.endsWith(".onnx")).length; info.ortRequests = r.filter((x) => x.path.startsWith("/ort/")).map((x) => x.path);
  return info;
}
const first = await runOnce("run1"); console.log("RUN 1:", JSON.stringify(first));
const second = await runOnce("run2"); console.log("RUN 2 (after reload):", JSON.stringify(second));
console.log("issues:", issues.length ? issues : "none");
await browser.close(); server.close();
