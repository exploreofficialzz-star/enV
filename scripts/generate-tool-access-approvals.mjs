#!/usr/bin/env node
/** Build the owner-directed initial tariff for active device-local tools. */
import { readFile, writeFile } from "node:fs/promises";

const source = JSON.parse(await readFile("src/data/billing-profiles.json", "utf8"));
const runtime = JSON.parse(await readFile("src/data/billing-profile-runtime-extensions.json", "utf8"));
const pricingVersion = "env-tool-access-local-catalog-v2";
const localProfiles = [
  ...(Array.isArray(source.profiles) ? source.profiles : []),
  ...(Array.isArray(runtime.profiles) ? runtime.profiles : []),
].filter((profile) =>
  (profile.toolStatus === undefined || profile.toolStatus === "active") &&
  typeof profile.toolId === "string" &&
  /^([a-z0-9][a-z0-9-]{0,119})$/i.test(profile.toolId) &&
  typeof profile.billingKey === "string" &&
  profile.billingKey.startsWith("local.") &&
  profile.pricingMode === "per-unit-hypothesis" &&
  Number.isSafeInteger(profile.provisionalSubunitsPerUnit) &&
  profile.provisionalSubunitsPerUnit > 0 &&
  typeof profile.unitLabel === "string" &&
  /^[a-z][a-z0-9 -]{0,39}$/.test(profile.unitLabel)
);

const premiumIdentity = /\b(?:studio|studios|lab|labs|laboratory|laboratories|sandbox|high[- ]?end|premium|frontier|ai|artificial intelligence)\b/i;
const profiles = localProfiles.map((profile) => {
  const identity = [
    profile.toolId,
    profile.toolName ?? "",
    profile.category ?? "",
    profile.engineType ?? "",
    profile.classificationReason ?? "",
  ].join(" ");
  const premium = premiumIdentity.test(identity);
  // Studio/Lab/AI/high-end device-local operations have a one-token floor.
  // Other local tools retain their generated class-specific per-operation rate.
  const subunitsPerSession = premium
    ? Math.max(profile.provisionalSubunitsPerUnit, 1_000)
    : profile.provisionalSubunitsPerUnit;
  return {
    toolId: profile.toolId,
    billingKey: profile.billingKey,
    subunitsPerSession,
    unitLabel: profile.unitLabel,
    pricingVersion,
    adFreeAccessEnabled: true,
    pricingBasis: premium ? "owner-directed-premium-local-floor" : "owner-directed-local-operation-class",
  };
}).sort((a, b) => a.toolId.localeCompare(b.toolId));

if (profiles.length === 0) throw new Error("No active, priced local tools were found; refusing to create an empty tariff.");
if (new Set(profiles.map((profile) => profile.toolId)).size !== profiles.length) {
  throw new Error("Duplicate tool IDs were found in the local tariff profile sources.");
}
if (profiles.some((profile) => !Number.isSafeInteger(profile.subunitsPerSession) || profile.subunitsPerSession < 1)) {
  throw new Error("A generated local tariff contains an invalid price.");
}

const output = {
  pricingVersion,
  approvalBasis: "Owner-directed initial local tariff; category rates are provisional usage prices, not measured device energy or cloud-provider invoice costs.",
  toolCount: profiles.length,
  profiles,
};
await writeFile("src/data/billing-tool-access-approvals.json", JSON.stringify(output, null, 2) + "\n");
const distribution = {};
for (const profile of profiles) {
  const key = String(profile.subunitsPerSession) + "|" + profile.unitLabel + "|" + profile.billingKey;
  distribution[key] = (distribution[key] ?? 0) + 1;
}
console.log("Generated " + profiles.length + " active local per-tool token prices (" + pricingVersion + "); cloud/provider-measured tools remain excluded until actual cost measurement.");
console.log(JSON.stringify(distribution));
