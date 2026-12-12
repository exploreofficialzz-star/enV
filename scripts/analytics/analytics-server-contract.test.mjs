import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const server = readFileSync(new URL("../../src/lib/analytics/analytics.server.ts", import.meta.url), "utf8");
const privacyPage = readFileSync(new URL("../../src/routes/privacy.tsx", import.meta.url), "utf8");
const revokeRoute = readFileSync(new URL("../../server/routes/api/analytics/admin/session/revoke.post.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../migrations/0018_analytics_dashboard_sessions.sql", import.meta.url), "utf8");
const privilegeMigration = readFileSync(new URL("../../migrations/0020_analytics_privilege_lockdown.sql", import.meta.url), "utf8");
const analyticsMigrator = readFileSync(new URL("../migrate-analytics.mjs", import.meta.url), "utf8");
const liveSmoke = readFileSync(new URL("../check-subdomain-live.mjs", import.meta.url), "utf8");
const iosClient = readFileSync(new URL("../../apps/ios/enV/ContentViews.swift", import.meta.url), "utf8");
const iosToolViews = readFileSync(new URL("../../apps/ios/enV/ToolViews.swift", import.meta.url), "utf8");
const iosInfo = readFileSync(new URL("../../apps/ios/enV/Info.plist", import.meta.url), "utf8");
const iosProject = readFileSync(new URL("../../apps/ios/enV.xcodeproj/project.pbxproj", import.meta.url), "utf8");
const androidGradle = readFileSync(new URL("../../apps/android/app/build.gradle.kts", import.meta.url), "utf8");
const androidReleaseWorkflow = readFileSync(new URL("../../.github/workflows/android-build.yml", import.meta.url), "utf8");
const androidActivity = readFileSync(new URL("../../apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", import.meta.url), "utf8");
const envExample = readFileSync(new URL("../../.env.example", import.meta.url), "utf8");
const dashboardRoute = readFileSync(new URL("../../src/routes/userbehavior.tsx", import.meta.url), "utf8");
const toolSummaryRoute = readFileSync(new URL("../../server/routes/api/analytics/tool.get.ts", import.meta.url), "utf8");

test("consent withdrawal locks the consent row before deleting events and consent", () => {
  const withdrawalStart = server.indexOf("export async function saveAnalyticsConsent");
  const ingestionStart = server.indexOf("export async function ingestAnalyticsEvents");
  assert.ok(withdrawalStart >= 0 && ingestionStart > withdrawalStart);
  const withdrawal = server.slice(withdrawalStart, ingestionStart);
  const advisoryLock = withdrawal.indexOf("pg_advisory_xact_lock(hashtextextended($1, 0))");
  const lock = withdrawal.indexOf("where subject_digest=$1 for update");
  const eventsDelete = withdrawal.indexOf("delete from product_analytics_events");
  const consentDelete = withdrawal.indexOf("delete from product_analytics_consents");
  assert.ok(advisoryLock >= 0 && lock > advisoryLock && eventsDelete > lock && consentDelete > eventsDelete);
});

test("event ingestion locks current consent before inserting a batch", () => {
  const ingestionStart = server.indexOf("export async function ingestAnalyticsEvents");
  const summaryStart = server.indexOf("export async function getAnalyticsSummary");
  const ingestion = server.slice(ingestionStart, summaryStart);
  const advisoryLock = ingestion.indexOf("pg_advisory_xact_lock(hashtextextended($1, 0))");
  const lock = ingestion.indexOf("where subject_digest=$1 and policy_version=$2 for update");
  const insert = ingestion.indexOf("insert into product_analytics_events");
  assert.ok(advisoryLock >= 0 && lock > advisoryLock && insert > lock);
});

