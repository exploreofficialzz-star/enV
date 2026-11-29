import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { AppUser } from "@/lib/auth/use-current-user";
import { shouldAutoFallbackToAdsterra } from "@/lib/ads/access-mode";

type ToolAccessResult =
  | { ok: true; reservationId: string; reservedTokens: number; unitLabel: string }
  | { ok: false; message: string; errorCode?: string };

export function ToolAccessGate({
  toolId,
  toolName,
  tokenOnlyAccess,
  user,
  authPending,
  online,
  tokenAccessAvailable,
  adsterraAvailable,
  advertisingConsent,
  adsterraLoadFailed,
  adsterraLoadPending,
  autoUseTokens,
  allowAdFallback,
  onTokenFallbackToAds,
  onContinueWithAdsterra,
  onUseTokens,
  onReleaseTokenAccess,
  onUnlocked,
}: {
  toolId: string;
  toolName: string;
  tokenOnlyAccess: boolean;
  user: AppUser | null;
  authPending: boolean;
  online: boolean;
  tokenAccessAvailable: boolean;
  adsterraAvailable: boolean;
  advertisingConsent: "granted" | "denied" | "unset";
  adsterraLoadFailed: boolean;
  adsterraLoadPending: boolean;
  autoUseTokens: boolean;
  allowAdFallback: boolean;
  onTokenFallbackToAds: () => void;
  onContinueWithAdsterra: () => Promise<boolean>;
  onUseTokens: () => Promise<ToolAccessResult>;
  onReleaseTokenAccess: (reservationId: string) => void;
  onUnlocked: (mode: "ads" | "tokens", reservationId?: string) => void;
}) {
  const [busyAction, setBusyAction] = useState<"ads" | "tokens" | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [tokenShortage, setTokenShortage] = useState(false);
  const attemptedTokenAccessRef = useRef<string | null>(null);
  const busy = busyAction !== null;

  useEffect(() => {
    attemptedTokenAccessRef.current = null;
  }, [toolId]);

  // A signed-in user with an approved price is routed through the server token
  // reservation automatically. The browser never treats a local balance as proof.
  useEffect(() => {
    if (!autoUseTokens || !user || authPending || !online || !tokenAccessAvailable) return;
    const attemptKey = user.id + ":" + toolId;
    if (attemptedTokenAccessRef.current === attemptKey) return;
    attemptedTokenAccessRef.current = attemptKey;

    let active = true;
    setFeedback(null);
    setTokenShortage(false);
    setBusyAction("tokens");

    void onUseTokens()
      .then((result) => {
        if (!active) {
          if (result.ok) onReleaseTokenAccess(result.reservationId);
          return;
        }
        if (result.ok) {
          onUnlocked("tokens", result.reservationId);
          return;
        }

        const insufficient = result.errorCode === "INSUFFICIENT_CREDITS";
        setTokenShortage(insufficient);
        setFeedback(insufficient
          ? "Your available enV token balance is not enough for this tool."
          : result.message);
        if (shouldAutoFallbackToAdsterra(result.errorCode, allowAdFallback, tokenOnlyAccess)) onTokenFallbackToAds();
      })
      .catch(() => {
        if (!active) return;
        // A verification/network failure is not proof of insufficient funds.
        // Keep the user locked and let them explicitly retry or choose ads.
        setFeedback("enV could not verify your token access. No tokens were charged. Retry, or choose ad-supported access.");
      })
      .finally(() => {
        if (active) setBusyAction(null);
      });

    return () => {
      active = false;
    };
  }, [
    autoUseTokens,
    user,
    authPending,
    online,
    tokenAccessAvailable,
    toolId,
    allowAdFallback,
    tokenOnlyAccess,
    onTokenFallbackToAds,
    onUseTokens,
    onReleaseTokenAccess,
    onUnlocked,
  ]);

  async function continueWithAdsterra() {
    if (busy) return;
    setFeedback(null);
    if (!adsterraAvailable) {
      setFeedback("Ad-supported access is unavailable until enV can reach the advertising service.");
      return;
    }
    onTokenFallbackToAds();
    setBusyAction("ads");
    try {
      const loaded = await onContinueWithAdsterra();
      if (!loaded) {
        setFeedback("Ads could not load in this browser. Please allow ads for enV and retry, or sign in and use enV tokens.");
      } else {
        onUnlocked("ads");
      }
    } catch {
      setFeedback("Ads could not load in this browser. Please allow ads for enV and retry, or sign in and use enV tokens.");
    } finally {
      setBusyAction(null);
    }
  }

  const canOfferAds = !tokenOnlyAccess && adsterraAvailable && (!user || allowAdFallback);
  const showAccountActions = !authPending && !user;
  const showWalletAction = !authPending && Boolean(user && tokenAccessAvailable) &&
    (tokenShortage || Boolean(feedback) || tokenOnlyAccess);

  const message = !online
    ? "This tool stays locked while you are offline unless a separately selected signed offline allowance is available. Reconnect to verify access."
    : tokenOnlyAccess
      ? user
        ? tokenAccessAvailable
          ? "This tool uses enV tokens. Add tokens to your Wallet to continue."
          : "This tool is excluded from ads, and its token price has not been approved yet."
        : "This tool is not supported by ads. Sign in to use it with approved enV token billing."
      : adsterraLoadFailed
        ? "Ads could not load. Please allow ads for enV, or sign in and use enV tokens."
        : user && tokenShortage
          ? "Your Wallet needs more enV tokens for this tool. Add tokens, or use the ad fallback enabled in Settings."
          : user
            ? "enV checks your approved token balance first. Ads are available as a fallback on eligible tools."
            : "Allow Adsterra advertising to use this tool free, or create an account to continue with enV tokens.";

  return (
    <section className="mx-auto flex min-h-52 max-w-lg flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-surface px-4 py-5 text-center sm:px-6 sm:py-6">
      <div className="flex min-h-10 items-center justify-center" aria-label="enV">
        <img src="/logo-header-transparent.png" alt="enV" className="h-10 w-20 object-contain dark:hidden" />
        <img src="/logo-header-dark.png" alt="enV" className="hidden h-10 w-20 object-contain dark:block" />
      </div>

      <div className="space-y-1.5">
        <h2 className="text-base font-semibold text-fg">Continue to {toolName}</h2>
        <p className="text-sm leading-5 text-muted">{message}</p>
      </div>

      {authPending ? (
        <p className="text-sm text-muted" role="status">Checking your enV account…</p>
      ) : null}

      {busyAction === "tokens" ? (
        <p className="text-sm text-muted" role="status">Checking your enV Wallet…</p>
      ) : null}

      {adsterraLoadPending && !adsterraLoadFailed ? (
        <p className="text-sm text-muted" role="status">Loading ad-supported access…</p>
      ) : null}

      {online && !authPending && canOfferAds && !adsterraLoadPending ? (
        <button
          type="button"
          onClick={() => void continueWithAdsterra()}
          disabled={busy}
          className="min-h-11 w-full max-w-sm rounded-xl bg-fg px-4 py-2.5 text-sm font-semibold text-bg disabled:cursor-wait disabled:opacity-60"
        >
          {busyAction === "ads"
            ? "Loading ads…"
            : advertisingConsent === "granted"
              ? "Retry ad-supported access"
              : "Allow ads and continue"}
        </button>
      ) : null}

      {showWalletAction ? (
        <Link to="/wallet" className="inline-flex min-h-11 w-full max-w-sm items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2">
          Add enV tokens in Wallet
        </Link>
      ) : null}

      {showAccountActions ? (
        <div className="flex w-full max-w-sm flex-col gap-2">
          <Link
            to="/signup"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2"
          >
            Create an enV account
          </Link>
          <Link to="/login" className="py-1 text-sm font-medium text-accent underline underline-offset-4">
            Sign in
          </Link>
        </div>
      ) : null}

      {feedback && !tokenShortage ? (
        <p className="w-full max-w-sm text-xs leading-5 text-danger" role="status" aria-live="polite">{feedback}</p>
      ) : null}
    </section>
  );
}

