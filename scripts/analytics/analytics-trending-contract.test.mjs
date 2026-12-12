import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const analyticsServer = source("src/lib/analytics/analytics.server.ts");
const trendingRoute = source("server/routes/api/analytics/trending.get.ts");
const home = source("src/routes/index.tsx");
const homeTrendingLoader = source("src/lib/analytics/trending.functions.ts");
const dashboard = source("src/routes/userbehavior.tsx");
const android = source("apps/android/app/src/main/java/com/chastech/env/MainActivity.kt");
const androidClient = source("apps/android/app/src/main/java/com/chastech/env/NativeTrendingToolsClient.kt");
const ios = source("apps/ios/enV/ContentViews.swift");

test("public Trending combines canonical community views with consented usage without double-counting page views", () => {
  assert.ok(analyticsServer.includes("export async function getPublicTrendingTools()"));
  const publicResult = analyticsServer.slice(analyticsServer.indexOf("export async function getPublicTrendingTools"), analyticsServer.indexOf("export async function runAnalyticsRetention"));
  assert.match(publicResult, /tool_community_daily_view_snapshots/);
  assert.match(publicResult, /tool_community_views/);
  assert.match(publicResult, /snapshot_day >= current_date - 364/);
  assert.match(publicResult, /view_date >= current_date - 364/);
  assert.match(publicResult, /not exists \([\s\S]*?s\.snapshot_day = v\.view_date[\s\S]*?s\.tool_id = v\.tool_id/);
  assert.match(publicResult, /product_analytics_daily_snapshots/);
  assert.match(publicResult, /product_analytics_events/);
  assert.match(publicResult, /received_at >= now\(\) - interval '90 days'/);
  assert.match(publicResult, /not exists \([\s\S]*?s\.snapshot_day = e\.received_at::date[\s\S]*?s\.platform = e\.platform[\s\S]*?s\.tool_id = e\.tool_id[\s\S]*?s\.event_name = e\.event_name/);
  for (const event of ["tool_started", "tool_completed", "tool_failed", "tool_cancelled", "tool_abandoned"]) {
    assert.ok(publicResult.includes(event), `Trending must read ${event}`);
  }
  assert.match(publicResult, /coalesce\(c\.views,0\)::bigint as views/, "canonical shared views alone supply the page-view signal");
  assert.doesNotMatch(publicResult, /tool_viewed|analytics_views|greatest\([^)]*views/i, "consented page loads must not be mixed into daily deduplicated views");
  assert.match(publicResult, /views \+ starts \* 10 \+ completed \* 5 \+ failures \* 5 \+ cancelled \* 3 \+ abandoned \* 3/);
  assert.match(publicResult, /0\.35 \+ 0\.65 \* exp\(/);
  assert.match(publicResult, /order by activity_score desc, starts desc, completed desc, views desc, last_activity desc, tool_id asc/);
  assert.doesNotMatch(publicResult, /where starts > 0/);
  assert.doesNotMatch(publicResult, /ANALYTICS_ENABLED !== "true"\) return empty/);
  assert.ok(publicResult.includes("PUBLIC_TRENDING_TOOL_LIMIT * 3"));
  assert.ok(publicResult.includes("activeToolIds.has(id)"));
  assert.match(publicResult, /windowDays: 365/);
  assert.match(publicResult, /recentWindowDays: 90/);
  assert.match(publicResult, /return empty\(\);/);
  assert.doesNotMatch(publicResult, /count\(distinct anonymous_subject_digest\)|count\(distinct session_digest\)|select user_id|return .*anonymous_subject_digest|return .*session_digest/);
});

test("the public endpoint is read-only, same-origin for browsers and safely cacheable", () => {
  assert.match(trendingRoute, /request\.method !== "GET"/);
  assert.match(trendingRoute, /isSameOriginRequest\(request\)/);
  assert.match(trendingRoute, /getPublicTrendingTools\(\)/);
  assert.match(trendingRoute, /s-maxage=30, stale-while-revalidate=60/);
});

test("Web Home shows Trending without helper copy or advertising placements", () => {
  assert.match(home, /fetch\("\/api\/analytics\/trending"/);
  assert.match(home, /getToolById\(id\)/);
  assert.match(home, /loadHomeTrendingTools/);
  assert.match(home, /title="Trending tools"/);
  assert.match(home, /tools\.map\(\(tool, index\) => <ToolCard key=\{tool\.id\} tool=\{tool\} className=\{index >= 6 \? "hidden sm:flex" : ""\} \/>\)/, "Web mobile Trending shows six cards while tablet and desktop retain the full set");
  assert.doesNotMatch(home, /prefsHydrated|aria-busy=\{!prefsHydrated\}/, "Personal shortcuts must not be hidden while preferences hydrate");
  assert.match(home, /h-\[112px\] min-h-\[112px\] w-full max-w-3xl shrink-0/);
  assert.doesNotMatch(home, /daily rotating|Ranked by actual tool starts/);
  assert.doesNotMatch(home, /Adsterra|AdSlot|AdSensePageUnit|getPopularTools/);
  assert.match(homeTrendingLoader, /getPublicTrendingTools\(\)/);
  assert.doesNotMatch(homeTrendingLoader, /getActiveTools|Math\.random|randomCrossCategoryTools|mode:\s*"discovery"/);
  assert.match(home, /60 \* 1000/);
  assert.match(home, /setTrendingTools\(ranked\)/);
  assert.doesNotMatch(home, /hasLiveTrendingData|Keep the random discovery set|if \(ranked\.length > 0\)/);
});

test("the private User Behavior dashboard combines shared public views with consented execution analytics", () => {
  const summaryStart = analyticsServer.indexOf("export async function getAnalyticsSummary");
  const summaryEnd = analyticsServer.indexOf("export async function getAnalyticsToolSummary", summaryStart);
  const summary = analyticsServer.slice(summaryStart, summaryEnd);
  assert.match(summary, /tool_community_daily_view_snapshots/);
  assert.match(summary, /tool_community_views/);
  assert.match(summary, /not exists\s*\([\s\S]*?s\.snapshot_day = v\.view_date[\s\S]*?s\.tool_id = v\.tool_id/);
  assert.match(summary, /count\(\*\) filter\(where event_name='tool_started'\)::bigint starts/);
  assert.match(summary, /from community_daily where activity_day>=current_date-364 group by activity_day order by activity_day/);
  assert.match(summary, /select coalesce\(sum\(views\),0\)::bigint views from community_daily where activity_day>=current_date-29/);
  assert.match(summary, /publicViews:num\(viewOverviewRows\[0\]\?\.views\)/);
  assert.match(summary, /toolsUsed:tools\.length/);
  assert.doesNotMatch(summary, /historyDays:365/);
  assert.doesNotMatch(summary, /limit 25/);
  assert.match(dashboard, /type ToolActivity = \{/);
  assert.match(dashboard, /publicViews: number;/);
  assert.match(dashboard, /views: number;/);
  assert.match(dashboard, /\["Tool", "Public views", "Opt-in starts", "Opt-in completed"/);
  assert.match(dashboard, /Daily public views and opt-in events/);
  assert.match(dashboard, /Public views and opt-in execution trend/);
});

test("Android consumes the shared real-usage order without adding Trending helper copy", () => {
  const homeSource = android.split("private fun HomeScreen(")[1]?.split("@Composable\nprivate fun MostUsedToolsTray")[0] ?? "";
  assert.ok(homeSource.length > 0);
  assert.match(homeSource, /NativeTrendingToolsClient\.fetchFeed\(\)/);
  assert.match(homeSource, /catalog\.accessibilityDiscoveryTools\(\) \+ catalog\.developerStudioTools\(\)/, "Android Trending must resolve virtual Developer Studios as well as the other catalog records");
  assert.match(homeSource, /trendingIds\.mapNotNull/);
  assert.match(homeSource, /mutableStateOf\(emptyList<String>\(\)\)/);
  assert.match(homeSource, /feed\.mode == "analytics"/);
  assert.doesNotMatch(android, /randomCrossCategoryTrendingTools|Math\.random\(\)/);
  assert.match(android, /!it\.isUnderProduction\(\)/);
  assert.match(homeSource, /trending\.take\(if \(screenWidth >= 640\) 12 else 6\)\.chunked\(homeColumns\)/, "Android phone Trending shows six cards while tablet and desktop retain twelve");
  assert.match(homeSource, /feed\.toolIds\.filter/);
  assert.match(homeSource, /kotlinx\.coroutines\.delay\(60 \* 1000L\)/);
  assert.match(homeSource, /SectionTitle\("Trending tools"/);
  assert.doesNotMatch(homeSource, /A daily rotating selection|Ranked by actual tool starts|trendingMode/);
  assert.doesNotMatch(homeSource, /sortedByDescending \{ it\.popularity \}/);
  assert.match(androidClient, /https:\/\//);
  assert.match(androidClient, /api\/analytics\/trending/);
  assert.match(androidClient, /data\.optString\("mode"\)/);
  assert.match(androidClient, /seen\.take\(500\)/);
});

test("iOS consumes the shared real-usage order without adding Trending helper copy", () => {
  const homeSource = ios.split("struct HomeView: View")[1]?.split("private struct ResponsiveToolGrid")[0] ?? "";
  assert.ok(homeSource.length > 0);
  assert.match(homeSource, /NativeTrendingToolsClient\.fetchFeed\(\)/);
  assert.match(homeSource, /Set\(\(store\.catalog\.accessibilityDiscoveryTools\(\) \+ store\.catalog\.developerStudioTools\(\)\)/, "iOS Trending must filter the combined catalog, including virtual Developer Studios");
  assert.match(homeSource, /trendingToolIDs\.compactMap/);
  assert.match(homeSource, /feed\.mode == "analytics"/);
  assert.doesNotMatch(homeSource, /fallbackTrendingToolIDs|randomCrossCategoryTrendingTools|\.shuffled\(\)/);
  assert.doesNotMatch(ios, /randomCrossCategoryTrendingTools/);
  assert.match(homeSource, /trendingToolIDs = feed\.toolIDs\.filter/);
  assert.match(homeSource, /Task\.sleep\(nanoseconds: 60_000_000_000\)/);
  assert.match(homeSource, /\.prefix\(horizontalSizeClass == \.regular \? 12 : 6\)/, "iOS compact phones show six Trending cards while regular-width iPad layouts retain twelve");
  assert.match(ios, /private var visibleLimit: Int \{ Int\.max \}/);
  assert.match(homeSource, /Trending tools/);
  assert.doesNotMatch(homeSource, /A daily rotating selection|Ranked by actual tool starts|trendingMode/);
  assert.doesNotMatch(homeSource, /store\.catalog\.webSearch\("", limit: Int\.max/);
  const clientSource = ios.slice(ios.indexOf("private enum NativeTrendingToolsClient"), ios.indexOf("struct HomeView: View"));
  assert.match(clientSource, /payload\["mode"\]/);
  assert.match(clientSource, /prefix\(500\)/);
});