test("dashboard daily analytics uses a safe date-bucket alias and preserves the response shape", () => {
  const summaryStart = server.indexOf("export async function getAnalyticsSummary");
  const summaryEnd = server.indexOf("const PUBLIC_TRENDING_TOOL_LIMIT", summaryStart);
  assert.ok(summaryStart >= 0 && summaryEnd > summaryStart);
  const summary = server.slice(summaryStart, summaryEnd);
  assert.match(summary, /select activity_day,sum\(events\)::bigint events,sum\(failures\)::bigint failures/);
  assert.match(summary, /to_char\(date_trunc\('day',received_at\),'YYYY-MM-DD'\) activity_day/);
  assert.match(summary, /to_char\(snapshot_day,'YYYY-MM-DD'\) activity_day/);
  assert.match(summary, /group by activity_day order by activity_day/);
  assert.match(summary, /tool_community_daily_view_snapshots/);
  assert.match(summary, /tool_community_views/);
  assert.match(summary, /daily:daily\.map\(r=>\(\{day:String\(r\.activity_day\)/);
  assert.doesNotMatch(summary, /select day,/);
});

test("User Behavior login is minimal and the dashboard header matches enV navigation", () => {
  assert.match(dashboardRoute, /noindex,nofollow,noarchive,nosnippet/);
  assert.match(dashboardRoute, /<BrandLockup/);
  assert.match(dashboardRoute, /logo-home-transparent\.png/);
  assert.match(dashboardRoute, /h-\[56px\] w-\[142px\].*sm:h-\[64px\] sm:w-\[163px\]/);
  assert.match(dashboardRoute, /aria-label="enV home"/);
  assert.match(dashboardRoute, /sr-only">Developer analytics/);
  assert.match(dashboardRoute, /<Home/);
  assert.match(dashboardRoute, /<MoreVertical/);
  assert.match(dashboardRoute, /aria-label="More options"/);
  assert.match(dashboardRoute, /View mode/);
  for (const href of ["/about", "/tools?q=", "/pricing", "/token-guide", "/help", "/blog", "/contact", "/report-bugs", "/suggest-tool", "/settings", "/help-feedback"]) {
    assert.ok(dashboardRoute.includes("https://envtools.store" + href), href);
  }
  assert.doesNotMatch(dashboardRoute, /Private access|Sign in to continue|short-lived HttpOnly|session secret are never embedded/);
  assert.match(dashboardRoute, /showTools=\{showDashboard\}/);
  assert.match(dashboardRoute, /<Grid2X2/);
  assert.match(dashboardRoute, /events: row\.events/);
  assert.doesNotMatch(dashboardRoute, /events: row\.views \+ row\.starts/);
  assert.match(dashboardRoute, /Developer tools/);
  assert.doesNotMatch(dashboardRoute, /Account|Wallet/);
  assert.doesNotMatch(dashboardRoute, /<Link\s+to=/);
  assert.doesNotMatch(dashboardRoute, /ShieldCheck/);
});

test("dashboard includes shared public views independent of optional product consent", () => {
  const start = server.indexOf("export async function getAnalyticsSummary");
  const end = server.indexOf("export async function getAnalyticsToolSummary", start);
  const summary = server.slice(start, end);
  assert.match(summary, /from product_analytics_daily_snapshots/);
  assert.match(summary, /from product_analytics_events/);
  assert.match(summary, /from tool_community_views/);
  assert.match(summary, /from tool_community_daily_view_snapshots/);
  assert.match(summary, /from community_daily where activity_day>=current_date-364 group by activity_day order by activity_day/);
  assert.match(summary, /select coalesce\\(sum\\(views\\),0\\)::bigint views from community_daily where activity_day>=current_date-29/);
  assert.match(summary, /publicViews:num\\(viewOverviewRows\\[0\\]\\?\\.views\\)/);
  assert.match(summary, /item\.views=num\(row\.views\)/);
  assert.match(summary, /averageDurationMs/);
  assert.doesNotMatch(summary, /historyDays:365/);
  assert.doesNotMatch(summary, /limit 25/);
});

test("per-tool analytics endpoint enforces same-origin and server-side dashboard authorization", () => {
  assert.match(server, /export async function getAnalyticsToolSummary\(request: Request, toolId: string\)/);
  assert.match(server, /validDashboardCookie\(request\)/);
  assert.match(server, /tool_abandoned/);
  assert.match(server, /product_analytics_daily_snapshots/);
  assert.match(toolSummaryRoute, /isSameOriginRequest\(request\)/);
  assert.match(toolSummaryRoute, /getAnalyticsToolSummary\(request, toolId\)/);
});


test("browser dashboard sessions require an active server-side HMAC digest row", () => {
  assert.match(server, /readDashboardSession\(cookieToken\(request\), secret/);
  assert.match(server, /where session_digest=\$1 and revoked_at is null and expires_at>now\(\) limit 1/);
  assert.match(server, /dashboardSessionDigest\(session\.sessionId, secret\)/);
  assert.match(server, /set revoked_at=coalesce\(revoked_at, now\(\)\)/);
  assert.match(revokeRoute, /await revokeAnalyticsDashboardSession\(request\)/);
  assert.match(revokeRoute, /clearAnalyticsDashboardCookie\(\)/);
  assert.match(revokeRoute, /status:503/);
  const revokeFailure = revokeRoute.slice(revokeRoute.indexOf("} catch {"));
  assert.match(revokeFailure, /Your session remains active/);
  assert.doesNotMatch(revokeFailure, /set-cookie.*clearCookie/);
  assert.match(server, /where session_digest=\$1 and revoked_at is null/);
});

test("dashboard session migration stores only HMAC digests and enables RLS", () => {
  assert.match(migration, /session_digest text primary key check/);
  assert.match(migration, /alter table public\.product_analytics_dashboard_sessions enable row level security/);
  assert.match(migration, /expires_at timestamptz not null/);
  assert.doesNotMatch(migration, /cookie_token|raw_session|session_id text/i);
  assert.doesNotMatch(migration, /create policy/i);
});

test("live smoke requires an enabled dashboard login and strict API denial", () => {
  assert.match(liveSmoke, /enabled developer sign-in page was not rendered/);
  assert.match(liveSmoke, /dashboard UI is disabled in the production Web build/);
  assert.match(liveSmoke, /\[401, 403\]\.includes\(summary\.status\)/);
  assert.doesNotMatch(liveSmoke, /\[401, 403, 503\]\.includes\(summary\.status\)/);
});

test("development builds stay off and signed production native builds expose consent-gated analytics", () => {
  assert.match(envExample, /^ANALYTICS_ENABLED=false$/m);
  assert.match(envExample, /^VITE_ANALYTICS_ENABLED=false$/m);
  assert.match(envExample, /^VITE_ANALYTICS_DASHBOARD_ENABLED=false$/m);
  assert.match(androidGradle, /buildConfigField\("boolean",\s*"ANALYTICS_ENABLED",\s*providers\.gradleProperty\("envAnalyticsEnabled"\)\.orNull \?: "false"\)/);
  assert.match(androidReleaseWorkflow, /-PenvRequireProductionSigning=true -PenvAnalyticsEnabled=true :app:assembleRelease :app:bundleRelease/);
  assert.match(iosInfo, /<key>ENV_ANALYTICS_ENABLED<\/key>\s*<string>\$\(ENV_ANALYTICS_ENABLED\)<\/string>/);
  assert.match(iosProject, /ENV_ANALYTICS_ENABLED = NO;[^\n]*name = Debug;/);
  assert.match(iosProject, /ENV_ANALYTICS_ENABLED = YES;[^\n]*name = Release;/);
  assert.match(iosClient, /\[("1",\s*"yes",\s*"true")\]/);
  assert.match(iosClient, /guard isEnabled, choice == "granted"/);
});

test("iOS records tool views and unfinished executions", () => {
  assert.match(iosToolViews, /NativeAnalyticsClient\.record\("tool_viewed", toolID: tool\.id\)/);
  assert.match(iosToolViews, /func abandon\(\)/);
  assert.match(iosToolViews, /"tool_abandoned"/);
  assert.match(iosToolViews, /NATIVE_TOOL_LEFT_BEFORE_RESULT/);
  assert.match(iosToolViews, /\.onDisappear \{ executionTracker\.abandon\(\) \}/);
});

test("iOS synchronous tools record repeated identical results", () => {
  assert.match(iosToolViews, /var completion: \(\(\) -> Bool\)\? = nil/);
  assert.match(iosToolViews, /if let completion \{\s*executionTracker\?\.finish\(success: completion\(\)\)/);
  const synchronousRuns = iosToolViews.match(/completion: \{ error(?: == nil|\.isEmpty) \}/g) ?? [];
  assert.equal(synchronousRuns.length, 11);
});

test("Android records native tool executions abandoned before a result", () => {
  assert.match(androidActivity, /DisposableEffect\(telemetry\)\s*\{\s*onDispose \{ telemetry\.abandon\(\) \}/);
  assert.match(androidActivity, /@Synchronized fun abandon\(\)/);
  assert.match(androidActivity, /"tool_abandoned"/);
  assert.match(androidActivity, /NATIVE_TOOL_LEFT_BEFORE_RESULT/);
});


test("analytics tables and migration ledger are private to the server role", () => {
  assert.match(privilegeMigration, /alter table public\._migrations enable row level security/i);
  assert.match(privilegeMigration, /revoke all privileges on table[\s\S]*from public/i);
  assert.match(privilegeMigration, /array\['anon',\s*'authenticated'\]/i);
  for (const table of [
    "public._migrations",
    "public.product_analytics_consents",
    "public.product_analytics_events",
    "public.product_analytics_rate_limits",
    "public.product_analytics_admin_rate_limits",
    "public.product_analytics_daily_snapshots",
    "public.product_analytics_daily_reports",
    "public.product_analytics_dashboard_sessions",
  ]) {
    assert.ok(privilegeMigration.includes(table), table + " must be included in the access lockdown");
  }
  assert.doesNotMatch(privilegeMigration, /create policy/i);
});

test("analytics migrator uses pooler-safe transaction-scoped locking", () => {
  assert.match(analyticsMigrator, /SET LOCAL search_path TO public/);
  assert.match(analyticsMigrator, /pg_advisory_xact_lock/);
  assert.match(analyticsMigrator, /await client\.query\("BEGIN"\)/);
  assert.match(analyticsMigrator, /await client\.query\("COMMIT"\)/);
  assert.doesNotMatch(analyticsMigrator, /pg_advisory_lock\(/);
  assert.doesNotMatch(analyticsMigrator, /pg_advisory_unlock/);
  assert.doesNotMatch(analyticsMigrator, /SET search_path TO public/);
});


test("public privacy notice states analytics purpose, identifiers, retention and withdrawal", () => {
  const sectionStart = privacyPage.indexOf('<h2 className="text-lg font-semibold text-fg">Optional analytics</h2>');
  const sectionEnd = privacyPage.indexOf('<h2 className="text-lg font-semibold text-fg">Community and public content</h2>');
  assert.ok(sectionStart >= 0 && sectionEnd > sectionStart);
  const section = privacyPage.slice(sectionStart, sectionEnd);
  assert.match(section, /product analytics helps/i);
  assert.match(section, /not used to target advertisements/i);
  assert.match(section, /keyed HMAC digests/i);
  assert.match(section, /private dashboard sign-in/i);
  assert.match(section, /only the digest is stored/i);
  assert.match(section, /pseudonymous/i);
  assert.match(section, /90-day window from receipt/i);
  assert.match(section, /up to 730 days/i);
  assert.match(section, /offline/i);
  assert.match(section, /revocation request/i);
  assert.match(section, /eu-central-1/);
  assert.doesNotMatch(section, /raw IP addresses.*are collected/i);
});


test("User Behavior header keeps dashboard navigation local, has no separator lines, and dismisses the overflow menu", () => {
  const headerStart = dashboardRoute.indexOf("function DashboardHeader");
  const headerEnd = dashboardRoute.indexOf("function BrandLockup", headerStart);
  assert.ok(headerStart >= 0 && headerEnd > headerStart);
  const header = dashboardRoute.slice(headerStart, headerEnd);
  assert.match(header, /<header className="sticky top-0 z-40 border-0/);
  const headerClass = header.match(/<header className="([^"]+)"/)?.[1] ?? "";
  assert.ok(headerClass.split(/\s+/).includes("border-0"));
  assert.doesNotMatch(headerClass, /\bborder-(?:b|t)\b/);
  assert.match(header, /<a href="\/" aria-label="User Behavior dashboard"/);
  assert.match(header, /<Wrench/);
  assert.doesNotMatch(header, /<Grid2X2/);
  assert.match(header, /document\.addEventListener\("pointerdown"/);
  assert.match(header, /document\.addEventListener\("keydown"/);
  assert.match(header, /document\.removeEventListener\("pointerdown"/);
  assert.match(header, /aria-expanded=\{menuOpen\}/);
  assert.match(header, /onSignOut\(\)/);
  assert.ok(header.indexOf("Sign out") > header.indexOf("DASHBOARD_MENU_GROUPS.map"));
  assert.doesNotMatch(dashboardRoute, /<Button[^>]*Sign out/);
});
