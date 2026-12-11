import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Activity, AlertTriangle, ArrowLeft, BarChart3, BookOpen, Bug, Check, ChevronRight, Coins, CreditCard, Download, ExternalLink, Grid2X2, Home, Lightbulb, LifeBuoy, LogOut, Mail, MessageCircle, Monitor, MoreVertical, RefreshCw, Settings as SettingsIcon, Smartphone, Tablet, Users, Wrench, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getToolById, toolPath, categoryLabel } from "@/lib/registry";
import { usePrefs, type ViewMode } from "@/lib/storage";

const DASHBOARD_MENU_GROUPS = [
  { title: "Product", links: [
    { href: "https://envtools.store/about", label: "About", icon: Info },
    { href: "https://envtools.store/tools?q=", label: "Tools", icon: Wrench },
    { href: "https://envtools.store/pricing", label: "Pricing", icon: CreditCard },
    { href: "https://envtools.store/token-guide", label: "Token guide", icon: Coins },
  ] },
  { title: "Resources", links: [
    { href: "https://envtools.store/help", label: "Help center", icon: LifeBuoy },
    { href: "https://envtools.store/blog", label: "Blog & guides", icon: BookOpen },
    { href: "https://envtools.store/contact", label: "Contact", icon: Mail },
    { href: "https://envtools.store/report-bugs", label: "Report bugs", icon: Bug },
    { href: "https://envtools.store/suggest-tool", label: "Suggest a tool", icon: Lightbulb },
  ] },
  { title: "Preferences & support", links: [
    { href: "https://envtools.store/settings", label: "Settings", icon: SettingsIcon },
    { href: "https://envtools.store/help-feedback", label: "Help & feedback", icon: MessageCircle },
  ] },
] as const;

const MENU_ITEM_CLASS = "flex min-h-9 w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm leading-5 text-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const MENU_HEADING_CLASS = "px-3 pb-1 pt-2 text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-accent";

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

type DashboardHeaderProps = {
  showTools: boolean;
  toolsCount: number;
  onShowTools: () => void;
  onSignOut: () => void;
};
function DashboardHeader({ showTools, toolsCount, onShowTools, onSignOut }: DashboardHeaderProps) {
  const viewMode = usePrefs((state) => state.viewMode);
  const setViewMode = usePrefs((state) => state.setViewMode);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const iconClass = "inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
  const chooseViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    setMenuOpen(false);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-40 border-0 bg-bg/95 shadow-none backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
        <span className="sr-only">Developer analytics</span>
        <a href="/" aria-label="User Behavior dashboard" title="Dashboard" className={iconClass}>
          <Home className="size-6" strokeWidth={2.4} aria-hidden="true" />
        </a>
        <nav className="ml-auto flex items-center gap-1" aria-label="Dashboard actions">
          {showTools ? (
            <button type="button" onClick={onShowTools} aria-label="Developer tools" title="Developer tools" className={iconClass}>
              <Wrench className="size-6" strokeWidth={2.3} aria-hidden="true" />
              {toolsCount > 0 ? <span className="sr-only">{toolsCount} tools opened</span> : null}
            </button>
          ) : null}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              aria-label="More options"
              title="More options"
              aria-haspopup="true"
              aria-expanded={menuOpen}
              aria-controls="userbehavior-dashboard-menu"
              onClick={() => setMenuOpen(open => !open)}
              className={iconClass}
            >
              <MoreVertical className="size-6" strokeWidth={2.4} aria-hidden="true" />
            </button>
            {menuOpen ? (
              <div
                id="userbehavior-dashboard-menu"
                className="absolute right-0 top-full z-50 mt-2 max-h-[min(78svh,42rem)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-border bg-surface p-2 shadow-xl"
              >
                <section className="border-b border-border px-1 pb-2" aria-label="View mode">
                  <h2 className={MENU_HEADING_CLASS}>View mode</h2>
                  {([
                    ["mobile", "Mobile view", Smartphone],
                    ["tablet", "Tablet view", Tablet],
                    ["desktop", "Desktop view", Monitor],
                  ] as const).map(([mode, label, Icon]) => (
                    <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => chooseViewMode(mode)} className={MENU_ITEM_CLASS}>
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      <span className="flex-1 text-left">{label}</span>
                      {viewMode === mode ? <Check className="size-4 text-accent" aria-hidden="true" /> : null}
                    </button>
                  ))}
                </section>
                {DASHBOARD_MENU_GROUPS.map(group => (
                  <section key={group.title} className="border-b border-border px-1 py-2 last:border-b-0" aria-label={group.title}>
                    <h2 className={MENU_HEADING_CLASS}>{group.title}</h2>
                    {group.links.map(link => {
                      const Icon = link.icon;
                      return <a key={link.href} href={link.href} onClick={() => setMenuOpen(false)} className={MENU_ITEM_CLASS}><Icon className="size-4 shrink-0" aria-hidden="true" /><span>{link.label}</span></a>;
                    })}
                  </section>
                ))}
                {showTools ? (
                  <div className="border-t border-border px-1 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSignOut();
                      }}
                      className={MENU_ITEM_CLASS}
                    >
                      <LogOut className="size-4 shrink-0" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </nav>
      </div>
    </header>
  );
}

