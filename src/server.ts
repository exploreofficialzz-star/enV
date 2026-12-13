import process from "node:process";

interface HyperdriveBinding {
  connectionString: string;
}

interface CloudflareEnv {
  ENV_API_ORIGIN: string;
  CRON_SECRET: string;
  MODEL_WEIGHTS: R2Bucket;
  HYPERDRIVE?: HyperdriveBinding;
}

type StartHandler = typeof import("@tanstack/react-start/server-entry")["default"];
let startHandlerPromise: Promise<StartHandler> | undefined;

/**
 * The database module reads DATABASE_URL during module initialization.
 * Set it from the Hyperdrive binding before importing TanStack's server entry
 * so the existing pg-based Supabase connection is initialized only after the
 * Worker has supplied its pooled connection string.
 */
function getStartHandler(env: CloudflareEnv): Promise<StartHandler> {
  if (!startHandlerPromise) {
    if (env.HYPERDRIVE?.connectionString) {
      process.env.DATABASE_URL = env.HYPERDRIVE.connectionString;
    }
    startHandlerPromise = import("@tanstack/react-start/server-entry").then((module) => module.default);
  }
  return startHandlerPromise;
}

const LEGACY_API_PREFIXES = ["/api/", "/og/"];
const SECURITY_HEADERS: ReadonlyArray<[string, string]> = [
  ["X-Content-Type-Options", "nosniff"],
  ["X-Frame-Options", "SAMEORIGIN"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["Strict-Transport-Security", "max-age=31536000; includeSubDomains"],
  ["Permissions-Policy", "camera=(self), geolocation=(), microphone=(self)"],
];

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of SECURITY_HEADERS) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function rewriteHostRoute(request: Request): Request | Response {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();

  if (host === "www.envtools.store") {
    const canonical = new URL(url.pathname + url.search, "https://envtools.store");
    return Response.redirect(canonical.toString(), 308);
  }

  if (url.pathname === "/") {
    const homeRoutes: Record<string, string> = {
      "android.envtools.store": "/platform/android",
      "ios.envtools.store": "/platform/ios",
      "feedback.envtools.store": "/feedback",
      "updates.envtools.store": "/updates",
      "userbehavior.envtools.store": "/userbehavior",
    };
    const destination = homeRoutes[host];
    if (destination) {
      url.pathname = destination;
      return new Request(url.toString(), request);
    }
  }

  if (url.pathname === "/admin" && (host === "feedback.envtools.store" || host === "updates.envtools.store")) {
    url.pathname = "/developer";
    return new Request(url.toString(), request);
  }

  return request;
}

