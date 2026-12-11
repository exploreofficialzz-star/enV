#!/usr/bin/env node
import { randomUUID } from "node:crypto";

const API = "https://api.paystack.co";
const MARKETS = {
  NG: { currency: "NGN", minimumAmount: 5_000 },
  GH: { currency: "GHS", minimumAmount: 10 },
  KE: { currency: "KES", minimumAmount: 300 },
  ZA: { currency: "ZAR", minimumAmount: 100 },
};

function safeMessage(value) {
  return String(value ?? "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:\+?\d[\d\s().-]{6,}\d)\b/g, "[number]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 180);
}

async function testMarket(country, market, key) {
  const referenceHint = "env-ps-test-" + country.toLowerCase() + "-" + randomUUID();
  try {
    const response = await fetch(API + "/transaction/initialize", {
      method: "POST",
      headers: {
        authorization: "Bearer " + key,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        email: "env-paystack-" + country.toLowerCase() + "@example.com",
        amount: market.minimumAmount,
        currency: market.currency,
        callback_url: "https://envtools.store/wallet",
        reference: referenceHint,
        metadata: { purpose: "enV Paystack sandbox merchant-country verification", merchantCountry: country },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const payload = await response.json().catch(() => null);
    const data = payload?.data;
    if (response.ok && payload?.status === true &&
        typeof data?.authorization_url === "string" &&
        typeof data?.reference === "string" &&
        typeof data?.access_code === "string") {
      return {
        country,
        currency: market.currency,
        status: "PASS",
        reference: data.reference,
        authorizationUrl: data.authorization_url,
        note: "Test checkout initialized. Open authorizationUrl and complete with Paystack test-card details to verify settlement.",
      };
    }
    return {
      country,
      currency: market.currency,
      status: "FAIL",
      httpStatus: response.status,
      providerCode: payload?.code ?? null,
      reason: safeMessage(payload?.message ?? "Paystack did not return a checkout authorization URL."),
    };
  } catch (error) {
    return {
      country,
      currency: market.currency,
      status: "ERROR",
      reason: safeMessage(error instanceof Error ? error.message : "Network error"),
    };
  }
}

async function main() {
  const requestedArg = process.argv.find((value) => value.startsWith("--country="));
  const requestedValue = requestedArg?.slice("--country=".length) || process.env.PAYSTACK_TEST_MARKETS || "";
  const requested = requestedValue
    ? requestedValue.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean)
    : Object.keys(MARKETS);
  const unknown = requested.filter((country) => !MARKETS[country]);
  if (unknown.length) throw new Error("Unsupported Paystack merchant market(s): " + unknown.join(", "));

  const results = [];
  let skipped = 0;
  for (const country of requested) {
    const envName = "PAYSTACK_TEST_SECRET_KEY_" + country;
    const key = process.env[envName]?.trim() ?? "";
    if (!key) {
      skipped += 1;
      console.log(JSON.stringify({
        country,
        currency: MARKETS[country].currency,
        status: "SKIPPED",
        reason: "Set " + envName + " from this market's Paystack test-mode dashboard to test it.",
      }));
      continue;
    }
    if (!key.startsWith("sk_test_")) {
      results.push({
        country,
        currency: MARKETS[country].currency,
        status: "REFUSED",
        reason: envName + " must be a Paystack test secret key (sk_test_). Live keys are never accepted by this script.",
      });
      continue;
    }
    results.push(await testMarket(country, MARKETS[country], key));
  }

  console.log("\nPAYSTACK SANDBOX SUMMARY " + JSON.stringify({
    marketsRequested: requested.length,
    initialized: results.filter((item) => item.status === "PASS").length,
    failed: results.filter((item) => ["FAIL", "ERROR", "REFUSED"].includes(item.status)).length,
    skipped,
    mode: "test-key-only",
    liveMoneyMovement: false,
    enVWalletCredit: false,
  }));
  for (const item of results) console.log(JSON.stringify(item));
  if (results.some((item) => ["FAIL", "ERROR", "REFUSED"].includes(item.status))) process.exitCode = 1;
  if (results.length === 0) process.exitCode = 2;
}

main().catch((error) => {
  console.error("Paystack sandbox test stopped: " + safeMessage(error instanceof Error ? error.message : error));
  process.exitCode = 2;
});
