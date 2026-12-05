import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Activity, AlertTriangle, BarChart3, Download, Home, LayoutGrid, LogOut, MoreVertical, Monitor, RefreshCw, Smartphone, Users } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/userbehavior")({
  head: () => ({
    meta: [
      { title: "Developer analytics | enV" },
      { name: "robots", content: "noindex,nofollow,noarchive,nosnippet" },
      { name: "googlebot", content: "noindex,nofollow,noarchive,nosnippet" },
    ],
  }),
  component: UserBehaviorDashboard,
});

function DashboardHeader() {
  const iconLinkClass = "inline-flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:size-10";
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3 sm:h-16 sm:px-6">
        <a
          href="https://envtools.store/"
          aria-label="enV home"
          title="enV home"
          className="inline-flex shrink-0 items-center justify-center"
        >
          <img src="/logo-home-transparent.png" alt="enV" width={813} height={317} className="h-[56px] w-[142px] object-contain dark:hidden sm:h-[64px] sm:w-[163px]" />
          <img src="/logo-home-dark.png" alt="enV" width={813} height={317} className="hidden h-[56px] w-[142px] object-contain dark:block sm:h-[64px] sm:w-[163px]" />
        </a>
        <h1 className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-fg sm:text-base">
          Developer analytics
        </h1>
        <nav className="flex shrink-0 items-center gap-0.5 sm:gap-1" aria-label="Dashboard navigation">
          <a
            href="https://envtools.store/"
            aria-label="Home"
            title="Home"
            className={iconLinkClass}
          >
            <Home className="size-5" strokeWidth={2.3} aria-hidden="true" />
          </a>
          <a
            href="https://envtools.store/tools?q="
            aria-label="Tools"
            title="Tools"
            className={iconLinkClass}
          >
            <LayoutGrid className="size-5" strokeWidth={2.3} aria-hidden="true" />
          </a>
          <details className="relative">
            <summary
              aria-label="More options"
              title="More options"
              className="flex size-9 list-none cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden sm:size-10"
            >
              <MoreVertical className="size-5" strokeWidth={2.3} aria-hidden="true" />
            </summary>
            <div className="absolute right-0 top-full z-50 mt-2 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-surface p-4 shadow-xl">
              <p className="text-sm font-semibold text-fg">Private dashboard</p>
              <p className="mt-1 text-xs leading-5 text-muted">
                This page is not listed in enV’s public navigation and is excluded from search indexing. Dashboard data still requires a valid password and server-side session.
              </p>
            </div>
          </details>
        </nav>
      </div>
    </header>
  );
}

type Breakdown = { name: string; events: number };
type Summary = {
  generatedAt: string;
  windowDays: number;
  historyDays: number;
  overview: {
    totalEvents: number;
    optedInInstallations: number;
    signedInUsers: number;
    sessions: number;
    toolsUsed: number;
    failures: number;
  };
  daily: Array<{ day: string; events: number; failures: number }>;
  tools: Array<{ toolId: string; starts: number; views: number; failures: number; completed: number }>;
  platforms: Breakdown[];
  devices: Breakdown[];
  browsers: Breakdown[];
  networks: Breakdown[];
  searchSources: Breakdown[];
  failureCodes: Array<{ toolId: string; code: string; count: number }>;
  dailyReports: Array<{
    reportDay: string;
    generatedAt: string;
    reportData: {
      headline?: string;
      totals?: { events?: number; installations?: number; sessions?: number; toolsUsed?: number; views?: number; starts?: number; completed?: number; failed?: number; cancelled?: number; abandoned?: number; offlineEvents?: number };
      tools?: Array<{ toolId: string; views: number; starts: number; completed: number; failed: number; abandoned: number }>;
      platforms?: Array<{ platform: string; events: number }>;
      topFailures?: Array<{ toolId: string; code: string; count: number }>;
      interpretation?: string;
    };
  }>;
};

async function readPayload<T>(response: Response): Promise<T> {
  const payload = await response.json() as { ok?: boolean; data?: T; message?: string };
  if (!response.ok || payload.ok !== true || payload.data === undefined) throw new Error(payload.message || "The dashboard request failed.");
  return payload.data;
}

