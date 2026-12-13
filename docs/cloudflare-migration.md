# Cloudflare hosting migration — staging phase

Status: **staging implementation only**. This branch does not change the live Vercel build, production DNS, Render services, or Supabase configuration.

## Scope

- Cloudflare Workers with Static Assets hosts a parallel copy of the enV website.
- Requests under `/api/*`, `/og/*`, and TanStack's `/_serverFn/*` endpoint are forwarded to the existing Vercel deployment at `https://envtools.vercel.app`.
- Render and Supabase remain the existing application services.
- The four current Vercel Cron jobs remain enabled and are not duplicated in Cloudflare during staging.
- Large model weights are kept outside the Worker deployment bundle in R2.

## Why this is staged

The current app combines TanStack Start with Nitro's separate `server/routes/` tree. Cloudflare Vite plugin v2 replaces Nitro, so the 100 existing Nitro/H3 route files are not automatically converted into Worker routes. During this phase they remain on Vercel and are proxied from Cloudflare. Several existing API endpoints also use Node filesystem writes, Python subprocesses, and native canvas; they remain on the existing Node-compatible host.

This is deliberately a parallel migration: the Cloudflare Worker handles the website and forwards existing server/API endpoints until a separate verified phase completes the Vercel API-runtime migration.

## Cloudflare CLI v2 setup

This branch uses the current Cloudflare Vite plugin v2 and `cf` CLI. The Worker compatibility date is December 13, 2026; Node.js compatibility is enabled by default for dates on or after August 4, 2026. V2 reads `cloudflare.config.ts`, generates runtime and binding types under `.cloudflare/types/`, writes Build Output to `.cloudflare/output/`, and deploys with `cf deploy`. It does not read `wrangler.jsonc` and cannot be deployed with `wrangler deploy`.

The existing Vercel config remains at `vite.config.ts`; the Cloudflare staging build is isolated in `vite.config.cloudflare.ts`.

Commands:

```sh
npm ci
npm run dev:cloudflare
npm run build:cloudflare
npm run preview:cloudflare
```

After the Cloudflare account is connected and staging resources are created:

```sh
cf auth login
ENV_HYPERDRIVE_ID=<your-hyperdrive-id> npm run deploy:cloudflare
```

The deploy script first builds the dedicated Cloudflare config, then deploys its prebuilt output. It is not called by GitHub Actions. GitHub Actions only builds and checks the branch; production deployment and DNS are not automated.

## Existing Supabase database

The homepage trending loader and community loader execute TanStack server functions during SSR and read the existing PostgreSQL database. Configure Cloudflare Hyperdrive to connect to the existing Supabase database.

1. In the Cloudflare dashboard, create a Hyperdrive configuration using the **Supabase Direct connection string**, not the Supavisor transaction-pooler URL.
2. Copy its Hyperdrive ID into the local shell environment as `ENV_HYPERDRIVE_ID` when building/deploying. The config binds it as `HYPERDRIVE`.
3. Supply the current active Better Auth and application secrets to the Cloudflare Worker using the Cloudflare secrets interface. Do not commit or print secret values.
4. For local development, use a test database or set the documented local Hyperdrive connection override; do not point local tests at production data.

The Worker sets `process.env.DATABASE_URL` from Hyperdrive before dynamically importing the TanStack server entry. That order is important because enV's existing database module reads `DATABASE_URL` at module initialization. If Hyperdrive is not configured, SSR database-backed routes are not considered production-ready.

The current payment-provider and Render processor endpoints/secrets remain on Vercel during the API-proxy phase.

## R2 model storage

Create an R2 bucket named `env-model-weights` in the Cloudflare account before deploying. The Worker binds it as `MODEL_WEIGHTS` and exposes versioned objects at `/models/<object-key>`. This path supports GET, HEAD, byte-range responses (206), invalid-range responses (416), and immutable caching.

Upload model files under immutable versioned keys, for example:

`scene-studio/director/v1/model.safetensors`

For large production downloads, a dedicated R2 custom domain such as `models.envtools.store` is preferred so the bytes can be delivered directly from R2 rather than passing through Worker code. Attach that domain only after the zone and bucket are configured. Keep model versions in the URL so a previously cached URL never changes to different weights.

No model weights are uploaded by this migration commit.

## Staging validation checklist

1. Confirm homepage, search, categories and tool pages render on the Cloudflare `workers.dev` staging URL.
2. Confirm homepage/community database-backed loaders use Hyperdrive and return real Supabase data.
3. Confirm sign-in/session, wallet, payment callbacks, billing, analytics, feedback, community and World Lab API routes reach the current Vercel API origin.
4. Confirm TanStack `/_serverFn/*` requests and `/og/*` social cards are forwarded correctly.
5. Test R2 model GET, HEAD, valid byte-range (206), invalid byte-range (416), ETag and immutable cache headers.
6. Measure Worker CPU time and memory on representative server-rendered pages.
7. Verify all five configured host mappings (Android, iOS, feedback, updates and user behavior) on staging hostnames before mapping custom domains.
8. Only after parity is proven should the custom domains be attached and a production cutover planned.

## Deployment safety

This branch does not connect custom production domains, change DNS, alter the current Vercel project, or disable the Vercel deployment. Render and Supabase are unchanged. No Cloudflare deployment is triggered by the GitHub workflow.
