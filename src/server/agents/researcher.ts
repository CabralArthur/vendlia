import { and, eq, gte } from "drizzle-orm";
import { db, discoveryRuns } from "@/server/db";
import { env } from "@/server/env";
import { QuotaError } from "@/server/billing";
import { suggestSearches, type SearchSuggestion } from "@/server/ai/prospect";
import { SEGMENTS, segmentById } from "@/server/discovery/segments";
import { startDiscoveryRun } from "@/server/discovery/start";
import type { AgentCtx, AgentOutcome } from "./runtime";

const DEDUPE_DAYS = 14;
const LIMIT = 60;
const FALLBACK_REASON = "sugestão padrão";

const keyOf = (s: { segment: string; city: string; neighborhood?: string | null }) => [s.segment, s.city, s.neighborhood ?? ""].map((x) => x.trim().toLowerCase()).join("|");

/** Starts today's discovery searches for the org, skipping ones already done in the last 14 days. */
export async function runResearcher(ctx: AgentCtx, fetchImpl?: typeof fetch): Promise<AgentOutcome> {
  const { region, searchesPerDay } = ctx.settings.researcher;
  if (!region) {
    await ctx.log("config", "Defina a região do Pesquisador");
    return { summary: "Região não definida", stats: { searches: 0 } };
  }

  const sug = await suggestSearches(ctx.orgId, region, fetchImpl);
  const candidates: SearchSuggestion[] = sug.data
    ? sug.data.items
    : SEGMENTS.map((s) => ({ segment: s.id, city: region.city, state: region.state, reason: FALLBACK_REASON }));

  const since = new Date(Date.now() - DEDUPE_DAYS * 86_400_000);
  const recent = await db.select({ params: discoveryRuns.params }).from(discoveryRuns).where(and(eq(discoveryRuns.orgId, ctx.orgId), gte(discoveryRuns.createdAt, since)));
  const seen = new Set(recent.map((r) => keyOf(r.params as { segment: string; city: string; neighborhood?: string })));

  const source = env().GOOGLE_PLACES_API_KEY ? "google_places" : "osm";
  let searches = 0;
  for (const c of candidates) {
    if (searches >= searchesPerDay) break;
    if (seen.has(keyOf(c))) continue;
    try {
      await startDiscoveryRun(ctx.orgId, { source, city: c.city, state: c.state, segment: c.segment, neighborhood: c.neighborhood, limit: LIMIT });
    } catch (e) {
      if (e instanceof QuotaError) {
        await ctx.log("quota", e.message);
        break;
      }
      throw e;
    }
    seen.add(keyOf(c));
    searches++;
    await ctx.log("search", `${segmentById(c.segment).label} em ${c.neighborhood ? `${c.neighborhood}, ` : ""}${c.city}/${c.state} — ${c.reason}`);
  }
  return { summary: `${searches} ${searches === 1 ? "busca iniciada" : "buscas iniciadas"}`, stats: { searches } };
}