export function AdFreeAfterThreeVisitsDialog({
  open,
  signedIn,
  onClose,
}: {
  open: boolean;
  signedIn: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-black/65 p-4" role="presentation">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="env-ad-free-offer-title"
        className="w-full max-w-md rounded-2xl border border-border bg-surface p-5 text-fg shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className="rounded-full border border-border px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">3 ad-supported visits</span>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-2" aria-label="Close ad-free offer">Close</button>
        </div>
        <h2 id="env-ad-free-offer-title" className="text-xl font-semibold">Ready to go ad-free?</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {signedIn
            ? "Adsterra placements loaded during three eligible tool visits. This local count is not a verified publisher impression or video completion. Your current visit stays free. Add enV tokens in Wallet to use automatic token-first access on future visits. Eligible tools may still use Adsterra as a fallback when your Settings preference and advertising consent allow it."
            : "Adsterra placements loaded during three eligible tool visits. This local count is not a verified publisher impression or video completion. Your current visit stays free. Create an enV account or sign in to have your approved token balance checked first on future visits. Eligible tools may still use Adsterra as a fallback when your Settings preference and advertising consent allow it."}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {signedIn ? (
            <Link to="/wallet" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-fg px-4 py-2 text-sm font-semibold text-bg">
              Top up enV tokens in Wallet
            </Link>
          ) : (
            <>
              <Link to="/signup" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-fg px-4 py-2 text-sm font-semibold text-bg">
                Create an account
              </Link>
              <Link to="/login" className="py-1 text-sm font-medium text-accent underline underline-offset-4">
                Already have an account? Sign in
              </Link>
            </>
          )}
          <button type="button" onClick={onClose} className="min-h-10 rounded-lg border border-border px-4 py-2 text-sm font-medium text-fg hover:bg-surface-2">
            Keep using Adsterra
          </button>
        </div>
      </section>
    </div>
  );
}
