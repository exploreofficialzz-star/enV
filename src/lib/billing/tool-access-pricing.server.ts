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
// Validation accepts uppercase formula symbols (for example, "FV"), but lookup keys remain canonical and case-sensitive.
// Never lowercase a tool ID before resolving its explicitly approved tariff.
const validToolId = /^[a-z0-9][a-z0-9-]{0,119}$/i;
const validUnitLabel = /^[a-z][a-z0-9 -]{0,39}$/;
const approvedByToolId = new Map<string, ApprovedToolAccessPrice>();
const rejectedApprovalIds: string[] = [];

for (const approval of Array.isArray(registry.profiles) ? registry.profiles : []) {
  const toolId = typeof approval?.toolId === "string" ? approval.toolId : "<invalid>";
  const billingProfile = approval ? getToolBillingProfile(approval.toolId) : undefined;
  const provisionalSubunitsPerUnit = billingProfile?.provisionalSubunitsPerUnit;
  const pricingBasisValid = approval?.pricingBasis === "owner-directed-local-operation-class" ||
    approval?.pricingBasis === "owner-directed-premium-local-floor";
  const valid = Boolean(
    approval &&
    validToolId.test(approval.toolId) &&
    !approvedByToolId.has(approval.toolId) &&
    typeof approval.billingKey === "string" &&
    approval.billingKey.startsWith("local.") &&
    billingProfile &&
    typeof billingProfile.billingKey === "string" &&
    billingProfile.billingKey.startsWith("local.") &&
    billingProfile.pricingMode === "per-unit-hypothesis" &&
    typeof provisionalSubunitsPerUnit === "number" &&
    Number.isSafeInteger(provisionalSubunitsPerUnit) &&
    provisionalSubunitsPerUnit > 0 &&
    Number.isSafeInteger(approval.subunitsPerSession) &&
    approval.subunitsPerSession >= provisionalSubunitsPerUnit &&
    approval.subunitsPerSession <= 9_000_000_000_000 &&
    typeof approval.unitLabel === "string" &&
    validUnitLabel.test(approval.unitLabel) &&
    typeof billingProfile.unitLabel === "string" &&
    validUnitLabel.test(billingProfile.unitLabel) &&
    typeof approval.pricingVersion === "string" &&
    approval.pricingVersion === registry.pricingVersion &&
    pricingBasisValid &&
    (approval.pricingBasis !== "owner-directed-premium-local-floor" || approval.subunitsPerSession >= 1_000) &&
    approval.adFreeAccessEnabled === true
  );

  if (!valid || !billingProfile) {
    // A malformed/stale row blocks only its own tool. It must never crash the shared route.
    rejectedApprovalIds.push(toolId);
    continue;
  }

  // Preserve the explicitly approved amount while adopting the current generated profile's
  // classification and unit label. The approved amount must still meet the current price floor.
  approvedByToolId.set(approval.toolId, {
    ...approval,
    billingKey: billingProfile.billingKey,
    unitLabel: billingProfile.unitLabel,
  });
}

/**
 * Online token pricing requires an explicit owner-approved tariff and a matching server-side
 * local tool profile. Invalid entries fail closed individually; they cannot take down billing
 * for otherwise valid tools. Cloud/provider-priced work stays unpriced until actual variable
 * costs can be measured. Online pricing is independent from offline eligibility.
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

/** Diagnostic summary for tests and operational checks; never exposes price amounts. */
export function getToolAccessPricingDiagnostics() {
  return {
    rejectedApprovalCount: rejectedApprovalIds.length,
    rejectedToolIds: rejectedApprovalIds.slice(0, 20),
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