function BrandLockup() {
  return (
    <div className="mx-auto flex justify-center px-4 pb-3 pt-5 sm:pb-5 sm:pt-7">
      <a href="https://envtools.store/" aria-label="enV home" className="inline-flex items-center justify-center">
        <img src="/logo-home-transparent.png" alt="enV" width={813} height={317} className="h-[56px] w-[142px] object-contain dark:hidden sm:h-[64px] sm:w-[163px]" />
        <img src="/logo-home-dark.png" alt="enV" width={813} height={317} className="hidden h-[56px] w-[142px] object-contain dark:block sm:h-[64px] sm:w-[163px]" />
      </a>
    </div>
  );
}

type Breakdown = { name: string; events: number };
type ToolActivity = {
  toolId: string;
  events: number;
  views: number;
  starts: number;
  completed: number;
  failures: number;
  cancelled: number;
  abandoned: number;
  averageDurationMs: number;
  durationSamples: number;
};
type Summary = {
  generatedAt: string;
  windowDays: number;
  historyDays: number;
  overview: {
    totalEvents: number;
    publicViews: number;
    optedInInstallations: number;
    signedInUsers: number;
    sessions: number;
    toolsUsed: number;
    failures: number;
  };
  daily: Array<{ day: string; events: number; failures: number; views: number }>;
  tools: ToolActivity[];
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
type ToolDetail = {
  toolId: string;
  generatedAt: string;
  windowDays: number;
  historyDays: number;
  totals: Omit<ToolActivity, "toolId" | "events"> & { events: number };
  daily: Array<{ day: string; events: number; views: number; starts: number; completed: number; failures: number; cancelled: number; abandoned: number }>;
  platforms: Breakdown[];
  failureCodes: Array<{ code: string; count: number }>;
};

async function readPayload<T>(response: Response): Promise<T> {
  const payload = await response.json() as { ok?: boolean; data?: T; message?: string };
  if (!response.ok || payload.ok !== true || payload.data === undefined) throw new Error(payload.message || "The dashboard request failed.");
  return payload.data;
}

function Metric({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-3 text-muted">
        <span className="text-xs font-medium">{label}</span>
        <span className="text-accent">{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-fg">{value.toLocaleString()}</p>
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
                <div className="h-full rounded-full bg-accent" style={{ width: (row.events / max * 100) + "%" }} />
              </div>
            </div>
          ))}
        </div>
      ) : <p className="mt-4 text-xs text-muted">—</p>}
    </section>
  );
}

