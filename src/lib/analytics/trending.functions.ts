import { createServerFn } from "@tanstack/react-start";
import { getPublicTrendingTools } from "./analytics.server";

/**
 * Home Trending combines one year of daily privacy-safe analytics snapshots
 * with recent unsnapshotted events. Execution and outcome events outweigh
 * views, with a recency adjustment. No catalogue or random fallback is used.
 */
export const loadHomeTrendingTools = createServerFn({ method: "GET" }).handler(async () => {
  return getPublicTrendingTools();
});
