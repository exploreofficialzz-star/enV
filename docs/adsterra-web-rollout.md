# Adsterra Web advertising and access rollout

## Provider boundary

Adsterra is the only advertising provider used by enV Web. AdSense, AdMob and Google Ad Manager are not part of the current Web advertising rollout. Android and iOS retain optional native Google Mobile Ads/UMP integration code, but native ad requests, placements and rewarded-ad access remain disabled by their build flags. The native enV token-access gate is separate and remains available without enabling AdMob, GAM or UMP.

The supplied Web placements are:

| Web placement | Publisher placement ID | Use |
|---|---:|---|
| Responsive mobile 320x50 | 32202130 | Above the tool interface |
| Responsive desktop 728x90 | 32202131 | Above the tool interface |
| 300x250 banner | 32202127 | Below the tool interface |
| Native banner | 32202120 | Below the tool interface |
| Smartlink | `https://araplhn.org/4/ae13eae40d577a3e29863b4ca80a9f2e` | Discreet “Explore” link on eligible tool pages; URL-media output Download action also opens it on an explicit click |

Adsterra publicly offers banner, native, social-bar, popunder and Smartlink formats. The current enV rollout uses the supplied banner/native units and Smartlink URL; the Smartlink remains active with a small “Advertisement / Explore” presentation, while no popunder or social-bar script is enabled. https://adsterra.com/publishers/

## Placement and consent rules

- `VITE_ADSTERRA_ENABLED` controls Web ad loading. It is enabled only on the production Web deployment.
- A visitor's advertising choice is explicit and stored separately from optional analytics consent. No ad script is requested before advertising consent is granted.
- Placements load only on eligible active Web tool pages while the same-origin enV site is reachable. Home, the All tools directory, and Blog pages do not render these placements.
- AI, Studio, Labs/Sandbox and restricted sensitive topics remain excluded by the shared tool eligibility policy.
- Withdrawing advertising consent reloads the page so provider-installed scripts and listeners from the previous consent state are not reused.
- Smartlink remains a monetization placement and is available through a discreet, neutral “Explore” link. Its navigation is never attached to unrelated tool actions and occurs only when the visitor chooses the link. On URL-media downloader pages, pressing the result's Download output button opens the Smartlink in a new tab as a direct user-initiated action. The Smartlink is not a verified rewarded-video completion and never unlocks a tool or grants tokens. The old “Sponsored link / Visit sponsor offer” and explanatory prompt copy is not displayed.

## Selected tool access and unlimited ad-supported use

The access gate is separate from general ad display. It applies when the deployment enables `VITE_AD_ACCESS_GATE_ENABLED` and the active tool is in the appropriate ad-supported or token-only group. Online token access is restricted to the exact tool IDs in the approved token-price manifest; the server independently verifies the price and wallet balance before reserving credits.

Signed-in users with an approved price are checked automatically and enV tokens are charged first. By default, their ads stay off. The device-local Settings preference lets a signed-in token or premium user explicitly show ads alongside token access; if a token balance is insufficient, the same preference permits the ad-supported route on eligible tools. When an eligible tool has no approved token price yet, an opted-in signed-in user can use its ad-supported route instead of being left in a blocked state. Ads never substitute for a token reservation while that reservation may succeed, and a network, authentication or billing-verification error never counts as an insufficient balance. A successful token reservation opens the tool and is settled only after a successful tool result; failed/cancelled runs release the reservation. Studio, Labs, AI, World Lab, UI/UX Studio and other excluded tools remain token-only and require sign-in. Guests can use eligible tools after explicit advertising consent and a known publisher placement load; if advertising is declined or unavailable, the gate offers account creation/sign-in and the enV Wallet route. Advertising consent is stored independently from analytics consent.

For now, ad-supported access has **no visit quota and no time-based usage cutoff**. The three-visit upsell and its local visit counter have been removed. A successfully loaded ad-supported visit remains unlocked for that visit; subsequent visits follow the same consent and placement checks. Placement-load timeout handling is only a safeguard against a blocked or failed ad request, not a limit on how long a visitor may use an unlocked tool.

Adsterra's publisher reporting API exposes aggregate reporting such as impressions, clicks, CTR, CPM and revenue. It is not a documented per-user rewarded-video completion callback. https://adsterra.com/blog/how-to-use-adsterra-publishers-api/ Therefore enV does **not** describe banners, clicks, Smartlink opens or script loads as completed rewarded videos, and no local visit counter is used as billing evidence or a server reward.

## Native Android and iOS pre-launch posture

Android remains Kotlin and iOS remains Swift. AdMob / Google Mobile Ads and UMP remain optional native provider integrations, but are disabled in current builds:
- Android ENV_ADS_ENABLED and ENV_ADS_PRIVACY_CONFIGURED default to false; no production banner unit or rewarded GAM path is enabled.
- iOS Debug and Release build settings keep ENV_ADS_ENABLED = NO and ENV_ADS_PRIVACY_CONFIGURED = NO; banner and rewarded unit settings remain empty.
- Native AdMob remains disabled. No AdMob or Google rewarded ad is requested while those settings remain false. Do not enable them as part of the Adsterra Web rollout.

The native token-access gate is independent from AdMob. Android and iOS gate the same reviewed, cross-platform local-tool cohort using native UI and the shared offline eligibility registry. When online, the user signs in and pairs the device with the enV Wallet, the server checks the exact approved tool price, the user confirms the reservation, and the native execution callback settles successful runs or releases failed/cancelled runs. When AdMob is disabled, the native gate offers token access; it does not wait for UMP, a GAM rewarded path, or an AdMob banner.

Offline execution remains a separate signed-allowance flow. Production offline allowance issuance and spending remain fail-closed pending independent device-integrity, pricing, and finalization reviews. Adsterra scripts and Smartlink URLs are Web-only and must never be copied into Kotlin or Swift.

## Publisher-side release requirement

The exact Adsterra authorized-seller/ads.txt record must be copied from the publisher account's own dashboard. It is not derivable from the zone or placement IDs and must not be fabricated. Until the exact line is available, `public/ads.txt` contains an instruction comment rather than a guessed seller record.