function DailyChart({ rows, title }: { rows: Array<{ day: string; events: number; failures?: number; views?: number }>; title: string }) {
  const visible = rows.slice(-90);
  const max = Math.max(1, ...visible.flatMap(row => [row.events, row.views ?? 0]));
  return (
    <section className="rounded-xl border border-border bg-surface p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
        <span className="text-[10px] text-muted">{visible.length} days</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted">
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-accent" />Public views</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-accent/40" />Opt-in events</span>
      </div>
      {visible.length ? (
        <div className="mt-5 flex h-40 items-end gap-1 overflow-hidden sm:gap-1.5">
          {visible.map(row => {
            const views = row.views ?? 0;
            return (
              <div key={row.day} className="group flex min-w-0 flex-1 flex-col items-center justify-end" title={row.day + ": " + views + " public views, " + row.events + " opt-in events" + (row.failures === undefined ? "" : ", " + row.failures + " failures")}>
                <div className="flex h-full w-full items-end justify-center gap-px">
                  <span className="w-1/2 rounded-t-sm bg-accent transition-opacity group-hover:opacity-70" style={{ height: views ? Math.max(2, views / max * 100) + "%" : "0%" }} />
                  <span className="w-1/2 rounded-t-sm bg-accent/40 transition-opacity group-hover:opacity-70" style={{ height: row.events ? Math.max(2, row.events / max * 100) + "%" : "0%" }} />
                </div>
              </div>
            );
          })}
        </div>
      ) : <p className="py-14 text-center text-xs text-muted">No activity</p>}
      {visible.length ? <div className="mt-2 flex justify-between text-[10px] text-muted"><span>{visible[0].day}</span><span>{visible[visible.length - 1].day}</span></div> : null}
    </section>
  );
}

