# enV monetization architecture — initiation release

**Status:** The current production Web deployment has enabled Adsterra-supported guest access for eligible active Web tools, Wallet funding, and approved online tool-token reservations and settlement. Nigeria uses the configured Paystack merchant account; supported customers outside Nigeria may receive Flutterwave V4 methods according to server-resolved country, currency and payment-method availability. Android/iOS advertising and native store billing remain separate integrations and must not be inferred from Web checkout status.  
**Local tariff version:** `env-tool-access-local-catalog-v2`  
**Coverage:** 9,804 active local tools have an online token price. 201 cloud/provider-priced profiles remain without a fixed price until actual variable costs are measured. The signed offline-allowance catalogue remains a separate 267-tool cohort; production `VITE_AD_ACCESS_TOOL_IDS` currently selects 66 of those IDs.

## Decisions locked for this release

1. Web uses Adsterra on eligible tool pages only. Studio, Labs, AI-related and high-end tools are excluded from ads and use token access instead. The homepage and navigation remain ad-free. AdSense and native AdMob remain disabled.
2. A shared enV token wallet meters tool work and AI-agent workflows. The visible enV Token is a prepaid accounting unit, not an AI model token.
3. The global reference value is fixed at 1 enV Token = USD $0.01 (100 enV Tokens = USD $1.00). This is a non-cash accounting reference, not withdrawable or transferable value. Paystack and Flutterwave local settlement amounts are derived server-side from a dated USD FX snapshot; local token-price overrides are not used.
4. The ledger stores integer milli-tokens: 1 visible token = 1,000 subunits. This permits very small usage prices without floating-point arithmetic.
5. The owner-directed local tariff uses operation classes rather than one universal price: calculators/text/conversions start at 100 subunits, general local operations at 200, basic image operations at 250, intensive image/audio operations at 500, and video plus local Studio/Lab/AI/high-end operations have a 1,000-subunit minimum. One visible token is 1,000 subunits. These are initial usage-price estimates, not measurements of device energy.
6. The local operation-class tariff is available to the online access gate and charges only after a successful tool result. Cloud/provider-priced operations (including remote AI inference) remain unpriced until provider, retry, gateway/store, infrastructure and other variable costs can be measured. Do not copy a local per-operation rate onto a cloud/AI job.
7. Premium is an entitlement for access to frontier models and genuinely advanced workflows; it is not unlimited computation. Metered work still consumes tokens.
8. Purchased tokens are intended not to expire. Purchased and promotional tokens should be kept separately if promotions are later added. Store and jurisdictional terms apply.
9. Web Wallet top-ups and approved Web tool-access token deductions are active in the current production deployment. Native Google Play Billing and Apple StoreKit purchases are separate integrations and must not be inferred from the Web checkout status.

## Architecture

