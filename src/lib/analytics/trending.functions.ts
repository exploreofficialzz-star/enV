import { createServerFn } from "@tanstack/react-start";
import { getPublicTrendingTools } from "./analytics.server";

/**
 * Home Trending is the shared 30-day consented-usage ranking.
 * An empty feed stays empty; catalogue order and random picks are never
 * presented as trending.
 */
export const loadHomeTrendingTools = createServerFn({ method: "GET" }).handler(async () => {
  return getPublicTrendingTools();
});
