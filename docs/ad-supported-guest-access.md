# enV Web guest access and advertising

## Current production behavior

The Web advertising and guest-access rollout is enabled on the production deployment. Adsterra is the Web advertising provider. AdSense and Google Ad Manager are not part of the current Web rollout. Android and iOS native ad requests, placements and rewarded-ad access remain disabled; the Web Adsterra flow must not be copied into either native app.

**No enV account is required for the guest path on an eligible active Web tool.** Guest access is ad-supported: the visitor must make an explicit advertising choice, and the eligible Adsterra placement must load successfully before tool execution is unlocked. A placement-load event is an access prerequisite only; it is not proof of a billable impression, a completed rewarded video or a server-issued reward.

The old promotional visit counter is no longer part of the access policy. There is no visit quota or time-based usage cutoff. Each eligible guest visit follows the same consent and placement-load checks.

## Tool eligibility and boundaries

- `VITE_ADSTERRA_ENABLED` enables Adsterra Web placements in production.
- `VITE_AD_ACCESS_GATE_ENABLED` enables the tool-access gate.
- Ads are limited to active tools that pass `isAdsterraQualifiedTool` in `src/lib/ads/policy.ts`. The current policy excludes AI, Labs, Studios, sandbox, frontier/high-end and premium-identifying tool concepts.
- Home, the All tools directory, search, Blog and other non-tool pages do not become ad pages merely because the site-wide ad flag is enabled.
- `VITE_AD_ACCESS_TOOL_IDS` is a separate signed offline-allowance cohort. It does **not** define which online Web tools are eligible for Adsterra and must not be used as the Web guest-access allowlist.
- An active tool excluded from Adsterra does not bypass the access gate; it follows the token-only access route where the tool has an approved price.
- The online token-price registry is independent from both Adsterra qualification and the signed offline-allowance list.

## How access is granted

1. A guest opens an eligible active Web tool and explicitly accepts advertising consent.
2. enV loads the eligible Adsterra placement for that tool page.
3. The access gate waits for a successful placement-load signal. A blocked, failed or timed-out placement does not unlock the ad-supported guest path.
4. Once unlocked, the visitor may use the tool without creating an enV account for that guest visit.
5. When the visitor signs in, a tool with an approved token tariff can use the account's Wallet. The server resolves the exact approved price and reserves tokens before access. A successful execution settles the reservation; failed or cancelled execution releases it.
6. A signed-in user may enable the explicit Adsterra fallback preference for eligible Web tools. With that preference off, a low balance must not silently switch a token-funded execution to advertising.

Advertising consent is separate from optional analytics consent. No Adsterra script is requested before the visitor grants advertising consent. Withdrawing consent reloads the page so provider-installed scripts and listeners from the previous consent state are not reused.

If the placement is blocked or unavailable, the ad-supported guest route does not unlock. The visitor can sign in and use a tool's approved token path when one exists. A tool without an approved token price is not charged using an estimate copied from another tool.

## Token reference and live Wallet funding

The global reference is **100 enV tokens = USD $1.00**. One enV token has a USD $0.01 reference value. enV tokens are prepaid internal usage credits, not model tokens; their USD reference is non-cash, non-withdrawable and non-transferable. Purchased tokens do not expire.

Web Wallet funding is enabled in production. The server routes customers in Nigeria through the configured Paystack merchant account. Eligible customers outside Nigeria may receive Flutterwave V4 methods when their detected country, currency, merchant approval, available rail and current server-side FX quote permit it. The Wallet rechecks actual methods and currency for each customer; no single provider or rail is universally available.

## Advertising placements and safety

The current Web integration uses the supplied Adsterra banner/native placements and an explicitly user-initiated Smartlink. It does not enable popunder or social-bar navigation. Smartlink clicks are not used to unlock a tool, credit tokens or qualify as a rewarded-video completion.

Adsterra publisher reporting provides aggregate campaign/placement metrics. enV must not describe a banner load, click, Smartlink open or script load as a verified reward or a completed rewarded view. Smartlink navigation is limited to the user-selected Explore link and the explicit output Download action on the configured URL-media page.

## Native and offline access

Android remains Kotlin and iOS remains Swift. Their native AdMob / Google Mobile Ads and UMP integrations are disabled in the current build settings. Native token-access gates are separate from the Web advertising experience and use their native account, Wallet pairing, approved token-price and execution-settlement flows.

Offline execution is separate. It relies on its signed, pre-issued device allowance protocol; advertising consent, Adsterra requests and Web guest access cannot issue, extend, bypass or settle an offline allowance.
