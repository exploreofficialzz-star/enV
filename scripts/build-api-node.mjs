#!/usr/bin/env node
/**
 * Build the existing Nitro/H3 API routes as a standalone Node server.
 * The regular Vercel and Cloudflare build commands remain independently scoped.
 */
import { spawnSync } from "node:child_process";
import process from "node:process";

const env = {
  ...process.env,
  ENV_NITRO_PRESET: "node-server",
  ENV_NITRO_OUTPUT_DIR: ".output-api",
};

const result = spawnSync(
  process.execPath,
  ["scripts/with-app-env.mjs", "vite", "build"],
  { env, stdio: "inherit" },
);

if (result.error) {
  console.error("[enV API build]", result.error.message);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
