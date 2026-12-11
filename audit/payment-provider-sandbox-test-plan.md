# enV payment-provider sandbox verification

This workflow does not replace, rotate, or alter either live provider integration. It creates test-mode transactions directly against the provider APIs and does not write to enV's wallet or billing database.

## Flutterwave V4

Set these server-side values in a local test environment:

- `FLW_TEST_CLIENT_ID`: V4 sandbox OAuth client ID.
- `FLW_TEST_SECRET_KEY`: V4 sandbox OAuth client secret.
- `FLW_TEST_ENCRYPTION_KEY`: base64-encoded 32-byte sandbox AES-256 key.
- `FLW_TEST_SECRET_HASH`: sandbox webhook hash, for separate webhook signature exercises.
- `FLW_TEST_REDIRECT_URL`: optional HTTPS URL registered in the Flutterwave sandbox dashboard; defaults to `https://envtools.store`.

Run:

```sh
npm run test:flutterwave:sandbox
```

By default, the script tests every country profile currently exposed by enV. It tries card-charge initialization in currencies documented for card acceptance, and separately checks the V4 mobile-network directory for all 15 documented mobile-money country codes. It reports unsupported card currencies as skipped rather than misreporting a local mobile-money country as a card failure.

To limit a run:

```sh
npm run test:flutterwave:sandbox -- --country=NG,GH,KE,ZA
```

A PASS confirms that the sandbox accepted a direct-charge initialization and returned a matching reference. Where the response requires PIN, OTP, 3DS, or another next action, finish that authorization in the sandbox before treating settlement and webhook reconciliation as passed. The script does not credit enV tokens.

The sandbox mode in the application uses only `FLW_TEST_*` credentials. It never falls back to the existing `FLW_CLIENT_ID`, `FLW_SECRET_KEY`, `FLW_CLIENT_SECRET`, `FLW_ENCRYPTION_KEY`, or `FLW_SECRET_HASH` values. The application deliberately disables wallet checkout while its API environment is sandbox; use the standalone test command for test charges.

## Paystack

Paystack's public merchant markets are Nigeria, Ghana, Kenya and South Africa. A separate registered merchant account and its own test secret are needed for each market you want to validate. Set any available keys:

- `PAYSTACK_TEST_SECRET_KEY_NG`
- `PAYSTACK_TEST_SECRET_KEY_GH`
- `PAYSTACK_TEST_SECRET_KEY_KE`
- `PAYSTACK_TEST_SECRET_KEY_ZA`

All values must start with `sk_test_`. The test script refuses live keys and initializes one minimum-size test checkout in each configured merchant market. This tests the merchant account's configured currency and checkout initialization; open its returned authorization URL and complete a provider test-card transaction to verify settlement and webhook delivery.

Run:

```sh
npm run test:paystack:sandbox
```

To test one merchant account:

```sh
npm run test:paystack:sandbox -- --country=NG
```

An omitted key is reported as SKIPPED, not as a successful test. A Nigerian merchant account does not prove that enV has a Ghanaian, Kenyan or South African merchant account. Foreign customers can use international cards only when Paystack has approved that capability for the configured merchant account and currency.

## Production safety

- Never copy production credentials into any `*_TEST_*` variable.
- Keep test credentials in local/dev or an isolated test deployment; do not set `FLW_ENVIRONMENT=sandbox` on the production wallet deployment.
- Do not enable production launch flags as part of these tests.
- After each test, verify no enV wallet balance changed. These harnesses do not call enV purchase, verify, webhook, or wallet-credit routes.
