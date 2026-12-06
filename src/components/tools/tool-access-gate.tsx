import { useEffect, useRef } from "react";
import type { AppUser } from "@/lib/auth/use-current-user";
import { shouldAutoFallbackToAdsterra } from "@/lib/ads/access-mode";

type ToolAccessResult =
  | { ok: true; reservationId: string; reservedTokens: number; unitLabel: string }
  | { ok: false; message: string; errorCode?: string };

export type ToolAccessFailureReason = "insufficient_tokens" | "verification_failed";

export function ToolAccessGate({
  toolId,
  tokenOnlyAccess,
  user,
  authPending,
  online,
  tokenAccessAvailable,
  autoUseTokens,
  allowAdFallback,
  accessUnlocked,
  accessAttemptNonce,
  onTokenFallbackToAds,
  onUseTokens,
  onReleaseTokenAccess,
  onAccessFailure,
  onUnlocked,
}: {
  toolId: string;
  tokenOnlyAccess: boolean;
  user: AppUser | null;
  authPending: boolean;
  online: boolean;
  tokenAccessAvailable: boolean;
  autoUseTokens: boolean;
  allowAdFallback: boolean;
  accessUnlocked: boolean;
  accessAttemptNonce: number;
  onTokenFallbackToAds: () => void;
  onUseTokens: () => Promise<ToolAccessResult>;
  onReleaseTokenAccess: (reservationId: string) => void;
  onAccessFailure: (reason: ToolAccessFailureReason | null, message?: string, errorCode?: string) => void;
  onUnlocked: (mode: "ads" | "tokens", reservationId?: string) => void;
}) {
  const attemptedTokenAccessRef = useRef<string | null>(null);
  const allowAdFallbackRef = useRef(allowAdFallback);
  allowAdFallbackRef.current = allowAdFallback;

  useEffect(() => {
    attemptedTokenAccessRef.current = null;
  }, [toolId]);

  useEffect(() => {
    if (accessUnlocked) return;
    if (!autoUseTokens || !user || authPending || !online || !tokenAccessAvailable) return;

    const attemptKey = user.id + ":" + toolId + ":" + accessAttemptNonce;
    if (attemptedTokenAccessRef.current === attemptKey) return;
    attemptedTokenAccessRef.current = attemptKey;

    let active = true;
    void onUseTokens()
      .then((result) => {
        if (!active) {
          if (result.ok) onReleaseTokenAccess(result.reservationId);
          return;
        }
        if (result.ok) {
          onAccessFailure(null);
          onUnlocked("tokens", result.reservationId);
          return;
        }

        const insufficient = result.errorCode === "INSUFFICIENT_CREDITS";
        onAccessFailure(insufficient ? "insufficient_tokens" : "verification_failed", result.message, result.errorCode);
        if (shouldAutoFallbackToAdsterra(result.errorCode, allowAdFallbackRef.current, tokenOnlyAccess)) {
          onTokenFallbackToAds();
        }
      })
      .catch(() => {
        if (active) onAccessFailure("verification_failed", "enV could not reach the token access service. No tool access was granted. Please retry.");
      });

    return () => {
      active = false;
    };
  }, [
    accessUnlocked,
    accessAttemptNonce,
    autoUseTokens,
    user,
    authPending,
    online,
    tokenAccessAvailable,
    toolId,
    tokenOnlyAccess,
    onTokenFallbackToAds,
    onUseTokens,
    onReleaseTokenAccess,
    onAccessFailure,
    onUnlocked,
  ]);

  // Access checks are deliberately headless. Tool content stays visible, while
  // ToolShell prevents execution until one approved access route has unlocked.
  return null;
}
