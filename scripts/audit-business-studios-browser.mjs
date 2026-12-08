#!/usr/bin/env node
/**
 * Current-head browser verification for the four Business Studios.
 * Reconciles visible modes and legacy slugs, then exercises each mode,
 * local PDF exports, local-only input handling and narrow-screen layout.
 */
import { chromium } from "playwright";
import { PDFDocument } from "pdf-lib";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const origin = (process.env.EN_V_BUSINESS_AUDIT_BASE_URL || "http://127.0.0.1:8189").replace(/\/$/, "");
const timeout = Number(process.env.EN_V_BUSINESS_AUDIT_TIMEOUT_MS || 60000);
const outputPath = resolve(process.env.EN_V_BUSINESS_AUDIT_REPORT || "audit/business-studios-browser-audit.json");

function parseCsvLine(line) {
  const fields = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      fields.push(field);
      field = "";
    } else {
      field += character;
    }
  }
  fields.push(field);
  return fields;
}

const [engineSource, routeCatalogSource, slugMapSource] = await Promise.all([
  readFile(resolve(root, "src/components/engines/business-engine.tsx"), "utf8"),
  readFile(resolve(root, "src/lib/business-studios-catalog.ts"), "utf8"),
  readFile(resolve(root, "docs/business-studios-slug-map.csv"), "utf8"),
]);

const studioPattern = /\{ id: "([^"]+)", slug: "([^"]+)", title: "([^"]+)", modes: \[([\s\S]*?)\] \},/g;
const studios = [...engineSource.matchAll(studioPattern)].map((match) => ({
  id: match[1],
  slug: match[2],
  title: match[3],
  modes: [...match[4].matchAll(/\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]/g)]
    .map((mode) => ({ label: mode[1], mode: mode[2] })),
}));
const visibleModeCount = studios.reduce((sum, studio) => sum + studio.modes.length, 0);
const expectedCounts = { document: 5, finance: 15, naming: 6, ops: 4 };
if (studios.length !== 4 || visibleModeCount !== 30) {
  throw new Error("Business Studio catalogue drift: expected 4 Studios / 30 visible modes, found " + studios.length + " / " + visibleModeCount);
}
for (const studio of studios) {
  if (studio.modes.length !== expectedCounts[studio.id]) {
    throw new Error("Unexpected visible mode count for " + studio.id + ": " + studio.modes.length);
  }
}

