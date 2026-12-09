import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, Heart, Maximize2, Minimize2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { disclaimerText } from "@/lib/content";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { ToolAccessGate, type ToolAccessFailureReason } from "@/components/tools/tool-access-gate";
import { ADSTERRA_ACCESS_LOAD_TIMEOUT_MS, waitForAdsterraPlacement } from "@/lib/ads/placement-access";
import { ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT, getAdsterraTokenFallback, shouldUseAdsterraForAccess } from "@/lib/ads/access-mode";
import { recordAnalyticsEvent, recordToolExecutionResult } from "@/lib/analytics/client";
import { toolDocumentationPath } from "@/lib/tool-documentation";
import { getRelatedTools, toolPath } from "@/lib/registry";
import { applyViewMode, usePrefs } from "@/lib/storage";
import { CATEGORY_MAP } from "@/data/categories";
import type { ToolMeta } from "@/types/tool";
import { offlineAwareToolDescription } from "@/lib/offline/capabilities";
import { Button } from "@/components/ui/button";
import { ComingSoonBadge } from "@/components/tools/coming-soon";
import { ToolAppIcon } from "@/components/tools/tool-app-icon";
import { AiAssistPanel } from "@/components/ai/ai-assist-panel";
import { ToolCommunityPanel } from "@/components/tools/tool-community-panel";
import {
  AdsterraBanner,
  AdsterraNativeBanner,
  AdsterraResponsiveBanner,
  openAdsterraSmartlinkFromOutput,
} from "@/components/ads/adsterra-ad";
import { hasApprovedToolAccessPrice, isAdsterraQualifiedTool, isApplicationOnline, isHybridAccessToolId } from "@/lib/ads/policy";
import { getSelectedWebOfflineAllowanceId } from "@/lib/billing/offline-client";
import { classifyToolExecutionAction } from "@/lib/billing/tool-execution-policy.mjs";
import { ADSTERRA_CONSENT_STORAGE_KEY, getAdsterraConsent } from "@/lib/ads/adsterra";
import type { PublicCommunityFeed } from "@/lib/community/public-feed.functions";
import { ToolExecutionTelemetryContext, type ToolExecutionTelemetry, type ToolExecutionOutcome } from "@/components/tools/tool-execution-context";
import { UnderProductionDialog } from "@/components/tools/under-production";
import { isToolUnderProduction } from "@/lib/production-notice";
import "@/components/engines/creator-engine.css";

