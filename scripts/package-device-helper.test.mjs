import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildZip, readZip, OUTPUT, EXTENSION_DIR } from "./package-device-helper.mjs";

test("the helper archive is deterministic and every entry passes its checksum", () => {
  const first = buildZip(); const second = buildZip();
  assert.ok(first.equals(second));
  const files = readZip(first);
  assert.ok(files.size >= 12);
  for (const [name, entry] of files) assert.ok(entry.crcOk, `${name} checksum`);
  assert.ok([...files.keys()].every((name) => name.startsWith("enV-device-helper/")), "everything unzips into one folder");
});

test("the shipped manifest only lets enV's own origins use the page bridge and asks for no extra permissions", () => {
  const manifest = JSON.parse(readZip(buildZip()).get("enV-device-helper/manifest.json").data.toString("utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.content_scripts.flatMap((script) => script.matches).sort(), ["https://*.envtools.store/*", "https://envtools.store/*"]);
  assert.deepEqual([...manifest.permissions].sort(), ["declarativeNetRequest", "downloads", "offscreen", "scripting", "storage", "tabs", "webRequest"]);
  assert.equal(JSON.stringify(manifest).includes("127.0.0.1"), false, "test-only origins never ship");
  assert.equal(manifest.background.service_worker, "src/background.js");
  for (const icon of Object.values(manifest.icons)) assert.ok(fs.existsSync(`${EXTENSION_DIR}/${icon}`), icon);
});

test("every script and page the manifest and pages reference is in the archive", () => {
  const names = new Set([...readZip(buildZip()).keys()].map((name) => name.replace("enV-device-helper/", "")));
  for (const needed of ["manifest.json", "src/background.js", "src/bridge.js", "src/offscreen.html", "src/offscreen.js", "src/popup.html", "src/popup.js", "src/popup.css", "src/page-probe.js", "src/capture-core.js", "src/hls.js", "src/config.js"]) assert.ok(names.has(needed), needed);
});

test("the committed download is up to date with the sources (run `npm run build:device-helper` if this fails)", () => {
  assert.ok(fs.existsSync(OUTPUT), "public/downloads/enV-device-helper.zip is missing");
  assert.ok(fs.readFileSync(OUTPUT).equals(buildZip()), "public/downloads/enV-device-helper.zip is out of date");
});
