import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createHash } from "node:crypto";
import { main, parseArgs } from "./fetch-separation-assets.mjs";

const files = {
  "/dist/ort.wasm.min.mjs": "export const wasm = 1;",
  "/dist/ort.webgpu.min.mjs": "export const gpu = 1;",
  "/dist/ort-wasm-simd-threaded.wasm": Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 9, 9]),
  "/dist/ort-wasm-simd-threaded.mjs": "export default 1;",
  "/dist/ort-wasm-simd-threaded.jsep.wasm": Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 7]),
  "/dist/ort.min.js": "not wanted",
  "/dist/ort.all.min.mjs": "not wanted",
};
const model = Buffer.alloc(200_000, 7);

async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;
  try { await run(base); } finally { server.close(); }
}
const routes = (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/v1/package/npm/onnxruntime-web@1.22.0/flat") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ files: Object.keys(files).map((name) => ({ name })) })); return; }
  const m = /^\/npm\/onnxruntime-web@1\.22\.0(\/dist\/.+)$/.exec(url.pathname);
  if (m && files[m[1]]) { res.writeHead(200, { "content-type": "application/octet-stream" }); res.end(files[m[1]]); return; }
  if (url.pathname === "/model.onnx") { res.writeHead(200, { "content-type": "application/octet-stream" }); res.end(model); return; }
  if (url.pathname === "/html.onnx") { res.writeHead(200, { "content-type": "text/html" }); res.end("<html></html>"); return; }
  res.writeHead(404); res.end("nope");
};

test("downloads only the runtime files the app loads, writes a manifest and optionally the model", async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "sep-assets-"));
  await withServer(routes, async (base) => {
    const lines = [];
    const downloaded = await main(["--cdn", base, "--data-api", base, "--out", out, "--model-url", `${base}/model.onnx`], (line) => lines.push(line));
    assert.deepEqual(downloaded.map((f) => f.name).sort(), ["ort-wasm-simd-threaded.jsep.wasm", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm", "ort.wasm.min.mjs", "ort.webgpu.min.mjs"]);
    assert.ok(!fs.existsSync(path.join(out, "ort", "ort.min.js")));
    const manifest = JSON.parse(fs.readFileSync(path.join(out, "ort", "manifest.json"), "utf8"));
    assert.equal(manifest.version, "1.22.0");
    for (const file of manifest.files) assert.equal(createHash("sha256").update(fs.readFileSync(path.join(out, "ort", file.name))).digest("hex"), file.sha256);
    assert.equal(fs.readFileSync(path.join(out, "models", "htdemucs_fp16weights.onnx")).length, model.length);
    assert.ok(lines.some((line) => line.includes(createHash("sha256").update(model).digest("hex"))), "the model hash is printed for pinning");
    assert.equal(fs.readdirSync(path.join(out, "ort")).filter((name) => name.endsWith(".part")).length, 0);
  });
});

test("fails clearly on missing layouts, HTML pages and bad options", async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "sep-assets-"));
  await withServer(routes, async (base) => {
    await assert.rejects(main(["--cdn", base, "--data-api", base, "--ort-version", "9.9.9", "--out", out], () => undefined), /Could not list/);
    await assert.rejects(main(["--cdn", base, "--data-api", base, "--out", out, "--model-url", `${base}/html.onnx`], () => undefined), /web page/);
  });
  assert.throws(() => parseArgs(["--nope"]), /Unknown option/);
  assert.equal(parseArgs([]).model, false);
  assert.equal(parseArgs(["--model"]).model, true);
});
