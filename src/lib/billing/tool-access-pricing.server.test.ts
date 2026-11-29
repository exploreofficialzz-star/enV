import assert from "node:assert/strict";
import test from "node:test";
import approvedPrices from "../../data/billing-tool-access-approvals.json" with { type: "json" };
import offlineEligibleTools from "../../data/offline-eligible-tools.json" with { type: "json" };
import { getToolBillingProfile } from "./tool-profiles.server.ts";
import { getApprovedToolAccessPrice, getToolAccessPricingSummary, isToolAccessBillingEnabled } from "./tool-access-pricing.server.ts";

const approvals = approvedPrices as {
  pricingVersion: string;
  profiles: { toolId: string; subunitsPerSession: number; unitLabel: string; pricingVersion: string; adFreeAccessEnabled: boolean }[];
};

test("online access uses only explicit reviewed prices, independently of offline eligibility", () => {
  const expected = approvals.profiles.filter((profile) => profile.adFreeAccessEnabled === true);

  assert.equal(expected.length, approvals.profiles.length);
  assert.ok(expected.length > 0);
  assert.deepEqual(getToolAccessPricingSummary(), {
    pricingVersion: approvals.pricingVersion,
    approvedToolCount: expected.length,
  });

  for (const profile of expected) {
    assert.ok(getToolBillingProfile(profile.toolId), `Approved price has no billing profile: ${profile.toolId}`);
    assert.deepEqual(getApprovedToolAccessPrice(profile.toolId), profile);
  }

  // The offline cohort is intentionally narrower and remains a separate signed allowance policy.
  const offline = (offlineEligibleTools as {
    profiles: { toolId: string; billingKey: string; subunitsPerUnit: number; platforms: string[] }[];
  }).profiles;
  assert.equal(offline.length, 267);
  assert.ok(offline.every((profile) =>
    profile.billingKey.startsWith("local.") &&
    ["web", "android", "ios"].every((platform) => profile.platforms.includes(platform))
  ));
});

test("unreviewed, unknown and malformed tool IDs do not resolve to an approved price", () => {
  assert.equal(getApprovedToolAccessPrice("json-formatter"), null);
  assert.equal(getApprovedToolAccessPrice("ai-chat-assistant"), null);
  assert.equal(getApprovedToolAccessPrice("../wallet"), null);
  assert.equal(getApprovedToolAccessPrice(""), null);
});

test("new token reservations require every explicit billing launch approval", () => {
  const enabled = {
    BILLING_LAUNCH_ENABLED: "true",
    BILLING_ENFORCEMENT_ENABLED: "true",
    BILLING_REFUND_DISPUTE_HANDLING_APPROVED: "true",
  };
  assert.equal(isToolAccessBillingEnabled({}), false);
  assert.equal(isToolAccessBillingEnabled(enabled), true);
  for (const key of Object.keys(enabled) as (keyof typeof enabled)[]) {
    assert.equal(isToolAccessBillingEnabled({ ...enabled, [key]: "false" }), false, key);
    assert.equal(isToolAccessBillingEnabled({ ...enabled, [key]: " true " }), false, key);
  }
});
