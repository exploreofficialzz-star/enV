#!/usr/bin/env node
/** Build the real Web app, start Vite, run the Business Studio browser audit, and stop Vite. */
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const host = process.env.EN_V_BUSINESS_AUDIT_HOST || "127.0.0.1";
const port = Number(process.env.EN_V_BUSINESS_AUDIT_PORT || 8189);
const baseUrl = "http://" + host + ":" + port;
const report = process.env.EN_V_BUSINESS_AUDIT_REPORT || "audit/business-studios-browser-audit.json";

async function runBuild() {
  console.log("Building the current Web application before starting the Business Studios browser audit.");
  const build = spawn("npm", ["run", "build"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, CI: "true" },
  });
  const code = await new Promise((resolveExit, reject) => {
    build.once("error", reject);
    build.once("exit", (exitCode, signal) => resolveExit(exitCode ?? (signal ? 1 : 0)));
  });
  if (code !== 0) throw new Error("Production build failed before the Business Studios browser audit (exit code " + code + ").");
}

await runBuild();
const server = spawn(process.execPath, [
  "scripts/with-app-env.mjs", "vite", "dev",
  "--host", host, "--port", String(port), "--strictPort",
], {
  cwd: root,
  stdio: ["ignore", "inherit", "inherit"],
  env: { ...process.env, CI: "true" },
});
let exitCode = 1;
try {
  let ready = false;
  const deadline = Date.now() + Number(process.env.EN_V_BUSINESS_AUDIT_START_TIMEOUT_MS || 60_000);
  while (Date.now() < deadline) {
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error("Vite server exited before ready (code=" + server.exitCode + ", signal=" + server.signalCode + ").");
    }
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1500) });
      if (response.ok) { ready = true; break; }
    } catch { /* Vite startup race */ }
    await delay(350);
  }
  if (!ready) throw new Error("Vite server did not become ready at " + baseUrl + ".");
  const child = spawn(process.execPath, ["scripts/audit-business-studios-browser.mjs"], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      EN_V_BUSINESS_AUDIT_BASE_URL: baseUrl,
      EN_V_BUSINESS_AUDIT_REPORT: report,
    },
  });
  exitCode = await new Promise((resolveExit, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolveExit(code ?? (signal ? 1 : 0)));
  });
} catch (error) {
  console.error("Business browser audit runner failed: " + (error instanceof Error ? error.message : String(error)));
  exitCode = 1;
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    server.kill("SIGTERM");
    await Promise.race([
      new Promise((resolveExit) => server.once("exit", resolveExit)),
      delay(4000),
    ]);
    if (server.exitCode === null && server.signalCode === null) server.kill("SIGKILL");
  }
}
process.exitCode = exitCode;
