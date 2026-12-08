#!/usr/bin/env node
/**
 * Exercise every standard Developer Studio mode in a real browser.
 * World Lab and UX/UI Studio retain their dedicated browser audits.
 */
import { chromium } from "playwright";
import { unzipSync } from "fflate";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const origin = (process.env.EN_V_BROWSER_AUDIT_BASE_URL || "http://127.0.0.1:8188").replace(/\/$/, "");
const timeout = Number(process.env.EN_V_DEVELOPER_MODE_AUDIT_TIMEOUT_MS || 60000);
const outputPath = resolve(process.env.EN_V_DEVELOPER_MODE_AUDIT_REPORT || "audit/developer-studio-mode-browser-audit.json");
const source = await readFile(resolve(root, "src/lib/developer-studios-catalog.ts"), "utf8");
const studioPattern = /\bid:\s*"([^"]+)"\s*,\s*slug:\s*"([^"]+)"\s*,\s*name:\s*"([^"]+)"[\s\S]*?\bmodes:\s*\[([\s\S]*?)\],\s*\n\s*\},/g;
const studioMatches = [...source.matchAll(studioPattern)];
const studios = studioMatches.map((match) => {
  const modesBlock = match[4];
  const modes = [...modesBlock.matchAll(/\{\s*key:\s*"([^"]+)"\s*,\s*label:\s*"([^"]+)"\s*,\s*op:\s*"([^"]+)"(?:\s*,\s*decodeOp:\s*"([^"]+)")?\s*\}/g)]
    .map((mode) => ({ key: mode[1], label: mode[2], op: mode[3], decodeOp: mode[4] || null }));
  const declaredKeys = (modesBlock.match(/\bkey:\s*"/g) || []).length;
  if (modes.length !== declaredKeys) {
    throw new Error("Could not parse every mode for " + match[3] + ": parsed " + modes.length + " of " + declaredKeys);
  }
  return { id: match[1], slug: match[2], name: match[3], modes };
});
const totalDeclaredModes = studios.reduce((sum, studio) => sum + studio.modes.length, 0);
if (studios.length !== 14 || totalDeclaredModes !== 82) {
  throw new Error("Developer Studio catalogue drift: expected 14 Studios / 82 modes, found " + studios.length + " / " + totalDeclaredModes);
}

const delegatedStudioIds = new Set(["the-world-lab", "ux-ui-studio"]);
const specialModeOps = new Set(["developer-recipe-runner", "google-signing-key-generator"]);
const standardStudios = studios.filter((studio) => !delegatedStudioIds.has(studio.id));
const genericModes = standardStudios.flatMap((studio) => studio.modes
  .filter((mode) => !specialModeOps.has(mode.op))
  .map((mode) => ({ studio, mode })));
const specialModes = standardStudios.flatMap((studio) => studio.modes
  .filter((mode) => specialModeOps.has(mode.op))
  .map((mode) => ({ studio, mode })));
const delegatedStudios = studios.filter((studio) => delegatedStudioIds.has(studio.id));

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  sourceCommit: process.env.GITHUB_SHA || null,
  workflowRunId: process.env.GITHUB_RUN_ID || null,
  workflowJob: process.env.GITHUB_JOB || null,
  origin,
  catalogue: {
    studioCount: studios.length,
    declaredModeCount: totalDeclaredModes,
    genericModeCount: genericModes.length,
    specialModeCount: specialModes.length,
    dedicatedStudioCount: delegatedStudios.length,
  },
  modeResults: [],
  specialModeResults: [],
  delegatedStudios: delegatedStudios.map((studio) => ({
    studioId: studio.id,
    slug: studio.slug,
    modeCount: studio.modes.length,
    auditOwner: studio.id === "the-world-lab" ? "world-lab-validation workflow" : "dedicated UX/UI Studio browser audit",
    status: "delegated-not-run-here",
  })),
  runtimeErrors: [],
  failures: [],
};

function actionFor(op) {
  const lower = op.toLowerCase();
  if (lower.includes("regex-tester")) return "Run tests";
  if (lower.includes("regex-replace")) return "Preview replacement";
  if (lower.includes("regex-explainer")) return "Analyze flavors";
  if (lower.includes("formatter") || lower.includes("beautifier")) return "Format";
  if (lower.includes("minifier")) return "Minify";
  if (lower.includes("validator") || lower.includes("tester")) return "Validate";
  if (lower.includes("encoder")) return "Encode";
  if (lower.includes("decoder")) return "Decode";
  if (lower.includes("generator") || lower.includes("builder")) return "Generate";
  if (lower.includes("parser")) return "Parse";
  if (lower.includes("diff") || lower.includes("compare")) return "Compare";
  if (lower.includes("explainer")) return "Explain";
  if (lower.includes("hash")) return "Calculate hash";
  return "Run";
}

