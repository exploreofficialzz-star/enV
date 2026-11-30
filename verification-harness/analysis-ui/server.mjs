import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const HERE = "/home/claude/work/e2e-analysis", PUBLIC = "/home/claude/work/enV/public";
const types = { ".js": "text/javascript", ".html": "text/html", ".wav": "audio/wav" };
export function start(port = 4180) {
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, "http://x").pathname;
    const file = p === "/" ? path.join(HERE, "index.html") : p.startsWith("/worklets/") ? path.join(PUBLIC, p) : path.join(HERE, p);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("not found " + p); return; }
    const body = fs.readFileSync(file);
    res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store", "accept-ranges": "bytes", "content-length": body.length });
    res.end(body);
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}
