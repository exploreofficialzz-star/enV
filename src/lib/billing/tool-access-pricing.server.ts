import approvedPrices from "../../data/billing-tool-access-approvals.json" with { type: "json" };
import { getToolBillingProfile } from "./tool-profiles.server.ts";

export type ApprovedToolAccessPrice = {
  toolId: string;
  subunitsPerSession: number;
  unitLabel: string;
  pricingVersion: string;
  adFreeAccessEnabled: boolean;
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
  if (!profile || !validToolId.test(profile.toolId) ||
      !billingProfile ||
      !Number.isSafeInteger(profile.subunitsPerSession) || profile.subunitsPerSession < 1 ||
      profile.subunitsPerSession > 9_000_000_000_000 ||
      typeof profile.unitLabel !== "string" || !validUnitLabel.test(profile.unitLabel) ||
      typeof profile.pricingVersion !== "string" || profile.pricingVersion !== registry.pricingVersion ||
      profile.adFreeAccessEnabled !== true ||
      approvedByToolId.has(profile.toolId)) {
    throw new Error("The reviewed per-tool access price registry contains an invalid, unknown, or duplicate approval.");
  }
  approvedByToolId.set(profile.toolId, profile);
}

/**
 * Online token pricing is authorized only by explicit entries in the reviewed
 * approval registry and a matching server-side tool profile. It is deliberately
 * independent from offline eligibility: future reviewed Studio, AI, cloud and
 * other tools can receive online prices without gaining an offline allowance.
 * The current registry contains only the 267 approved calculator prices.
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