const anchorBlock = routeCatalogSource.match(/BUSINESS_STUDIO_ENTRY_ANCHORS:[\s\S]*?= \{([\s\S]*?)\};/);
const defaultBlock = routeCatalogSource.match(/BUSINESS_STUDIO_DEFAULT_MODES:[\s\S]*?= \{([\s\S]*?)\};/);
const operationsBlock = routeCatalogSource.match(/const OPERATIONS:[\s\S]*?= \{([\s\S]*?)\n\};/);
if (!anchorBlock || !defaultBlock || !operationsBlock) {
  throw new Error("Could not read canonical Business Studio anchors, defaults and operation aliases.");
}
const anchors = Object.fromEntries([...anchorBlock[1].matchAll(/(\w+):\s*"([^"]+)"/g)].map((entry) => [entry[1], entry[2]]));
const defaults = Object.fromEntries([...defaultBlock[1].matchAll(/(\w+):\s*"([^"]+)"/g)].map((entry) => [entry[1], entry[2]]));
const operations = Object.fromEntries([...operationsBlock[1].matchAll(/(\w+):\s*new Set\(\[([\s\S]*?)\]\)/g)].map((entry) => [
  entry[1],
  [...entry[2].matchAll(/"([^"]+)"/g)].map((value) => value[1]),
]));
const visibleByStudio = Object.fromEntries(studios.map((studio) => [studio.id, new Set(studio.modes.map((mode) => mode.mode))]));
const operationCount = Object.values(operations).reduce((sum, values) => sum + values.length, 0);
if (Object.keys(anchors).length !== 4 || Object.keys(defaults).length !== 4 || operationCount !== 32) {
  throw new Error("Business route metadata drift: expected 4 anchors/defaults and 32 accepted operations.");
}
for (const studio of studios) {
  if (!anchors[studio.id] || !defaults[studio.id] || !visibleByStudio[studio.id].has(defaults[studio.id])) {
    throw new Error("Invalid entry/default mode mapping for " + studio.id);
  }
  if (studio.modes.some((mode) => !operations[studio.id]?.includes(mode.mode))) {
    throw new Error("Visible Studio tabs contain an operation not accepted by the route map: " + studio.id);
  }
}

const csvLines = slugMapSource.trim().split(/\r?\n/);
const csvHeaders = parseCsvLine(csvLines.shift());
const csvRows = csvLines.filter(Boolean).map((line) => Object.fromEntries(
  parseCsvLine(line).map((value, index) => [csvHeaders[index], value]),
));
const businessRows = csvRows.filter((row) => row.legacy_category === "business");
const compatibilityRows = csvRows.filter((row) => row.legacy_slug === "break-even-calculator");
if (csvRows.length !== 105 || businessRows.length !== 104 || compatibilityRows.length !== 1) {
  throw new Error("Legacy Business slug-map drift: expected 105 mappings (104 Business + one compatibility route), found "
    + csvRows.length + " (" + businessRows.length + " + " + compatibilityRows.length + ").");
}
if (new Set(csvRows.map((row) => row.legacy_slug)).size !== csvRows.length) {
  throw new Error("The Business slug map contains duplicate legacy slugs.");
}
for (const row of csvRows) {
  const studio = studios.find((candidate) => candidate.id === row.studio);
  if (!studio || !operations[row.studio]?.includes(row.mode)) {
    throw new Error("Legacy slug points to an unknown Studio/mode: " + row.legacy_slug + " -> " + row.studio + "/" + row.mode);
  }
  const expectedEntry = "/tools/business/" + studio.slug + "?mode=" + encodeURIComponent(row.mode);
  if (row.studio_entry !== expectedEntry) {
    throw new Error("Legacy slug has a mismatched Studio target: " + row.legacy_slug + " -> " + row.studio_entry);
  }
}

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  sourceCommit: process.env.GITHUB_SHA || null,
  workflowRunId: process.env.GITHUB_RUN_ID || null,
  workflowJob: process.env.GITHUB_JOB || null,
  origin,
  catalogue: {
    studioCount: studios.length,
    visibleModeCount,
    visibleModesByStudio: Object.fromEntries(studios.map((studio) => [studio.id, studio.modes.length])),
    acceptedOperationCount: operationCount,
    legacyMappingCount: csvRows.length,
    businessLegacyToolCount: businessRows.length,
    compatibilityRouteCount: compatibilityRows.length,
    anchors,
    defaultModes: defaults,
  },
  defaultEntryResults: [],
  modeResults: [],
  failures: [],
  runtimeErrors: [],
  privacy: { sentinel: "not-run", outboundPayloadMatches: [] },
};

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
    report.runtimeErrors.push({
      case: activeCase,
      message: String(error?.stack || error?.message || error).slice(0, 1000),
    });
  });
  const requestPayloadMatches = [];
  const privacySentinel = "enV_PRIVATE_INPUT_SENTINEL_20261208";
  page.on("request", (request) => {
    const material = request.url() + "\n" + (request.postData() || "");
    if (material.includes(privacySentinel)) {
      requestPayloadMatches.push({ method: request.method(), url: request.url().slice(0, 300) });
    }
  });

  async function navigateToStudio(studio, mode) {
    const search = mode ? "?mode=" + encodeURIComponent(mode) : "";
    await page.goto(origin + "/tools/business/" + studio.slug + search, {
      waitUntil: "domcontentloaded",
      timeout,
    });
    const tabs = page.locator('[aria-label="' + studio.title + ' modes"]');
    await tabs.waitFor({ state: "visible", timeout });
    const selected = tabs.locator('a[aria-current="page"]');
    await selected.waitFor({ state: "visible", timeout });
    if (mode && await selected.getAttribute("href") !== "/tools/business/" + studio.slug + "?mode=" + encodeURIComponent(mode)) {
      throw new Error("The requested mode did not become the active Studio tab.");
    }
    // DOM visibility alone does not mean React event handlers have hydrated.
    // Wait for the actual Load example control to receive its React props before
    // testing example generation, exports, or mode-specific input interactions.
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll("button")]
        .find((candidate) => candidate.textContent?.trim() === "Load example");
      return Boolean(button && Object.keys(button).some((key) => key.startsWith("__reactProps$")));
    }, undefined, { timeout });
    return selected;
  }

  async function checkMobileFit() {
    const fit = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
    }));
    if (fit.documentWidth > fit.viewportWidth + 2 || fit.bodyWidth > fit.viewportWidth + 2) {
      throw new Error("Horizontal overflow: " + JSON.stringify(fit));
    }
    return fit;
  }

  async function verifyPdfDownload(buttonName) {
    const downloadPromise = page.waitForEvent("download", { timeout: 15000 });
    await page.getByRole("button", { name: buttonName, exact: true }).click();
    let download;
    try {
      download = await downloadPromise;
    } catch {
      const statuses = await page.locator('[role="status"]').allInnerTexts().catch(() => []);
      const status = statuses.map((value) => value.trim()).filter(Boolean).at(-1);
      throw new Error(status
        ? "PDF download did not start; the interface reported: " + status
        : "PDF download did not start after clicking " + buttonName + ".");
    }
    const path = await download.path();
    if (!path) throw new Error("The browser did not expose the downloaded PDF file.");
    const bytes = await readFile(path);
    if (bytes.length < 800 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new Error("Downloaded export is not a complete PDF file (" + bytes.length + " bytes).");
    }
    const pdf = await PDFDocument.load(bytes);
    if (pdf.getPageCount() < 1) throw new Error("Downloaded PDF contains no pages.");
    return { filename: download.suggestedFilename(), bytes: bytes.length, pages: pdf.getPageCount() };
  }

  async function exerciseMode(studio, mode) {
    await navigateToStudio(studio, mode.mode);
    await page.getByRole("button", { name: "Load example", exact: true }).click();
    let evidence = { operation: mode.mode };
    if (studio.id === "document") {
      const document = page.locator("#business-document");
      await document.waitFor({ state: "visible", timeout });
      await page.waitForFunction(() => {
        const text = document.querySelector("#business-document")?.innerText ?? "";
        return text.includes("Acme Solar Co.") && text.includes("Solar panel")
          && text.includes("Installation") && text.includes("Total");
      }, undefined, { timeout });
      const documentText = await document.innerText();
      if (!documentText.includes("Acme Solar Co.") || !documentText.includes("Solar panel")
        || !documentText.includes("Installation") || !documentText.includes("Total")) {
        throw new Error("The document example did not render its business, multi-line items and totals.");
      }
      evidence.documentLines = 2;
      evidence.export = await verifyPdfDownload("Download PDF");
      if (mode.mode === "invoice") {
        await page.getByLabel("Business name", { exact: true }).fill(privacySentinel);
        await page.waitForTimeout(400);
        report.privacy = {
          sentinel: "checked",
          outboundPayloadMatches: requestPayloadMatches,
        };
        if (requestPayloadMatches.length) throw new Error("A local Business form value appeared in an outbound request payload or URL.");
      }
    } else if (studio.id === "finance") {
      const results = page.locator("#business-calculation-results");
      await results.waitFor({ state: "visible", timeout });
      const resultsText = (await results.innerText()).trim();
      const metrics = await results.locator(".rounded-xl.border.p-4").count();
      if (!resultsText.includes("Formula / method") || metrics < 1 || /\b(?:NaN|Infinity)\b/.test(resultsText)) {
        throw new Error("Finance results are missing metrics/formula or contain a non-finite output.");
      }
      evidence.metricCards = metrics;
      evidence.export = await verifyPdfDownload("Download results PDF");
    } else if (studio.id === "naming") {
      const output = page.locator("#business-content-output pre");
      await output.waitFor({ state: "visible", timeout });
      if (["business-name", "company-name", "brand-name", "product-name"].includes(mode.mode)) {
        await page.waitForFunction((expectedSeed) => [...document.querySelectorAll("label")].some((label) =>
          label.textContent?.includes("Seed / topic") && label.querySelector("input")?.value === expectedSeed),
        mode.mode === "sku" ? "TEC" : "solar energy", { timeout });
        await page.getByRole("button", { name: "Generate", exact: true }).click();
        const firstPage = (await output.innerText()).trim();
        const count = firstPage.split(/\r?\n/).filter(Boolean).length;
        if (count < 24) throw new Error("Naming mode returned fewer than 24 candidate names: " + count);
        await page.getByRole("button", { name: "More names", exact: true }).click();
        await page.waitForFunction((previous) =>
          (document.querySelector("#business-content-output pre")?.textContent ?? "").trim() !== previous,
        firstPage, { timeout });
        const secondPage = (await output.innerText()).trim();
        if (!secondPage || secondPage === firstPage) throw new Error("More names did not produce a distinct second page.");
        evidence = { ...evidence, candidateCount: count, morePageDistinct: true };
      } else {
        await page.getByRole("button", { name: "Generate", exact: true }).click();
        const firstPage = (await output.innerText()).trim();
        const count = firstPage.split(/\r?\n/).filter(Boolean).length;
        if (count < 24) throw new Error(mode.label + " returned fewer than 24 generated rows: " + count);
        await page.getByRole("button", { name: "More", exact: true }).click();
        await page.waitForFunction((previous) =>
          (document.querySelector("#business-content-output pre")?.textContent ?? "").trim() !== previous,
        firstPage, { timeout });
        const secondPage = (await output.innerText()).trim();
        if (!secondPage || secondPage === firstPage) throw new Error(mode.label + " More did not produce a distinct second page.");
        evidence = { ...evidence, generatedRows: count, morePageDistinct: true };
      }
    } else if (studio.id === "ops" && mode.mode === "payslip") {
      const payslip = page.locator("#business-payslip");
      await payslip.waitFor({ state: "visible", timeout });
      const payslipText = await payslip.innerText();
      if (!payslipText.includes("Payslip") || !payslipText.includes("DEMO") || !payslipText.includes("Net pay")) {
        throw new Error("Payslip output is missing its demo marker or net-pay breakdown.");
      }
      evidence.demoWarning = true;
      evidence.export = await verifyPdfDownload("Download PDF");
    } else {
      const output = page.locator("#business-content-output");
      await output.waitFor({ state: "visible", timeout });
      const outputText = await output.innerText();
      if (outputText.length < 30) throw new Error("Ops Studio generated output is unexpectedly empty.");
      if (mode.mode === "meeting-agenda" || mode.mode === "meeting-minutes") {
        const expected = mode.mode === "meeting-agenda" ? "MEETING AGENDA" : "MEETING MINUTES";
        if (!outputText.toUpperCase().includes(expected)) throw new Error("Meeting output does not contain " + expected + ".");
        evidence.export = await verifyPdfDownload("Download PDF");
      }
      if (mode.mode === "email-signature") {
        await page.getByLabel("Name", { exact: true }).fill("<img src=x onerror=alert(1)>");
        await page.getByLabel("Website URL (optional)", { exact: true }).fill("javascript:alert(1)");
        await page.waitForFunction(() => [...document.querySelectorAll("pre")].some((element) => {
          const html = element.textContent ?? "";
          return html.includes("&lt;img") && !html.includes('href="javascript:');
        }), undefined, { timeout });
        const preformatted = await page.locator("pre").allInnerTexts();
        const htmlSource = preformatted.find((value) => value.includes("<table role=")) || "";
        if (!htmlSource.includes("&lt;img") || htmlSource.includes('href="javascript:')) {
          throw new Error("Email signature output did not escape markup or promoted an unsafe URL.");
        }
        evidence = { ...evidence, htmlEscaping: true, unsafeUrlNotLinked: true };
      }
    }
    evidence.mobileFit = await checkMobileFit();
    return evidence;
  }

  for (const studio of studios) {
    activeCase = studio.id + "/default-entry";
    const beforeErrors = report.runtimeErrors.length;
    try {
      const selected = await navigateToStudio(studio, undefined);
      const expectedMode = defaults[studio.id];
      const actualHref = await selected.getAttribute("href");
      if (actualHref !== "/tools/business/" + studio.slug + "?mode=" + encodeURIComponent(expectedMode)) {
        throw new Error("Default Studio entry opened the wrong mode: " + actualHref);
      }
      report.defaultEntryResults.push({ studioId: studio.id, title: studio.title, defaultMode: expectedMode, status: "passed" });
      const newErrors = report.runtimeErrors.slice(beforeErrors);
      if (newErrors.length) throw new Error("Browser runtime error: " + newErrors.map((item) => item.message).join(" | "));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report.failures.push({ case: activeCase, error: message });
      report.defaultEntryResults.push({ studioId: studio.id, title: studio.title, status: "failed", error: message });
    }
  }

  for (const studio of studios) {
    for (const mode of studio.modes) {
      activeCase = studio.id + "/" + mode.mode;
      const beforeErrors = report.runtimeErrors.length;
      try {
        const evidence = await exerciseMode(studio, mode);
        const newErrors = report.runtimeErrors.slice(beforeErrors);
        if (newErrors.length) throw new Error("Browser runtime error: " + newErrors.map((item) => item.message).join(" | "));
        report.modeResults.push({
          studioId: studio.id,
          studio: studio.title,
          mode: mode.mode,
          label: mode.label,
          status: "passed",
          ...evidence,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        report.failures.push({ case: activeCase, error: message });
        report.modeResults.push({
          studioId: studio.id,
          studio: studio.title,
          mode: mode.mode,
          label: mode.label,
          status: "failed",
          error: message,
        });
      }
    }
  }

  await page.setViewportSize({ width: 768, height: 1024 });
  activeCase = "responsive/tablet";
  try {
    await navigateToStudio(studios[0], studios[0].modes[0].mode);
    report.tabletFit = await checkMobileFit();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.failures.push({ case: activeCase, error: message });
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  activeCase = "responsive/desktop";
  try {
    await navigateToStudio(studios[1], studios[1].modes[0].mode);
    report.desktopFit = await checkMobileFit();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.failures.push({ case: activeCase, error: message });
  }

  await context.close();
} finally {
  await browser.close();
}

report.summary = {
  defaultEntriesPassed: report.defaultEntryResults.filter((item) => item.status === "passed").length,
  defaultEntriesFailed: report.defaultEntryResults.filter((item) => item.status === "failed").length,
  visibleModesPassed: report.modeResults.filter((item) => item.status === "passed").length,
  visibleModesFailed: report.modeResults.filter((item) => item.status === "failed").length,
  browserRuntimeErrors: report.runtimeErrors.length,
  localInputPrivacyChecked: report.privacy.sentinel === "checked",
  pdfExportsValidated: report.modeResults.filter((item) => item.export).length,
  complete: report.defaultEntryResults.length === 4
    && report.modeResults.length === 30
    && report.failures.length === 0
    && report.runtimeErrors.length === 0
    && report.privacy.sentinel === "checked"
    && report.privacy.outboundPayloadMatches.length === 0,
};
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n");
console.log("Business Studios browser audit: "
  + report.summary.visibleModesPassed + "/" + report.modeResults.length + " modes passed; "
  + report.summary.defaultEntriesPassed + "/4 default entries passed; "
  + report.summary.pdfExportsValidated + " valid PDF exports; "
  + report.summary.browserRuntimeErrors + " runtime errors; "
  + report.failures.length + " failures. Report: " + outputPath);
if (report.failures.length) {
  console.error(JSON.stringify({ failures: report.failures, runtimeErrors: report.runtimeErrors }, null, 2));
  process.exitCode = 1;
}
