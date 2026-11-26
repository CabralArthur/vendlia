import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, organizations, discoveryRuns } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { resetEnvCache } from "@/server/env";
import { SEGMENTS } from "@/server/discovery/segments";
import { runResearcher } from "@/server/agents/researcher";
import type { AgentCtx } from "@/server/agents/runtime";
import { resetDb } from "./../helpers";

let orgId: string;

const sug = (segment: string, neighborhood: string) => ({ segment, city: "Recife", state: "PE", neighborhood, reason: "Muitas lojas de rua no bairro.", pitch: "Gancho" });
const three = [sug("barbearia", "Boa Viagem"), sug("salao", "Casa Amarela"), sug("restaurante", "Madalena")];

/** OpenRouter stub answering the streaming call with an SSE body. */
function openRouterStub(suggestions: unknown[]) {
  return (async () => {
    const chunk = { choices: [{ delta: { content: JSON.stringify({ suggestions }) } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
  }) as unknown as typeof fetch;
}

function makeCtx(searchesPerDay: number, region: { city: string; state: string } | null): { ctx: AgentCtx; logs: { type: string; message: string }[] } {
  const logs: { type: string; message: string }[] = [];
  const settings = { ...defaultAgentSettings(), researcher: { ...defaultAgentSettings().researcher, on: true, searchesPerDay, region, worldwide: false } };
  return { ctx: { orgId, runId: "r", settings, log: async (type, message) => void logs.push({ type, message }) }, logs };
}

const runs = () => db.select().from(discoveryRuns).where(eq(discoveryRuns.orgId, orgId));

beforeEach(async () => {
  await resetDb();
  const [o] = await db.insert(organizations).values({ name: "Pesq", slug: "pesq", unlimited: true, settings: defaultOrgSettings() }).returning();
  orgId = o!.id;
  delete process.env.OPENROUTER_API_KEY;
  process.env.LLM_PROVIDER = "none";
  resetEnvCache();
});
afterEach(() => {
  delete process.env.OPENROUTER_API_KEY;
  process.env.LLM_PROVIDER = "none";
  resetEnvCache();
});

function withAi() {
  process.env.OPENROUTER_API_KEY = "or-test";
  process.env.LLM_PROVIDER = "";
  resetEnvCache();
}

describe("runResearcher", () => {
  it("inicia até searchesPerDay buscas com as sugestões da IA", async () => {
    withAi();
    const { ctx, logs } = makeCtx(2, { city: "Recife", state: "PE" });
    const out = await runResearcher(ctx, openRouterStub(three));
    expect(out.stats.searches).toBe(2);
    const rs = await runs();
    expect(rs).toHaveLength(2);
    expect(rs.every((r) => r.source === "osm" && (r.params as { limit: number }).limit === 60)).toBe(true);
    expect(logs.filter((l) => l.type === "search")).toHaveLength(2);
    expect(logs[0]!.message).toBe("Barbearia em Boa Viagem, Recife/PE — Muitas lojas de rua no bairro.");
  });

  it("pula sugestão já buscada nos últimos 14 dias", async () => {
    withAi();
    await db.insert(discoveryRuns).values({
      orgId,
      source: "osm",
      params: { city: "recife", state: "PE", segment: "barbearia", neighborhood: "BOA VIAGEM", limit: 60 },
      createdAt: new Date(Date.now() - 3 * 86_400_000),
    });
    const { ctx } = makeCtx(2, { city: "Recife", state: "PE" });
    const out = await runResearcher(ctx, openRouterStub(three));
    expect(out.stats.searches).toBe(2);
    const neighborhoods = (await runs()).map((r) => (r.params as { neighborhood?: string }).neighborhood).sort();
    expect(neighborhoods).toEqual(["BOA VIAGEM", "Casa Amarela", "Madalena"].sort());
  });

  it("sem IA usa os primeiros segmentos como fallback", async () => {
    const { ctx } = makeCtx(2, { city: "Recife", state: "PE" });
    const out = await runResearcher(ctx);
    expect(out.stats.searches).toBe(2);
    const segs = (await runs()).map((r) => (r.params as { segment: string }).segment).sort();
    expect(segs).toEqual(SEGMENTS.slice(0, 2).map((s) => s.id).sort());
  });

  it("sem região não inicia buscas e registra config", async () => {
    const { ctx, logs } = makeCtx(2, null);
    const out = await runResearcher(ctx);
    expect(out.stats.searches).toBe(0);
    expect(await runs()).toHaveLength(0);
    expect(logs).toEqual([{ type: "config", message: "Defina a região do Pesquisador" }]);
  });
});