function modeUrl(studio, mode) {
  return origin + "/tools/developer/" + studio.slug + "?mode=" + encodeURIComponent(mode.key);
}

async function openMode(page, studio, mode) {
  await page.goto(modeUrl(studio, mode), { waitUntil: "domcontentloaded", timeout });
  const group = page.getByRole("group", { name: studio.name + " modes", exact: true });
  await group.waitFor({ state: "visible", timeout });
  const button = group.getByRole("button", { name: mode.label, exact: true });
  await button.waitFor({ state: "visible", timeout });
  await page.waitForFunction(({ studioName, modeLabel }) => {
    const groupNode = [...document.querySelectorAll('[role="group"][aria-label]')]
      .find((node) => node.getAttribute("aria-label") === studioName + " modes");
    const modeButton = [...(groupNode?.querySelectorAll("button") || [])]
      .find((node) => node.textContent?.trim() === modeLabel);
    return Boolean(modeButton && Object.keys(modeButton).some((key) => key.startsWith("__reactProps$")));
  }, { studioName: studio.name, modeLabel: mode.label }, { timeout });
  if (await button.getAttribute("aria-pressed") !== "true") {
    throw new Error("The route did not activate the requested mode tab.");
  }
}

async function runGenericMode(page, studio, mode) {
  const loadExample = page.getByRole("button", { name: "Load example", exact: true });
  await loadExample.waitFor({ state: "visible", timeout });
  await loadExample.click();
  if (mode.op === "file-hash-calculator") {
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "enV-mode-audit.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("enV Developer Studio local browser audit"),
    });
  } else {
    await page.waitForFunction(() => {
      const primary = document.querySelector("#dev-input");
      const secondary = document.querySelector("#dev-secondary");
      return Boolean((primary && primary.value.trim()) || (secondary && secondary.value.trim()));
    }, undefined, { timeout });
  }
  if (mode.op === "developer-regex-explainer") {
    const selectedRegexMode = await page.locator("#dev-regex-mode").inputValue();
    if (selectedRegexMode !== "flavors") {
      throw new Error("Loading the Regex Explain example changed the selected mode to " + selectedRegexMode + " instead of preserving Flavor analysis.");
    }
  }
  const action = actionFor(mode.op);
  const runButton = page.getByRole("button", { name: action, exact: true }).last();
  await runButton.waitFor({ state: "visible", timeout });
  await runButton.click();
  const output = page.getByLabel("Formatted output").first();
  await output.waitFor({ state: "visible", timeout });
  const outputText = (await output.innerText()).trim();
  if (!outputText) throw new Error("The mode completed without a visible result.");
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  if (viewport.documentWidth > viewport.width + 2) {
    throw new Error("The page overflows horizontally at " + viewport.width + "px (document width " + viewport.documentWidth + "px).");
  }
  return { action, outputLength: outputText.length, outputPreview: outputText.slice(0, 160), viewport };
}

async function runRecipeMode(page, studio, mode) {
  await page.getByRole("button", { name: "Run recipe", exact: true }).click();
  await page.getByRole("heading", { name: "Recipe completed", exact: true }).waitFor({ state: "visible", timeout });
  const finalOutput = await page.locator("#recipe-final-output").inputValue();
  if (finalOutput !== "Hello enV 🚀") {
    throw new Error("Recipe output did not match the expected seven-step transformation: " + finalOutput.slice(0, 160));
  }
  return { action: "Run recipe", stepsCompleted: 7, outputLength: finalOutput.length };
}