function ToolTrendChart({ rows }: { rows: ToolDetail["daily"] }) {
  const visible = rows.slice(-90);
  const max = Math.max(1, ...visible.flatMap(row => [row.views, row.starts, row.completed, row.failures]));
  return (
    <section className="rounded-xl border border-border bg-surface p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-fg">Public views and opt-in execution trend</h2>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted">
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-accent" />Public views</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-accent/50" />Opt-in starts</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-emerald-500" />Opt-in completed</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-rose-500" />Opt-in failures</span>
      </div>
      {visible.length ? (
        <>
          <div className="mt-5 flex h-36 items-end gap-1 overflow-hidden sm:gap-1.5">
            {visible.map(row => (
              <div key={row.day} className="flex min-w-0 flex-1 items-end justify-center gap-px" title={row.day + ": " + row.views + " views, " + row.starts + " starts, " + row.completed + " completed, " + row.failures + " failed"}>
                <span className="w-1/4 rounded-t-[2px] bg-accent" style={{ height: Math.max(row.views ? 2 : 0, row.views / max * 100) + "%" }} />
                <span className="w-1/4 rounded-t-[2px] bg-accent/50" style={{ height: Math.max(row.starts ? 2 : 0, row.starts / max * 100) + "%" }} />
                <span className="w-1/4 rounded-t-[2px] bg-emerald-500" style={{ height: Math.max(row.completed ? 2 : 0, row.completed / max * 100) + "%" }} />
                <span className="w-1/4 rounded-t-[2px] bg-rose-500" style={{ height: Math.max(row.failures ? 2 : 0, row.failures / max * 100) + "%" }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-muted"><span>{visible[0].day}</span><span>{visible[visible.length - 1].day}</span></div>
        </>
      ) : <p className="py-12 text-center text-xs text-muted">No activity</p>}
    </section>
  );
}

function csvCell(value: string | number) {
  const text = String(value);
  return /[",\\r\\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}
function downloadAnalyticsReport(summary: Summary) {
  const rows: Array<Array<string | number>> = [
    ["enV User Behavior analytics report"], ["Generated at", summary.generatedAt],
    ["Overview window (days)", summary.windowDays], ["Aggregate history (days)", summary.historyDays], [],
    ["Overview metric", "Value"], ["Public views (last 30 days)", summary.overview.publicViews], ["Opt-in events received", summary.overview.totalEvents],
    ["Opted-in installations", summary.overview.optedInInstallations], ["Verified signed-in users", summary.overview.signedInUsers],
    ["Sessions", summary.overview.sessions], ["Tools with activity", summary.overview.toolsUsed], ["Failures", summary.overview.failures], [],
    ["Tool", "Public views", "Opt-in starts", "Opt-in completed", "Opt-in failures", "Opt-in cancelled", "Opt-in abandoned", "Average duration ms"],
    ...summary.tools.map(row => [row.toolId, row.views, row.starts, row.completed, row.failures, row.cancelled, row.abandoned, row.averageDurationMs]),
    [], ["Daily activity", "Public views", "Opt-in events", "Opt-in failures"], ...summary.daily.map(row => [row.day, row.views, row.events, row.failures]),
    [], ["Platform", "Events"], ...summary.platforms.map(row => [row.name, row.events]),
    [], ["Device", "Events"], ...summary.devices.map(row => [row.name, row.events]),
    [], ["Browser", "Events"], ...summary.browsers.map(row => [row.name, row.events]),
    [], ["Network", "Events"], ...summary.networks.map(row => [row.name, row.events]),
    [], ["Search/referral source", "Events"], ...summary.searchSources.map(row => [row.name, row.events]),
    [], ["Failure code", "Tool ID", "Count"], ...summary.failureCodes.map(row => [row.code, row.toolId, row.count]),
  ];
  const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "env-user-behavior-" + new Date(summary.generatedAt).toISOString().slice(0, 10) + ".csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ToolDirectory({ tools, onSelect }: { tools: ToolActivity[]; onSelect: (toolId: string) => void }) {
  return (
    <section className="mt-2">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-fg">Developer tools</h1>
        <span className="text-xs tabular-nums text-muted">{tools.length.toLocaleString()}</span>
      </div>
      {tools.length ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {tools.map(row => {
            const tool = getToolById(row.toolId);
            return (
              <button key={row.toolId} type="button" onClick={() => onSelect(row.toolId)} className="group flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface p-4 text-left transition hover:border-accent/50 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent"><BarChart3 className="size-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-fg">{tool?.name ?? row.toolId}</span>
                  <span className="mt-1 block truncate text-[11px] text-muted">{tool ? categoryLabel(tool.category) : row.toolId}</span>
                  <span className="mt-2 block text-[11px] tabular-nums text-muted">{row.views.toLocaleString()} public views · {row.starts.toLocaleString()} opt-in starts · {row.completed.toLocaleString()} opt-in completed</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      ) : <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">No opened tools have been recorded.</div>}
    </section>
  );
}

function ToolDetailView({ detail, onBack, loading }: { detail: ToolDetail | null; onBack: () => void; loading: boolean }) {
  if (loading) return <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">Loading tool activity…</div>;
  if (!detail) return <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">Tool activity is unavailable.</div>;
  const tool = getToolById(detail.toolId);
  const totals = detail.totals;
  const daily = detail.daily.map(row => ({ day: row.day, events: row.events }));
  return (
    <section className="mt-2">
      <button type="button" onClick={onBack} className="mb-4 inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm text-muted hover:bg-surface-2 hover:text-fg"><ArrowLeft className="size-4" />All developer tools</button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-fg">{tool?.name ?? detail.toolId}</h1>
          <p className="mt-1 text-xs text-muted">{tool ? categoryLabel(tool.category) : detail.toolId} · {detail.historyDays}-day history</p>
          {tool?.description ? <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">{tool.description}</p> : null}
        </div>
        {tool ? <a href={"https://envtools.store" + toolPath(tool)} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-medium text-fg hover:bg-surface-2">Open tool <ExternalLink className="size-3.5" /></a> : null}
      </div>
      <div className="mt-5 grid gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-4">
        <Metric label="Public views" value={totals.views} icon={<Activity className="size-4" />} />
        <Metric label="Opt-in starts" value={totals.starts} icon={<BarChart3 className="size-4" />} />
        <Metric label="Opt-in completed" value={totals.completed} icon={<Check className="size-4" />} />
        <Metric label="Opt-in failures" value={totals.failures} icon={<AlertTriangle className="size-4" />} />
        <Metric label="Cancelled" value={totals.cancelled} icon={<Activity className="size-4" />} />
        <Metric label="Abandoned" value={totals.abandoned} icon={<Users className="size-4" />} />
        <Metric label="Avg. duration (sec)" value={Math.round(totals.averageDurationMs / 1000)} icon={<BarChart3 className="size-4" />} />
        <Metric label="Duration samples" value={totals.durationSamples} icon={<Activity className="size-4" />} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <ToolTrendChart rows={detail.daily} />
        <BreakdownList title="Platform activity" rows={detail.platforms} />
      </div>
      <div className="mt-4"><DailyChart rows={daily} title="Total daily activity" /></div>
      <section className="mt-4 rounded-xl border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-fg">Failure codes</h2>
        {detail.failureCodes.length ? <div className="mt-3 space-y-2">{detail.failureCodes.map(row => <div key={row.code} className="flex items-center justify-between gap-3 text-xs"><code className="min-w-0 truncate text-muted">{row.code}</code><span className="font-semibold tabular-nums text-fg">{row.count.toLocaleString()}</span></div>)}</div> : <p className="mt-3 text-xs text-muted">—</p>}
      </section>
      <section className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3"><h2 className="text-sm font-semibold text-fg">Daily breakdown</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead className="bg-surface-2 text-muted"><tr>{["Date", "Views", "Starts", "Completed", "Failed", "Cancelled", "Abandoned"].map(label => <th key={label} className="px-3 py-2 font-medium">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">{detail.daily.slice().reverse().map(row => <tr key={row.day} className="text-fg"><td className="px-3 py-2 tabular-nums">{row.day}</td><td className="px-3 py-2 tabular-nums">{row.views}</td><td className="px-3 py-2 tabular-nums">{row.starts}</td><td className="px-3 py-2 tabular-nums">{row.completed}</td><td className="px-3 py-2 tabular-nums">{row.failures}</td><td className="px-3 py-2 tabular-nums">{row.cancelled}</td><td className="px-3 py-2 tabular-nums">{row.abandoned}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </section>
  );
}

function UserBehaviorDashboard() {
  const enabled = import.meta.env.VITE_ANALYTICS_DASHBOARD_ENABLED === "true";
  const [password, setPassword] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [problem, setProblem] = useState("");
  const [view, setView] = useState<"overview" | "tools">("overview");
  const [selectedToolId, setSelectedToolId] = useState<string | null>(null);
  const [toolDetail, setToolDetail] = useState<ToolDetail | null>(null);
  const [toolLoading, setToolLoading] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setProblem("");
    try {
      const response = await fetch("/api/analytics/summary", { credentials: "same-origin", headers: { accept: "application/json" } });
      if (response.status === 401) {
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
    } finally {
      setLoading(false);
    }
  }, []);

  const loadToolDetail = useCallback(async (toolId: string) => {
    setSelectedToolId(toolId);
    setToolDetail(null);
    setToolLoading(true);
    setProblem("");
    try {
      const response = await fetch("/api/analytics/tool?toolId=" + encodeURIComponent(toolId), { credentials: "same-origin", headers: { accept: "application/json" } });
      setToolDetail(await readPayload<ToolDetail>(response));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Tool activity could not be loaded.");
    } finally {
      setToolLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) void loadSummary();
  }, [enabled, loadSummary]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSigningIn(true);
    setProblem("");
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
    } finally {
      setSigningIn(false);
    }
  }

  async function signOut() {
    setProblem("");
    try {
      const response = await fetch("/api/analytics/admin/session/revoke", { method: "POST", credentials: "same-origin" });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { message?: string };
        setProblem(payload.message || "Sign-out could not be confirmed.");
        return;
      }
      setAuthenticated(false);
      setSummary(null);
      setToolDetail(null);
      setSelectedToolId(null);
      setView("overview");
    } catch {
      setProblem("Sign-out could not be confirmed.");
    }
  }

  const showDashboard = authenticated && summary !== null;
  const selectedTool = selectedToolId !== null;
  return (
    <>
      <DashboardHeader showTools={showDashboard} toolsCount={summary?.tools.length ?? 0} onShowTools={() => { setSelectedToolId(null); setToolDetail(null); setView("tools"); }} onSignOut={() => void signOut()} />
      <BrandLockup />
      {!enabled ? (
        <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6"><h1 className="text-xl font-semibold text-fg">Developer analytics</h1>{problem ? <p role="alert" className="mt-3 text-sm text-danger">{problem}</p> : null}</main>
      ) : !showDashboard ? (
        <main className="mx-auto flex min-h-[calc(100svh-10rem)] max-w-md flex-col justify-center px-4 pb-12">
          <form onSubmit={signIn} className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-border)] sm:p-6">
            <label htmlFor="analytics-dashboard-password" className="block text-sm font-medium text-fg">Developer password</label>
            <input id="analytics-dashboard-password" type="password" autoComplete="current-password" required minLength={1} value={password} onChange={event => setPassword(event.target.value)} placeholder="Enter developer password" className="min-h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-sm text-fg outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/10" />
            {problem ? <p role="alert" className="text-sm leading-5 text-danger">{problem}</p> : null}
            <Button type="submit" disabled={signingIn || !password} className="min-h-12 w-full rounded-xl">{signingIn ? "Signing in…" : "Sign in"}</Button>
          </form>
        </main>
      ) : (
        <main className="mx-auto w-full max-w-7xl px-4 pb-10 sm:px-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-fg">{selectedTool ? "Tool analytics" : view === "tools" ? "Developer tools" : "Analytics"}</h1>
              <p className="mt-1 text-xs text-muted">{summary.overview.toolsUsed.toLocaleString()} tools with activity · {summary.overview.publicViews.toLocaleString()} public views (30d) · {summary.overview.totalEvents.toLocaleString()} opt-in events · {summary.historyDays} days of recorded history</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => downloadAnalyticsReport(summary)}><Download className="mr-1.5 size-4" />CSV</Button>
              <Button variant="outline" size="sm" onClick={() => selectedToolId ? void loadToolDetail(selectedToolId) : void loadSummary()} disabled={loading || toolLoading}><RefreshCw className="mr-1.5 size-4" />Refresh</Button>
            </div>
          </div>
          {problem ? <p className="mb-4 text-sm text-danger" role="alert">{problem}</p> : null}
          {selectedTool ? (
            <ToolDetailView detail={toolDetail} loading={toolLoading} onBack={() => { setSelectedToolId(null); setToolDetail(null); setView("tools"); }} />
          ) : view === "tools" ? (
            <ToolDirectory tools={summary.tools} onSelect={toolId => void loadToolDetail(toolId)} />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">
                <Metric label="Public views (30d)" value={summary.overview.publicViews} icon={<Activity className="size-4" />} />
                <Metric label="Opt-in events" value={summary.overview.totalEvents} icon={<Activity className="size-4" />} />
                <Metric label="Tools with activity" value={summary.overview.toolsUsed} icon={<Grid2X2 className="size-4" />} />
                <Metric label="Installations" value={summary.overview.optedInInstallations} icon={<Smartphone className="size-4" />} />
                <Metric label="Sessions" value={summary.overview.sessions} icon={<BarChart3 className="size-4" />} />
                <Metric label="Opt-in failures" value={summary.overview.failures} icon={<AlertTriangle className="size-4" />} />
                <Metric label="Signed-in users" value={summary.overview.signedInUsers} icon={<Users className="size-4" />} />
              </div>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <DailyChart rows={summary.daily} title="Daily public views and opt-in events" />
                <section className="rounded-xl border border-border bg-surface p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-fg">Most viewed tools</h2><button type="button" onClick={() => setView("tools")} className="text-xs font-medium text-accent hover:underline">All tools</button></div>
                  <div className="mt-4 space-y-3">
                    {summary.tools.slice(0, 8).map(row => {
                      const tool = getToolById(row.toolId);
                      return <button key={row.toolId} type="button" onClick={() => void loadToolDetail(row.toolId)} className="block w-full text-left">
                        <div className="mb-1 flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate text-muted">{tool?.name ?? row.toolId}</span><span className="shrink-0 tabular-nums text-fg">{row.views.toLocaleString()} public views</span></div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent" style={{ width: (Math.max(1, row.views) / Math.max(1, ...summary.tools.map(item => item.views)) * 100) + "%" }} /></div>
                      </button>;
                    })}
                    {!summary.tools.length ? <p className="text-xs text-muted">—</p> : null}
                  </div>
                </section>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <BreakdownList title="Platform" rows={summary.platforms} />
                <BreakdownList title="Device" rows={summary.devices} />
                <BreakdownList title="Browser" rows={summary.browsers} />
                <BreakdownList title="Network" rows={summary.networks} />
                <BreakdownList title="Search / referral" rows={summary.searchSources} />
                <section className="rounded-xl border border-border bg-surface p-4"><h2 className="text-sm font-semibold text-fg">Failure codes</h2>{summary.failureCodes.length ? <div className="mt-3 space-y-2">{summary.failureCodes.slice(0, 8).map((row,index) => <div key={row.toolId + row.code + index} className="flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate text-muted">{row.toolId || "General"} · {row.code}</span><span className="font-semibold tabular-nums text-fg">{row.count}</span></div>)}</div> : <p className="mt-3 text-xs text-muted">—</p>}</section>
              </div>
            </>
          )}
        </main>
      )}
    </>
  );
}
