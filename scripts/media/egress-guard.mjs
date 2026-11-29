import http from "node:http";
import net from "node:net";
import dns from "node:dns/promises";
import { isPrivateIp } from "./url-security.mjs";

/**
 * A tiny local forward proxy that refuses any destination that is not a public address.
 *
 * Opening the processor to "any website" means yt-dlp (and ffmpeg) will follow whatever a
 * page embeds or redirects to. Without a guard a hostile page could point them at
 * 127.0.0.1, the cloud metadata address or other internal services. yt-dlp has no such
 * protection, so unregistered ("web") sources are run with `--proxy` pointing here. The
 * guard resolves each hostname itself, rejects the request if any resolved address is
 * private/loopback/link-local, and connects to the address it validated (so a DNS answer
 * cannot change between the check and the connection).
 */
export function createEgressGuard({
  lookup = (host) => dns.lookup(host, { all: true, verbatim: true }),
  isBlocked = isPrivateIp,
  connectTimeoutMs = 15000,
  maxConnections = 64,
  onBlock = () => {},
} = {}) {
  const sockets = new Set();

  async function resolvePublic(rawHost) {
    const host = String(rawHost || "").replace(/^\[|\]$/g, "");
    if (!host) throw new Error("empty host");
    if (net.isIP(host)) {
      if (isBlocked(host)) throw new Error("blocked address");
      return host;
    }
    const records = await lookup(host);
    if (!Array.isArray(records) || !records.length || records.some((record) => isBlocked(record.address))) {
      throw new Error("blocked address");
    }
    return records[0].address;
  }

  function deny(socketOrRes, host) {
    onBlock(host);
    if (typeof socketOrRes.writeHead === "function") {
      socketOrRes.writeHead(403, { "content-type": "text/plain" });
      socketOrRes.end("Destination is not a public internet address.");
    } else {
      socketOrRes.end("HTTP/1.1 403 Forbidden\r\nconnection: close\r\ncontent-length: 0\r\n\r\n");
    }
  }

  const server = http.createServer(async (req, res) => {
    let target;
    try { target = new URL(req.url || ""); } catch { res.writeHead(400); res.end(); return; }
    if (target.protocol !== "http:") { res.writeHead(400); res.end(); return; }
    let address;
    try { address = await resolvePublic(target.hostname); } catch { deny(res, target.hostname); return; }
    const headers = { ...req.headers, host: target.host };
    delete headers["proxy-connection"];
    delete headers["proxy-authorization"];
    const upstream = http.request({
      host: address, port: Number(target.port || 80), method: req.method,
      path: `${target.pathname}${target.search}`, headers, timeout: connectTimeoutMs,
    }, (upstreamResponse) => {
      res.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(res);
    });
    upstream.on("timeout", () => upstream.destroy(new Error("timeout")));
    upstream.on("error", () => { if (!res.headersSent) { res.writeHead(502); } res.end(); });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });

  server.on("connect", async (req, clientSocket, head) => {
    sockets.add(clientSocket);
    clientSocket.on("close", () => sockets.delete(clientSocket));
    clientSocket.on("error", () => clientSocket.destroy());
    if (sockets.size > maxConnections) { clientSocket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n"); return; }
    let host; let port;
    try {
      const target = new URL(`http://${req.url}`);
      host = target.hostname;
      port = Number(target.port || 443);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("bad port");
    } catch { clientSocket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); return; }
    let address;
    try { address = await resolvePublic(host); } catch { deny(clientSocket, host); return; }
    const upstream = net.connect({ host: address, port });
    sockets.add(upstream);
    upstream.setTimeout(connectTimeoutMs, () => upstream.destroy());
    upstream.once("connect", () => {
      upstream.setTimeout(0);
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    const close = () => { upstream.destroy(); clientSocket.destroy(); };
    upstream.on("error", close);
    upstream.on("close", () => { sockets.delete(upstream); clientSocket.destroy(); });
    clientSocket.on("close", () => upstream.destroy());
  });

  return {
    /** Listens on an ephemeral loopback port and resolves with the proxy URL. */
    listen() {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          server.off("error", reject);
          const { port } = server.address();
          resolve({ port, url: `http://127.0.0.1:${port}` });
        });
      });
    },
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}