import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const MEDIA_UPLOAD_TOKEN_TTL_MS = 2 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 30 * 1000;

/**
 * @param {string} secret
 * @param {number} expiresAt
 * @param {string} nonce
 */
function signatureFor(secret, expiresAt, nonce) {
  return createHmac("sha256", String(secret))
    .update(`POST\n/media\n${expiresAt}\n${nonce}`)
    .digest("hex");
}

/**
 * Create a short-lived token scoped to one POST /media upload.
 * @param {string} secret
 * @param {number} [now]
 * @returns {{ token: string, expiresAt: number }}
 */
export function createMediaUploadToken(secret, now = Date.now()) {
  const key = String(secret || "").trim();
  if (key.length < 32) throw new Error("The processor shared secret must contain at least 32 characters.");
  const expiresAt = now + MEDIA_UPLOAD_TOKEN_TTL_MS;
  const nonce = randomUUID();
  return {
    token: `${expiresAt}.${nonce}.${signatureFor(key, expiresAt, nonce)}`,
    expiresAt,
  };
}

/**
 * Verify a token without revealing timing information about its signature.
 * @param {unknown} token
 * @param {string} secret
 * @param {number} [now]
 * @returns {boolean}
 */
export function verifyMediaUploadToken(token, secret, now = Date.now()) {
  const key = String(secret || "").trim();
  if (key.length < 32 || typeof token !== "string" || token.length > 256) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [expiresValue, nonce, suppliedSignature] = parts;
  const expiresAt = Number(expiresValue);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + MEDIA_UPLOAD_TOKEN_TTL_MS + MAX_CLOCK_SKEW_MS) return false;
  if (!/^[0-9a-f-]{36}$/i.test(nonce) || !/^[0-9a-f]{64}$/i.test(suppliedSignature)) return false;
  const expected = Buffer.from(signatureFor(key, expiresAt, nonce), "hex");
  const supplied = Buffer.from(suppliedSignature, "hex");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}
