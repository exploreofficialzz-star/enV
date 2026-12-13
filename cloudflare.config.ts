import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/server.ts" with { type: "cf-worker" };

/**
 * Cloudflare Vite plugin v2 configuration for the parallel staging host.
 *
 * The current Vercel deployment remains the API origin until the Nitro/H3
 * routes have been migrated and independently verified.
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
    triggers: [
      triggers.scheduled({ schedule: "0 3 * * *" }),
      triggers.scheduled({ schedule: "15 3 * * *" }),
      triggers.scheduled({ schedule: "30 3 * * *" }),
      triggers.scheduled({ schedule: "45 3 * * *" }),
    ],
    env: {
      ENV_API_ORIGIN: bindings.text(
        process.env.ENV_API_ORIGIN?.trim() || "",
      ),
      CRON_SECRET: bindings.secret(),
      MODEL_WEIGHTS: bindings.r2({ name: "env-model-weights" }),
      ...(hyperdriveId
        ? { HYPERDRIVE: bindings.hyperdrive({ id: hyperdriveId }) }
        : {}),
    },
  },
});