async function runSigningKeyMode(page, studio, mode) {
  await page.locator("#google-key-cn").fill("enV Browser Audit");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const storePassword = "enV-Keystore-Audit!2026";
  const keyPassword = "enV-Private-Key-Audit!2026";
  await page.locator("#google-store-password").fill(storePassword);
  await page.locator("#google-store-password-confirm").fill(storePassword);
  await page.locator("#google-key-password").fill(keyPassword);
  await page.locator("#google-key-password-confirm").fill(keyPassword);
  await page.getByRole("button", { name: "Generate key", exact: true }).click();
  await page.getByRole("heading", { name: "Complete signing handout ready", exact: true }).waitFor({ state: "visible", timeout: 120000 });
  const localNotice = page.getByRole("status").filter({ hasText: "Nothing was uploaded" }).first();
  await localNotice.waitFor({ state: "visible", timeout });
  const statusText = await localNotice.innerText();
  if (!statusText.includes("Nothing was uploaded")) {
    throw new Error("Signing key generation did not display its local-processing notice.");
  }
  const downloadPromise = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.getByRole("button", { name: "Full handout ZIP", exact: true }).click();
  const download = await downloadPromise;
  if (!download) throw new Error("The generated signing handout ZIP did not download.");
  const downloadedPath = await download.path();
  const zip = unzipSync(new Uint8Array(await readFile(downloadedPath)));
  const entries = Object.keys(zip).sort();
  if (entries.length < 5 || !entries.some((name) => name.endsWith(".jks")) || !entries.some((name) => name.endsWith(".pem"))) {
    throw new Error("The signing handout ZIP is missing expected keystore/certificate files: " + entries.join(", "));
  }
  return { action: "Generate key and export handout", zipEntryCount: entries.length, zipEntries: entries };
}

const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
    : {}),
});
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    serviceWorkers: "block",
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  let activeCase = "startup";
  page.on("pageerror", (error) => {
    report.runtimeErrors.push({ case: activeCase, message: String(error?.stack || error?.message || error).slice(0, 1000) });
  });

  for (const { studio, mode } of genericModes) {
    activeCase = studio.id + "/" + mode.key;
    const beforeErrors = report.runtimeErrors.length;
    try {
      await openMode(page, studio, mode);
      const result = await runGenericMode(page, studio, mode);
      const newErrors = report.runtimeErrors.slice(beforeErrors);
      if (newErrors.length) throw new Error("Browser runtime error: " + newErrors.map((item) => item.message).join(" | "));
      report.modeResults.push({ studioId: studio.id, studio: studio.name, modeKey: mode.key, mode: mode.label, op: mode.op, status: "passed", ...result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report.failures.push({ case: activeCase, error: message });
      report.modeResults.push({ studioId: studio.id, studio: studio.name, modeKey: mode.key, mode: mode.label, op: mode.op, status: "failed", error: message });
    }
  }

  for (const { studio, mode } of specialModes) {
    activeCase = studio.id + "/" + mode.key;
    const beforeErrors = report.runtimeErrors.length;
    try {
      await openMode(page, studio, mode);
      let result;
      if (mode.op === "developer-recipe-runner") result = await runRecipeMode(page, studio, mode);
      else if (mode.op === "google-signing-key-generator") result = await runSigningKeyMode(page, studio, mode);
      else throw new Error("No dedicated mode auditor exists for " + mode.op);
      const newErrors = report.runtimeErrors.slice(beforeErrors);
      if (newErrors.length) throw new Error("Browser runtime error: " + newErrors.map((item) => item.message).join(" | "));
      report.specialModeResults.push({ studioId: studio.id, studio: studio.name, modeKey: mode.key, mode: mode.label, op: mode.op, status: "passed", ...result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report.failures.push({ case: activeCase, error: message });
      report.specialModeResults.push({ studioId: studio.id, studio: studio.name, modeKey: mode.key, mode: mode.label, op: mode.op, status: "failed", error: message });
    }
  }

  await context.close();
} finally {
  await browser.close();
}

report.summary = {
  standardModesPassed: report.modeResults.filter((item) => item.status === "passed").length,
  standardModesFailed: report.modeResults.filter((item) => item.status === "failed").length,
  specialModesPassed: report.specialModeResults.filter((item) => item.status === "passed").length,
  specialModesFailed: report.specialModeResults.filter((item) => item.status === "failed").length,
  dedicatedStudioModes: delegatedStudios.reduce((sum, studio) => sum + studio.modes.length, 0),
  totalDeclaredModes: totalDeclaredModes,
  browserRuntimeErrors: report.runtimeErrors.length,
  completeInThisAudit: report.modeResults.length + report.specialModeResults.length === totalDeclaredModes - delegatedStudios.reduce((sum, studio) => sum + studio.modes.length, 0)
    && report.failures.length === 0,
};
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n");
console.log("Developer Studio mode browser audit: " + report.summary.standardModesPassed + "/" + report.modeResults.length
  + " standard modes passed; " + report.summary.specialModesPassed + "/" + report.specialModeResults.length
  + " special modes passed; " + report.summary.dedicatedStudioModes + " dedicated-studio modes are delegated; "
  + report.failures.length + " failures. Report: " + outputPath);
if (report.failures.length) {
  console.error(JSON.stringify({ failures: report.failures, runtimeErrors: report.runtimeErrors }, null, 2));
  process.exitCode = 1;
}
