import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveFlutterwaveCredentials,
  resolveFlutterwaveEnvironment,
} from "./flutterwave-environment.ts";
import {
  FLUTTERWAVE_CARD_CURRENCIES,
  FLUTTERWAVE_MOBILE_MONEY_COUNTRY_CODES,
} from "./flutterwave-coverage.ts";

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

test("Flutterwave sandbox harness coverage lists match the documented card and local-money scopes", () => {
  assert.ok(FLUTTERWAVE_CARD_CURRENCIES.includes("NGN"));
  assert.ok(FLUTTERWAVE_CARD_CURRENCIES.includes("GHS"));
  assert.ok(FLUTTERWAVE_CARD_CURRENCIES.includes("KES"));
  assert.ok(FLUTTERWAVE_CARD_CURRENCIES.includes("ZAR"));
  assert.equal((FLUTTERWAVE_CARD_CURRENCIES as readonly string[]).includes("MWK"), false);
  assert.equal(FLUTTERWAVE_MOBILE_MONEY_COUNTRY_CODES.length, 15);
  assert.ok(FLUTTERWAVE_MOBILE_MONEY_COUNTRY_CODES.includes("MW"));
  assert.ok(FLUTTERWAVE_MOBILE_MONEY_COUNTRY_CODES.includes("CI"));
});
