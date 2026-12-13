import { defineHandler } from "nitro/h3";
import { getSql } from "../../../../src/lib/db";

/**
 * Read-only readiness probe for the separate staging API runtime.
 * It proves PostgreSQL connectivity without exposing credentials or user data.
 */
export default defineHandler(async () => {
  if (!process.env.DATABASE_URL?.trim()) {
    return Response.json(
      { ok: false, service: "env-api", error: "DATABASE_NOT_CONFIGURED" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const sql = await getSql();
    const rows = await sql.query<{ ready: number }>("select 1 as ready");
    if (Number(rows[0]?.ready) !== 1) throw new Error("Database readiness query failed.");
    return Response.json(
      { ok: true, service: "env-api", database: "connected" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { ok: false, service: "env-api", error: "DATABASE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
});
