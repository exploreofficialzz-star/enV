import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Coins, Monitor, Moon, Settings as SettingsIcon, Smartphone, Sun, Tablet, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { usePrefs, type ThemePreference } from "@/lib/storage";
import type { ViewMode } from "@/lib/view-mode";
import {
  ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT,
  getAdsterraTokenFallback,
  setAdsterraTokenFallback,
} from "@/lib/ads/access-mode";

export const Route = createFileRoute("/settings")({ component: Settings });

const themeOptions: { value: ThemePreference; title: string; description: string; icon: typeof Sun }[] = [
  { value: "system", title: "System", description: "Follow your device's light or dark appearance.", icon: SettingsIcon },
  { value: "light", title: "Light", description: "Use the light enV theme.", icon: Sun },
  { value: "dark", title: "Dark", description: "Use the dark enV theme.", icon: Moon },
];

const viewOptions: { value: ViewMode; title: string; description: string; icon: typeof Monitor }[] = [
  { value: "mobile", title: "Mobile view", description: "Use the compact phone layout on this device.", icon: Smartphone },
  { value: "tablet", title: "Tablet view", description: "Use the tablet layout on this device.", icon: Tablet },
  { value: "desktop", title: "Desktop view", description: "Use the desktop layout, even on a smaller screen.", icon: Monitor },
];

