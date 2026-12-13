import { createServerFn } from "@tanstack/react-start";
import { getPublicTrendingTools } from "./analytics.server";

/**
 * Home Trending uses the shared public tool-view counter as its canonical
 * view source, reconciles opt-in analytics view events per day without adding
 * duplicates, and layers weighted execution outcomes on top. Historical
 * snapshots and recent raw records are combined with recency weighting.
 * No catalogue-order or random fallback is used.
 */
export const loadHomeTrendingTools = createServerFn({ method: "GET" }).handler(async () => {
  return getPublicTrendingTools();
});