function legacyApiPath(pathname: string): boolean {
  return pathname === "/api" || LEGACY_API_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

async function proxyLegacyApi(request: Request, env: CloudflareEnv): Promise<Response> {
  const origin = env.ENV_API_ORIGIN?.trim();
  if (!origin) {
    return Response.json(
      { ok: false, error: "LEGACY_API_ORIGIN_MISSING", message: "The existing API origin is not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, origin);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("content-length");
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", incoming.protocol.slice(0, -1));

  // The existing analytics admin limiter expects Vercel's trusted client-IP
  // header. Rebuild it from Cloudflare's edge-provided value rather than
  // forwarding a header that the browser could have supplied itself.
  headers.delete("x-vercel-forwarded-for");
  const cloudflareClientIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cloudflareClientIp) headers.set("x-vercel-forwarded-for", cloudflareClientIp);

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;

  return fetch(new Request(target.toString(), init));
}

function parseByteRange(value: string, size: number): { offset: number; length: number; start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || size <= 0) return null;

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) return null;
  end = Math.min(end, size - 1);
  return { offset: start, length: end - start + 1, start, end };
}

async function serveModelObject(request: Request, env: CloudflareEnv): Promise<Response> {
  let key: string;
  try {
    key = decodeURIComponent(new URL(request.url).pathname.slice("/models/".length));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!key || key.startsWith("/") || key.split("/").some((segment) => segment === "." || segment === "..")) {
    return new Response("Not found", { status: 404 });
  }

  const metadata = await env.MODEL_WEIGHTS.head(key);
  if (!metadata) return new Response("Not found", { status: 404 });

  const rangeHeader = request.headers.get("range");
  const range = rangeHeader ? parseByteRange(rangeHeader, metadata.size) : null;
  const headers = new Headers();
  metadata.writeHttpMetadata(headers);
  headers.set("ETag", metadata.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Expose-Headers", "Accept-Ranges, Content-Range, Content-Length, ETag");
  headers.set("X-Content-Type-Options", "nosniff");

  if (rangeHeader && !range) {
    headers.set("Content-Range", `bytes */${metadata.size}`);
    return new Response(null, { status: 416, headers });
  }

  if (request.method === "HEAD") {
    headers.set("Content-Length", String(range?.length ?? metadata.size));
    if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${metadata.size}`);
    return new Response(null, { status: range ? 206 : 200, headers });
  }

  const object = await env.MODEL_WEIGHTS.get(
    key,
    range ? { range: { offset: range.offset, length: range.length } } : undefined,
  );
  if (!object) return new Response("Not found", { status: 404 });
  headers.set("Content-Length", String(range?.length ?? metadata.size));
  if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${metadata.size}`);
  return new Response(object.body, { status: range ? 206 : 200, headers });
}

const SCHEDULED_API_ROUTES: Record<string, string> = {
  "0 3 * * *": "/api/analytics/retention",
  "15 3 * * *": "/api/feedback/retention",
  "30 3 * * *": "/api/community/retention",
  "45 3 * * *": "/api/billing/reconcile",
};

export default {
  async scheduled(controller: ScheduledController, env: CloudflareEnv, ctx: ExecutionContext): Promise<void> {
    const pathname = SCHEDULED_API_ROUTES[controller.cron];
    if (!pathname) return;

    const origin = env.ENV_API_ORIGIN?.trim();
    const secret = env.CRON_SECRET?.trim() ?? "";
    if (!origin || secret.length < 32) {
      // A staging Worker without its isolated API host and secret must never
      // accidentally execute a production maintenance job.
      console.warn("[env-cron] skipped: staging API origin or cron secret is not configured.");
      return;
    }

    const task = (async () => {
      const target = new URL(pathname, origin);
      const response = await fetch(target.toString(), {
        method: "GET",
        headers: {
          Authorization: "Bearer " + secret,
          Accept: "application/json",
        },
        redirect: "manual",
      });
      if (!response.ok) {
        throw new Error("[env-cron] " + controller.cron + " returned HTTP " + response.status + ".");
      }
      const result = await response.json() as { ok?: unknown };
      if (result?.ok !== true) {
        throw new Error("[env-cron] " + controller.cron + " did not report success.");
      }
    })();
    ctx.waitUntil(task);
  },

  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> {
    const rewritten = rewriteHostRoute(request);
    if (rewritten instanceof Response) return withSecurityHeaders(rewritten);

    const url = new URL(rewritten.url);

    if (url.pathname === "/models") {
      return withSecurityHeaders(Response.redirect(new URL("/models/", url).toString(), 308));
    }
    if (url.pathname.startsWith("/models/")) {
      if (rewritten.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
            "Access-Control-Allow-Headers": "Range, If-None-Match",
            "Access-Control-Max-Age": "86400",
          },
        });
      }
      if (rewritten.method !== "GET" && rewritten.method !== "HEAD") {
        return withSecurityHeaders(new Response("Method not allowed", { status: 405 }));
      }
      return withSecurityHeaders(await serveModelObject(rewritten, env));
    }

    if (legacyApiPath(url.pathname)) {
      return withSecurityHeaders(await proxyLegacyApi(rewritten, env));
    }

    // A Cloudflare-hosted production deployment must use the configured
    // PostgreSQL service. Never let the app silently fall back to in-memory
    // PGlite, which would look healthy but lose data between Worker isolates.
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!env.HYPERDRIVE?.connectionString && !databaseUrl) {
      return withSecurityHeaders(Response.json(
        {
          ok: false,
          error: "CLOUDFLARE_DATABASE_NOT_CONFIGURED",
          message: "Configure the Supabase Hyperdrive binding before serving the application.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      ));
    }

    const startHandler = await getStartHandler(env);
    return withSecurityHeaders(await startHandler.fetch(rewritten));
  },
};
