import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveFlutterwaveCredentials,
  resolveFlutterwaveEnvironment,
} from "./flutterwave-environment.ts";

test("local development defaults to sandbox and hosted deployments default to production", () => {
  assert.equal(resolveFlutterwaveEnvironment({ NODE_ENV: "development" }), "sandbox");
  assert.equal(resolveFlutterwaveEnvironment({ NODE_ENV: "production" }), "production");
  assert.equal(resolveFlutterwaveEnvironment({ NODE_ENV: "production", VERCEL: "1" }), "production");
  assert.equal(resolveFlutterwaveEnvironment({ NODE_ENV: "production", VERCEL: "1", FLW_ENVIRONMENT: "sandbox" }), "sandbox");
  assert.equal(resolveFlutterwaveEnvironment({ NODE_ENV: "production", FLW_ENVIRONMENT: "live" }), "production");
});

test("sandbox credentials are isolated and never fall back to live credentials", () => {
  const credentials = resolveFlutterwaveCredentials({
    FLW_ENVIRONMENT: "sandbox",
    FLW_TEST_CLIENT_ID: "sandbox-client",
    FLW_TEST_SECRET_KEY: "sandbox-secret",
    FLW_TEST_SECRET_HASH: "sandbox-webhook",
    FLW_TEST_ENCRYPTION_KEY: "sandbox-encryption",
    FLW_CLIENT_ID: "live-client",
    FLW_SECRET_KEY: "live-secret",
    FLW_SECRET_HASH: "live-webhook",
    FLW_ENCRYPTION_KEY: "live-encryption",
  });
  assert.deepEqual(credentials, {
    clientId: "sandbox-client",
    clientSecret: "sandbox-secret",
    secretHash: "sandbox-webhook",
    encryptionKey: "sandbox-encryption",
  });

  assert.deepEqual(resolveFlutterwaveCredentials({
    FLW_ENVIRONMENT: "sandbox",
    FLW_CLIENT_ID: "live-client",
    FLW_SECRET_KEY: "live-secret",
    FLW_SECRET_HASH: "live-webhook",
    FLW_ENCRYPTION_KEY: "live-encryption",
  }), {
    clientId: "",
    clientSecret: "",
    secretHash: "",
    encryptionKey: "",
  });
});

test("production keeps the existing Flutterwave credential names and legacy override", () => {
  assert.deepEqual(resolveFlutterwaveCredentials({
    FLW_ENVIRONMENT: "production",
    FLW_CLIENT_ID: "live-client",
    FLW_SECRET_KEY: "live-secret",
    FLW_SECRET_HASH: "live-webhook",
    FLW_ENCRYPTION_KEY: "live-encryption",
  }), {
    clientId: "live-client",
    clientSecret: "live-secret",
    secretHash: "live-webhook",
    encryptionKey: "live-encryption",
  });

  assert.equal(resolveFlutterwaveCredentials({
    FLW_ENVIRONMENT: "production",
    FLW_SECRET_KEY: "fallback-secret",
    FLW_CLIENT_SECRET: "override-secret",
  }).clientSecret, "override-secret");
});
