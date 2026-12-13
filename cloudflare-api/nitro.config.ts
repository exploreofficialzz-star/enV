import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "nitro";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

/**
 * Build the existing H3 route tree as a separate Cloudflare Worker artifact.
 *
 * This Worker is intentionally not deployed or service-bound yet. Routes that
 * need subprocesses, writable local files, native modules, Node DNS, large
 * in-memory PDF uploads, or a durable compute consumer remain excluded until
 * they have Worker-safe implementations and runtime tests.
 */
export default defineConfig({
  rootDir: repositoryRoot,
  workspaceDir: repositoryRoot,
  serverDir: "./server",
  preset: "cloudflare_module",
  buildDir: resolve(repositoryRoot, "node_modules/.nitro-cloudflare-api"),
  output: {
    dir: resolve(repositoryRoot, ".cloudflare-api-output"),
  },
  noPublicDir: true,
  ignore: [
    "routes/api/backend/barcodes.post.ts",
    "routes/api/backend/documents.post.ts",
    "routes/api/backend/images.post.ts",
    "routes/api/backend/network.post.ts",
    "routes/api/backend/ocr.post.ts",
    "routes/api/backend/pdf.post.ts",
    "routes/api/backend/screenshots.post.ts",
    "routes/api/world-lab/calculate.post.ts",
    "routes/api/world-lab/jobs.*",
    "routes/api/world-lab/jobs/**",
    "routes/og/**",
  ],
});
