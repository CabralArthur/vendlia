import { and, asc, desc, eq, gte } from "drizzle-orm";
import { agentActions, agentRuns, businesses, db, leads, products } from "@/server/db";
import { getOrgSettings } from "@/server/org";
import { AGENTS, agentSettings, type AgentId } from "@/lib/agents";
import type { Currency } from "@/lib/markets";

export type AgentStatus = {
  agent: AgentId;
  on: boolean;
  state: "off" | "idle" | "working" | "error";
  lastRun: { startedAt: Date; finishedAt: Date | null; summary: string | null; error: string | null } | null;
  today: Record<string, number>;
  lastAction: string | null;
};

const WORKING_WINDOW_MS = 15 * 60_000;

/** Midnight in UTC-3 (same convention as localDayKey). */
function localMidnight(now: Date) {
  return new Date(now.getTime() - ((now.getTime() - 3 * 3600_000) % 86400_000 + 86400_000) % 86400_000);
}

export async function getAgentStatuses(orgId: string, now = new Date()): Promise<AgentStatus[]> {
  const settings = agentSettings(await getOrgSettings(orgId));
  const dayStart = localMidnight(now);
  const ids = Object.keys(AGENTS) as AgentId[];
  const [runs, lastActions] = await Promise.all([
    db.select().from(agentRuns).where(and(eq(agentRuns.orgId, orgId), gte(agentRuns.startedAt, new Date(dayStart.getTime() - 7 * 86400_000)))).orderBy(desc(agentRuns.startedAt)),
    Promise.all(
      ids.map(async (agent) => {
        const [a] = await db.select({ message: agentActions.message }).from(agentActions).where(and(eq(agentActions.orgId, orgId), eq(agentActions.agent, agent))).orderBy(desc(agentActions.createdAt)).limit(1);
        return [agent, a?.message ?? null] as const;
      }),
    ).then((r) => new Map(r)),
  ]);

  return ids.map((agent) => {
    const mine = runs.filter((r) => r.agent === agent);
    const last = mine[0] ?? null;
    const on = settings.enabled && settings[agent].on;
    const today: Record<string, number> = {};
    for (const r of mine) {
      if (r.startedAt < dayStart) continue;
      for (const [k, v] of Object.entries(r.stats ?? {})) if (typeof v === "number") today[k] = (today[k] ?? 0) + v;
    }
    let state: AgentStatus["state"] = "idle";
    if (!on) state = "off";
    else if (last?.status === "running" && now.getTime() - last.startedAt.getTime() < WORKING_WINDOW_MS) state = "working";
    else if (last?.status === "failed") state = "error";
    return {
      agent,
      on,
      state,
      lastRun: last ? { startedAt: last.startedAt, finishedAt: last.finishedAt, summary: last.summary, error: last.error } : null,
      today,
      lastAction: lastActions.get(agent) ?? null,
    };
  });
}

export async function getAgentFeed(orgId: string, limit = 50) {
  return db
    .select({
      id: agentActions.id,
      agent: agentActions.agent,
      type: agentActions.type,
      message: agentActions.message,
      leadId: agentActions.leadId,
      conversationId: agentActions.conversationId,
      createdAt: agentActions.createdAt,
      businessName: businesses.name,
    })
    .from(agentActions)
    .leftJoin(leads, eq(leads.id, agentActions.leadId))
    .leftJoin(businesses, eq(businesses.id, leads.businessId))
    .where(eq(agentActions.orgId, orgId))
    .orderBy(desc(agentActions.createdAt))
    .limit(limit);
}

/** The org's oldest active product, in `currency` when given. */
export async function getActiveProduct(orgId: string, currency?: Currency) {
  const [p] = await db
    .select()
    .from(products)
    .where(and(eq(products.orgId, orgId), eq(products.active, true), currency ? eq(products.currency, currency) : undefined))
    .orderBy(asc(products.createdAt))
    .limit(1);
  return p ?? null;
}

/** Updates the org's first active product in that currency (default BRL), or creates one: one active product per currency. */
export async function upsertProduct(
  orgId: string,
  p: { name: string; description: string; features: string[]; setupPriceCents: number; monthlyPriceCents: number; currency?: Currency },
) {
  const row = { ...p, currency: p.currency ?? "BRL" };
  const cur = await getActiveProduct(orgId, row.currency);
  if (cur) await db.update(products).set(row).where(and(eq(products.id, cur.id), eq(products.orgId, orgId)));
  else await db.insert(products).values({ orgId, ...row });
}

/** Muda só o preço do produto ativo da moeda; cria um ("Site profissional") quando não existe. */
export async function savePrice(orgId: string, p: { currency: Currency; setupPriceCents: number; monthlyPriceCents: number }) {
  const cur = await getActiveProduct(orgId, p.currency);
  await upsertProduct(orgId, { name: cur?.name ?? "Site profissional", description: cur?.description ?? "", features: cur?.features ?? [], ...p });
}