- `src/lib/billing/catalog.ts`: central operation rules, reference-value conversions, quote logic and the public billing status.
- `scripts/generate-billing-profiles.mjs`: classifies each tool from authoritative catalogue fields.
- `scripts/generate-tool-access-approvals.mjs`: generates the owner-directed local tariff from the active local operation classes; Studio/Lab/AI/high-end local tools receive the 1,000-subunit minimum.
- `scripts/export-token-access-prices.mjs`: exports a compact tool-ID whitelist for Web, Android and iOS. Actual price amounts stay server-side.
- `src/data/billing-profiles.json`: full generated profile and audit reason for each tool.
- `src/data/billing-profile-index.json`: compact runtime lookup by tool ID.
- `docs/billing-tool-audit-2026-10-18.md`: profile counts, assumptions and required audit steps.
- `migrations/0002_billing.sql`: wallet accounts, append-only token ledger, reservations, purchase intents, shared premium entitlement state, idempotent event records and per-operation usage events.
- `src/lib/billing/ledger.server.ts`: server-only wallet mutations with transactions, locking, idempotency and budget reservation/settlement/release primitives.
- `server/routes/api/billing/catalog.get.ts`: public policy and supported-operation preview.
- `server/routes/api/billing/quote.post.ts`: provisional operation/tool quote. Cloud and AI operations do not receive invented prices in the absence of measured cost.
- `server/routes/api/billing/wallet.get.ts`: authenticated wallet and ledger activity endpoint; requires configured account auth.
- `server/routes/api/billing/purchases.post.ts`: server-side dispatch to Paystack only for customers in the configured Paystack merchant country, independently selected Flutterwave V4 methods only for non-Nigerian enabled country/currency profiles, or the existing Cryptomus adapter. Flutterwave is never a Paystack fallback. All routes remain fail-closed behind merchant approval, pricing and refund/dispute gates. See `docs/payment-provider-routing.md`.
- `src/components/billing/tool-token-estimate.tsx`: Web tool-detail estimate, explicitly marked provisional and non-billable in this release.
- Android/iOS/Web all consult the same online token-access whitelist; token amounts and reservation approval are resolved on the server. Offline signed allowances use a separate manifest and journal.
- The current production launch and provider-approval controls are enabled. Paystack/Flutterwave credentials remain server-only. The Wallet resolves actual availability per detected country and currency; never infer a customer's checkout options from a global flag alone.

## Per-tool profile rules

The generator uses catalogue execution metadata, category, engine type and descriptive signals to assign a draft billing key, and it fails if any native Android/iOS tool ID is missing from the shared registry. It creates a profile for every catalogue tool and marks every row `manualAuditRequired: true`. This is a classification and pricing hypothesis, **not a measurement of each tool's real compute cost**.

Current generated distribution:

| Draft billing class | Tools |
|---|---:|
| Local calculator | 6,546 |
| Local general utility | 2,603 |
| Local audio processing | 106 |
| Local basic image | 235 |
| Local intensive image | 148 |
| Local converter | 145 |
| Local text | 38 |
| Local video | 3 |
| Cloud audio | 7 |
| Cloud documents | 82 |
| Cloud generic | 3 |
| Cloud transcription | 3 |
| Cloud video | 106 |
| **Total** | **10,025** |

Use these groupings to prioritize the audit. Do not treat them as final prices, verified runtime classifications, or proof that the work runs on a particular device or server. Verify actual execution paths and instrument dimensions at the handler that does the work.

## Quote and charge contract

For every new billable handler, tariff expansion or provider-priced workflow, preserve this charge contract:

1. Resolve an authoritative server-side tool profile and pricing version; ignore any client-supplied cost, price, premium flag or token balance.
2. Gather actual usage dimensions and a provider/infrastructure estimate before execution when a reliable estimate is possible.
3. Explain the estimate in user-facing tokens and reference value before expensive work begins.
4. Reserve tokens using a server-generated idempotency key and enforce a user-approved maximum budget for any agent workflow.
5. Meter every underlying AI call, tool invocation, retry and processor operation; never let the agent bypass the same ledger.
6. Settle using recorded actual cost and the published margin rule, releasing unused reservation. Pause for explicit approval if work would exceed the authorized reservation.
7. Refund or release tokens under explicit failed-job and cancellation rules; reconcile ledger totals against provider and store reports.

The online tool-access endpoint deliberately accepts a tool ID and resolves the price from the server-side tariff registry; it does not trust client-supplied prices, premium flags or wallet balances. New reservations require the launch, enforcement and refund/dispute controls. Cloud/AI quotes remain unavailable until measured provider costs are present.

## Security and accounting requirements

