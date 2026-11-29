import approvedPrices from "../../data/billing-tool-access-approvals.json" with { type: "json" };
import { getToolBillingProfile } from "./tool-profiles.server.ts";

export type ApprovedToolAccessPrice = {
  toolId: string;
  subunitsPerSession: number;
  unitLabel: string;
  pricingVersion: string;
  adFreeAccessEnabled: boolean;
  billingKey: string;
  pricingBasis: "owner-directed-local-operation-class" | "owner-directed-premium-local-floor";
};

type ApprovalRegistry = {
  pricingVersion: string;
  profiles: ApprovedToolAccessPrice[];
};

const registry = approvedPrices as ApprovalRegistry;
const validToolId = /^[a-z0-9][a-z0-9-]{0,119}$/;
const validUnitLabel = /^[a-z][a-z0-9 -]{0,39}$/;
const approvedByToolId = new Map<string, ApprovedToolAccessPrice>();

for (const profile of registry.profiles) {
  const billingProfile = profile ? getToolBillingProfile(profile.toolId) : undefined;
  const provisionalSubunitsPerUnit = billingProfile?.provisionalSubunitsPerUnit;
  if (!profile || !validToolId.test(profile.toolId) ||
      !billingProfile ||
      !billingProfile.billingKey.startsWith("local.") ||
      billingProfile.pricingMode !== "per-unit-hypothesis" ||
      typeof provisionalSubunitsPerUnit !== "number" ||
      !Number.isSafeInteger(provisionalSubunitsPerUnit) ||
      provisionalSubunitsPerUnit < 1 ||
      profile.billingKey !== billingProfile.billingKey ||
      profile.unitLabel !== billingProfile.unitLabel ||
      !Number.isSafeInteger(profile.subunitsPerSession) ||
      profile.subunitsPerSession < provisionalSubunitsPerUnit ||
      profile.subunitsPerSession > 9_000_000_000_000 ||
      typeof profile.unitLabel !== "string" || !validUnitLabel.test(profile.unitLabel) ||
      typeof profile.pricingVersion !== "string" || profile.pricingVersion !== registry.pricingVersion ||
      !["owner-directed-local-operation-class", "owner-directed-premium-local-floor"].includes(profile.pricingBasis) ||
      profile.adFreeAccessEnabled !== true ||
      approvedByToolId.has(profile.toolId)) {
    throw new Error("The reviewed per-tool access price registry contains an invalid, unknown, or duplicate approval.");
  }
  approvedByToolId.set(profile.toolId, profile);
}

/**
 * Online token pricing is authorized only by explicit entries in the local
 * owner-directed tariff and a matching server-side local tool profile. The
 * tariff uses the generated operation classes; Studio/Lab/AI/high-end local
 * operations receive a one-token floor. Cloud/provider-priced and AI inference
 * jobs remain unpriced until actual variable cost can be measured. This registry
 * is independent from offline eligibility.
 */
export function getApprovedToolAccessPrice(toolId: string): ApprovedToolAccessPrice | null {
  if (typeof toolId !== "string" || !validToolId.test(toolId)) return null;
  return approvedByToolId.get(toolId) ?? null;
}

export function getToolAccessPricingSummary() {
  return {
    pricingVersion: registry.pricingVersion,
    approvedToolCount: approvedByToolId.size,
  };
}


/** New token reservations fail closed unless all billing release controls are explicitly approved. */
export type ToolAccessBillingEnvironment = {
  BILLING_LAUNCH_ENABLED?: string;
  BILLING_ENFORCEMENT_ENABLED?: string;
  BILLING_REFUND_DISPUTE_HANDLING_APPROVED?: string;
};

export function isToolAccessBillingEnabled(
  env: ToolAccessBillingEnvironment = process.env,
): boolean {
  return env.BILLING_LAUNCH_ENABLED === "true" &&
    env.BILLING_ENFORCEMENT_ENABLED === "true" &&
    env.BILLING_REFUND_DISPUTE_HANDLING_APPROVED === "true";
}
