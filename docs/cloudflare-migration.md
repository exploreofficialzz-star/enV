# Cloudflare hosting migration — staging phase

Status: **staging implementation only**. This branch does not change the live Vercel build, production DNS, Render services, or Supabase configuration.

## Scope

- Cloudflare Workers with Static Assets hosts a parallel copy of the enV website.
- Legacy Nitro requests under `/api/*` and `/og/*` are forwarded only when `ENV_API_ORIGIN` is explicitly configured. TanStack's `/_serverFn/*` server functions execute inside the Cloudflare Worker.
- Render and Supabase remain the existing application services.
- The four current Vercel Cron jobs remain enabled in production. Matching Cloudflare scheduled handlers are configured on this separate staging Worker, but are inert until both the isolated staging API origin and its cron secret are installed.
- Large model weights are kept outside the Worker deployment bundle in R2.

## Why this is staged

The current app combines TanStack Start with Nitro's separate `server/routes/` tree. Cloudflare Vite plugin v2 replaces Nitro, so the 100 existing Nitro/H3 route files are not automatically converted into Worker routes. During this phase they remain on the existing API host and are proxied from Cloudflare only after an API origin is explicitly configured. Several existing API endpoints also use Node filesystem writes, Python subprocesses, and native canvas; they remain on the existing Node-compatible host.

This is deliberately a parallel migration: the Cloudflare Worker handles the website and forwards existing server/API endpoints until a separate verified phase completes the Vercel API-runtime migration.

## Parallel Node API runtime

The staging branch now also builds the existing 100 Nitro/H3 route handlers as a standalone Node service:

```sh
npm run build:api-node
npm run start:api-node
```

The build writes to `.output-api/` using Nitro's `node-server` preset and does not change the existing Vercel build output. This is intentional: billing/provider webhooks, auth/session routes, analytics, community and World Lab APIs retain their existing H3 handler implementations instead of being rewritten into a second API framework.

The Render staging API service should use the branch `cloudflare-staging-migration`, Docker runtime, repository root as the Docker context, `./Dockerfile.api` as the Dockerfile, and `/api/hosting/health` as its readiness path. The image installs Python 3 with Pillow, ReportLab, PyMuPDF, pypdf, python-docx, python-pptx and openpyxl, plus LibreOffice, Poppler and Tesseract for the existing document/OCR handlers. The same image runs the compiled `.output-api/server/index.mjs` Nitro server. Set `ENV_REQUIRE_DATABASE_URL=true` so every API route fails closed instead of using the in-memory PGlite fallback. It must use an isolated test database and test-only payment credentials. It must not be pointed at production Supabase or live payment credentials during staging. Auto-deploy remains off to preserve the manual-deployment policy.

The API runtime fails health checks unless `DATABASE_URL` is present and the PostgreSQL query succeeds. For a direct Supabase Postgres URL, configure the required `SUPABASE_CA_CERT` alongside it. The existing Render media processor is a separate service and is not repurposed for the Nitro API.

## Staging safety defaults

The Cloudflare config deliberately sets `ENV_API_ORIGIN` to an empty value unless it is supplied to the Cloudflare build/deploy environment. With that default, legacy `/api/*` and `/og/*` requests return a controlled 503 instead of silently sending staging actions to the live Vercel API. TanStack server functions stay on Cloudflare and use Hyperdrive for their database queries.

Before end-to-end API testing, configure `ENV_API_ORIGIN` to a **test-only API origin**. Do not point staging at the production Vercel alias unless you explicitly intend the staging UI to read/write production data and have disabled real payment operations. The production website continues to use Vercel and is unaffected by this setting.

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
ENV_API_ORIGIN=https://<staging-api-host> ENV_HYPERDRIVE_ID=<hyperdrive-id> npm run deploy:cloudflare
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

The Worker sets `process.env.DATABASE_URL` from Hyperdrive before dynamically importing the TanStack server entry. That order is important because enV's existing database module reads `DATABASE_URL` at module initialization. Do not deploy until either the Hyperdrive binding or a valid database URL secret is configured. The Worker fails closed rather than falling back to the application's in-memory PGlite preview database. The current payment-provider and Render processor API secrets remain on the existing API host during the proxy phase. The Cloudflare Worker also declares a required `CRON_SECRET`; its scheduled handler forwards that credential only to the isolated API origin for the same four maintenance jobs. The handler skips safely while either the API origin or secret is missing. The production Vercel schedules remain the only production schedules until a controlled cutover, when they must be disabled as the Cloudflare production schedules are activated to avoid duplicate retention/reconciliation work.

## R2 model storage

Create an R2 bucket named `env-model-weights` in Cloudflare (Cloudflare CLI: `cf r2 buckets create --name env-model-weights`). The Worker config binds it as `MODEL_WEIGHTS` and exposes a versioned fallback endpoint at `/models/<object-key>`. This endpoint supports GET, HEAD, byte-range responses (206), invalid-range responses (416), ETag and immutable caching.

Keep model files out of the Git repository and outside the Worker deployment bundle. For model weights larger than a few hundred megabytes, upload with an S3-compatible multipart tool such as rclone or AWS CLI using Cloudflare's R2 endpoint; the single-object Cloudflare CLI upload API has a 300 MB limit. Use immutable, versioned keys such as:

`scene-studio/director/v1/model.safetensors`

For production model delivery, attach an R2 custom domain such as `models.envtools.store` to the bucket and point model manifests/download URLs directly at that domain. Direct R2 delivery is preferred for large weights because the file bytes do not pass through Worker execution. The `/models/*` Worker endpoint is a staging fallback and small-file verification path. Keep versioned paths so cached URLs never change to different weight bytes.

No model weights are uploaded by this migration commit, and no R2 bucket is created until the Cloudflare account is connected.

## Staging validation checklist

1. Confirm homepage, search, categories and tool pages render on the Cloudflare `workers.dev` staging URL.
2. Confirm homepage/community database-backed loaders use Hyperdrive and return real Supabase data.
3. Confirm the legacy API proxy remains fail-closed without `ENV_API_ORIGIN`, then test legacy `/api/*` endpoints against an isolated staging API origin.
4. Confirm TanStack `/_serverFn/*` requests execute on the Cloudflare Worker and reach Supabase through Hyperdrive; confirm `/og/*` social cards proxy only to the isolated staging API origin.
5. Invoke each configured scheduled event locally with the matching cron expression and confirm it calls only the isolated staging API; verify that a missing origin or cron secret skips without sending a request.
6. Test R2 model GET, HEAD, valid byte-range (206), invalid byte-range (416), ETag and immutable cache headers using a harmless test object.
7. Measure Worker CPU time and memory on representative server-rendered pages.
8. Verify all five configured host mappings (Android, iOS, feedback, updates and user behavior) on staging hostnames before mapping custom domains.
9. Only after parity is proven should custom domains be attached and a production cutover planned.

## Deployment safety

This branch does not connect custom production domains, change DNS, alter the current Vercel project, or disable the Vercel deployment. Render and Supabase are unchanged. The GitHub workflow has no deployment step and does not expose production API credentials.
