import assert from "node:assert/strict";
import test from "node:test";
import { createMediaUploadToken, verifyMediaUploadToken, MEDIA_UPLOAD_TOKEN_TTL_MS } from "../backend/media-upload-auth.mjs";

const secret = "test-secret-that-is-long-enough-for-hmac";

test("media upload tokens are scoped, short-lived, and verifiable", () => {
  const now = 1_800_000_000_000;
  const grant = createMediaUploadToken(secret, now);
  assert.equal(grant.expiresAt, now + MEDIA_UPLOAD_TOKEN_TTL_MS);
  assert.equal(verifyMediaUploadToken(grant.token, secret, now), true);
  assert.equal(verifyMediaUploadToken(grant.token, "a-different-secret-that-is-long-enough", now), false);
  assert.equal(verifyMediaUploadToken(grant.token, secret, now + MEDIA_UPLOAD_TOKEN_TTL_MS + 1), false);
});

test("media upload tokens reject malformed, tampered, and overlong grants", () => {
  const now = 1_800_000_000_000;
  const grant = createMediaUploadToken(secret, now);
  const [expiresAt, nonce, signature] = grant.token.split(".");
  const replacement = signature.endsWith("0") ? "1" : "0";\n  const tampered = `${expiresAt}.${nonce}.${signature.slice(0, -1)}${replacement}`;
  assert.equal(verifyMediaUploadToken(tampered, secret, now), false);
  assert.equal(verifyMediaUploadToken("not-a-token", secret, now), false);
  assert.equal(verifyMediaUploadToken(grant.token, "short", now), false);
});
