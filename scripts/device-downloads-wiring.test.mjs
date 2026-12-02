import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const ANDROID = "apps/android/app/src/main/java/com/chastech/env";

test("the URL downloader tries this device first, on its own, before enV's server, with nothing to choose", () => {
  const source = read("src/components/engines/url-media-engine.tsx");
  const device = source.indexOf("deviceFirst.tryDownload(");
  const configured = source.indexOf("config.configured) { setError(\"The URL media service is not configured. Set VITE_URL_MEDIA_PROCESSOR_URL to enable downloads");
  const server = source.indexOf("downloadUrlMediaFile(\n");
  assert.ok(device > 0 && configured > device && server > configured, "device first, then the service check, then the server");
  assert.equal(/DeviceDownloadPanel|serverError|setServerError/.test(source), false, "the old optional panel is gone");
  assert.equal(/own device|your phone|own connection instead|Save with/i.test(source.replace(/<details[\s\S]*?<\/details>/, "")), false, "no button or choice outside the quiet setup note");
  assert.equal(fs.existsSync(path.join(root, "src/components/engines/device-download-panel.tsx")), false);
  assert.match(source, /signal: nextController\.signal/, "Cancel stops the device attempt too");
});

test("the Music downloader and the server planner are untouched by the device route", () => {
  assert.equal(/device-first|device-helper|DeviceDownload/.test(read("src/components/engines/music-downloader-engine.tsx")), false);
  assert.equal(/device-first|device-helper/.test(read("src/lib/media/url-media.ts")), false, "the server request code knows nothing about the device route");
});

test("the web client never shows or follows the media links the helper found", () => {
  const client = read("src/lib/media/device-helper.ts");
  const first = read("src/lib/media/device-first.ts");
  assert.equal(/window\.open|location\.href\s*=/.test(client + first), false);
  assert.equal(/candidate\.url|\.mediaUrl/.test(first + client), false, "candidates carry labels and sizes, not links");
  assert.match(client, /message\.origin !== win\.location\.origin/, "replies are only accepted from this page's own origin");
});

test("the extension talks to no server of its own and keeps enV's origin in one place", () => {
  const dir = path.join(root, "apps/browser-extension/src");
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith(".js"))) {
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    assert.equal(/sendBeacon|XMLHttpRequest|WebSocket|EventSource/.test(source), false, `${file} must not open other channels`);
    if (file !== "config.js") assert.equal(/envtools\.store/.test(source.replace(/\/\/.*$/gm, "")), false, `${file} must not hard-code enV's origin`);
  }
});

test("Android tries the phone's own connection first, automatically, and never offers it as a choice", () => {
  for (const file of ["DeviceCaptureCore.kt", "DeviceCaptureDownloader.kt", "DeviceFirstPlan.kt", "DeviceFirstCapture.kt"]) {
    const source = read(`${ANDROID}/${file}`);
    assert.equal(/postJson|\/api\/backend|BuildConfig\.(?:API|BACKEND)/.test(source), false, `${file} must not use the enV server`);
  }
  assert.equal(fs.existsSync(path.join(root, `${ANDROID}/NativeDeviceCapture.kt`)), false, "the optional dialog is gone");
  const form = read(`${ANDROID}/NativeBackendToolForm.kt`);
  assert.equal(/NativeDeviceCaptureDialog|deviceCaptureOpen|Save with this phone/.test(form), false, "no button, dialog or choice");
  const device = form.indexOf("deviceFirstSave(context");
  const server = form.indexOf("NativeBackendEngine.execute(");
  assert.ok(device > 0 && server > device, "the phone route runs before the server call");
  assert.match(form, /tool\.engine\.type == "url-media"/, "only link downloaders use it");
  assert.match(form, /is DeviceFirstCapture\.Outcome\.Skipped -> null/, "anything but a saved file falls through to the server");
  assert.equal(/EXCLUDED_HOSTS = listOf\("youtube\.com", "youtu\.be", "youtube-nocookie\.com", "googlevideo\.com", "ytimg\.com", "music\.youtube\.com"\)/.test(read(`${ANDROID}/DeviceCaptureCore.kt`)), true);
  const manifest = read("apps/android/app/src/main/AndroidManifest.xml");
  assert.equal(/WRITE_EXTERNAL_STORAGE|READ_MEDIA|MANAGE_EXTERNAL_STORAGE/.test(manifest), false, "saving to Downloads needs no storage permission");
});

test("the excluded-site lists agree across the extension, the web client and Android", async () => {
  const { isExcludedHost } = await import("../apps/browser-extension/src/capture-core.js");
  const web = read("src/lib/media/device-first.ts");
  const webHosts = JSON.parse(/DEVICE_EXCLUDED_HOSTS = (\[[^\]]*\])/.exec(web)[1]);
  const kotlinHosts = [...read(`${ANDROID}/DeviceCaptureCore.kt`).matchAll(/EXCLUDED_HOSTS = listOf\(([^)]*)\)/g)][0][1].split(",").map((s) => s.trim().replace(/"/g, ""));
  for (const host of new Set([...webHosts, ...kotlinHosts, "m.youtube.com", "rr1---sn.googlevideo.com"])) assert.equal(isExcludedHost(host), true, `extension must exclude ${host}`);
  for (const host of kotlinHosts) assert.ok([...webHosts, "ytimg.com"].includes(host) || host === "ytimg.com", `web list should cover ${host}`);
  assert.equal(isExcludedHost("example.com"), false);
});
