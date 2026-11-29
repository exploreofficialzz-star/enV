import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { createEgressGuard } from "./egress-guard.mjs";

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

/** Send a raw CONNECT request through the guard and resolve with the status line. */
function connectThrough(proxyPort, target) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxyPort, "127.0.0.1");
    let data = "";
    socket.on("data", (chunk) => {
      data += chunk.toString();
      if (data.includes("\r\n\r\n") || /^HTTP\/1\.1 \d{3}/.test(data)) { socket.destroy(); resolve(data.split("\r\n")[0]); }
    });
    socket.on("error", reject);
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
  });
}

function getThrough(proxyPort, absoluteUrl) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: proxyPort, path: absoluteUrl, headers: { host: new URL(absoluteUrl).host } }, (res) => {
      let body = "";
      res.on("data", (c) => { body += c; });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    }).on("error", reject);
  });
}

test("refuses loopback, metadata, private and link-local destinations (default policy)", async () => {
  const blocked = [];
  const guard = createEgressGuard({ onBlock: (host) => blocked.push(host) });
  const { port } = await guard.listen();
  try {
    for (const target of ["127.0.0.1:8790", "169.254.169.254:80", "10.0.0.5:443", "192.168.1.1:80", "[::1]:443", "100.64.0.1:443"]) {
      assert.match(await connectThrough(port, target), /403/, target);
    }
    const plain = await getThrough(port, "http://169.254.169.254/latest/meta-data/");
    assert.equal(plain.status, 403);
    assert.match(plain.body, /not a public/);
    assert.ok(blocked.length >= 7);
  } finally { await guard.close(); }
});

test("refuses a hostname when ANY of its addresses is private (DNS rebinding / split answers)", async () => {
  const guard = createEgressGuard({
    lookup: async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.1.2.3", family: 4 }],
  });
  const { port } = await guard.listen();
  try {
    assert.match(await connectThrough(port, "mixed.example:443"), /403/);
  } finally { await guard.close(); }
});

test("tunnels and proxies to a destination whose resolved address is allowed", async () => {
  const origin = http.createServer((req, res) => { res.end(`hello from ${req.headers.host}${req.url}`); });
  const originPort = await listen(origin);
  const lookups = [];
  const guard = createEgressGuard({
    lookup: async (host) => { lookups.push(host); return [{ address: "127.0.0.1", family: 4 }]; },
    isBlocked: () => false, // the test origin is on loopback; production policy is covered above
  });
  const { port } = await guard.listen();
  try {
    const plain = await getThrough(port, `http://media.test:${originPort}/clip?x=1`);
    assert.equal(plain.status, 200);
    assert.equal(plain.body, `hello from media.test:${originPort}/clip?x=1`);
    assert.match(await connectThrough(port, `media.test:${originPort}`), /200 Connection Established/);
    assert.ok(lookups.every((host) => host === "media.test"), "the guard resolves names itself");
  } finally { await guard.close(); origin.close(); }
});

test("rejects malformed proxy requests without crashing", async () => {
  const guard = createEgressGuard();
  const { port } = await guard.listen();
  try {
    assert.match(await connectThrough(port, "nonsense-without-port-but-private:99999"), /40[03]/);
    const res = await getThrough(port, "ftp://example.com/x").catch(() => ({ status: 0 }));
    assert.ok([0, 400].includes(res.status));
  } finally { await guard.close(); }
});