import { createServerFn } from "@tanstack/react-start";
import { getPublicTrendingTools } from "./analytics.server";

/**
 * Home Trending ranks canonical shared tool views over 365 days, reconciles
 * consented execution activity without double-counting snapshots, and weights
 * recent activity more heavily. No synthetic fallback is used.
 */
export const loadHomeTrendingTools = createServerFn({ method: "GET" }).handler(async () => {
  return getPublicTrendingTools();
});
