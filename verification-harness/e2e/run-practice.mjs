import { chromium } from "/home/claude/.npm-global/lib/node_modules/playwright/index.mjs";
import { start } from "/tmp/browser/server.mjs";
import fs from "node:fs";
const server = await start(4173);
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1100, height: 3000 } });
const page = await context.newPage();
const issues = []; page.on("pageerror", (e) => issues.push("pageerror: " + e.message)); page.on("console", (m) => { if (m.type() === "error" && !/music-practice|same key/.test(m.text())) issues.push("console.error: " + m.text().slice(0, 220)); });
// tap the pitch-safe player's output so we can measure what is actually played
await page.addInitScript(() => {
  const orig = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (this instanceof AudioWorkletNode && dest instanceof AudioDestinationNode && !window.__tap) {
      const ctx = this.context; const an = ctx.createAnalyser(); an.fftSize = 32768; an.smoothingTimeConstant = 0; orig.call(this, an); window.__tap = an; window.__tapRate = ctx.sampleRate;
    }
    return orig.call(this, dest, ...rest);
  };
  window.__dominant = () => { const an = window.__tap; if (!an) return null; const d = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(d); let b = 2; for (let i = 3; i < d.length; i++) if (d[i] > d[b]) b = i; const a = d[b-1], c = d[b], e = d[b+1]; const off = 0.5 * (a - e) / (a - 2*c + e); return (b + off) * window.__tapRate / an.fftSize; };
});
const log = (s) => console.log("•", s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto("http://localhost:4173/__e2e/index-practice.html");
await page.locator('input[type="file"]').first().setInputFiles("/tmp/browser/backing.wav");
await page.waitForTimeout(2500);
await page.getByText(/^Tempo:/).locator("input").fill("0.8");
await page.getByText(/^Pitch:/).locator("input").fill("3");
log("sliders -> " + (await page.getByText(/^Tempo:/).first().innerText()).trim() + " | " + (await page.getByText(/^Pitch:/).first().innerText()).trim());
await page.evaluate(() => document.querySelector("audio[controls]").play());
await page.waitForFunction(() => /Live mixer playing/.test(document.body.innerText), null, { timeout: 15000 });
log("live mixer started");
await sleep(2500);
const f1 = await page.evaluate(() => window.__dominant());
log(`t=2.5s: ${f1.toFixed(2)} Hz (chord 1 root C3 130.81 Hz + 3 semitones = ${(130.81 * Math.pow(2, 3/12)).toFixed(2)} Hz)`);
await sleep(4200);
const f2 = await page.evaluate(() => window.__dominant());
log(`t=6.7s: ${f2.toFixed(2)} Hz (chord changes at 4 s of music = 5 s at 0.8x; second root E3 164.81 + 3 st = ${(164.81 * Math.pow(2, 3/12)).toFixed(2)} Hz)`);
await page.getByText(/^Tempo:/).locator("input").fill("1");
await sleep(1500);
const f3 = await page.evaluate(() => window.__dominant());
log(`after moving speed back to 1.00x: ${f3.toFixed(2)} Hz (key must not move)`);
await page.getByText(/^Pitch:/).locator("input").fill("0");
await sleep(1500);
const f4 = await page.evaluate(() => window.__dominant());
log(`after moving key back to 0: ${f4.toFixed(2)} Hz`);
await page.evaluate(() => document.querySelector("audio[controls]").play());
await page.waitForFunction(() => /Paused\. The audio bar keeps your place/.test(document.body.innerText), null, { timeout: 5000 });
const afterPause = await page.evaluate(() => document.querySelector("audio[controls]").currentTime);
log(`pressing play again paused it; the audio bar kept the position at ${afterPause.toFixed(2)} s`);
await sleep(300);
await page.getByText(/^Tempo:/).locator("input").fill("0.8"); await page.getByText(/^Pitch:/).locator("input").fill("3");
const dl = page.waitForEvent("download", { timeout: 60000 });
await page.getByRole("button", { name: /Export at current speed and key/ }).click();
const d = await dl; await d.saveAs("/tmp/e2e/practice-export.wav"); log("exported " + d.suggestedFilename());
await page.waitForFunction(() => /Exported .* s at/.test(document.body.innerText), null, { timeout: 5000 }).then(async () => log((await page.locator("body").innerText()).match(/Exported [^\n]*/)?.[0]?.slice(0, 160))).catch(() => {});
console.log("issues:", issues.length ? issues : "none");
await browser.close(); server.close();
