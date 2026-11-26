import { and, eq, gte } from "drizzle-orm";
import { db, discoveryRuns } from "@/server/db";
import { env } from "@/server/env";
import { suggestSearches, type SearchSuggestion } from "@/server/ai/prospect";
import { SEGMENTS, segmentById } from "@/server/discovery/segments";
import { startDiscoveryRun } from "@/server/discovery/start";
import { MARKETS, MARKET_IDS } from "@/lib/markets";
import type { AgentCtx, AgentOutcome } from "./runtime";

const DEDUPE_DAYS = 14;
const LIMIT = 60;
const FALLBACK_REASON = "sugestão padrão";

const keyOf = (s: { country?: string | null; segment: string; city: string; neighborhood?: string | null }) =>
  [s.country || "BR", s.segment, s.city, s.neighborhood ?? ""].map((x) => x.trim().toLowerCase()).join("|");

const where = (c: SearchSuggestion) =>
  `${c.neighborhood ? `${c.neighborhood}, ` : ""}${c.country === "BR" ? `${c.city}/${c.state}` : `${c.city}, ${MARKETS[c.country].name}`}`;

/**
 * Starts today's discovery searches for the org, skipping ones already done in the last 14 days.
 * Worldwide (default): the AI picks country + city among the enabled markets. Otherwise one Brazilian region.
 */
export async function runResearcher(ctx: AgentCtx, fetchImpl?: typeof fetch): Promise<AgentOutcome> {
  const { region, searchesPerDay, worldwide } = ctx.settings.researcher;
  const markets = MARKET_IDS.filter((id) => ctx.settings.markets[id]);

  let candidates: SearchSuggestion[];
  if (worldwide && markets.length) {
    const sug = await suggestSearches(ctx.orgId, { markets, ...(region ? { ...region, country: "BR" as const } : {}) }, fetchImpl);
    // Without AI: each enabled market's default city, alternating markets so every one gets searched.
    candidates = sug.data
      ? sug.data.items
      : SEGMENTS.filter((s) => s.priority).flatMap((s) =>
          markets.map((id) => ({ country: id, segment: s.id, city: MARKETS[id].fallbackCity.city, state: MARKETS[id].fallbackCity.state, reason: FALLBACK_REASON })),
        );
  } else {
    if (!region) {
      await ctx.log("config", "Defina a região do Pesquisador");
      return { summary: "Região não definida", stats: { searches: 0 } };
    }
    const sug = await suggestSearches(ctx.orgId, region, fetchImpl);
    candidates = sug.data
      ? sug.data.items
      : SEGMENTS.map((s) => ({ country: "BR" as const, segment: s.id, city: region.city, state: region.state, reason: FALLBACK_REASON }));
  }

  const since = new Date(Date.now() - DEDUPE_DAYS * 86_400_000);
  const recent = await db.select({ params: discoveryRuns.params }).from(discoveryRuns).where(and(eq(discoveryRuns.orgId, ctx.orgId), gte(discoveryRuns.createdAt, since)));
  const seen = new Set(recent.map((r) => keyOf(r.params as { country?: string; segment: string; city: string; neighborhood?: string })));

  const source = env().GOOGLE_PLACES_API_KEY ? "google_places" : "osm";
  let searches = 0;
  for (const c of candidates) {
    if (searches >= searchesPerDay) break;
    if (seen.has(keyOf(c))) continue;
    await startDiscoveryRun(ctx.orgId, { source, country: c.country, city: c.city, state: c.state, segment: c.segment, neighborhood: c.neighborhood, limit: LIMIT });
    seen.add(keyOf(c));
    searches++;
    await ctx.log("search", `${segmentById(c.segment).label} em ${where(c)} — ${c.reason}`);
  }
  return { summary: `${searches} ${searches === 1 ? "busca iniciada" : "buscas iniciadas"}`, stats: { searches } };
}
