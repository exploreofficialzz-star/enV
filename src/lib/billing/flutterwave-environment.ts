export type FlutterwaveEnvironment = "sandbox" | "production";

export type FlutterwaveServerCredentials = {
  clientId: string;
  clientSecret: string;
  secretHash: string;
  encryptionKey: string;
};

/**
 * Resolve the provider environment without guessing from credential contents.
 * Local development defaults to sandbox; hosted deployments default to live.
 */
export function resolveFlutterwaveEnvironment(
  env: Record<string, string | undefined>,
): FlutterwaveEnvironment {
  const configured = env.FLW_ENVIRONMENT?.trim().toLowerCase();
  if (configured === "sandbox") return "sandbox";
  if (configured === "production" || configured === "live") return "production";
  return env.NODE_ENV !== "production" && env.VERCEL !== "1" ? "sandbox" : "production";
}

/**
 * Sandbox credentials are deliberately isolated. A sandbox configuration never
 * falls back to the live client ID, secret, webhook hash, or encryption key.
 */
export function resolveFlutterwaveCredentials(
  env: Record<string, string | undefined>,
  environment: FlutterwaveEnvironment = resolveFlutterwaveEnvironment(env),
): FlutterwaveServerCredentials {
  if (environment === "sandbox") {
    return {
      clientId: env.FLW_TEST_CLIENT_ID?.trim() ?? "",
      clientSecret: env.FLW_TEST_CLIENT_SECRET?.trim() || env.FLW_TEST_SECRET_KEY?.trim() || "",
      secretHash: env.FLW_TEST_SECRET_HASH?.trim() ?? "",
      encryptionKey: env.FLW_TEST_ENCRYPTION_KEY?.trim() ?? "",
    };
  }

  return {
    clientId: env.FLW_CLIENT_ID?.trim() ?? "",
    // FLW_SECRET_KEY is the V4 OAuth client_secret in the current four-value setup.
    // FLW_CLIENT_SECRET remains a backwards-compatible override.
    clientSecret: env.FLW_CLIENT_SECRET?.trim() || env.FLW_SECRET_KEY?.trim() || "",
    secretHash: env.FLW_SECRET_HASH?.trim() ?? "",
    encryptionKey: env.FLW_ENCRYPTION_KEY?.trim() ?? "",
  };
}
