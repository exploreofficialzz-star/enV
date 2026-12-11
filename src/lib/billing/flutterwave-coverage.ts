/** Currency codes Flutterwave currently lists for card acceptance. */
export const FLUTTERWAVE_CARD_CURRENCIES = [
  "GBP", "CAD", "XAF", "COP", "EGP", "EUR", "GHS", "KES", "INR",
  "NGN", "RWF", "SLL", "ZAR", "TZS", "UGX", "USD", "XOF", "ZMW",
  // Flutterwave's newer country-by-country payment-channel table lists MWK
  // card acceptance for Malawi despite its omission from the older generic list.
  "MWK",
] as const;

/** Countries for which Flutterwave's V4 mobile-networks endpoint is documented. */
export const FLUTTERWAVE_MOBILE_MONEY_COUNTRY_CODES = [
  "CG", "CM", "CI", "EG", "ET", "GA", "GH", "KE", "MW", "RW",
  "SN", "TZ", "TD", "UG", "ZM",
] as const;
