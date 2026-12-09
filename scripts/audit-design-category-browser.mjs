#!/usr/bin/env node
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require("playwright");
} catch (error) {
  console.error("Design category browser audit requires Playwright.");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

const baseUrl = (
  process.argv.find((argument) => argument.startsWith("--base-url="))?.slice("--base-url=".length)
  ?? process.env.AUDIT_BASE_URL
  ?? "http://127.0.0.1:8080"
).replace(/\/+$/, "");
const requestedBrowser = process.argv.find((argument) => argument.startsWith("--browser="))?.slice("--browser=".length) ?? "chromium";
const browserMap = [
  ["chromium", playwright.chromium],
  ["firefox", playwright.firefox],
  ["webkit", playwright.webkit],
];
const browserEntries = requestedBrowser === "all"
  ? browserMap
  : browserMap.filter(([name]) => name === requestedBrowser);
assert.ok(browserEntries.length > 0, `Unsupported browser "${requestedBrowser}". Use chromium, firefox, webkit or all.`);
const outputDir = resolve("artifacts/design-category");
await mkdir(outputDir, { recursive: true });

for (const [browserName, browserType] of browserEntries) {
  const browserOptions = { headless: true };
  if (browserName === "chromium" && process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    browserOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const browser = await browserType.launch(browserOptions);
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
  try {
  const page = await context.newPage();
  const failures = [];
  page.on("pageerror", (error) => failures.push(error.message));
  const response = await page.goto(baseUrl + "/tools/design", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.ok(response && response.ok(), "Design category route should respond successfully");
  await page.getByText("enV Design workspace", { exact: true }).waitFor({ state: "visible" });
  // Wait for the client-side explorer to hydrate before exercising controlled React inputs.
  await page.waitForLoadState("networkidle", { timeout: 30000 });

  const cards = page.locator('a[href^="/tools/design/"]:visible');
  const cardCount = await cards.count();
  const badge = await page.getByText(/^\d+\s+tools?\s+in this workspace$/).first().textContent();
  const advertisedCount = Number(badge?.match(/\d+/)?.[0]);
  assert.ok(Number.isInteger(advertisedCount) && advertisedCount > 21, "Design hero should advertise the expanded catalogue");
  assert.equal(cardCount, advertisedCount, "Every advertised Design utility must render as a tool card");

  const hrefs = await cards.evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href")));
  assert.equal(new Set(hrefs).size, hrefs.length, "Every Design tool card should have a unique route");

  const routeChecks = [];
  for (let offset = 0; offset < hrefs.length; offset += 12) {
    const batch = await Promise.all(hrefs.slice(offset, offset + 12).map(async (href) => {
      const response = await page.request.get(baseUrl + href, { timeout: 30000 });
      return { href, status: response.status(), finalUrl: response.url() };
    }));
    routeChecks.push(...batch);
  }
  const failedRoutes = routeChecks.filter((result) => result.status !== 200);
  assert.deepEqual(failedRoutes, [], "Every Design tool route should respond with HTTP 200");
  console.log("PASS Design tool route smoke test: " + routeChecks.length + " routes returned HTTP 200.");

  // HTTP 200 is not proof that the engine interface rendered. Visit every route
  // in Chromium, verify its real ToolShell and an interactive control, and check
  // narrow-screen layout before the representative cross-browser workflows.
  const renderedToolRouteResults = [];
  if (browserName === "chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const href of hrefs) {
      const beforePageErrors = failures.length;
      try {
        const toolResponse = await page.goto(baseUrl + href, {
          waitUntil: "domcontentloaded",
          timeout: 60000,
        });
        assert.ok(toolResponse && toolResponse.ok(), href + " should render successfully in Chromium.");
        const heading = page.getByRole("heading", { level: 1 }).first();
        await heading.waitFor({ state: "visible", timeout: 30000 });
        const toolInterface = page.locator("section.env-tool-interface[data-env-tool-id]").first();
        await toolInterface.waitFor({ state: "visible", timeout: 30000 });

        const toolId = await toolInterface.getAttribute("data-env-tool-id");
        const title = (await heading.innerText()).trim();
        let contentLength = 0;
        let interactiveControlCount = 0;
        if (href === "/tools/design/smartphone-prototype-lab") {
          // This is intentionally a specialist 3D scene hosted in a same-origin iframe,
          // not a generic form-based ToolShell. Verify the real embedded canvas and controls.
          const embeddedScene = page.locator(
            'iframe[title="Smartphone Prototype Lab interactive 3D production simulator"]',
          );
          await embeddedScene.waitFor({ state: "visible", timeout: 30000 });
          const frameHandle = await embeddedScene.elementHandle();
          const sceneFrame = await frameHandle?.contentFrame();
          if (!sceneFrame) throw new Error("The Smartphone Prototype Lab scene iframe did not attach.");
          await sceneFrame.waitForLoadState("domcontentloaded", { timeout: 30000 });
          try {
            await sceneFrame.waitForFunction(() => {
              const canvas = document.querySelector("#renderCanvas");
              const parts = document.querySelector("#partList");
              const loading = document.querySelector("#loading");
              return Boolean(
                canvas && canvas.getBoundingClientRect().width > 200
                && canvas.getBoundingClientRect().height > 200
                && (parts?.children.length ?? 0) > 0
                && loading?.classList.contains("hidden"),
              );
            }, undefined, { timeout: 60000 });
          } catch (error) {
            const sceneDiagnostics = await sceneFrame.evaluate(() => {
              const canvas = document.querySelector("#renderCanvas");
              const loading = document.querySelector("#loading");
              const parts = document.querySelector("#partList");
              let webglAvailable = false;
              try {
                webglAvailable = Boolean(
                  canvas instanceof HTMLCanvasElement
                  && (canvas.getContext("webgl2") || canvas.getContext("webgl")),
                );
              } catch {
                webglAvailable = false;
              }
              return {
                babylonAvailable: typeof globalThis.BABYLON !== "undefined",
                webglAvailable,
                canvas: canvas ? {
                  width: canvas.getBoundingClientRect().width,
                  height: canvas.getBoundingClientRect().height,
                } : null,
                loadingClass: loading?.className ?? null,
                componentCount: parts?.children.length ?? 0,
                embeddedMode: document.documentElement.classList.contains("embedded"),
                scriptSources: [...document.scripts].map((script) => script.src).filter(Boolean),
                pageTitle: document.title,
              };
            }).catch((diagnosticError) => ({
              diagnosticError: diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError),
            }));
            throw new Error(
              (error instanceof Error ? error.message : String(error))
              + " | Smartphone Prototype Lab readiness: " + JSON.stringify(sceneDiagnostics),
            );
          }
          const scene = await sceneFrame.evaluate(() => {
            const canvas = document.querySelector("#renderCanvas");
            const bodyText = document.body.innerText.trim();
            return {
              title: document.querySelector("h1")?.textContent?.trim() ?? "",
              canvasWidth: canvas?.getBoundingClientRect().width ?? 0,
              canvasHeight: canvas?.getBoundingClientRect().height ?? 0,
              componentCount: document.querySelector("#partList")?.children.length ?? 0,
              controlCount: document.querySelectorAll("button, input, select").length,
              embeddedMode: document.documentElement.classList.contains("embedded"),
              contentLength: bodyText.length,
            };
          });
          assert.equal(scene.title, "Smartphone Prototype Lab", "The embedded scene should render its own specialist title.");
          assert.ok(scene.canvasWidth > 200 && scene.canvasHeight > 200, "The Babylon canvas should occupy a visible scene viewport.");
          assert.ok(scene.componentCount > 0, "The scene should populate its component inspector.");
          assert.ok(scene.controlCount >= 10, "The scene should expose its interactive production and inspection controls.");
          assert.equal(scene.embeddedMode, true, "The specialist scene should receive its embedded ToolShell presentation.");
          await sceneFrame.locator("#assembleBtn").click();
          await sceneFrame.waitForFunction(
            () => (document.querySelector("#viewLabel")?.textContent ?? "").toUpperCase().includes("ASSEMBLED"),
            undefined,
            { timeout: 10000 },
          );
          await sceneFrame.locator("#explodeBtn").click();
          await sceneFrame.waitForFunction(
            () => (document.querySelector("#viewLabel")?.textContent ?? "").toUpperCase().includes("EXPLODED"),
            undefined,
            { timeout: 10000 },
          );
          await sceneFrame.locator('[data-display-mode="lcd"]').click();
          await sceneFrame.waitForFunction(
            () => (document.querySelector("#displayArchitectureLabel")?.textContent ?? "").toUpperCase().includes("LCD"),
            undefined,
            { timeout: 10000 },
          );
          contentLength = scene.contentLength;
          interactiveControlCount = scene.controlCount;
        } else {
          await page.waitForFunction(() => {
            const section = document.querySelector("section.env-tool-interface[data-env-tool-id]");
            const content = section?.textContent?.trim() ?? "";
            const control = section?.querySelector("input, textarea, select, button, [role='button'], [role='switch']");
            return Boolean(section?.getAttribute("data-env-tool-id") && content.length > 12 && control);
          }, undefined, { timeout: 30000 });
          contentLength = (await toolInterface.innerText()).trim().length;
          interactiveControlCount = await toolInterface.locator(
            "input, textarea, select, button, [role='button'], [role='switch']",
          ).count();
        }
        const overflow = await page.evaluate(() => Math.max(
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
          document.body.scrollWidth - document.body.clientWidth,
        ));
        assert.ok(toolId, href + " must render a stable data-env-tool-id.");
        assert.ok(title.length > 0, href + " must render a visible H1.");
        assert.ok(contentLength > 12, href + " must render non-empty engine content.");
        assert.ok(interactiveControlCount > 0, href + " must render at least one interactive tool control.");
        assert.ok(overflow <= 1, href + " must fit a 390px mobile viewport without horizontal overflow.");
        assert.deepEqual(
          failures.slice(beforePageErrors),
          [],
          href + " must not emit uncaught browser errors while its tool engine renders.",
        );
        renderedToolRouteResults.push({
          href,
          status: "passed",
          toolId,
          title,
          contentLength,
          interactiveControlCount,
          viewportWidth: 390,
          horizontalOverflow: overflow,
        });
      } catch (error) {
        renderedToolRouteResults.push({
          href,
          status: "failed",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    await writeFile(
      resolve(outputDir, "design-tool-route-render-audit.json"),
      JSON.stringify({
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        browser: browserName,
        viewport: { width: 390, height: 844 },
        advertisedToolCount: advertisedCount,
        renderedToolRouteResults,
        summary: {
          passed: renderedToolRouteResults.filter((item) => item.status === "passed").length,
          failed: renderedToolRouteResults.filter((item) => item.status === "failed").length,
          complete: renderedToolRouteResults.length === advertisedCount
            && renderedToolRouteResults.every((item) => item.status === "passed"),
        },
      }, null, 2) + "\n",
    );
    const failedRenderedRoutes = renderedToolRouteResults.filter((item) => item.status !== "passed");
    assert.equal(renderedToolRouteResults.length, advertisedCount, "Every advertised Design route must receive a browser render result.");
    assert.deepEqual(failedRenderedRoutes, [], "Every Design route must render its real interactive ToolShell at mobile width.");
    console.log("PASS Design tool render audit: " + renderedToolRouteResults.length + " routes rendered an interactive tool interface at 390px.");
    await page.setViewportSize({ width: 1440, height: 1000 });
    const categoryResponse = await page.goto(baseUrl + "/tools/design", { waitUntil: "domcontentloaded", timeout: 60000 });
    assert.ok(categoryResponse && categoryResponse.ok(), "Design category route should reopen after the tool render audit.");
    await page.waitForLoadState("networkidle", { timeout: 30000 });
  }

  const search = page.getByRole("textbox", { name: "Search design tools" });
  await search.focus();
  await page.keyboard.insertText("Gradient Token Generator");
  await page.getByText("1 tool found", { exact: true }).waitFor({ state: "visible", timeout: 10000 });
  const generatedGradientToken = page.locator('a[href="/tools/design/gradient-token-generator"]:visible');
  await generatedGradientToken.waitFor({ state: "visible" });
  assert.equal(await cards.count(), 1, "Search should find the generated Gradient Token Generator alone");

  await search.fill("");
  const filterGradientseffects = page.getByRole("button", { name: "Gradients & effects", exact: true });
  await filterGradientseffects.focus();
  await page.keyboard.press("Enter");
  await page.locator('a[href="/tools/design/shadow-builder"]:visible').waitFor({ state: "visible" });
  assert.ok(await cards.count() > 7, "Effects filter should include the generated effect workflows");

  const filterUIcomponents = page.getByRole("button", { name: "UI components", exact: true });
  await filterUIcomponents.focus();
  await page.keyboard.press("Enter");
  await page.locator('a[href="/tools/design/button-builder"]:visible').waitFor({ state: "visible" });
  assert.ok(await cards.count() > 2, "Components filter should include generated component workflows");

  const filterSVGbackgrounds = page.getByRole("button", { name: "SVG & backgrounds", exact: true });
  await filterSVGbackgrounds.focus();
  await page.keyboard.press("Enter");
  await page.locator('a[href="/tools/design/pattern-generator"]:visible').waitFor({ state: "visible" });
  assert.ok(await cards.count() > 2, "SVG filter should include generated pattern and artwork workflows");

  const filterColorpalettes = page.getByRole("button", { name: "Color & palettes", exact: true });
  await filterColorpalettes.focus();
  await page.keyboard.press("Enter");
  await page.locator('a[href="/tools/design/color-builder"]:visible').waitFor({ state: "visible" });
  assert.ok(await cards.count() > 7, "Color filter should include generated color workflows");

  const filterAccessibility = page.getByRole("button", { name: "Accessibility", exact: true });
  await filterAccessibility.focus();
  await page.keyboard.press("Enter");
  assert.equal(await cards.count(), 3, "Accessibility group should retain the three curated tools");

  const filterAlltools = page.getByRole("button", { name: "All tools", exact: true });
  await filterAlltools.focus();
  await page.keyboard.press("Enter");
  const restoredCount = await cards.count();
  assert.equal(restoredCount, advertisedCount, "All tools filter should restore the full Design catalogue");
  await page.screenshot({ path: resolve(outputDir, `design-category-${browserName}-desktop.png`), fullPage: true });

  for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(viewport);
    assert.equal(await cards.count(), advertisedCount, `Layout should retain every Design card at ${viewport.width}px`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `Design category should not horizontally overflow a ${viewport.width}px viewport`);
    if (viewport.width === 390) {
      await page.screenshot({ path: resolve(outputDir, `design-category-${browserName}-mobile.png`), fullPage: true });
    }
  }

  // Exercise the actual palette engine, not only its category-card presentation.
  await page.setViewportSize({ width: 1280, height: 900 });
  const paletteResponse = await page.goto(baseUrl + "/tools/design/palette-generator", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.ok(paletteResponse && paletteResponse.ok(), "Palette Generator route should respond successfully");
  // Wait for client hydration so the React click handler is attached before exercising downloads.
  await page.waitForLoadState("networkidle", { timeout: 30000 });
  const swatchExport = page.locator('[aria-labelledby="palette-swatch-export-heading"]');
  await swatchExport.waitFor({ state: "visible" });
  // Wait for React to attach its event props before testing the controlled select.
  await page.waitForFunction(() => {
    const control = document.querySelector("#palette-count");
    return control instanceof HTMLSelectElement &&
      Object.keys(control).some((key) => key.startsWith("__reactProps$"));
  }, undefined, { timeout: 30000 });
  await page.locator("#palette-count").selectOption("6");
  try {
    await page.getByLabel("Edit palette color 6").waitFor({ state: "visible" });
  } catch (error) {
    const paletteDiagnostic = await page.evaluate(() => {
      const count = document.querySelector("#palette-count");
      const editors = [...document.querySelectorAll('input[aria-label^="Edit palette color"]')];
      return {
        selectValue: count instanceof HTMLSelectElement ? count.value : null,
        editorCount: editors.length,
        editorLabels: editors.map((node) => node.getAttribute("aria-label")),
        exportPanelVisible: Boolean(document.querySelector('[aria-labelledby="palette-swatch-export-heading"]')?.getBoundingClientRect().height),
        appRoot: document.querySelector("#root")?.getAttribute("data-hydrated") ?? null,
      };
    });
    console.error("DESIGN_PALETTE_BROWSER_DIAGNOSTIC:", JSON.stringify(paletteDiagnostic));
    throw error;
  }
  const [pngDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }),
    page.getByTestId("palette-download-png").click(),
  ]);
  assert.match(pngDownload.suggestedFilename(), /\.png$/i, "Palette PNG export should produce a PNG file");
  const pngPath = resolve(outputDir, `palette-swatches-${browserName}.png`);
  await pngDownload.saveAs(pngPath);
  const pngBytes = await readFile(pngPath);
  assert.deepEqual([...pngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "Palette download must contain a real PNG signature");
  assert.ok(pngBytes.length > 1000, "Palette PNG should contain the rendered swatch sheet, not an empty file");

  const [svgDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }),
    swatchExport.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  assert.equal(svgDownload.suggestedFilename(), "env-palette-swatches.svg", "Palette SVG export should retain its SVG filename");
  const svgPath = resolve(outputDir, `palette-swatches-${browserName}.svg`);
  await svgDownload.saveAs(svgPath);
  const svgContent = await readFile(svgPath, "utf8");
  assert.match(svgContent, /<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, "Palette SVG export should be a valid standalone SVG document");
  assert.match(svgContent, /enV color palette/, "Palette SVG export should contain its accessible title");

  const layoutSelect = page.getByLabel("Page preview layout");
  await layoutSelect.waitFor({ state: "visible" });
  for (const layout of ["landing", "dashboard", "forms", "content"]) {
    await layoutSelect.selectOption(layout);
    const preview = page.locator(`[data-testid="palette-preview-${layout}"]`);
    await preview.waitFor({ state: "visible" });
    await preview.screenshot({ path: resolve(outputDir, `palette-preview-${browserName}-${layout}-light.png`) });
  }
  await page.getByLabel("Preview color theme").selectOption("dark");
  for (const layout of ["landing", "dashboard", "forms", "content"]) {
    await layoutSelect.selectOption(layout);
    const preview = page.locator(`[data-testid="palette-preview-${layout}"]`);
    await preview.waitFor({ state: "visible" });
    await preview.screenshot({ path: resolve(outputDir, `palette-preview-${browserName}-${layout}-dark.png`) });
  }

  // Verify the real gradient stop editor reorders through its keyboard-accessible controls.
  // Native HTML drag-and-drop remains implemented and is covered by its source and engine regression gates;
  // keyboard acceptance is deterministic across Chromium, Firefox and WebKit.
  const gradientResponse = await page.goto(baseUrl + "/tools/design/gradient-generator", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.ok(gradientResponse && gradientResponse.ok(), "Gradient Generator route should respond successfully");
  // Wait for the gradient route's client-side editor to hydrate before keyboard interaction.
  await page.waitForLoadState("networkidle", { timeout: 30000 });
  const endStopRow = page.locator('[data-testid="gradient-stop-end"]');
  const moveEarlier = endStopRow.getByRole("button", { name: "Move stop 3 earlier" });
  await moveEarlier.waitFor({ state: "visible" });
  assert.equal(await moveEarlier.isEnabled(), true, "The third stop must expose an enabled Move earlier control");
  await moveEarlier.focus();
  assert.equal(await moveEarlier.evaluate((element) => element === document.activeElement), true, "Gradient reorder control should receive keyboard focus");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const endPosition = document.querySelector('[data-testid="gradient-stop-end"] input[type="number"]')?.value;
    const middlePosition = document.querySelector('[data-testid="gradient-stop-middle"] input[type="number"]')?.value;
    return endPosition === "50" && middlePosition === "100";
  }, { timeout: 10000 });
  assert.equal(await page.getByRole("button", { name: "Move stop 2 earlier" }).isVisible(), true, "Keyboard reorder controls should remain available after state changes");

  assert.deepEqual(failures, [], "Design category, palette and gradient routes should not emit uncaught browser errors");
  console.log("PASS Design browser audit: " + advertisedCount + " tools, search, keyboard filters, 3 viewport widths and 4 page previews in light/dark themes.");
  } finally {
    await browser.close();
  }
}
