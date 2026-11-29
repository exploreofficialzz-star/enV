import assert from "node:assert/strict";
import test from "node:test";
import approvedPrices from "../../data/billing-tool-access-approvals.json" with { type: "json" };
import billingProfiles from "../../data/billing-profiles.json" with { type: "json" };
import runtimeProfiles from "../../data/billing-profile-runtime-extensions.json" with { type: "json" };
import offlineEligibleTools from "../../data/offline-eligible-tools.json" with { type: "json" };
import { getToolBillingProfile } from "./tool-profiles.server.ts";
import { getApprovedToolAccessPrice, getToolAccessPricingSummary, isToolAccessBillingEnabled } from "./tool-access-pricing.server.ts";

type LocalBillingProfile = {
  toolId: string;
  toolStatus?: string;
  billingKey: string;
  pricingMode: string;
  provisionalSubunitsPerUnit: number | null;
  unitLabel: string;
};
const approvals = approvedPrices as {
  pricingVersion: string;
  approvalBasis: string;
  profiles: {
    toolId: string;
    billingKey: string;
    subunitsPerSession: number;
    unitLabel: string;
    pricingVersion: string;
    adFreeAccessEnabled: boolean;
    pricingBasis: "owner-directed-local-operation-class" | "owner-directed-premium-local-floor";
  }[];
};
const profileRows = [
  ...(billingProfiles as { profiles: LocalBillingProfile[] }).profiles,
  ...(runtimeProfiles as { profiles: LocalBillingProfile[] }).profiles,
];
const expectedLocalProfiles = profileRows.filter((profile) =>
  (profile.toolStatus === undefined || profile.toolStatus === "active") &&
  typeof profile.toolId === "string" &&
  /^[a-z0-9][a-z0-9-]{0,119}$/.test(profile.toolId) &&
  typeof profile.billingKey === "string" &&
  profile.billingKey.startsWith("local.") &&
  profile.pricingMode === "per-unit-hypothesis" &&
  typeof profile.provisionalSubunitsPerUnit === "number" &&
  Number.isSafeInteger(profile.provisionalSubunitsPerUnit) &&
  profile.provisionalSubunitsPerUnit > 0 &&
  typeof profile.unitLabel === "string" &&
  /^[a-z][a-z0-9 -]{0,39}$/.test(profile.unitLabel)
);

test("all active local tools have an owner-directed online tariff independent of offline eligibility", () => {
  const expectedToolIds = expectedLocalProfiles.map((profile) => profile.toolId).sort();
  assert.ok(expectedToolIds.length > 0, "The generated local profile set must not be empty.");
  assert.equal(new Set(expectedToolIds).size, expectedToolIds.length, "Generated local profiles must have unique tool IDs.");
  assert.equal(approvals.profiles.length, expectedToolIds.length);
  assert.deepEqual(approvals.profiles.map((profile) => profile.toolId).sort(), expectedToolIds,
    "The owner-directed tariff must exactly cover the generated local profile IDs.");
  assert.match(approvals.pricingVersion, /^env-tool-access-local-catalog-v\d+$/);
  assert.match(approvals.approvalBasis, /Owner-directed initial local tariff/);
  assert.deepEqual(getToolAccessPricingSummary(), {
    pricingVersion: approvals.pricingVersion,
    approvedToolCount: expectedLocalProfiles.length,
  });

  const approvedById = new Map(approvals.profiles.map((profile) => [profile.toolId, profile]));
  assert.equal(approvedById.size, approvals.profiles.length, "The tariff must not contain duplicate tool IDs.");

  for (const billingProfile of expectedLocalProfiles) {
    const approval = approvedById.get(billingProfile.toolId);
    assert.ok(approval, `Local tool lacks an online tariff: ${billingProfile.toolId}`);
    assert.equal(approval.billingKey, billingProfile.billingKey, billingProfile.toolId);
    assert.equal(approval.unitLabel, billingProfile.unitLabel, billingProfile.toolId);
    assert.equal(approval.adFreeAccessEnabled, true, billingProfile.toolId);
    assert.ok(approval.subunitsPerSession >= (billingProfile.provisionalSubunitsPerUnit ?? 0), billingProfile.toolId);
    if (approval.pricingBasis === "owner-directed-premium-local-floor") {
      assert.ok(approval.subunitsPerSession >= 1_000, billingProfile.toolId);
    } else {
      assert.equal(approval.subunitsPerSession, billingProfile.provisionalSubunitsPerUnit, billingProfile.toolId);
    }
    assert.deepEqual(getApprovedToolAccessPrice(billingProfile.toolId), approval);
    assert.ok(getToolBillingProfile(billingProfile.toolId), `Approved price has no server profile: ${billingProfile.toolId}`);
  }

  const cloudProfiles = profileRows.filter((profile) => profile.billingKey.startsWith("cloud."));
  assert.ok(cloudProfiles.length > 0);
  assert.ok(cloudProfiles.every((profile) => !approvedById.has(profile.toolId)),
    "Cloud/provider-priced operations must stay unpriced until actual provider cost is measured.");

  // Signed offline eligibility is intentionally narrower than online token pricing.
  const offline = (offlineEligibleTools as {
    profiles: { toolId: string; billingKey: string; subunitsPerUnit: number; platforms: string[] }[];
  }).profiles;
  assert.equal(offline.length, 267);
  assert.ok(offline.every((profile) =>
    profile.billingKey.startsWith("local.") &&
    ["web", "android", "ios"].every((platform) => profile.platforms.includes(platform))
  ));
});

test("core Studio tools have approved token prices", () => {
  for (const toolId of [
    "music-studio",
    "music-live-video-studio",
    "audio-analyze-studio",
    "audio-convert-studio",
    "camera-studio",
    "scene-studio",
  ]) {
    const price = getApprovedToolAccessPrice(toolId);
    assert.ok(price, `Studio tool must have an approved token price: ${toolId}`);
    assert.equal(price.adFreeAccessEnabled, true, toolId);
    assert.ok(price.subunitsPerSession >= 1_000, toolId);
    assert.equal(getToolBillingProfile(toolId)?.billingKey, price.billingKey, toolId);
  }
});

test("unpriced cloud, unknown and malformed tool IDs never resolve to a local tariff", () => {
  assert.equal(getApprovedToolAccessPrice("video-merger"), null);
  assert.equal(getApprovedToolAccessPrice("ai-provider-chat"), null);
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