function Settings() {
  const hydrated = usePrefs((state) => state.hydrated);
  const themePreference = usePrefs((state) => state.themePreference);
  const viewMode = usePrefs((state) => state.viewMode);
  const viewModePreference = usePrefs((state) => state.viewModePreference);
  const storageAvailable = usePrefs((state) => state.storageAvailable);
  const setThemePreference = usePrefs((state) => state.setThemePreference);
  const setViewMode = usePrefs((state) => state.setViewMode);
  const [adsterraTokenFallback, setAdsterraTokenFallbackState] = useState(getAdsterraTokenFallback);
  const [accessPreferenceError, setAccessPreferenceError] = useState("");

  useEffect(() => {
    const sync = () => setAdsterraTokenFallbackState(getAdsterraTokenFallback());
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === "env.ads.token-first-fallback.v1") sync();
    };
    window.addEventListener(ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  function updateAdsterraTokenFallback(enabled: boolean) {
    const saved = setAdsterraTokenFallback(enabled);
    if (!saved) {
      setAccessPreferenceError("This browser could not save the access preference. Check site storage and try again.");
      return;
    }
    setAccessPreferenceError("");
    setAdsterraTokenFallbackState(enabled);
  }

  function resetPreferences() {
    setThemePreference("system");
    setViewMode("auto");
  }

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="mb-8">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-muted">
            <SettingsIcon size={15} aria-hidden="true" /> SETTINGS
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Settings</h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
            Manage the appearance and layout of enV on this device.
          </p>
        </header>

        {!hydrated ? (
          <div className="rounded-2xl border border-border bg-surface p-5 text-sm text-muted" role="status">
            Loading your saved preferences…
          </div>
        ) : (
          <div className="space-y-6">
            <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6" aria-labelledby="appearance-heading">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg"><Sun size={19} aria-hidden="true" /></span>
                <div>
                  <h2 id="appearance-heading" className="text-lg font-semibold text-fg">Appearance</h2>
                  <p className="mt-1 text-sm leading-6 text-muted">Choose the theme that feels most comfortable to use.</p>
                </div>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                {themeOptions.map((option) => {
                  const Icon = option.icon;
                  const selected = themePreference === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setThemePreference(option.value)}
                      className={"relative flex min-h-28 items-start gap-3 rounded-xl border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent " + (selected ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2")}
                    >
                      <Icon size={19} className="mt-0.5 shrink-0 text-fg" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-fg">{option.title}</span>
                        <span className="mt-1 block text-sm leading-5 text-muted">{option.description}</span>
                      </span>
                      {selected ? <Check size={17} className="shrink-0 text-accent" aria-label="Selected" /> : null}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6" aria-labelledby="layout-heading">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg"><Monitor size={19} aria-hidden="true" /></span>
                <div>
                  <h2 id="layout-heading" className="text-lg font-semibold text-fg">Screen layout</h2>
                  <p className="mt-1 text-sm leading-6 text-muted">
                    Choose how enV fits this screen.
                  </p>
                </div>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {viewOptions.map((option) => {
                  const Icon = option.icon;
                  const selected = viewMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setViewMode(option.value)}
                      className={"relative flex min-h-32 items-start gap-3 rounded-xl border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent " + (selected ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2")}
                    >
                      <Icon size={19} className="mt-0.5 shrink-0 text-fg" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-fg">{option.title}</span>
                        <span className="mt-1 block text-sm leading-5 text-muted">{option.description}</span>
                      </span>
                      {selected ? <Check size={17} className="shrink-0 text-accent" aria-label="Selected" /> : null}
                    </button>
                  );
                })}
              </div>
              <p className="mt-4 text-sm leading-6 text-muted" aria-live="polite">
                Current layout: <strong className="text-fg">{viewMode === "mobile" ? "Mobile" : viewMode === "tablet" ? "Tablet" : "Desktop"}</strong>
                {" · "}{viewModePreference === "auto" ? "Detected for this device" : "Manually selected and saved on this device"}.
              </p>
              <p className="mt-2 text-xs leading-5 text-muted">
                enV detects the device layout by default. Manual choices are saved locally and restored before the page is displayed.
              </p>
            </section>

            <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6" aria-labelledby="tool-access-heading">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg"><Coins size={19} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <h2 id="tool-access-heading" className="text-lg font-semibold text-fg">Tool access</h2>
                  <p className="mt-1 text-sm leading-6 text-muted">
                    Tokens are always checked first. Eligible tools can use ads only when your balance cannot cover a run and you enable this option. Advertising consent is managed in Privacy.
                  </p>
                </div>
              </div>
              <label className="mt-4 flex items-start gap-3 rounded-xl border border-border bg-surface-2 p-4">
                <input
                  type="checkbox"
                  checked={adsterraTokenFallback}
                  onChange={(event) => updateAdsterraTokenFallback(event.target.checked)}
                  className="mt-1 size-4 shrink-0 accent-[var(--color-accent)]"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-fg">Use ads when my enV token balance is too low</span>
                  <span className="mt-1 block text-xs leading-5 text-muted">
                    Only eligible tools can use this option. Studio, Labs, AI, World Lab and UI/UX Studio always require tokens.
                  </span>
                </span>
              </label>
              {accessPreferenceError ? <p className="mt-3 text-xs text-danger" role="alert">{accessPreferenceError}</p> : null}
              <p className="mt-3 text-xs leading-5 text-muted">Saved on this device. Guests can use eligible ad-supported tools after consenting in Privacy.</p>
            </section>

            <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6" aria-labelledby="accessibility-heading">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg"><Moon size={19} aria-hidden="true" /></span>
                <div>
                  <h2 id="accessibility-heading" className="text-lg font-semibold text-fg">Accessibility</h2>
                  <p className="mt-1 text-sm leading-6 text-muted">
                    enV respects your device's reduced-motion preference. You can also use your browser zoom, keyboard navigation, and built-in screen reader settings.
                  </p>
                  <Link to="/help-feedback" className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-accent underline underline-offset-4">Accessibility help & feedback</Link>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-surface-2 p-5 sm:p-6" aria-labelledby="local-settings-heading">
              <h2 id="local-settings-heading" className="font-semibold text-fg">Saved on this device</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Appearance, layout and advertising choices are stored in this browser. They are not synced across devices.
              </p>
              {!storageAvailable ? (
                <p className="mt-3 rounded-xl border border-warn/30 bg-surface px-3 py-2 text-sm leading-6 text-muted" role="status">
                  Browser storage is unavailable. Your changes can apply now, but may not persist after this page closes.
                </p>
              ) : null}
              <button
                type="button"
                onClick={resetPreferences}
                className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-fg transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <RotateCcw size={16} aria-hidden="true" /> Reset appearance and display mode
              </button>
            </section>
          </div>
        )}
      </main>
    </AppShell>
  );
}
