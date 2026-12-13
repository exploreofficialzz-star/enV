# Cloudflare hosting migration — staging phase

Status: **staging implementation only**. This branch does not change the live Vercel build, production DNS, Render services, or Supabase configuration.

## Scope

- Cloudflare Workers with Static Assets becomes the parallel website host.
- The existing Vercel deployment remains the API origin during this first migration phase.
- Requests under `/api/*` and `/og/*` are forwarded to `https://envtools.vercel.app` through the `ENV_API_ORIGIN` Worker variable.
- Render and Supabase remain unchanged.
- Existing Vercel Cron jobs remain enabled during staging. They are intentionally not duplicated as Cloudflare Cron Triggers.
- Model files are stored separately in the Cloudflare R2 bucket bound as `MODEL_WEIGHTS`; they are not included in the Worker deployment bundle. The existing Supabase PostgreSQL database is connected to Worker-side SSR via an optional Hyperdrive binding.

## Why this is staged

The current app combines TanStack Start with Nitro's separate `server/routes/` tree. The Cloudflare adapter replaces Nitro, so those 100 Nitro/H3 route files do not become Cloudflare routes automatically. The staging Worker forwards those requests to the existing Vercel production alias while Cloudflare serves the web application. Removing Vercel completely requires a later route migration or a dedicated Node-compatible API host and must be verified separately.

There are also existing Node-only processing routes and a native canvas-based Open Graph generator. They remain on the existing Vercel runtime in this phase rather than being loaded into Workers.

## Local commands

```sh
npm ci
npm run cf-typegen
npm run build:cloudflare
npm run preview:cloudflare -- --port 8788 --strictPort
```

The Cloudflare staging preview uses the `ENV_API_ORIGIN` value in `wrangler.jsonc`. It points to the current Vercel production alias, not the custom domain, so staging requests do not loop after a later DNS cutover.

## Existing Supabase database

For server-rendered loaders that access Supabase directly (including the homepage trending and community loaders), create a Hyperdrive configuration using the **Supabase Direct connection string**, not the Supavisor transaction-pooler URL:

```sh
npx wrangler hyperdrive create envtools-supabase --connection-string="postgres://USER:PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres"
```

Use the returned ID in `wrangler.jsonc`:

```jsonc
"hyperdrive": [
  { "binding": "HYPERDRIVE", "id": "YOUR_HYPERDRIVE_ID" }
]
```

Never commit the connection string. The Worker sets `process.env.DATABASE_URL` from the Hyperdrive binding before importing TanStack's server entry, because the current database module reads `DATABASE_URL` at module initialization. Set the same active Supabase/auth secrets on the Cloudflare Worker through `wrangler secret put` before testing signed-in SSR. Payment-provider and Render processor secrets remain on Vercel during the API-proxy phase.

## R2 model storage

Create the bucket once in the Cloudflare account:

```sh
npx wrangler r2 bucket create env-model-weights
```

Upload model files under versioned object keys, for example:

```sh
npx wrangler r2 object put env-model-weights/scene-studio/director/v1/model.safetensors --file ./model.safetensors --content-type application/octet-stream
```

The Worker serves objects at `/models/<object-key>`, supports byte-range requests, and uses immutable caching. For production model delivery, attach the R2 bucket to a dedicated custom domain such as `models.envtools.store` from the Cloudflare dashboard; direct R2 custom-domain delivery avoids spending Worker CPU on each model download. Keep versioned paths so cached model URLs never point to changed bytes.

No model weights are uploaded by this migration commit. The bucket is provisioned separately in the Cloudflare account.

## Required staging checks

1. Confirm homepage, search, category pages, tool pages and subdomain rewrites render on the Workers staging URL.
2. Confirm sign-in, session, wallet, payment callbacks, billing, analytics and feedback API requests reach the existing Vercel API origin successfully.
3. Confirm social-card requests under `/og/*` are forwarded and return PNG responses.
4. Confirm a test R2 object supports GET, HEAD, a valid byte range (206) and an invalid range (416).
5. Verify static asset caching and all security headers.
6. Measure Worker CPU time and memory on representative SSR routes.
7. Only after route/API parity is proven should we plan the production domain cutover and Vercel retirement.

## Deployment safety

This branch adds a Cloudflare deploy script but does not run it. Do not connect production custom domains or change DNS as part of this staging phase. The production Vercel project and its existing manual deployment policy stay untouched.
