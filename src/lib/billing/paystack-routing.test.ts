import assert from "node:assert/strict";
import test from "node:test";
import { resolvePaystackCountryConfiguration } from "./provider-config.ts";

const approvedNigeria = {
  PAYSTACK_MERCHANT_COUNTRY: "NG",
  PAYSTACK_SECRET_KEY: "sk_test_nigeria",
  PAYSTACK_PROVIDER_APPROVED: "true",
};

test("Paystack local checkout is available only in the configured merchant registration country", () => {
  const local = resolvePaystackCountryConfiguration("NG", approvedNigeria);
  assert.equal(local?.enabled, true);
  assert.equal(local?.currency, "NGN");
  assert.equal(local?.international, false);

  // A Ghanaian visitor is not given Ghana local rails by a Nigerian account.
  assert.equal(resolvePaystackCountryConfiguration("GH", approvedNigeria), null);
});

test("local merchant routing supports all four Paystack live markets with their own currency", () => {
  const markets = [
    { country: "NG", currency: "NGN" },
    { country: "GH", currency: "GHS" },
    { country: "KE", currency: "KES" },
    { country: "ZA", currency: "ZAR" },
  ] as const;
  for (const market of markets) {
    const currencyApproval = market.currency === "NGN"
      ? {}
      : { ["PAYSTACK_PROVIDER_APPROVED_" + market.currency]: "true" };
    const result = resolvePaystackCountryConfiguration(market.country, {
      PAYSTACK_MERCHANT_COUNTRY: market.country,
      PAYSTACK_SECRET_KEY: "sk_test_" + market.country.toLowerCase(),
      PAYSTACK_PROVIDER_APPROVED: "true",
      ...currencyApproval,
    });
    assert.equal(result?.enabled, true, market.country + " local merchant checkout should be configurable");
    assert.equal(result?.currency, market.currency);
    assert.equal(result?.international, false);
  }
});

test("one Paystack merchant account cannot masquerade as a different local merchant market", () => {
  for (const customerCountry of ["NG", "GH", "KE", "ZA"]) {
    const result = resolvePaystackCountryConfiguration(customerCountry, approvedNigeria);
    assert.equal(result?.international, customerCountry === "NG");
    if (customerCountry !== "NG") assert.equal(result, null);
  }
});

test("Paystack local merchant account requires global and currency-specific approval", () => {
  const ghana = {
    PAYSTACK_MERCHANT_COUNTRY: "GH",
    PAYSTACK_SECRET_KEY: "sk_test_ghana",
    PAYSTACK_PROVIDER_APPROVED: "false",
    PAYSTACK_PROVIDER_APPROVED_GHS: "true",
  };
  assert.equal(resolvePaystackCountryConfiguration("GH", ghana)?.enabled, false);
  assert.equal(resolvePaystackCountryConfiguration("GH", {
    ...ghana,
    PAYSTACK_PROVIDER_APPROVED: "true",
  })?.enabled, true);
  assert.equal(resolvePaystackCountryConfiguration("GH", {
    ...ghana,
    PAYSTACK_PROVIDER_APPROVED: "true",
    PAYSTACK_PROVIDER_APPROVED_GHS: "false",
  })?.enabled, false);
});

test("Paystack international visitors use card-only merchant settlement currency", () => {
  const foreign = resolvePaystackCountryConfiguration("GH", {
    ...approvedNigeria,
    PAYSTACK_INTERNATIONAL_ENABLED: "true",
  });
  assert.equal(foreign?.enabled, true);
  assert.equal(foreign?.currency, "NGN");
  assert.equal(foreign?.international, true);
});

test("Paystack USD international settlement is restricted to merchant countries that support USD", () => {
  const ghanaUsd = resolvePaystackCountryConfiguration("US", {
    PAYSTACK_MERCHANT_COUNTRY: "GH",
    PAYSTACK_PROVIDER_APPROVED: "true",
    PAYSTACK_PROVIDER_APPROVED_USD: "true",
    PAYSTACK_INTERNATIONAL_ENABLED: "true",
    PAYSTACK_INTERNATIONAL_CURRENCY: "USD",
  });
  assert.equal(ghanaUsd, null);
});

test("Paystack USD international settlement requires separate currency approval", () => {
  const usdConfig = {
    ...approvedNigeria,
    PAYSTACK_PROVIDER_APPROVED_USD: "false",
    PAYSTACK_INTERNATIONAL_ENABLED: "true",
    PAYSTACK_INTERNATIONAL_CURRENCY: "USD",
  };
  assert.equal(resolvePaystackCountryConfiguration("US", usdConfig)?.enabled, false);
  assert.equal(resolvePaystackCountryConfiguration("US", {
    ...usdConfig,
    PAYSTACK_PROVIDER_APPROVED_USD: "true",
  })?.enabled, true);
});

test("unknown customers and unsupported merchant countries fail closed", () => {
  assert.equal(resolvePaystackCountryConfiguration(null, approvedNigeria), null);
  assert.equal(resolvePaystackCountryConfiguration("US", {
    PAYSTACK_MERCHANT_COUNTRY: "JP",
    PAYSTACK_INTERNATIONAL_ENABLED: "true",
  }), null);
});