export function ToolShell({
  tool,
  children,
  initialCommunityFeed,
}: {
  tool: ToolMeta;
  children: React.ReactNode;
  initialCommunityFeed?: PublicCommunityFeed | null;
}) {
  const related = useMemo(() => getRelatedTools(tool, Number.MAX_SAFE_INTEGER), [tool]);
  const [visibleRelatedCount, setVisibleRelatedCount] = useState(6);
  const [productionTool, setProductionTool] = useState<ToolMeta | null>(null);
  const note = disclaimerText(tool);
  const toolAdEligible = isAdsterraQualifiedTool(tool);
  const adsterraQualified = import.meta.env.VITE_ADSTERRA_ENABLED === "true" && toolAdEligible;
  const [adsterraConsent, setAdsterraConsentState] = useState(getAdsterraConsent);
  const [adsterraPlacementLoaded, setAdsterraPlacementLoaded] = useState(false);
  const [adsterraLoadFailed, setAdsterraLoadFailed] = useState(false);
  const [adsterraFallbackEnabled, setAdsterraFallbackEnabled] = useState(getAdsterraTokenFallback);
  const [forceAdsterraFallback, setForceAdsterraFallback] = useState(false);
  const { user: accessUser, isPending: accessAuthPending } = useCurrentUserState();
  const accessToolIds = String(import.meta.env.VITE_AD_ACCESS_TOOL_IDS ?? "");
  const tokenAccessAvailable = hasApprovedToolAccessPrice(tool.id);
  const accessGateEnabled = import.meta.env.VITE_AD_ACCESS_GATE_ENABLED === "true";
  const adAccessGateEnabled = accessGateEnabled && toolAdEligible;
  // Ad-excluded active tools are token-only. They must not bypass the access gate
  // merely because they are not eligible for the Web advertising provider.
  const tokenOnlyGateEnabled = accessGateEnabled && tool.status === "active" && !toolAdEligible;
  const toolAccessGateRequired = adAccessGateEnabled || tokenOnlyGateEnabled;
  const [toolAccessUnlocked, setToolAccessUnlocked] = useState(false);
  const [toolAccessMode, setToolAccessMode] = useState<"ads" | "tokens" | null>(null);
  const [toolAccessFailure, setToolAccessFailure] = useState<ToolAccessFailureReason | null>(null);
  const [accessAttemptNonce, setAccessAttemptNonce] = useState(0);
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const accessNoticeTimerRef = useRef<number | null>(null);
  const accessNoticeValueRef = useRef<string | null>(null);
  const tokenAccessRequestInFlightRef = useRef(false);
  const lastTokenAccessAttemptAtRef = useRef(0);
  const [applicationOnline, setApplicationOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  useEffect(() => {
    let active = true;
    const syncOnline = () => {
      if (!navigator.onLine) {
        setApplicationOnline(false);
        return;
      }
      // navigator.onLine can remain true behind captive portals or blocked routes.
      // Verify enV itself so a signed offline allowance can take over when origin fails.
      void isApplicationOnline().then((reachable) => {
        if (active) setApplicationOnline(reachable);
      });
    };
    syncOnline();
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      active = false;
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, []);
  const tokenReservationRef = useRef<string | null>(null);
  const tokenReservationFinalizedRef = useRef(false);
  const pendingReservationOutcomeRef = useRef<ToolExecutionOutcome | null>(null);
  const lastOutputSmartlinkOpenedAtRef = useRef(0);
  const lastWalletAccessRefreshAtRef = useRef(0);

  const openSmartlinkForOutputAction = () => {
    if (!adsterraAdsEnabled || !applicationOnline || toolAccessMode === "tokens" || tokenReservationRef.current) return;
    const now = Date.now();
    if (now - lastOutputSmartlinkOpenedAtRef.current < 750) return;
    lastOutputSmartlinkOpenedAtRef.current = now;
    openAdsterraSmartlinkFromOutput();
  };
  useEffect(() => {
    const syncAdsterraConsent = () => setAdsterraConsentState(getAdsterraConsent());
    const syncFromStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === ADSTERRA_CONSENT_STORAGE_KEY) syncAdsterraConsent();
    };
    window.addEventListener("env:adsterra-consent-changed", syncAdsterraConsent);
    window.addEventListener("storage", syncFromStorage);
    return () => {
      window.removeEventListener("env:adsterra-consent-changed", syncAdsterraConsent);
      window.removeEventListener("storage", syncFromStorage);
    };
  }, []);
  const offlineAllowanceAccessAvailable = !applicationOnline &&
    isHybridAccessToolId(tool.id, { toolIds: accessToolIds }, tool) &&
    (() => {
      try { return Boolean(getSelectedWebOfflineAllowanceId()); }
      catch { return false; }
    })();
  // Signed-in users are checked against approved token prices before ad scripts load.
  // A paid reservation always takes priority over advertising.
  const holdingAdsForTokenCheck = adAccessGateEnabled && (
    accessAuthPending ||
    Boolean(accessUser && tokenAccessAvailable && !forceAdsterraFallback)
  );
  const adsterraAdsEnabled = adsterraQualified && adsterraConsent === "granted" &&
    !holdingAdsForTokenCheck &&
    shouldUseAdsterraForAccess(Boolean(accessUser), adsterraFallbackEnabled, tokenAccessAvailable, forceAdsterraFallback);
  const toolAccessCurrentlyUnlocked = !toolAccessGateRequired ||
    (applicationOnline
      ? toolAccessUnlocked && (toolAccessMode !== "ads" || adsterraAdsEnabled)
      : offlineAllowanceAccessAvailable);

  useEffect(() => {
    const syncFallback = () => {
      const enabled = getAdsterraTokenFallback();
      setAdsterraFallbackEnabled(enabled);
      if (!enabled) setForceAdsterraFallback(false);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === "env.ads.token-first-fallback.v1") syncFallback();
    };
    window.addEventListener(ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT, syncFallback);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT, syncFallback);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    const refreshTokenAccess = () => {
      if (document.visibilityState !== "visible" || !accessUser || !applicationOnline || !tokenAccessAvailable) return;
      if (toolAccessMode !== "ads" && toolAccessFailure !== "insufficient_tokens") return;
      if (tokenReservationRef.current || tokenAccessRequestInFlightRef.current) return;
      const now = Date.now();
      if (now - lastWalletAccessRefreshAtRef.current < 1_000) return;
      lastWalletAccessRefreshAtRef.current = now;
      setForceAdsterraFallback(false);
      setAdsterraPlacementLoaded(false);
      setToolAccessUnlocked(false);
      setToolAccessMode(null);
      setToolAccessFailure(null);
      setAccessNotice(null);
      setAccessAttemptNonce((value) => value + 1);
    };
    window.addEventListener("focus", refreshTokenAccess);
    document.addEventListener("visibilitychange", refreshTokenAccess);
    return () => {
      window.removeEventListener("focus", refreshTokenAccess);
      document.removeEventListener("visibilitychange", refreshTokenAccess);
    };
  }, [accessUser, applicationOnline, tokenAccessAvailable, toolAccessMode, toolAccessFailure]);

  useEffect(() => {
    if (accessUser && tokenAccessAvailable && adsterraFallbackEnabled && toolAccessFailure === "insufficient_tokens") {
      setForceAdsterraFallback(true);
    }
  }, [accessUser, tokenAccessAvailable, adsterraFallbackEnabled, toolAccessFailure]);

  useEffect(() => {
    if (!adsterraAdsEnabled && toolAccessMode === "ads") {
      setToolAccessUnlocked(false);
      setToolAccessMode(null);
      setAdsterraPlacementLoaded(false);
    }
  }, [adsterraAdsEnabled, toolAccessMode]);

  useEffect(() => {
    if (!adAccessGateEnabled || !adsterraAdsEnabled) {
      setAdsterraLoadFailed(false);
      return;
    }
    setAdsterraLoadFailed(false);
    let active = true;
    void waitForAdsterraPlacement(
      window,
      ADSTERRA_ACCESS_LOAD_TIMEOUT_MS + 1_000,
      () => document.querySelector('script[data-env-adsterra-loaded="true"]') !== null,
    ).then((loaded) => {
      if (!active) return;
      if (!loaded) {
        setAdsterraLoadFailed(true);
        return;
      }
      setAdsterraPlacementLoaded(true);
      setAdsterraLoadFailed(false);
      setToolAccessMode("ads");
      setToolAccessUnlocked(true);
      setToolAccessFailure(null);
      setAccessNotice(null);
    });
    return () => { active = false; };
  }, [adAccessGateEnabled, adsterraAdsEnabled]);

  const clearAccessNotice = useCallback(() => {
    if (accessNoticeTimerRef.current !== null) window.clearTimeout(accessNoticeTimerRef.current);
    accessNoticeTimerRef.current = null;
    accessNoticeValueRef.current = null;
    setAccessNotice(null);
  }, []);

  const showAccessNotice = useCallback((message: string) => {
    if (accessNoticeValueRef.current === message && accessNoticeTimerRef.current !== null) return;
    accessNoticeValueRef.current = message;
    setAccessNotice(message);
    if (accessNoticeTimerRef.current !== null) window.clearTimeout(accessNoticeTimerRef.current);
    accessNoticeTimerRef.current = window.setTimeout(() => {
      setAccessNotice(null);
      accessNoticeValueRef.current = null;
      accessNoticeTimerRef.current = null;
    }, 4_500);
  }, []);

  useEffect(() => () => {
    if (accessNoticeTimerRef.current !== null) window.clearTimeout(accessNoticeTimerRef.current);
    accessNoticeTimerRef.current = null;
    accessNoticeValueRef.current = null;
  }, []);

  const updateToolAccessFailure = useCallback((reason: ToolAccessFailureReason | null) => {
    setToolAccessFailure(reason);
  }, []);

  const accessBlockedMessage = () => {
    if (!applicationOnline) {
      return "Reconnect to verify access. Offline access is not available for this tool on this device.";
    }
    if (accessAuthPending) return "Checking your enV account. Try again in a moment.";
    if (toolAccessFailure === "verification_failed") {
      return "enV could not verify access. No tokens were charged. Please retry.";
    }
    if (accessUser && tokenAccessAvailable && toolAccessFailure !== "insufficient_tokens") {
      return "Checking your enV access. Try again in a moment.";
    }
    if (tokenOnlyGateEnabled) {
      if (!accessUser) return "Sign in to use this tool with enV tokens.";
      if (!tokenAccessAvailable) return "This tool's token price is not approved yet. No tokens have been charged.";
      if (toolAccessFailure === "insufficient_tokens") return "Your enV Wallet does not have enough tokens for this tool. Add tokens to continue.";
      return "Your enV access is still being checked. Try again in a moment.";
    }
    if (accessUser && !tokenAccessAvailable) {
      if (!adsterraFallbackEnabled) return "This tool has no approved token price yet. Enable ads in Settings to continue.";
      if (adsterraLoadFailed) return "Advertising could not load in this browser. Please retry later.";
      if (adsterraConsent !== "granted") return "Allow optional advertising in Privacy preferences to continue.";
      return "Checking ad-supported access. Try again in a moment.";
    }
    if (accessUser && tokenAccessAvailable && toolAccessFailure === "insufficient_tokens") {
      if (adsterraLoadFailed) return "Your enV Wallet balance is not enough, and advertising could not load. Add tokens in Wallet or try again later.";
      if (!adsterraFallbackEnabled) return "Your enV Wallet balance is not enough. Add tokens in Wallet or enable advertising fallback in Settings.";
      if (adsterraConsent !== "granted") return "Your enV Wallet balance is not enough. Add tokens in Wallet or allow optional advertising in Privacy preferences.";
    }
    if (adsterraLoadFailed) return "Advertising could not load in this browser. Please retry later or sign in and use enV tokens.";
    if (adsterraConsent !== "granted") return "Enable optional advertising in Privacy preferences, or sign in to use enV tokens.";
    return "Your access is still being verified. Try again in a moment.";
  };

  const blockToolAction = (event: React.SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const now = Date.now();
    if (
      toolAccessFailure === "verification_failed" &&
      !tokenAccessRequestInFlightRef.current &&
      now - lastTokenAccessAttemptAtRef.current >= 15_000
    ) {
      // A user action may retry a transient outage, but repeated taps cannot flood billing.
      lastTokenAccessAttemptAtRef.current = now;
      setAccessAttemptNonce((value) => value + 1);
    }
    showAccessNotice(accessBlockedMessage());
  };

  const enableAdsterraFallback = useCallback(() => {
    if (!toolAdEligible || tokenOnlyGateEnabled) return;
    setForceAdsterraFallback(true);
    setAdsterraLoadFailed(false);
  }, [toolAdEligible, tokenOnlyGateEnabled]);

  const tokenAccessRequest = useCallback(async () => {
    if (!accessUser) return { ok: false as const, message: "Sign in before using enV tokens.", errorCode: "AUTH_REQUIRED" };
    if (tokenReservationRef.current) {
      return { ok: false as const, message: "Your previous token session is still being reconciled. Reload this tool before starting another paid session.", errorCode: "RESERVATION_PENDING" };
    }
    if (tokenAccessRequestInFlightRef.current) {
      return { ok: false as const, message: "An enV access check is already in progress.", errorCode: "REQUEST_IN_PROGRESS" };
    }

    tokenAccessRequestInFlightRef.current = true;
    lastTokenAccessAttemptAtRef.current = Date.now();
    try {
      const sessionId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
            const random = Math.floor(Math.random() * 16);
            return (character === "x" ? random : (random & 0x3) | 0x8).toString(16);
          });
      const response = await fetch("/api/billing/tool-access", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "reserve", toolId: tool.id, sessionId }),
      });
      const payload = await response.json().catch(() => null) as {
        ok?: boolean;
        data?: { reservationId?: string; reservedTokens?: number; unitLabel?: string };
        error?: string;
        message?: string;
      } | null;
      if (!response.ok || payload?.ok !== true || !payload.data?.reservationId) {
        return {
          ok: false as const,
          message: payload?.message ?? "Token access could not be approved. No tokens were charged.",
          errorCode: payload?.error,
        };
      }
      tokenReservationRef.current = payload.data.reservationId;
      tokenReservationFinalizedRef.current = false;
      pendingReservationOutcomeRef.current = null;
      return {
        ok: true as const,
        reservationId: payload.data.reservationId,
        reservedTokens: payload.data.reservedTokens ?? 0,
        unitLabel: payload.data.unitLabel ?? "run",
      };
    } finally {
      tokenAccessRequestInFlightRef.current = false;
    }
  }, [accessUser, tool.id]);

  const finalizeTokenReservation = useCallback(async (outcome: ToolExecutionOutcome) => {
    const reservationId = tokenReservationRef.current;
    if (!reservationId || tokenReservationFinalizedRef.current) return;
    tokenReservationFinalizedRef.current = true;
    pendingReservationOutcomeRef.current = outcome;
    const action = outcome === "success" ? "settle" : "release";
    try {
      const response = await fetch("/api/billing/tool-access", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, toolId: tool.id, reservationId }),
      });
      const payload = await response.json().catch(() => null) as { ok?: boolean; message?: string } | null;
      if (response.ok && payload?.ok === true) {
        tokenReservationRef.current = null;
        tokenReservationFinalizedRef.current = false;
        pendingReservationOutcomeRef.current = null;
        // Re-arm the next explicit paid operation after this one is reconciled.
        setAccessAttemptNonce((value) => value + 1);
        clearAccessNotice();
      } else {
        // Keep both the reservation and its intended outcome so retry/pagehide cannot
        // accidentally release a successful operation.
        tokenReservationFinalizedRef.current = false;
        setAccessNotice(payload?.message ?? "Your completed tool use is awaiting wallet confirmation. We will retry reconciliation when you return to this page.");
      }
      setToolAccessUnlocked(false);
      setToolAccessMode(null);
    } catch {
      // A lost response is ambiguous: retry the same idempotent settle/release action.
      // Never convert a successful execution into a release just because the network failed.
      tokenReservationFinalizedRef.current = false;
      setAccessNotice(outcome === "success"
        ? "Your completed tool use is awaiting wallet confirmation. Reconnect and return to finish reconciliation."
        : "Your tool session is awaiting wallet reconciliation. No successful result has been charged.");
      setToolAccessUnlocked(false);
      setToolAccessMode(null);
    }
  }, [tool.id, clearAccessNotice]);

  const grantToolAccess = useCallback((mode: "ads" | "tokens", reservationId?: string) => {
    if (mode === "tokens" && reservationId && tokenReservationRef.current !== reservationId) {
      tokenReservationRef.current = reservationId;
      tokenReservationFinalizedRef.current = false;
      pendingReservationOutcomeRef.current = null;
    }
    setToolAccessFailure(null);
    clearAccessNotice();
    setToolAccessMode(mode);
    setToolAccessUnlocked(true);
  }, [clearAccessNotice]);

  const releasePendingTokenAccess = useCallback((reservationId: string) => {
    void fetch("/api/billing/tool-access", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "release", toolId: tool.id, reservationId }),
    }).then((response) => {
      if (response.ok && tokenReservationRef.current === reservationId) {
        tokenReservationRef.current = null;
        tokenReservationFinalizedRef.current = false;
        pendingReservationOutcomeRef.current = null;
      }
    }).catch(() => undefined);
  }, [tool.id]);

  const toggleFavorite = usePrefs((s) => s.toggleFavorite);
  const favorites = usePrefs((s) => s.favorites);
  const prefsHydrated = usePrefs((s) => s.hydrated);
  const recordRecent = usePrefs((s) => s.recordRecent);
  const storageError = usePrefs((s) => s.storageError);
  const saved = favorites.includes(tool.id);
  const toolInterfaceRef = useRef<HTMLDivElement | null>(null);
  const toolStartedRef = useRef(false);
  const toolFinishedRef = useRef(false);
  const toolAbandonmentRecordedRef = useRef(false);
  const toolStartedAtRef = useRef<number | null>(null);
  const toolViewedAtRef = useRef(Date.now());
  const executionStartedAtRef = useRef<number | null>(null);
  const executionFinishedRef = useRef(false);

  const startToolExecution = useCallback((entryPoint: string, options?: { onlyIfNotCompleted?: boolean }) => {
    if (options?.onlyIfNotCompleted && executionFinishedRef.current) return false;
    // A click, submit, or output action may report the same run. Never restart its clock.
    if (executionStartedAtRef.current !== null && !executionFinishedRef.current) return true;
    const startedAt = Date.now();
    executionStartedAtRef.current = startedAt;
    executionFinishedRef.current = false;
    toolStartedRef.current = true;
    toolFinishedRef.current = false;
    toolAbandonmentRecordedRef.current = false;
    toolStartedAtRef.current = startedAt;
    if (toolInterfaceRef.current) toolInterfaceRef.current.dataset.envToolStartedAt = String(startedAt);
    recordAnalyticsEvent({
      name: "tool_started",
      toolId: tool.id,
      outcome: "unknown",
      durationMs: Math.min(3600000, Math.max(0, startedAt - toolViewedAtRef.current)),
      properties: { entry_point: entryPoint },
    });
    return true;
  }, [tool.id]);

  const invalidateToolExecution = useCallback(() => {
    // An active operation owns its completion signal. Editing after completion invalidates
    // that output so the next copy/export can represent a new operation.
    if (executionStartedAtRef.current !== null && !executionFinishedRef.current) return;
    executionStartedAtRef.current = null;
    executionFinishedRef.current = false;
    toolStartedRef.current = false;
    toolFinishedRef.current = false;
    toolAbandonmentRecordedRef.current = false;
    toolStartedAtRef.current = null;
    if (toolInterfaceRef.current) delete toolInterfaceRef.current.dataset.envToolStartedAt;
  }, []);

  const executionTelemetry = useMemo<ToolExecutionTelemetry>(() => ({
    start: startToolExecution,
    invalidate: invalidateToolExecution,
    finish: (outcome: ToolExecutionOutcome, errorCode?: string) => {
      const startedAt = executionStartedAtRef.current;
      if (startedAt === null || executionFinishedRef.current) return;
      executionFinishedRef.current = true;
      recordToolExecutionResult(tool.id, outcome, Date.now() - startedAt, "shared_result", errorCode);
      void finalizeTokenReservation(outcome);
    },
  }), [tool.id, finalizeTokenReservation, startToolExecution, invalidateToolExecution]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState(false);
  const isMusicSandbox = ["song-metadata-analyzer", "audio-analyze-studio"].includes(tool.id);



  useEffect(() => {
    if (isFullscreen && isMusicSandbox) window.dispatchEvent(new Event("env-music-sandbox-fullscreen"));
  }, [isFullscreen, isMusicSandbox]);

  useEffect(() => {
    if (!isFullscreen || !isMusicSandbox) return;
    // A desktop/tablet preference can widen a phone's viewport meta tag. Restore
    // the real device viewport for this tool while leaving the preference alone.
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (viewport) viewport.content = "width=device-width, initial-scale=1, viewport-fit=cover";
    return () => applyViewMode(usePrefs.getState().viewMode);
  }, [isFullscreen, isMusicSandbox]);

  useEffect(() => {
    recordRecent(tool.id);
    setVisibleRelatedCount(6);
    toolStartedRef.current = false;
    toolFinishedRef.current = false;
    toolAbandonmentRecordedRef.current = false;
    toolStartedAtRef.current = null;
    executionStartedAtRef.current = null;
    executionFinishedRef.current = false;
    lastExecutionStartAtRef.current = 0;
    toolViewedAtRef.current = Date.now();
    setToolAccessUnlocked(false);
    setToolAccessMode(null);
    setToolAccessFailure(null);
    clearAccessNotice();
    setAdsterraPlacementLoaded(false);
    setAdsterraLoadFailed(false);
    setForceAdsterraFallback(false);
    tokenReservationRef.current = null;
    tokenReservationFinalizedRef.current = false;
    pendingReservationOutcomeRef.current = null;
  }, [tool.id, recordRecent, clearAccessNotice]);

  useEffect(() => {
    const reconcileReservationOnExit = () => {
      const reservationId = tokenReservationRef.current;
      if (!reservationId) return;
      // If an execution already finished, repeat that exact settlement decision.
      // Only a reservation with no recorded result is released as abandoned.
      const outcome = pendingReservationOutcomeRef.current ?? "cancelled";
      const action = outcome === "success" ? "settle" : "release";
      tokenReservationFinalizedRef.current = true;
      void fetch("/api/billing/tool-access", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, toolId: tool.id, reservationId }),
      }).then(async (response) => {
        const payload = await response.json().catch(() => null) as { ok?: boolean } | null;
        if (response.ok && payload?.ok === true && tokenReservationRef.current === reservationId) {
          tokenReservationRef.current = null;
          tokenReservationFinalizedRef.current = false;
          pendingReservationOutcomeRef.current = null;
        } else {
          tokenReservationFinalizedRef.current = false;
        }
      }).catch(() => { tokenReservationFinalizedRef.current = false; });
    };
    window.addEventListener("pagehide", reconcileReservationOnExit);
    return () => {
      window.removeEventListener("pagehide", reconcileReservationOnExit);
      reconcileReservationOnExit();
    };
  }, [tool.id]);

  useEffect(() => {
    const retryPendingFinalization = () => {
      if (document.visibilityState !== "visible") return;
      const outcome = pendingReservationOutcomeRef.current;
      if (!outcome || !tokenReservationRef.current || tokenReservationFinalizedRef.current) return;
      void finalizeTokenReservation(outcome);
    };
    window.addEventListener("focus", retryPendingFinalization);
    document.addEventListener("visibilitychange", retryPendingFinalization);
    return () => {
      window.removeEventListener("focus", retryPendingFinalization);
      document.removeEventListener("visibilitychange", retryPendingFinalization);
    };
  }, [finalizeTokenReservation]);

  useEffect(() => {
    const onExecutionResult = (event: Event) => {
      const detail = (event as CustomEvent<{ toolId?: string; outcome?: string }>).detail;
      if (detail?.toolId === tool.id && ["success", "failure", "cancelled"].includes(detail.outcome ?? "")) {
        toolFinishedRef.current = true;
        executionFinishedRef.current = true;
        void finalizeTokenReservation(detail.outcome as ToolExecutionOutcome);
      }
    };
    const reportAbandoned = () => {
      if (!toolStartedRef.current || toolFinishedRef.current || toolAbandonmentRecordedRef.current) return;
      toolAbandonmentRecordedRef.current = true;
      const startedAt = toolStartedAtRef.current ?? toolViewedAtRef.current;
      recordAnalyticsEvent({
        name: "tool_abandoned",
        toolId: tool.id,
        outcome: "abandoned",
        durationMs: Math.min(3600000, Math.max(0, Date.now() - startedAt)),
        properties: { stage: "exit_without_recorded_result" },
      });
    };
    window.addEventListener("env-tool-execution-result", onExecutionResult);
    window.addEventListener("pagehide", reportAbandoned);
    return () => {
      reportAbandoned();
      window.removeEventListener("env-tool-execution-result", onExecutionResult);
      window.removeEventListener("pagehide", reportAbandoned);
    };
  }, [tool.id]);

  useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(isCssFullscreen || document.fullscreenElement === toolInterfaceRef.current);
    };
    const closeFallbackOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isCssFullscreen) {
        setIsCssFullscreen(false);
        setIsFullscreen(false);
      }
    };
    const previousOverflow = document.body.style.overflow;
    if (isCssFullscreen || isFullscreen) document.body.style.overflow = "hidden";
    document.addEventListener("fullscreenchange", syncFullscreen);
    window.addEventListener("keydown", closeFallbackOnEscape);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
      window.removeEventListener("keydown", closeFallbackOnEscape);
      document.body.style.overflow = previousOverflow;
    };
  }, [isCssFullscreen, isFullscreen]);

  async function toggleFullscreen() {
    const surface = toolInterfaceRef.current;
    if (!surface) return;

    if (isCssFullscreen) {
      setIsCssFullscreen(false);
      setIsFullscreen(false);
      return;
    }

    try {
      if (document.fullscreenElement === surface) {
        await document.exitFullscreen();
        return;
      }
      if (!surface.requestFullscreen) {
        setIsCssFullscreen(true);
        setIsFullscreen(true);
        return;
      }
      await surface.requestFullscreen();
    } catch {
      // Keep the feature usable in mobile browsers that reject the Fullscreen API.
      setIsCssFullscreen(true);
      setIsFullscreen(true);
    }
  }

  const cat = CATEGORY_MAP[tool.category];
  const toolContent = isMusicSandbox ? (
    <>
      {isFullscreen ? <div className="env-tool-fullscreen__toolbar">
        <button type="button" onClick={() => void toggleFullscreen()} className="env-tool-fullscreen__exit rounded-md border border-border bg-surface text-fg shadow-sm hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" aria-label={`Exit full screen for ${tool.name}`} title="Exit full screen"><Minimize2 className="size-4" aria-hidden="true" /></button>
      </div> : null}
      <div className={isFullscreen ? "env-tool-fullscreen__content" : undefined}>{children}</div>
    </>
  ) : isFullscreen ? (
    <>
      <div className="env-tool-fullscreen__toolbar">
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          className="env-tool-fullscreen__exit rounded-md border border-border bg-surface text-fg shadow-sm hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          aria-label={`Exit full screen for ${tool.name}`}
          title="Exit full screen"
        >
          <Minimize2 className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="env-tool-fullscreen__content">{children}</div>
    </>
  ) : children;

  return (
    <article className={tool.category === "creators" ? "env-device-tool-page" : "mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10" + (isMusicSandbox ? " env-music-sandbox-shell" : "")}>
      {tool.category !== "creators" ? (
      <nav className="flex flex-wrap items-center gap-2 text-xs text-muted" aria-label="Breadcrumb">
        <Link to="/" className="hover:text-fg">
          Home
        </Link>
        <span aria-hidden="true">/</span>
        <Link to="/tools" search={{ q: "" }} className="hover:text-fg">
          Tools
        </Link>
        <span aria-hidden="true">/</span>
        <Link to="/tools/$category" params={{ category: tool.category }} className="hover:text-fg">
          {cat?.name ?? tool.category}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-fg">{tool.name}</span>
      </nav>
      ) : null}


      <header className={tool.category === "creators" ? "env-device-tool-header" : "mt-6 grid grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_auto] items-start gap-x-3 gap-y-2 sm:flex sm:justify-between sm:gap-3"}>
        {tool.category === "creators" ? <Link to="/tools/$category" params={{ category: "creators" }} className="env-device-tool-back" aria-label="Back to Creator and Music tools" title="Back"><ArrowLeft aria-hidden="true" /></Link> : null}
        <ToolAppIcon tool={tool} className="row-span-2 size-11 sm:row-span-1" />
        <div className="col-start-2 row-start-1 min-w-0 sm:flex sm:min-w-0 sm:flex-1 sm:gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{tool.name}</h1>
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                disabled={isMusicSandbox && !prefsHydrated}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label={isFullscreen ? `Exit full screen for ${tool.name}` : `View ${tool.name} in full screen`}
                title={isFullscreen ? "Exit full screen" : "View tool in full screen"}
              >
                {isFullscreen ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
              </button>
              {tool.status === "planned" ? <ComingSoonBadge /> : null}
            </div>
            {tool.category !== "creators" ? <p className="mt-1 hidden max-w-2xl text-sm text-muted sm:block">{offlineAwareToolDescription(tool)}</p> : null}
          </div>
        </div>
        {!isFullscreen ? <Button
          type="button"
          variant={saved ? "default" : "outline"}
          className="col-start-3 row-start-1 shrink-0"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            toggleFavorite(tool.id);
          }}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${tool.name} from saved tools` : `Save ${tool.name}`}
        >
          <Heart className="size-4" fill={saved ? "currentColor" : "none"} />
          {saved ? "Saved" : "Save"}
        </Button> : null}
        {tool.category !== "creators" ? <p className="col-start-2 col-span-2 row-start-2 text-sm leading-6 text-muted sm:hidden">{offlineAwareToolDescription(tool)}</p> : null}
      </header>

      {!isFullscreen && adsterraAdsEnabled ? <AdsterraResponsiveBanner key={tool.id} /> : null}

      {storageError ? <p className="mt-3 text-sm text-danger" role="status">{storageError}</p> : null}

      {note && tool.category !== "creators" ? <p className="mt-3 text-sm text-muted">{note}</p> : null}
      <section
        ref={toolInterfaceRef}
        data-env-tool-id={tool.id}
        data-env-ad-eligible={adsterraAdsEnabled ? "true" : undefined}
        className={isFullscreen
          ? "env-tool-interface env-tool-fullscreen"
          : tool.category === "creators" ? "env-device-tool-interface"
          : ["song-metadata-analyzer", "audio-analyze-studio"].includes(tool.id) ? "env-tool-interface relative mt-6" : "env-tool-interface relative mt-6 rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)] sm:p-6"}
        role={isFullscreen ? "dialog" : undefined}
        aria-modal={isFullscreen || undefined}
        aria-label={isFullscreen ? `${tool.name} working interface` : undefined}
        onClickCapture={(event) => {
          const target = event.target;
          if (!(target instanceof Element) || target.closest(".env-tool-fullscreen__toolbar")) return;
          const action = target.closest("button,a,[role=button]");
          if (!action || (action instanceof HTMLButtonElement && action.disabled)) return;
          const label = [action.getAttribute("aria-label"), action.getAttribute("title"), action.textContent].filter(Boolean).join(" ");
          const actionKind = classifyToolExecutionAction(label);
          if ((actionKind === "execute" || actionKind === "output") && toolAccessGateRequired && !toolAccessCurrentlyUnlocked) {
            blockToolAction(event);
            return;
          }
          if (actionKind === "execute") {
            startToolExecution("action_button");
            openSmartlinkForOutputAction();
          } else if (actionKind === "output") {
            // Copy/download controls mark completion only after their own output action succeeds.
            openSmartlinkForOutputAction();
          } else if (actionKind === "edit") {
            // Editing inputs or resetting options invalidates the previous output, not a new usage.
            executionTelemetry.invalidate();
          }
        }}
        onSubmitCapture={(event) => {
          const form = event.target instanceof HTMLFormElement ? event.target : null;
          const submitEvent = event.nativeEvent as SubmitEvent;
          const submitter = submitEvent.submitter instanceof HTMLElement
            ? submitEvent.submitter
            : form?.querySelector<HTMLElement>('button[type="submit"],input[type="submit"]') ?? null;
          const label = submitter
            ? [submitter.getAttribute("aria-label"), submitter.getAttribute("title"), submitter.textContent].filter(Boolean).join(" ")
            : "";
          if (classifyToolExecutionAction(label) !== "execute") return;
          if (toolAccessGateRequired && !toolAccessCurrentlyUnlocked) {
            blockToolAction(event);
            return;
          }
          startToolExecution("form_submit");
          openSmartlinkForOutputAction();
        }}
        onKeyDownCapture={(event) => {
          const target = event.target;
          const enterOnInput = event.key === "Enter" && target instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "file"].includes(target.type);
          const explicitShortcut = event.key === "Enter" && (event.ctrlKey || event.metaKey);
          // Engines can provide direct keyboard shortcuts or Enter-to-add handlers that
          // run before a form submit event. The access gate must cover those paths too.
          if ((enterOnInput || explicitShortcut) && toolAccessGateRequired && !toolAccessCurrentlyUnlocked) {
            blockToolAction(event);
          }
        }}
        onChangeCapture={(event) => {
          const target = event.target;
          if (target instanceof HTMLInputElement && target.type === "file" && toolAccessGateRequired && !toolAccessCurrentlyUnlocked) {
            blockToolAction(event);
            return;
          }
          // File choice and form edits are preparation only. The engine's run/result
          // signal determines when an actual paid operation starts and succeeds.
          executionTelemetry.invalidate();
        }}
        onDropCapture={(event) => {
          if (toolAccessGateRequired && !toolAccessCurrentlyUnlocked) {
            blockToolAction(event);
            return;
          }
          // Dropping/selecting files does not itself mean that processing completed.
          executionTelemetry.invalidate();
        }}
      >
        {toolAccessGateRequired ? (
          <ToolAccessGate
            toolId={tool.id}
            tokenOnlyAccess={tokenOnlyGateEnabled}
            user={accessUser}
            authPending={accessAuthPending}
            online={applicationOnline}
            tokenAccessAvailable={tokenAccessAvailable}
            autoUseTokens={Boolean(accessUser && tokenAccessAvailable && applicationOnline)}
            allowAdFallback={adsterraFallbackEnabled || !accessUser || !tokenAccessAvailable}
            accessUnlocked={toolAccessCurrentlyUnlocked}
            accessAttemptNonce={accessAttemptNonce}
            onTokenFallbackToAds={enableAdsterraFallback}
            onUseTokens={tokenAccessRequest}
            onReleaseTokenAccess={releasePendingTokenAccess}
            onAccessFailure={updateToolAccessFailure}
            onUnlocked={grantToolAccess}
          />
        ) : null}
        <ToolExecutionTelemetryContext.Provider value={executionTelemetry}>
          {toolContent}
        </ToolExecutionTelemetryContext.Provider>
        {accessNotice ? (
          <div className="pointer-events-none fixed inset-x-4 top-20 z-[100] mx-auto max-w-lg" role="status" aria-live="polite">
            <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm leading-5 text-fg shadow-lg">
              {accessNotice}
            </p>
          </div>
        ) : null}
        {!isFullscreen && tool.category !== "creators" ? <ToolCommunityPanel toolId={tool.id} discussionHref={"/community" + toolPath(tool)} initialFeed={initialCommunityFeed} /> : null}
      </section>

      {!isFullscreen && adsterraAdsEnabled ? (
        <>
          <AdsterraBanner key={`${tool.id}-300x250`} format="300x250" />
          <AdsterraNativeBanner key={tool.id} />
        </>
      ) : null}

      {tool.category !== "creators" ? (
        <>
      <AiAssistPanel toolId={tool.id} />

      <section className="mt-10" aria-labelledby="tool-guide-heading">
        <h2 id="tool-guide-heading" className="text-lg font-semibold">What this tool does</h2>
        <p className="mt-3 text-sm leading-6 text-muted">{offlineAwareToolDescription(tool)}</p>
        <a
          href={toolDocumentationPath(tool)}
          className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-accent underline underline-offset-4"
        >
          <BookOpen className="size-4" aria-hidden="true" />
          Read the full guide
        </a>


      </section>


      {related.length > 0 ? (
        <section className="mt-10">
          <h2 className="text-lg font-semibold text-accent">Related tools</h2>
          {tool.category === "accessibility" ? <p className="mt-2 max-w-3xl text-sm text-muted">These tools have different jobs: checkers flag snippet issues, generators create starting output, helpers guide fixes, previews show examples, and simulators walk through user scenarios.</p> : null}
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {related.slice(0, visibleRelatedCount).map((r) => (
              <li key={r.id}>
                {isToolUnderProduction(r) ? (
                  <button
                    type="button"
                    onClick={() => setProductionTool(r)}
                    aria-haspopup="dialog"
                    className="group flex min-h-24 w-full flex-col rounded-lg bg-surface px-4 py-3 text-left text-sm shadow-[var(--shadow-border)] hover:text-accent"
                  >
                    <span className="flex items-center gap-2 font-medium"><ToolAppIcon tool={r} className="size-8" /><span>{r.name}</span></span>
                    {tool.category !== "celebrations" ? <span className="mt-1 block text-xs text-muted">{r.description}</span> : null}
                    <span className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-subtle">Under production</span>
                    <ArrowRight className="mt-auto ml-auto size-4" aria-hidden="true" />
                  </button>
                ) : (
                  <Link
                    to={toolPath(r)}
                    className="group flex min-h-24 flex-col rounded-lg bg-surface px-4 py-3 text-sm shadow-[var(--shadow-border)] hover:text-accent"
                  >
                    <span className="flex items-center gap-2 font-medium"><ToolAppIcon tool={r} className="size-8" /><span>{r.name}</span></span>
                    {tool.category !== "celebrations" ? <span className="mt-1 block text-xs text-muted">{r.description}</span> : null}
                    <ArrowRight className="mt-auto ml-auto size-4" aria-hidden="true" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
          {related.length > visibleRelatedCount ? (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-accent hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                onClick={() => setVisibleRelatedCount((count) => Math.min(count + 6, related.length))}
                aria-label="See more related tools"
              >
                See more
                <ChevronDown className="size-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
        </>
      ) : null}
      <UnderProductionDialog
        open={productionTool !== null}
        toolName={productionTool?.name ?? "This tool"}
        onClose={() => setProductionTool(null)}
      />
    </article>
  );
}