- Do not add tokens to a wallet from a browser success redirect or client receipt claim. Verify provider signatures/transactions and validate provider, product, amount, currency, transaction ID, user ownership and event replay on the server.
- Keep purchase credentials server-side; never put provider secrets in client-prefixed environment variables or native app binaries.
- Use idempotency keys, unique provider event IDs, database transactions, row locking and provider/store reconciliation to prevent duplicate token grants.
- Keep a ledger history; do not silently overwrite balances. Maintain separate purchased, promotional, reserved and consumed accounting as the economy matures.
- Handle chargebacks, refunds, duplicate webhooks, payment pending states, failed jobs and account deletion with documented rules.
- Add rate limits and abuse monitoring for quotes, login, redemption, top-ups, agent retries and spending-limit changes.
- Treat the token's USD value as a non-cash reference. Tokens must not be advertised as withdrawable or transferable unless the legal/financial model has explicitly been approved.

## Global payment approach

Use a shared backend wallet and platform-specific purchase adapters:

- Web: a suitable merchant checkout provider with signed webhooks and refunds.
- Android: Google Play Billing for digital goods/virtual currency when required by the applicable Play policy.
- iOS: StoreKit / Apple In-App Purchase for digital goods/virtual currency when required by the applicable App Store policy.
- Later-market expansion: direct carrier billing, country-specific payment methods, cash vouchers and official enV gift cards only after merchant/processor approval, country coverage, refunds and fraud controls are confirmed.

Do not accept arbitrary Apple/Google/Amazon/Steam gift-card codes as enV wallet funding, and do not treat a third-party airtime-top-up API as a gateway for converting existing mobile airtime to cash. Carrier billing is a separate operator-authorized payment rail. A universal one-cent transaction is not practical across all gateways; users should make fewer supported top-ups and then consume fractional tokens internally.

## Ongoing production release controls

The current Web billing path is enabled. This checklist is a maintenance gate for new providers, currencies, payment rails, native-store adapters, newly billable tools and material changes to the ledger; it is not a claim that existing Web funding or approved Web token deductions are disabled.

- Keep production credentials server-only, validate HTTPS callback origins and preserve same-origin and authenticated-user checks.
- Re-audit per-tool execution paths, tariff approvals and input-size boundaries whenever a tool or engine changes.
- For each new provider/currency, verify the merchant's written approval, supported country/currency, current FX quote, minimum transaction amount and local payment rails before exposing the option.
- Preserve provider signature verification, webhook replay protection, amount/currency/reference matching, refund/chargeback reconciliation and idempotent ledger crediting.
- Keep premium entitlement checks and server-side token reservations connected to every operation that is actually billable; do not infer a tariff from a catalogue category.
- Monitor funding availability, pending purchase reconciliation, failed executions, refunds, chargebacks and ledger consistency through the production runbooks.
- Keep native Google Play Billing and Apple StoreKit purchase paths separate from Web checkout and validate each native store transaction before enabling it.

## Verification

Run:

```bash
npm run generate:billing-profiles
npm run check:billing
npm run typecheck
npm run build
```

The profile audit should be regenerated and reviewed whenever catalogue IDs, categories, engine types, or execution requirements change.

## Phase-2 execution measurement (18 October 2026)

The AI runtime now persists metrics-only events in shadow mode. Proxy routes for media/video, transcription, website screenshots, URL media and cloud OCR record input length (when present), streamed output bytes, status, configured processor hostname and end-to-end gateway duration. Locally executed server endpoints for documents, PDF, images, barcode generation, network lookups, mockup rendering, screenshots, template tools and Tesseract OCR record route class, input length (when present), streamed output size, status and elapsed time. No input/output content, prompts, extracted text, file names or generated files are stored. No event deducts tokens or invents dollar cost from time/bytes.

`GET /api/billing/admin/usage` reports aggregate event counts and distinguishes estimated AI model-registry cost from actual provider invoice cost; actual cost remains null until invoice ingestion exists. Read `docs/billing-operations-runbook.md` for deployment migration, admin-token setup and interpretation details. On a production PostgreSQL/Neon deployment, apply migrations with `npm run db:migrate`; unlike the PGLite preview, Neon does not auto-apply migrations per request.

