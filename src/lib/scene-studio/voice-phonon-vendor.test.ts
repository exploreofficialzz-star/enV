import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PHONON_RUNTIME_BASE, PHONON_RUNTIME_VERSION } from "./voice-phonon.ts";

const root = new URL(`../../../public${PHONON_RUNTIME_BASE}`, import.meta.url);

interface VendorManifest {
  package: string;
  version: string;
  license: string;
  integrity: string;
  files: { path: string; bytes: number; sha256: string }[];
}

async function listFiles(dir: URL, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...(await listFiles(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`)));
    else out.push(`${prefix}${entry.name}`);
  }
  return out.sort();
}

test("the vendored phonon-tts runtime is exactly the files VENDOR.json pins", async () => {
  const manifest = JSON.parse(await readFile(new URL("VENDOR.json", root), "utf8")) as VendorManifest;
  assert.equal(manifest.package, "phonon-tts");
  assert.equal(manifest.version, PHONON_RUNTIME_VERSION);
  assert.equal(manifest.license, "MIT OR Apache-2.0");
  assert.match(manifest.integrity, /^sha512-[A-Za-z0-9+/]+=*$/);
  const onDisk = (await listFiles(root)).filter((path) => path !== "VENDOR.json" && path !== "README.md");
  assert.deepEqual(onDisk, manifest.files.map((f) => f.path).sort(), "no file may be added to or missing from the runtime");
  for (const file of manifest.files) {
    const bytes = await readFile(new URL(file.path, root));
    assert.equal(bytes.length, file.bytes, `${file.path} size`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256, `${file.path} hash`);
  }
});

test("the runtime has what the backend loads and leaves out the threaded build", async () => {
  const files = await listFiles(root);
  for (const needed of ["index.js", "worker.js", "hub.js", "client.js", "wasm/phonon_tts.js", "wasm/phonon_tts_bg.wasm", "wasm/phonon_tts_simd_bg.wasm", "LICENSE-MIT", "LICENSE-APACHE"]) {
    assert.ok(files.includes(needed), needed);
  }
  assert.equal(files.some((f) => f.startsWith("wasm-threads/")), false);
  const pkg = JSON.parse(await readFile(new URL("package.json", root), "utf8")) as { name: string; version: string };
  assert.deepEqual([pkg.name, pkg.version], ["phonon-tts", PHONON_RUNTIME_VERSION]);
  // Every relative import of the vendored modules resolves to a vendored file.
  for (const file of files.filter((f) => f.endsWith(".js"))) {
    const source = await readFile(new URL(file, root), "utf8");
    for (const match of source.matchAll(/(?:^|\n)\s*(?:import|export)[^'"\n]*?from\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const target = new URL(match[1], new URL(file, root)).href.slice(root.href.length);
      assert.ok(files.includes(target), `${file} imports ${match[1]}`);
    }
  }
});
