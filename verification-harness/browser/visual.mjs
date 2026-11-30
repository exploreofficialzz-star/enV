import { chromium } from "/home/claude/.npm-global/lib/node_modules/playwright/index.mjs";
import { start } from "./server.mjs";
import fs from "node:fs";
const server = await start(4173);
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
await page.goto("http://localhost:4173/__test/visual.html");
await page.waitForFunction(() => window.ready === true, null, { timeout: 15000 });
const jobs = [["studio-booth","16:9"],["pro-console","16:9"],["neon-stage","16:9"],["lyric-video","16:9"],["minimal","16:9"],["studio-booth","9:16"],["lyric-video","9:16"],["neon-stage","1:1"]];
for (const [scene, aspect] of jobs) {
  const dataUrl = await page.evaluate(([s, a]) => window.renderScene(s, a), [scene, aspect]);
  fs.writeFileSync(`/tmp/browser/out/${scene}-${aspect.replace(":", "x")}.png`, Buffer.from(dataUrl.split(",")[1], "base64"));
}
console.log("rendered", jobs.length, "scenes; errors:", errors.length ? errors : "none");
await browser.close(); server.close();
