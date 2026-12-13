/**
 * Narrow runtime types used by the Cloudflare staging Worker.
 *
 * Wrangler generates the Env binding types in worker-configuration.d.ts.
 * Runtime type generation is disabled in cf-typegen because Wrangler's
 * bundled runtime-type generator is currently failing in CI. These declarations
 * cover only the R2 methods this Worker calls; they are not a replacement for
 * the full Workers runtime type package.
 */
interface R2Bucket {
  head(key: string): Promise<R2Object | null>;
  get(
    key: string,
    options?: { range?: { offset: number; length?: number } },
  ): Promise<R2ObjectBody | null>;
}

interface R2Object {
  size: number;
  httpEtag: string;
  writeHttpMetadata(headers: Headers): void;
}

interface R2ObjectBody extends R2Object {
  body: ReadableStream<Uint8Array>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}
