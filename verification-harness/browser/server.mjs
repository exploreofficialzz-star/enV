import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import module from "node:module";
const ROOT = "/home/claude/w/enV";
const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".ts": "text/javascript", ".html": "text/html", ".wav": "audio/wav", ".onnx": "application/octet-stream" };
export const requests = [];
export function start(port = 4173) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/__requests") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(requests)); return; }
    if (url.pathname === "/__reset") { requests.length = 0; res.writeHead(200); res.end("ok"); return; }
    let file;
    if (url.pathname.startsWith("/__e2e/")) file = path.join("/tmp/e2e", url.pathname.slice(7));
    else if (url.pathname.startsWith("/__test/")) file = path.join("/tmp/browser", url.pathname.slice(8));
    else if (url.pathname.startsWith("/ort/") || url.pathname.startsWith("/models/")) file = path.join("/tmp/e2e/sep", url.pathname);
    else if (url.pathname.startsWith("/worklets/")) file = path.join(ROOT, "public" + url.pathname);
    else file = path.join(ROOT, url.pathname);
    requests.push({ path: url.pathname, range: req.headers.range ?? null });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404, { "content-type": "text/plain" }); res.end("not found " + url.pathname); return; }
    const ext = path.extname(file);
    let body = fs.readFileSync(file);
    if (ext === ".ts") body = module.stripTypeScriptTypes(body.toString("utf8"));
    const headers = { "content-type": types[ext] ?? "application/octet-stream", "cache-control": "no-store", "accept-ranges": "bytes" };
    const range = req.headers.range && /bytes=(\d+)-/.exec(req.headers.range);
    if (range && ext === ".onnx") {
      const start = Number(range[1]);
      if (start >= body.length) { res.writeHead(416); res.end(); return; }
      res.writeHead(206, { ...headers, "content-length": body.length - start, "content-range": `bytes ${start}-${body.length - 1}/${body.length}` });
      res.end(body.subarray(start)); return;
    }
    res.writeHead(200, { ...headers, "content-length": body.length });
    if (ext === ".onnx") { // trickle so a client can abort mid-way
      let offset = 0; const send = () => { if (offset >= body.length || res.destroyed) { res.end(); return; } res.write(body.subarray(offset, offset + 262144)); offset += 262144; setTimeout(send, 2); }; send(); return;
    }
    res.end(body);
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}
