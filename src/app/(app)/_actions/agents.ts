"use server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { requireRole } from "@/server/auth";
import { act, str } from "@/server/action";
import { db, organizations } from "@/server/db";
import { AGENTS, agentSettings, type AgentId, type AgentSettings } from "@/lib/agents";
import { MARKETS, type MarketId } from "@/lib/markets";
import { enqueueAgentRun } from "@/server/agents/schedule";
import { savePrice } from "@/server/agents/status";
import { parsePriceForm, withMarket } from "@/lib/agent-form";
import { getOrgSettings } from "@/server/org";
import { audit } from "@/server/events";

/** Parses and turns a zod failure into its first (pt-BR) message, which the flash shows. */
function check<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new Error(r.error.issues[0]?.message ?? "Valor inválido.");
  return r.data;
}

async function readAgents(orgId: string) {
  const [o] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, orgId));
  return agentSettings(o?.settings ?? {});
}

async function writeAgents(orgId: string, next: AgentSettings) {
  await db.update(organizations).set({ settings: sql`jsonb_set(${organizations.settings}, '{agents}', ${JSON.stringify(next)}::jsonb)` }).where(eq(organizations.id, orgId));
}

/** Master switch and one agent's switch, without touching the other fields. */
export async function toggleAgent(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act("/agentes", async () => {
    const agent = check(z.enum(["master", "researcher", "filter", "outreach", "negotiator", "closer"]), str(fd, "agent"));
    const value = str(fd, "value") === "1";
    const cur = await readAgents(s.orgId);
    if (agent === "master") {
      cur.enabled = value;
      // Não há mais interruptor por agente: ligar tudo religa também quem ficou desligado numa versão antiga.
      if (value) for (const a of Object.keys(AGENTS) as AgentId[]) cur[a].on = true;
    } else cur[agent].on = value;
    await writeAgents(s.orgId, cur);
    await audit(s.orgId, s.userId, "agents.toggle", agent, { value });
    return agent === "master" ? (value ? "Agentes ligados." : "Agentes pausados.") : `${AGENTS[agent].label} ${value ? "ligado" : "desligado"}.`;
  });
}

/** Liga ou desliga um país onde os agentes prospectam. */
export async function setMarket(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act("/agentes", async () => {
    const cur = await readAgents(s.orgId);
    const markets = withMarket(cur.markets, fd);
    const id = str(fd, "market") as MarketId;
    await writeAgents(s.orgId, { ...cur, markets });
    await audit(s.orgId, s.userId, "agents.market", id, { value: markets[id] });
    return `${MARKETS[id].name} ${markets[id] ? "ligado" : "desligado"}.`;
  });
}

export async function runAgentNow(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act("/agentes", async () => {
    const agent: AgentId = check(z.enum(["researcher", "filter", "outreach"]), str(fd, "agent"));
    const cfg = agentSettings(await getOrgSettings(s.orgId));
    if (!cfg.enabled) throw new Error("Ligue os agentes antes de rodar.");
    if (!cfg[agent].on) throw new Error(`Ligue o agente ${AGENTS[agent].label} antes de rodar.`);
    await enqueueAgentRun(s.orgId, agent, "manual");
    return `${AGENTS[agent].label} vai começar em instantes.`;
  });
}

/** Preço do site numa moeda (BRL, USD ou EUR). */
export async function saveProduct(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act("/agentes", async () => {
    const p = parsePriceForm(fd);
    await savePrice(s.orgId, p);
    await audit(s.orgId, s.userId, "product.save", p.currency);
    return `Preço em ${p.currency} salvo.`;
  });
}