function Metric({ label, value, detail, icon }: { label: string; value: number; detail: string; icon: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-3 text-muted">
        <span className="text-xs font-medium">{label}</span>
        <span className="text-accent">{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-fg">{value.toLocaleString()}</p>
      <p className="mt-1 text-[11px] text-muted">{detail}</p>
    </div>
  );
}

function BreakdownList({ title, rows }: { title: string; rows: Breakdown[] }) {
  const max = Math.max(1, ...rows.map(row => row.events));
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-sm font-semibold text-fg">{title}</h2>
      {rows.length ? (
        <div className="mt-4 space-y-3">
          {rows.slice(0, 8).map(row => (
            <div key={row.name}>
              <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                <span className="min-w-0 truncate text-muted">{row.name}</span>
                <span className="shrink-0 font-medium tabular-nums text-fg">{row.events.toLocaleString()}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(1, row.events / max * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : <p className="mt-4 text-xs text-muted">No consented records yet.</p>}
    </section>
  );
}

function csvCell(value: string | number) {
  const text = String(value);
  return /[",\\r\\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadAnalyticsReport(summary: Summary) {
  const rows: Array<Array<string | number>> = [
    ["enV product analytics report"],
    ["Generated at", summary.generatedAt],
    ["Overview window (days)", summary.windowDays],
    ["Aggregate history (days)", summary.historyDays],
    [],
    ["Overview metric", "Value"],
    ["Events received", summary.overview.totalEvents],
    ["Opted-in installations", summary.overview.optedInInstallations],
    ["Verified signed-in users", summary.overview.signedInUsers],
    ["Sessions", summary.overview.sessions],
    ["Tools used", summary.overview.toolsUsed],
    ["Failures", summary.overview.failures],
    [],
    ["Daily activity", "Events", "Failures"],
    ...summary.daily.map(row => [row.day, row.events, row.failures]),
    [],
    ["Tool activity", "Starts", "Views", "Completed", "Failures"],
    ...summary.tools.map(row => [row.toolId, row.starts, row.views, row.completed, row.failures]),
    [],
    ["Platform breakdown", "Events"],
    ...summary.platforms.map(row => [row.name, row.events]),
    [],
    ["Device breakdown", "Events"],
    ...summary.devices.map(row => [row.name, row.events]),
    [],
    ["Browser breakdown", "Events"],
    ...summary.browsers.map(row => [row.name, row.events]),
    [],
    ["Network breakdown", "Events"],
    ...summary.networks.map(row => [row.name, row.events]),
    [],
    ["Search/referrer sources", "Events"],
    ...summary.searchSources.map(row => [row.name, row.events]),
    [],
    ["Failure codes", "Tool ID", "Count"],
    ...summary.failureCodes.map(row => [row.code, row.toolId, row.count]),
    [],
    ["Daily reports", "Events", "Tool views", "Started", "Completed", "Failed", "Abandoned", "Offline events"],
    ...summary.dailyReports.map(row => {
      const t = row.reportData.totals ?? {};
      return [row.reportDay, t.events ?? 0, t.views ?? 0, t.starts ?? 0, t.completed ?? 0, t.failed ?? 0, t.abandoned ?? 0, t.offlineEvents ?? 0];
    }),
  ];
  const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `env-user-behavior-${new Date(summary.generatedAt).toISOString().slice(0, 10)}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function UserBehaviorDashboard() {
  const enabled = import.meta.env.VITE_ANALYTICS_DASHBOARD_ENABLED === "true";
  const [password, setPassword] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [problem, setProblem] = useState("");

  const loadSummary = useCallback(async () => {
    setLoading(true); setProblem("");
    try {
      const response = await fetch("/api/analytics/summary", { credentials: "same-origin", headers: { accept: "application/json" } });
      if (response.status === 401) {
        // Missing or expired dashboard sessions are the normal signed-out state.
        setAuthenticated(false);
        setSummary(null);
        return;
      }
      setSummary(await readPayload<Summary>(response));
      setAuthenticated(true);
    } catch (error) {
      setAuthenticated(false);
      setSummary(null);
      setProblem(error instanceof Error ? error.message : "Analytics could not be loaded.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (enabled) void loadSummary();
  }, [enabled, loadSummary]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSigningIn(true); setProblem("");
    try {
      const response = await fetch("/api/analytics/admin/session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ password }),
      });
      await readPayload<{ expiresAt: string }>(response);
      setPassword("");
      await loadSummary();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Dashboard sign-in failed.");
    } finally { setSigningIn(false); }
  }

  async function signOut() {
    setProblem("");
    try {
      const response = await fetch("/api/analytics/admin/session/revoke", { method: "POST", credentials: "same-origin" });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { message?: string };
        setProblem(payload.message || "Server-side revocation could not be confirmed. Retry sign-out when the database is available.");
        return;
      }
      setAuthenticated(false);
      setSummary(null);
    } catch {
      setProblem("The server could not confirm session revocation. Retry sign-out when the connection is available.");
    }
  }

  if (!enabled) {
    return (
      <>
        <DashboardHeader />
        <main className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-semibold text-fg">Private product analytics</h2>
          <p className="mt-2 text-sm text-muted">The analytics dashboard is not enabled on this deployment.</p>
        </main>
      </>
    );
  }

  if (!authenticated || !summary) {
    return (
      <>
        <DashboardHeader />
        <main className="mx-auto flex min-h-[calc(100svh-3.5rem)] max-w-md flex-col justify-center px-4 py-10">
          <div className="mb-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Private access</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-fg">Sign in to continue</h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Private enV product usage data. Enter the developer credential to view aggregate, consented activity.
            </p>
          </div>
          <form onSubmit={signIn} className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-border)]">
            <label htmlFor="analytics-dashboard-password" className="block text-sm font-medium text-fg">Developer password</label>
            <input
              id="analytics-dashboard-password"
              type="password"
              autoComplete="current-password"
              required
              minLength={1}
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder="Enter developer password"
              className="min-h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-sm text-fg outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/10"
            />
            {problem ? <p role="alert" className="text-sm leading-5 text-danger">{problem}</p> : null}
            <Button type="submit" disabled={signingIn || !password} className="min-h-12 w-full rounded-xl">
              {signingIn ? "Signing in…" : "Sign in securely"}
            </Button>
          </form>
          <p className="mt-3 text-[11px] leading-5 text-muted">
            A short-lived HttpOnly, Secure, SameSite session cookie is set by the server. The password and session secret are never embedded in the Web bundle.
          </p>
        </main>
      </>
    );
  }

  const o = summary.overview;
  const dailyChart = summary.daily.slice(-90);
  const maxDaily = Math.max(1, ...dailyChart.map(row => row.events));
  const maxToolStarts = Math.max(1, ...summary.tools.map(row => row.starts));
  return (
    <>
      <DashboardHeader />
      <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">Private developer view</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-fg">User behavior</h1>
          <p className="mt-2 text-sm text-muted">Consent-based product activity across Web, Android and iOS · Last {summary.windowDays} days for overview · {summary.historyDays}-day aggregate history</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => downloadAnalyticsReport(summary)}><Download className="mr-2 size-4" /> Download CSV</Button>
          <Button variant="outline" size="sm" onClick={() => void loadSummary()} disabled={loading}><RefreshCw className="mr-2 size-4" /> Refresh</Button>
          <Button variant="outline" size="sm" onClick={() => void signOut()}><LogOut className="mr-2 size-4" /> Sign out</Button>
        </div>
      </div>

      {problem ? <p className="mt-4 text-sm text-danger" role="alert">{problem}</p> : null}

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Metric label="Events received" value={o.totalEvents} detail="Opt-in events" icon={<Activity className="size-4" />} />
        <Metric label="Opted-in installs" value={o.optedInInstallations} detail="Pseudonymous installations" icon={<Smartphone className="size-4" />} />
        <Metric label="Sessions" value={o.sessions} detail="Analytics sessions" icon={<BarChart3 className="size-4" />} />
        <Metric label="Tools used" value={o.toolsUsed} detail="Distinct tools with activity" icon={<Monitor className="size-4" />} />
        <Metric label="Failures" value={o.failures} detail="Recorded failure outcomes" icon={<AlertTriangle className="size-4" />} />
        <Metric label="Signed-in users" value={o.signedInUsers} detail="Verified account association where available" icon={<Users className="size-4" />} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold text-fg">Daily activity · 90-day trend</h2>
          <div className="mt-5 flex h-40 items-end gap-1.5">
            {dailyChart.map(row => (
              <div key={row.day} className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${row.day}: ${row.events} events, ${row.failures} failures`}>
                <div className="w-full rounded-t bg-accent/80" style={{ height: `${Math.max(2, row.events / maxDaily * 100)}%` }} />
                <span className="text-[8px] text-muted">{row.day.slice(8)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold text-fg">Tool performance</h2>
          <p className="mt-1 text-[11px] text-muted">Ranked by actual starts over the last 30 days; completed runs and views break ties. Home trending also requires at least three distinct opted-in installations to have started each tool.</p>
          <div className="mt-4 space-y-3">
            {summary.tools.slice(0, 8).map(row => (
              <div key={row.toolId}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                  <span className="truncate text-muted">{row.toolId}</span>
                  <span className="shrink-0 text-fg">{row.starts.toLocaleString()} starts · {row.views.toLocaleString()} views · {row.completed.toLocaleString()} done · {row.failures.toLocaleString()} failed</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(1,row.starts/maxToolStarts*100)}%` }} />
                </div>
              </div>
            ))}
            {!summary.tools.length ? <p className="text-xs text-muted">No tool activity has been recorded.</p> : null}
          </div>
        </section>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <BreakdownList title="Platform" rows={summary.platforms} />
        <BreakdownList title="Device class" rows={summary.devices} />
        <BreakdownList title="Browser" rows={summary.browsers} />
        <BreakdownList title="Network" rows={summary.networks} />
        <BreakdownList title="Search / referral source" rows={summary.searchSources} />
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold text-fg">Failure codes</h2>
          {summary.failureCodes.length ? (
            <div className="mt-3 space-y-2">
              {summary.failureCodes.slice(0, 10).map((row,index) => <div key={row.toolId+row.code+index} className="flex items-start justify-between gap-3 text-xs"><span className="min-w-0"><span className="block truncate text-muted">{row.toolId || "General"}</span><code className="text-fg">{row.code}</code></span><span className="font-semibold tabular-nums text-fg">{row.count}</span></div>)}
            </div>
          ) : <p className="mt-3 text-xs text-muted">No failure codes recorded.</p>}
        </section>
      </div>

      <section className="mt-4 rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-fg">Automatically generated daily reports</h2>
            <p className="mt-1 text-xs text-muted">Aggregate-only records retained for 730 days. Reports are written before raw events are pruned.</p>
          </div>
          <span className="text-xs text-muted">{summary.dailyReports.length} retained in this view</span>
        </div>
        {summary.dailyReports.length ? (
          <div className="mt-3 divide-y divide-border">
            {summary.dailyReports.map(row => {
              const t = row.reportData.totals ?? {};
              const failures = row.reportData.topFailures ?? [];
              return (
                <article key={row.reportDay} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-fg">{row.reportDay}</p>
                      <p className="mt-1 text-xs text-muted">{row.reportData.headline ?? "Daily activity report"}</p>
                    </div>
                    <span className="text-[10px] text-muted">Generated {new Date(row.generatedAt).toLocaleTimeString()}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
                    {[
                      ["Events", t.events ?? 0],
                      ["Views", t.views ?? 0],
                      ["Started", t.starts ?? 0],
                      ["Completed", t.completed ?? 0],
                      ["Failed", t.failed ?? 0],
                      ["Abandoned", t.abandoned ?? 0],
                      ["Offline", t.offlineEvents ?? 0],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg bg-surface-2 px-2 py-2">
                        <p className="text-[10px] text-muted">{label}</p>
                        <p className="mt-1 text-sm font-semibold tabular-nums text-fg">{Number(value).toLocaleString()}</p>
                      </div>
                    ))}
                  </div>
                  {failures.length ? <p className="mt-2 text-[11px] text-muted">Most common issue: {failures[0].toolId || "General"} · {failures[0].code} · {failures[0].count} occurrences</p> : null}
                  {row.reportData.interpretation ? <p className="mt-2 text-[10px] leading-5 text-muted">{row.reportData.interpretation}</p> : null}
                </article>
              );
            })}
          </div>
        ) : <p className="mt-3 text-xs text-muted">No completed daily reports yet. The next scheduled retention run creates the previous day’s report.</p>}
      </section>

      <p className="mt-6 text-[11px] text-muted">Generated {new Date(summary.generatedAt).toLocaleString()}. Metrics include only users who opted in. The current window is limited to 30 days of raw event data.</p>
      </main>
    </>
  );
}
