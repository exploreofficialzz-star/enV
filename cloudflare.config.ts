import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/server.ts" with { type: "cf-worker" };

/**
 * Cloudflare Vite plugin v2 configuration for the parallel staging host.
 *
 * Legacy Nitro/H3 endpoints are not proxied to another backend. They return a
 * controlled 503 in staging until their Cloudflare Worker migration is complete.
 */
const hyperdriveId = process.env.ENV_HYPERDRIVE_ID?.trim();

export default defineConfig({
  worker: {
    name: "envtools-staging",
    entrypoint,
    compatibilityDate: "2026-12-13",
    workersDev: true,
    observability: {
      enabled: true,
    },
    assets: {
      runWorkerFirst: ["/api/*", "/og/*", "/_serverFn/*", "/models/*"],
    },
    env: {
      MODEL_WEIGHTS: bindings.r2({ name: "env-model-weights" }),
      ...(hyperdriveId
        ? { HYPERDRIVE: bindings.hyperdrive({ id: hyperdriveId }) }
        : {}),
    },
  },
});
