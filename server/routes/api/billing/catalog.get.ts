import { defineHandler } from "nitro/h3";
import { publicBillingCatalog } from "../../../../src/lib/billing/catalog";
import { jsonResponse } from "../../../../src/lib/billing/http.server";
import { getCustomerCountry } from "../../../../src/lib/billing/country-routing";
import { getFundingOptions } from "../../../../src/lib/billing/funding.server";
import { isCustomerPaymentMethodAvailable } from "../../../../src/lib/billing/payment-methods";

export default defineHandler(async (event) => {
  const countryCode = getCustomerCountry(event.req);
  const funding = await getFundingOptions(countryCode);
  const supportedRails = [
    ...(isCustomerPaymentMethodAvailable(funding.providers, "card") ? ["card" as const] : []),
    ...(isCustomerPaymentMethodAvailable(funding.providers, "local") ? ["local" as const] : []),
    ...(isCustomerPaymentMethodAvailable(funding.providers, "more") ? ["more" as const] : []),
  ];
  const advertisingEnabled =
    process.env.VITE_ADSTERRA_ENABLED === "true" &&
    process.env.VITE_AD_ACCESS_GATE_ENABLED === "true";

  return jsonResponse({
    ok: true,
    data: publicBillingCatalog({
      advertisingEnabled,
      realPaymentsEnabled: funding.anyEnabled,
      paymentAvailabilityStatus: !countryCode
        ? "country-not-detected"
        : funding.anyEnabled ? "available" : "unavailable",
      paymentAvailabilityNote: funding.message,
      supportedRails,
    }),
  });
});
