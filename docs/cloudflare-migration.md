# Cloudflare hosting migration — staging phase

Status: **staging implementation only**. This branch does not change the live Vercel build, production DNS, Render services, or Supabase configuration.

## Scope

- Cloudflare Workers with Static Assets hosts a parallel copy of the enV website.
- TanStack's `/_serverFn/*` server functions execute inside the Cloudflare Worker and connect to the existing Supabase project through Hyperdrive.
- The existing Render media processor remains in place for its current FFmpeg, URL-media and transcription workloads. It is not being replaced or expanded into a general API host.
- The existing Nitro/H3 `/api/*` and `/og/*` routes are the remaining Vercel runtime migration work. They will be ported to Cloudflare Workers; staging returns a controlled 503 for routes not yet migrated rather than forwarding them to a new backend.
- The four current Vercel Cron jobs remain unchanged in production until their handlers are ported to Cloudflare and validated.
- Large model weights are kept outside the Worker deployment bundle in R2.

## Why this is staged

The app combines TanStack Start with Nitro's separate `server/routes/` tree. The Cloudflare Vite build currently handles the website and TanStack server functions; it does not automatically include the 100 Nitro/H3 route handlers. Those handlers must be ported into Cloudflare-compatible Worker handlers and verified route-by-route before Vercel can be retired. Endpoints that currently invoke local Python, `child_process`, writable filesystem paths or native binaries need Worker-compatible implementations (for example browser/WASM processing) or must use the existing Render processor only where it already provides the matching media-processing capability. This migration does not create a second general-purpose API server.

## Staging safety defaults

The Cloudflare Worker currently returns a controlled 503 for legacy Nitro `/api/*` and `/og/*` routes that have not yet been ported. Do not point these paths at the Render media processor: it is a separate, purpose-built service and does not implement the full Nitro API. TanStack server functions use Hyperdrive to connect to the existing Supabase database. The production website continues to use Vercel until the Cloudflare route set has passed parity tests.

## Cloudflare CLI v2 setup

This branch uses the Cloudflare Vite plugin v2 and `cf` CLI. V2 reads `cloudflare.config.ts`, generates runtime and binding types under `.cloudflare/types/`, writes Build Output to `.cloudflare/output/`, and deploys with `cf deploy`. It does not read `wrangler.jsonc` and is not deployed with `wrangler deploy`.

The existing Vercel config remains at `vite.config.ts`; the Cloudflare staging build is isolated in `vite.config.cloudflare.ts`.

Commands:

```sh
npm ci
npm run dev:cloudflare
npm run build:cloudflare
npm run preview:cloudflare
```

After Cloudflare account access and the staging resources are prepared:

```sh
cf auth login
ENV_HYPERDRIVE_ID=<existing-supabase-hyperdrive-id> npm run deploy:cloudflare
```

The deploy script builds the dedicated Cloudflare config, then deploys its prebuilt output. It is not called by GitHub Actions. GitHub Actions only builds and checks the branch; production deployment and DNS are not automated.

## Existing Supabase database

The homepage trending loader and community loader execute TanStack server functions during SSR and read the existing PostgreSQL database. Cloudflare Hyperdrive connects to the existing Supabase Postgres database and provides the connection pool for Workers. Cloudflare's Supabase guide recommends using the Supabase **Direct connection string** for Hyperdrive rather than a Supavisor pooler URL.

Create a Hyperdrive configuration in the Cloudflare dashboard:

1. Open **Workers & Pages → Hyperdrive → Create configuration**.
2. Use the Supabase **Direct connection** string from the Supabase dashboard's Connect dialog. Keep the database username/password inside Cloudflare; do not paste them into GitHub.
3. Name the configuration `envtools-supabase` and create it.
4. Copy its Hyperdrive ID into the local deploy environment as `ENV_HYPERDRIVE_ID`. The Cloudflare config binds it as `HYPERDRIVE`.
5. Supply the current active Better Auth and application secrets to the Cloudflare Worker using Cloudflare's secret bindings. Do not commit or print secret values.

The Worker sets `process.env.DATABASE_URL` from Hyperdrive before dynamically importing the TanStack server entry. That order is important because enV's existing database module reads `DATABASE_URL` at module initialization. Do not deploy until either the Hyperdrive binding or a valid database URL secret is configured. The Worker fails closed rather than falling back to the application's in-memory PGlite preview database. Payment-provider and auth API handlers remain in the current Vercel runtime until their Cloudflare Worker ports are complete. Existing Render processor credentials continue to be used only by the media-processing integration. The four production Vercel schedules remain active until equivalent Cloudflare scheduled handlers have been ported and tested; disable the Vercel schedules only during the final production cutover to avoid missed or duplicate maintenance jobs.

## R2 model storage

Create an R2 bucket named `env-model-weights` in Cloudflare (Cloudflare CLI: `cf r2 buckets create --name env-model-weights`). The Worker config binds it as `MODEL_WEIGHTS` and exposes a versioned fallback endpoint at `/models/<object-key>`. This endpoint supports GET, HEAD, byte-range responses (206), invalid-range responses (416), ETag and immutable caching.

Keep model files out of the Git repository and outside the Worker deployment bundle. For model weights larger than a few hundred megabytes, upload with an S3-compatible multipart tool such as rclone or AWS CLI using Cloudflare's R2 endpoint; the single-object Cloudflare CLI upload API has a 300 MB limit. Use immutable, versioned keys such as:

`scene-studio/director/v1/model.safetensors`

For production model delivery, attach an R2 custom domain such as `models.envtools.store` to the bucket and point model manifests/download URLs directly at that domain. Direct R2 delivery is preferred for large weights because the file bytes do not pass through Worker execution. The `/models/*` Worker endpoint is a staging fallback and small-file verification path. Keep versioned paths so cached URLs never change to different weight bytes.

No model weights are uploaded by this migration commit, and no R2 bucket is created until the Cloudflare account is connected.

## Staging validation checklist

1. Confirm homepage, search, categories and tool pages render on the Cloudflare `workers.dev` staging URL.
2. Confirm homepage/community database-backed loaders use Hyperdrive and return real Supabase data.
3. Verify the existing Render processor integration continues to use its existing Render service for media workloads.
4. Port the remaining Nitro/H3 endpoints into Worker-compatible handlers and verify authentication, billing, webhooks, analytics, community and World Lab routes against the existing Supabase project.
5. Port the four maintenance jobs to Cloudflare scheduled handlers and verify they use the existing CRON_SECRET without duplicate production runs.
6. Test R2 model GET, HEAD, valid byte-range (206), invalid byte-range (416), ETag and immutable cache headers using a harmless test object.
7. Measure Worker CPU time and memory on representative server-rendered pages.
8. Verify all five configured host mappings (Android, iOS, feedback, updates and user behavior) on staging hostnames before mapping custom domains.
9. Only after parity is proven should custom domains be attached and a production cutover planned.

## Deployment safety

This branch does not connect custom production domains, change DNS, alter the current Vercel project, or disable the Vercel deployment. Render and Supabase are unchanged. The GitHub workflow has no deployment step and does not expose production API credentials. No Supabase project/branch or Render service is created, replaced, or migrated by this work.