Verification: `npm run check:billing`, `npm run check:production`, `npm run check:production-gating`, `npm run check:native-ui-parity` and `npm run check:processor` passed in this pass. Syntax transpilation passed for changed TypeScript files. Full `npm run typecheck`, `npm run build`, AI runtime tests and native compilation remain unverified because the supplied dependency installation is incomplete. This is a historical note for the 18 October 2026 initiation snapshot. It does not describe the current production deployment. The 8 December 2026 Vercel production project reports a READY deployment from main, and its Web billing launch/enforcement/refund-dispute controls and Paystack/Flutterwave approvals are enabled. This copy/API audit did not initiate a live payment; use the current PR checks and the post-merge production deployment for this release.

## Wallet rewards and funding

Migration `migrations/0007_wallet_rewards.sql` adds referral attribution and a ledger-backed reward-event record. Referral invitations and creator/video affiliate links are attributed to a signed-up account, but a reward is not granted for clicks, impressions, or client-reported views. The first qualifying payment must be verified by the configured provider; the referral, reward event, promotion-ledger entries, and purchase credit are processed in the same database transaction with idempotency keys. Video-affiliate referrals additionally require an HMAC-signed enV-issued attribution link bound to the referral code, so adding `source=video` to an ordinary invitation cannot unlock the extra creator-conversion reward. Default referral amounts and affiliate rate/cap are documented in `.env.example`; the price-per-token must be approved and explicitly configured. These defaults are development configuration, not a public financial offer.

Paystack checkout initialization uses a server-side secret, the single USD token reference price, a server-generated USD-to-settlement-currency FX quote and supported token packs. The hosted checkout reference, paid amount, currency, status, and provider transaction ID must be re-verified with Paystack before the token ledger is credited. Webhooks require an HMAC-SHA512 signature checked with a timing-safe comparison. Fresh local and preview environments remain fail-closed by default. The current production Web environment has the launch and enforcement flags enabled. Never copy production secrets into previews; for a new provider, country or rail, complete merchant approval, supported-currency, refund/dispute, monitoring and release checks in staging first.

Android/iOS wallet dashboards read the shared balance using a revocable paired-device session. Their purchase controls remain disabled until Google Play Billing / Apple StoreKit adapters and server-side receipt verification are separately implemented; the Web Paystack route is not used as a shortcut around digital-goods store policies.


## Multi-provider wallet checkout — implementation

The Web wallet now opens a payment-method chooser before checkout. The server publishes the customer-facing methods through the funding-options endpoint and keeps Flutterwave as an explicit, independent selection:

- **Paystack (NGN):** hosted checkout is initialized with the secret key on the server. The provider must confirm the transaction and enV must match the purchase intent's provider reference, product, amount, currency and transaction ID before the ledger is credited. The signed Paystack webhook uses HMAC-SHA512 with a timing-safe comparison.
- **Flutterwave V4:** OAuth-authenticated Orchestrator charges support card and live-configured regional mobile-money methods for non-Nigerian countries. Card fields are encrypted in the browser before transmission. A GHS transfer can create a V4 customer and temporary Ghanaian virtual account only when the merchant has explicitly enabled that capability. The wallet displays the exact amount/account/reference/expiry and credits tokens only after the matching V4 charge is retrieved. Nigeria remains on Paystack. Webhooks use HMAC-SHA256 and are independently verified before ledger settlement.
- **Cryptomus (crypto invoice):** enV creates a fiat-priced USD invoice, then directs the customer to the provider-hosted invoice page, where the available currencies and networks come from the merchant configuration. The Merchant API request is signed server-side using Cryptomus' documented MD5(base64(JSON body) + payment API key) format. The webhook signature is verified, then the server independently queries the invoice by order ID and matches invoice UUID, expected USD amount, currency, final paid status and the original purchase intent before crediting tokens. Browser return URLs never credit tokens.
- **Shared ledger:** Paystack, Flutterwave and Cryptomus use the same wallet account, integer milli-token units, purchase-intent table, idempotency constraints, provider transaction uniqueness and verified-purchase ledger transaction. Replayed callbacks do not create a second credit.
- **Exceptional crypto statuses:** partial, underpaid, paid-over, locked, cancelled, failed or unfinalized invoices do not grant token credit automatically. Paid-over, locked and incorrect-amount invoices are flagged as disputed for manual review; refunds and disputes still require an operator's reconciled resolution under the published policy.

