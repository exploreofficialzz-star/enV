#!/usr/bin/env node
/**
 * End-to-end Scene Studio check against the running enV app.
 * It exercises the actual Director form, catalogue GLB requests, Babylon WebGL
 * preview, browser TTS playback, and the exported MP4 rather than testing scene data in isolation.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const origin = (process.env.EN_V_BROWSER_AUDIT_BASE_URL || "http://127.0.0.1:8080").replace(/\/$/, "");
const output = resolve(process.env.ENV_SCENE_STUDIO_AUDIT_DIR || "artifacts/scene-studio-browser-audit");
const route = "/tools/video/scene-studio";
const prompt = 'A girl walks past a tree. The girl says "Hello there." Make it a 3D realistic scene, 2 seconds.';
const report = {
  runAt: new Date().toISOString(),
  origin,
  route,
  prompt,
  checks: [],
  glbResponses: [],
  failedGlbRequests: [],
  pageErrors: [],
};
let browser;
let page;
let exitCode = 0;

function record(name, detail) {
  report.checks.push({ name, status: "pass", detail });
  console.log("PASS: " + name + " — " + detail);
}

function isCatalogueGlb(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "raw.githubusercontent.com" &&
      parsed.pathname.includes("/training/data/env-assets/converted/") &&
      /\.glb$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

try {
  await mkdir(output, { recursive: true });
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: [
      "--no-sandbox",
      "--enable-webgl",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
    serviceWorkers: "block",
  });
  page = await context.newPage();
  page.setDefaultTimeout(45000);

  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    window.__sceneStudioWebgl = { attempts: 0, success: 0 };
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      const context = original.call(this, type, ...args);
      if (String(type).startsWith("webgl")) {
        window.__sceneStudioWebgl.attempts += 1;
        if (context) window.__sceneStudioWebgl.success += 1;
      }
      return context;
    };
  });

  const glbTasks = [];
  page.on("pageerror", (error) => report.pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    if (isCatalogueGlb(request.url())) {
      report.failedGlbRequests.push({ url: request.url(), error: request.failure()?.errorText || "request failed" });
    }
  });
  page.on("response", (response) => {
    if (!isCatalogueGlb(response.url())) return;
    glbTasks.push((async () => {
      try {
        const bytes = await response.body();
        const entry = {
          url: response.url(),
          status: response.status(),
          bytes: bytes.length,
          magic: bytes.subarray(0, 4).toString("ascii"),
          version: bytes.length >= 12 ? bytes.readUInt32LE(4) : 0,
        };
        report.glbResponses.push(entry);
        return entry;
      } catch (error) {
        // Chromium may evict a large response from its DevTools inspector cache before
        // Playwright reads it (the 15.9 MB full-body human GLB can trigger this). The
        // page request already succeeded; independently re-fetch the exact asset URL
        // so this check still verifies the real GLB bytes instead of treating cache
        // eviction as a broken model download.
        const inspectorBodyError = error instanceof Error ? error.message : String(error);
        try {
          const independent = await fetch(response.url(), {
            cache: "no-store",
            signal: AbortSignal.timeout(60000),
          });
          if (!independent.ok) throw new Error("independent GLB re-check returned HTTP " + independent.status);
          const bytes = Buffer.from(await independent.arrayBuffer());
          const entry = {
            url: response.url(),
            status: response.status(),
            recheckStatus: independent.status,
            bytes: bytes.length,
            magic: bytes.subarray(0, 4).toString("ascii"),
            version: bytes.length >= 12 ? bytes.readUInt32LE(4) : 0,
            bodySource: "independent-url-recheck",
            inspectorBodyError,
          };
          report.glbResponses.push(entry);
          return entry;
        } catch (recheckError) {
          const entry = {
            url: response.url(),
            status: response.status(),
            error: inspectorBodyError,
            independentRecheckError: recheckError instanceof Error ? recheckError.message : String(recheckError),
          };
          report.glbResponses.push(entry);
          return entry;
        }
      }
    })());
  });

  await page.goto(origin + route, { waitUntil: "load", timeout: 120000 });
  const promptField = page.locator("#scene-studio-words");
  await promptField.waitFor({ state: "visible", timeout: 120000 });
  assert.ok(await page.getByRole("heading", { name: "Scene Studio", exact: true }).count() >= 1, "the real Scene Studio route and editor heading must be visible");
  // The route can become visible before React hydrates. Filling a controlled textarea
  // before its React props attach is lost when hydration restores the initial empty state.
  await page.waitForFunction(() => {
    const field = document.querySelector("#scene-studio-words");
    return field instanceof HTMLTextAreaElement && Object.keys(field).some((key) => key.startsWith("__reactProps$"));
  }, null, { timeout: 45000 });
  record("Real Scene Studio route", origin + route);

  await promptField.fill(prompt);
  const makeButton = page.getByRole("button", { name: "Make my scene", exact: true });
  await page.waitForFunction((expected) => {
    const field = document.querySelector("#scene-studio-words");
    const button = [...document.querySelectorAll("button")].find((item) => item.textContent?.includes("Make my scene"));
    return field instanceof HTMLTextAreaElement && field.value === expected && button instanceof HTMLButtonElement && !button.disabled;
  }, prompt, { timeout: 15000 });
  await makeButton.click();
  await page.locator("#scene-studio-text").waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const field = document.querySelector("#scene-studio-text");
    return field instanceof HTMLTextAreaElement && field.value.trim().startsWith("{");
  }, null, { timeout: 30000 });

  const sceneText = await page.locator("#scene-studio-text").inputValue();
  const scene = JSON.parse(sceneText);
  assert.equal(scene.look?.dimension, "3d", "the Director must preserve the requested 3D dimension");
  assert.equal(scene.look?.preset, "realistic", "the Director must preserve the requested realistic look");
  const girl = scene.objects.find((object) => object.id === "girl");
  const tree = scene.objects.find((object) => object.id === "tree");
  assert.ok(girl?.asset?.startsWith("library/people_human_"), "the girl must resolve to a downloaded human GLB");
  assert.ok(tree?.asset?.startsWith("library/"), "the tree must resolve to a catalogue GLB");
  assert.equal(scene.dialogue?.length, 1, "the Director must preserve the spoken line");
  assert.match(scene.dialogue[0].text, /hello there/i);
  record("Director prompt mapping", "3D realistic scene contains catalogue-backed girl and tree subjects plus dialogue");

  const preview = page.locator('canvas[aria-label="Scene preview"]');
  await preview.waitFor({ state: "visible", timeout: 180000 });
  const responses = await Promise.all(glbTasks);
  for (const object of [girl, tree]) {
    const filename = object.asset.replace(/^library\//, "") + ".glb";
    const response = responses.find((item) => item.url?.endsWith("/" + filename));
    assert.ok(response, "the runtime must request " + filename);
    assert.equal(response.status, 200, filename + " must download successfully");
    if (response.recheckStatus !== undefined) assert.equal(response.recheckStatus, 200, filename + " must pass the independent URL re-check");
    assert.equal(response.magic, "glTF", filename + " must be a GLB file");
    assert.equal(response.version, 2, filename + " must be GLB 2.0");
  }
  assert.equal(report.failedGlbRequests.length, 0, "catalogue GLB requests must not fail");
  record("Downloaded catalogue GLBs", "the requested human and tree models were fetched as valid GLB 2.0 files");

  const webgl = await page.evaluate(() => window.__sceneStudioWebgl);
  assert.ok(webgl.success >= 2, "the browser must create both the WebGL probe and the Babylon render context: " + JSON.stringify(webgl));
  const previewState = await preview.evaluate((canvas) => ({
    width: canvas.width,
    height: canvas.height,
    renderer: canvas.dataset.scene3dRenderer ?? null,
    webglCanvasWidth: Number(canvas.dataset.scene3dCanvasWidth ?? 0),
    webglCanvasHeight: Number(canvas.dataset.scene3dCanvasHeight ?? 0),
    contextVersion: canvas.dataset.scene3dWebglVersion ?? null,
    contextLost: canvas.dataset.scene3dWebglContextLost === "true",
  }));
  assert.ok(previewState.width >= 320 && previewState.height >= 180, "the composite preview canvas must have real output dimensions");
  assert.equal(previewState.renderer, "babylon", "the preview must render 3D objects through Babylon, not only a flat fallback");
  assert.ok(previewState.webglCanvasWidth >= 320 && previewState.webglCanvasHeight >= 180, "Babylon must render into a real 3D canvas");
  assert.match(String(previewState.contextVersion ?? ""), /^WebGL [12]\./, "the internal Babylon canvas must retain a real WebGL rendering context");
  assert.equal(previewState.contextLost, false, "the internal Babylon WebGL context must not be lost");
  const previewText = await page.locator('section[aria-label="Preview"]').innerText();
  assert.doesNotMatch(previewText, /could not be downloaded or imported|could not be drawn|stand-in box is shown|WebGL is switched off/i, "the preview must not silently fall back from Babylon or the downloaded models");
  record("Babylon WebGL preview", JSON.stringify({ webgl, previewState }));

  const previewScreenshot = resolve(output, "scene-studio-preview.png");
  await page.screenshot({ path: previewScreenshot, fullPage: true, animations: "disabled" });
  record("Preview screenshot", previewScreenshot);

  const voiceToggle = page.getByRole("checkbox", { name: /Speak the dialogue with a voice/ });
  await voiceToggle.waitFor({ state: "visible", timeout: 30000 });
  await voiceToggle.check();
  const voiceSampleButton = page.getByRole("button", { name: "Play voice sample", exact: true });
  await voiceSampleButton.waitFor({ state: "visible", timeout: 600000 });
  await voiceSampleButton.click();
  await page.getByText("Voice test played successfully.", { exact: true }).waitFor({ state: "visible", timeout: 180000 });
  record("Browser Kokoro voice", "the pinned HeadTTS runner loaded, synthesized speech, returned non-silent samples and played them");

  const exportPanel = progressPanel;
  const video = exportPanel.locator("video");
  await video.waitFor({ state: "visible", timeout: 180000 });
  await page.waitForFunction(() => {
    const element = document.querySelector('section[aria-label="Video build progress"] video');
    return element instanceof HTMLVideoElement && element.readyState >= 1 &&
      Number.isFinite(element.duration) && element.duration > 0;
  }, null, { timeout: 120000 });

  const finalPercent = await exportPanel.getByRole("progressbar", { name: "Video build progress" }).getAttribute("aria-valuenow");
  assert.equal(finalPercent, "100", "the percentage must reach 100 only after the MP4 has been finalized");
  record("Build completed at 100%", "the MP4 is finalized before the progress indicator reports completion");

  const videoInfo = await video.evaluate(async (element) => {
    const response = await fetch(element.currentSrc);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      src: element.currentSrc,
      duration: element.duration,
      bytes: bytes.length,
      container: String.fromCharCode(...bytes.subarray(4, 8)),
      audioSampleEntry: (() => {
        const text = new TextDecoder("latin1").decode(bytes);
        return text.includes("mp4a") ? "aac" : text.includes("Opus") ? "opus" : null;
      })(),
    };
  });
  assert.ok(videoInfo.src.startsWith("blob:"), "the app must produce a local video output");
  assert.ok(videoInfo.bytes > 1000, "the MP4 output must contain encoded data");
  assert.equal(videoInfo.container, "ftyp", "the exported file must be an MP4 container");
  assert.ok(videoInfo.audioSampleEntry === "aac" || videoInfo.audioSampleEntry === "opus",
    "the exported MP4 must contain the synthesized speech audio track");
  const exportText = await exportPanel.innerText();
  assert.doesNotMatch(exportText, /could not be downloaded or imported|could not be drawn|stand-in box is shown|WebGL is switched off/i, "MP4 export must not replace the requested GLBs with stand-ins");
  assert.doesNotMatch(exportText, /This video has no sound|voice was left out|No speech could be made/i, "MP4 export must contain the synthesized dialogue audio");
  record("MP4 video export", JSON.stringify(videoInfo));

  const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
  await exportPanel.getByRole("button", { name: /^Save / }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  const downloadedBytes = await readFile(downloadPath);
  assert.match(download.suggestedFilename(), /\.mp4$/i, "the exported video must download as MP4");
  assert.ok(downloadedBytes.length > 1000, "the downloaded MP4 must not be empty");
  assert.equal(downloadedBytes.subarray(4, 8).toString("ascii"), "ftyp", "the downloaded file must retain its MP4 container");
  await writeFile(resolve(output, "scene-studio-export.mp4"), downloadedBytes);
  record("MP4 download", download.suggestedFilename() + " (" + downloadedBytes.length + " bytes)");

  await page.getByRole("button", { name: "Back to editor" }).click();
  await page.locator("#scene-studio-input").waitFor({ state: "visible", timeout: 30000 });
  const sceneText = await page.locator("#scene-studio-input").inputValue();
  const scene = JSON.parse(sceneText);
  assert.equal(scene.look?.dimension, "3d", "the single composer must turn the prompt into the requested 3D scene JSON");
  assert.equal(scene.look?.preset, "realistic", "the Director must preserve the requested realistic look");
  const girl = scene.objects.find((object) => object.id === "girl");
  const tree = scene.objects.find((object) => object.id === "tree");
  assert.ok(girl?.asset?.startsWith("library/people_human_"), "the girl must resolve to a downloaded human GLB");
  assert.ok(tree?.asset?.startsWith("library/"), "the tree must resolve to a catalogue GLB");
  assert.equal(scene.dialogue?.length, 1, "the Director must preserve the spoken line");
  assert.match(scene.dialogue[0].text, /hello there/i);
  record("Director prompt mapping", "the single composer produced a 3D realistic JSON scene with catalogue-backed girl and tree subjects plus dialogue");

  assert.equal(report.pageErrors.length, 0, "the Scene Studio browser route must not throw JavaScript errors: " + report.pageErrors.join("; "));
  record("Browser runtime errors", "none");
} catch (error) {
  exitCode = 1;
  report.error = error instanceof Error ? error.stack || error.message : String(error);
  console.error("FAIL: Scene Studio browser acceptance — " + report.error);
  if (page) {
    await page.screenshot({ path: resolve(output, "scene-studio-failure.png"), fullPage: true, animations: "disabled" }).catch(() => {});
  }
} finally {
  if (browser) await browser.close().catch(() => {});
  report.finishedAt = new Date().toISOString();
  report.result = exitCode === 0 ? "pass" : "fail";
  await writeFile(resolve(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}

process.exitCode = exitCode;
