import { chromium } from "/home/claude/.npm-global/lib/node_modules/playwright/index.mjs";
import { start } from "./server.mjs";
import fs from "node:fs";
process.env.PLAYWRIGHT_BROWSERS_PATH ??= "/opt/pw-browsers";
const server = await start(4180);
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1100, height: 2600 } });
const page = await context.newPage();
const issues = [];
page.on("pageerror", (e) => issues.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error" && !/music-practice|same key|Failed to load resource/.test(m.text())) issues.push("console.error: " + m.text().slice(0, 240)); });
let failed = 0;
const check = (ok, msg) => { console.log((ok ? "  PASS " : "  FAIL ") + msg); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const panel = page.locator('section[aria-label="Song analysis"]');
const analyseBtn = page.getByRole("button", { name: /Estimate BPM \/ key|Cancel analysis/ });
const body = () => page.locator("body").innerText();
const load = async (name) => { await page.locator("#music-studio-source-picker").setInputFiles(`/home/claude/work/e2e-analysis/${name}`); await page.waitForFunction(() => /Source ready/.test(document.body.innerText) || !document.querySelector("button[disabled]")?.textContent?.includes("Estimate"), null, { timeout: 20000 }); await sleep(600); };
const stat = async (label) => (await panel.locator("div", { has: page.locator(`div:text-is("${label}")`) }).last().innerText()).replace(/\s+/g, " ");

await page.goto("http://localhost:4180/");
await page.waitForSelector("#music-studio-source-picker", { state: "attached" });

console.log("\n1. Analyse a 28.8 s song (drums 100 BPM, Am-F-C-G, 12 bars)");
await load("song.wav");
check(await analyseBtn.isEnabled(), "button enabled once a source is loaded");
let t0 = Date.now(); await analyseBtn.click();
await panel.waitFor({ timeout: 30000 }); console.log(`  analysis took ${((Date.now() - t0) / 1000).toFixed(2)} s`);
const tempoText = await stat("Tempo"), keyText = await stat("Key"), timeText = await stat("Time");
console.log("  tempo:", tempoText, "| key:", keyText, "| time:", timeText);
const bpm = parseFloat(tempoText.replace(/^Tempo\s*/, ""));
check(Math.abs(bpm - 100) < 1.5, `tempo ${bpm} is within 1.5 of 100`);
check(/A minor|C major/.test(keyText), "key is A minor or C major (relative keys share notes)");
check(/4\/4/.test(timeText), "time signature 4/4");
const labels = await panel.locator('[role="group"][aria-label="Chord timeline"] button').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
console.log("  chord blocks:", labels.slice(0, 8).join(" | "), "…", labels.length, "total");
for (const c of ["Am", "F", "C", "G"]) check(labels.some((l) => l.startsWith(c + " at")), `chord ${c} found on the timeline`);
check(/Most used chords/.test(await panel.innerText()) && /Chords that fit/.test(await panel.innerText()), "most used + in-key chord sections present");
check(/estimates/i.test(await panel.innerText()), "estimates disclaimer shown");
check(await panel.getByRole("button", { name: /Metronome matches/ }).count() === 1, "metronome was set to the detected tempo automatically");

console.log("\n2. Tempo readings, half/double time and the metronome");
const dbl = panel.getByRole("button", { name: /double time/ });
const dblValue = parseFloat((await dbl.innerText()).trim()); const dblRounded = Math.round(dblValue);
console.log("  double-time chip:", (await dbl.innerText()).trim());
await dbl.click();
check(Math.abs(parseFloat((await stat("Tempo")).replace(/^Tempo\s*/, "")) - dblValue) < 0.05, `tempo card follows the chosen reading (${dblValue})`);
check(await panel.getByRole("button", { name: new RegExp(`Set metronome to ${dblRounded}`) }).count() === 1, `button offers to set the metronome to ${dblRounded}`);
await panel.getByRole("button", { name: new RegExp(`Set metronome to ${dblRounded}`) }).click();
check(await panel.getByRole("button", { name: /Metronome matches/ }).count() === 1, `after clicking, the metronome matches ${dblRounded}`);
const halfChip = panel.getByRole("button", { name: /half time/ }); await halfChip.click();
check(await panel.getByRole("button", { name: /Set metronome to 50/ }).count() === 1, "half time (about 50) is offered too");

console.log("\n3. Tap a chord to jump, and the playhead readout follows");
const second = await panel.locator('[role="group"][aria-label="Chord timeline"] button[aria-label^="F at"]').first();
await second.click(); await sleep(500);
const ct = await page.evaluate(() => document.querySelector('audio[aria-label="Music Studio transport audio"]').currentTime);
check(Math.abs(ct - 2.4) < 0.3, `audio jumped to the F chord (currentTime ${ct.toFixed(2)} s, expected about 2.4)`);
const nowText = await stat("Now playing"); console.log("  now playing:", nowText);
check(/Now playing\s*F\b/.test(nowText) && /Bar \d+ · beat \d/.test(nowText), "Now playing shows chord F with a bar and beat (not the previous chord)");
await panel.locator('[role="group"][aria-label="Chord timeline"] button[aria-label^="G at"]').first().click(); await sleep(500);
check(/Now playing\s*G\b/.test(await stat("Now playing")), "tapping G shows G");

console.log("\n4. Changing the file clears the old analysis");
await load("melody.wav");
check(await panel.count() === 0, "panel is gone after loading a different file");

console.log("\n5. Melody clip (4 s, solo line, no pulse): weak tempo is shown as a guess and not acted on")
await analyseBtn.click(); await panel.waitFor({ timeout: 20000 });
const t2 = await stat("Tempo"); console.log("  tempo card:", t2);
check(/~\s*80/.test(t2) && /Weak guess/.test(t2), "weak tempo is marked with ~ and explained");
check(await panel.getByRole("button", { name: /Set metronome to 80/ }).count() === 1, "metronome was NOT auto-set to the weak guess (still offers 'Set metronome to 80')");
check(/Metronome was left alone|left the metronome alone|metronome was left alone/.test(await body()), "status says the metronome was left alone");
const dl = page.waitForEvent("download", { timeout: 30000 });
await panel.getByRole("button", { name: /Download melody as MIDI/ }).click();
const d = await dl; await d.saveAs("/home/claude/work/e2e-analysis/out.mid");
check(d.suggestedFilename() === "melody-melody.mid", `downloaded ${d.suggestedFilename()}`);
const bytes = fs.readFileSync("/home/claude/work/e2e-analysis/out.mid"); let o = 22; const pitches = []; let tempo = 0;
while (o < bytes.length) { let b; do { b = bytes[o++]; } while (b & 0x80); const st = bytes[o]; if (st === 0xff) { const ty = bytes[o+1], len = bytes[o+2]; if (ty === 0x51) tempo = (bytes[o+3]<<16)|(bytes[o+4]<<8)|bytes[o+5]; o += 3 + len; if (ty === 0x2f) break; } else if ((st & 0xf0) === 0x90) { if (bytes[o+2] > 0) pitches.push(bytes[o+1]); o += 3; } else if ((st & 0xf0) === 0x80) o += 3; else if ((st & 0xf0) === 0xc0) o += 2; else break; }
console.log("  MIDI pitches:", pitches.join(","), "| tempo", Math.round(60000000 / tempo), "BPM");
check(pitches.join(",") === "57,60,64,62,59", "MIDI holds exactly the five sung notes");
await sleep(300); check(/Saved 5 notes/.test(await panel.innerText()), "panel confirms 'Saved 5 notes'");

console.log("\n5b. Silence: no tempo at all, and melody to MIDI says why it cannot work")
await load("silence.wav"); await analyseBtn.click(); await panel.waitFor({ timeout: 20000 });
const t3 = await stat("Tempo"); console.log("  tempo card:", t3);
check(/—/.test(t3) && /No steady beat/.test(t3), "no-tempo case shows a dash and an explanation, not 0 BPM");
check(await panel.getByText("Feels different? Try").count() === 0, "tempo readings row hidden when there is no tempo");
let gotDownload = false; page.once("download", () => { gotDownload = true; });
await panel.getByRole("button", { name: /Download melody as MIDI/ }).click(); await sleep(1500);
check(!gotDownload && /No clear melody was found/.test(await panel.innerText()), "no file is produced for silence and the panel explains why");

console.log("\n6. Cancel while a 173 s track is being analysed");
await load("long.wav");
t0 = Date.now(); await analyseBtn.click();
await page.getByRole("button", { name: /Cancel analysis/ }).waitFor({ timeout: 3000 }).then(() => check(true, "button turns into 'Cancel analysis' while running"), () => check(false, "button never showed Cancel analysis"));
await sleep(150);
const progressSeen = /Analysing song… \d+%/.test(await body()); check(progressSeen, "status shows a live percentage");
await page.getByRole("button", { name: /Cancel analysis/ }).click(); await sleep(1500);
check(/Analysis canceled/.test(await body()) && await panel.count() === 0, "canceled: status says so and no panel appears");

console.log("\n7. Full-length analysis time, then switching file mid-run");
t0 = Date.now(); await analyseBtn.click(); await panel.waitFor({ timeout: 60000 });
console.log(`  173 s track analysed in ${((Date.now() - t0) / 1000).toFixed(1)} s; tempo card: ${await stat("Tempo")}`);
await load("long.wav");   // reload same file resets
await analyseBtn.click(); await sleep(200);
await page.locator("#music-studio-source-picker").setInputFiles("/home/claude/work/e2e-analysis/song.wav");
await sleep(6000);
check(await panel.count() === 0, "a run started on the old file never shows its result for the new file");
await load("song.wav").catch(() => {});
await analyseBtn.click(); await panel.waitFor({ timeout: 30000 });
check(Math.abs(parseFloat((await stat("Tempo")).replace(/^Tempo\s*/, "")) - 100) < 1.5, "a fresh run on the new file works");

console.log("\n8. A sharp key must still get chord and capo suggestions (these were empty for 10 of 24 keys)")
await load("fsharp-minor.wav"); await analyseBtn.click(); await panel.waitFor({ timeout: 30000 });
const keySharp = await stat("Key"); console.log("  key card:", keySharp);
check(/F# minor|A major/.test(keySharp), "detected F# minor (or its relative A major)");
const chips = await panel.locator("h4", { hasText: /^Chords that fit/ }).locator("xpath=..").locator("span.font-mono").count();
check(chips === 7, `seven in-key chords are listed (${chips})`);
const chordsText = (await panel.locator("h4", { hasText: /^Chords that fit/ }).locator("xpath=..").innerText()).replace(/\s+/g, " "); console.log("  ", chordsText.slice(0, 170));
check(!/[♯♭]/.test(chordsText), "chords use one spelling (#), not a mix of ♯/♭");
check(/Easy guitar shapes:.*(Capo \d|No capo)/.test(chordsText), "easy guitar shapes are shown");
const heardChips = await panel.locator("h4", { hasText: /^Chords that fit/ }).locator("xpath=..").locator("span.font-mono").evaluateAll((els) => els.filter((e) => e.parentElement.className.includes("bg-accent-soft")).map((e) => e.parentElement.innerText.replace(/\s+/g, " ").trim()));
console.log("  highlighted as heard:", heardChips.join(", "));
check(heardChips.length === 1 && /F#m/.test(heardChips[0]), "exactly F#m is highlighted (the piece is 93% F#m; its brief F# and C# major chords are not in the key)");

console.log("\nPage errors / console errors:", issues.length ? issues : "none");
console.log(failed ? `\n${failed} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