### Configuration and deliberate launch gates

Fresh local and preview environments must keep launch/provider gates closed until their own merchant, credentials, refund/dispute and currency checks pass. The linked production Web deployment has its approved launch and Paystack/Flutterwave controls enabled; do not copy its secrets or approvals into an unrelated deployment.

- Keep BILLING_LAUNCH_ENABLED, BILLING_ENFORCEMENT_ENABLED and BILLING_REFUND_DISPUTE_HANDLING_APPROVED false in a new environment until that environment is approved.
- Keep Paystack/Flutterwave approval flags false until the actual merchant account and relevant country/currency rails are verified.
- No per-country token-price variables; the global reference remains 100 enV tokens = USD $1.00.
- Store provider credentials only as server-side secrets.

Set the provider approval flags only after that provider has expressly approved the enV business model, the intended geography and payment rails, the global USD reference price and FX/minor-unit handling have been reviewed, the production domain/authentication/database are available, and end-to-end verification/refund/reconciliation checks have passed. A configured API key is not evidence of merchant approval. Cryptomus access and crypto acceptance in Nigeria also require the business's KYC, tax, AML, sanctions, consumer-disclosure and local legal review; this code does not establish legal eligibility.

Paystack's current international-eligibility guidance lists mobile-wallet businesses among categories that cannot accept international payments. Ask Paystack to classify enV's non-transferable tool-credit product and approve the Nigerian and any international channels you actually intend to offer before enabling checkout. Do not describe enV credits as cash, withdrawable value or cryptocurrency.

### Native-store restrictions

The Web chooser is responsive and can be used in a mobile browser. Native Android and iOS wallet buttons must not open this Web checkout as a workaround for store billing. Digital token credits generally require Google Play Billing on Google Play and Apple In-App Purchase/StoreKit on the App Store, unless the app and storefront meet a specific published exception or approved external-billing program. Native purchase adapters, signed store transaction verification, restore/revoke handling and store reconciliation are separate launch blockers. Until those adapters are completed and tested, the native Add funds action must state clearly that in-app purchases are not available in that release and must not launch Paystack, Flutterwave or crypto checkout.

### Deployment checklist specific to payments

1. Configure the production PostgreSQL database and apply every required migration; verify wallet and purchase-intent/ledger transaction behavior on a production-equivalent database.
2. Complete provider onboarding/KYC and written approval, including approval for the intended sale of enV tool credits.
3. Approve the actual NGN-kobo and USD-cent prices per visible enV token; never treat the reference-value display as automatically approved pricing.
4. Add server-only credentials and the canonical HTTPS authentication URL in the production secret manager; register the Cryptomus webhook URL at /api/billing/cryptomus/webhook and the existing Paystack webhook URL in each provider dashboard.
5. Test signed good/bad webhooks, stale/duplicate callbacks, amount/currency/reference mismatch, expiry, underpayment, overpayment, provider timeout, database failure after invoice creation, refunds/chargebacks, support/reconciliation and mobile-browser redirect flows.
6. Complete Google Play Billing and Apple StoreKit product/receipt verification before enabling native-store purchases. Never embed gateway secrets in TypeScript clients, Android assets or iOS binaries.
7. Do not change the current production gates as part of routine copy or discovery releases. For a new deployment or provider, enable only the controls that passed its own complete staging and merchant-approval checks; if any required condition is missing, checkout remains closed and the UI must state that no payment was taken.

