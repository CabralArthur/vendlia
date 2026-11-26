import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, organizations, businesses, leads } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { resetEnvCache } from "@/server/env";
import { QUEUES, queue } from "@/server/queue";
import { runFilter } from "@/server/agents/filter";
import { getSiteGen, setSiteGen } from "@/server/sites/progress";
import type { AgentCtx } from "@/server/agents/runtime";
import { resetDb } from "./../helpers";

let orgId: string;
let A: string, B: string, C: string;

async function mkLead(name: string, score: number, phoneE164: string | null) {
  const [b] = await db.insert(businesses).values({ orgId, name, normalizedName: name.toLowerCase(), phoneE164, city: "Recife" }).returning();
  const [l] = await db.insert(leads).values({ orgId, businessId: b!.id, score }).returning();
  return l!.id;
}

function makeCtx(minScore: number, sitesPerDay: number): { ctx: AgentCtx; logs: { type: string; leadId?: string }[] } {
  const logs: { type: string; leadId?: string }[] = [];
  const d = defaultAgentSettings();
  const settings = { ...d, filter: { ...d.filter, on: true, minScore, sitesPerDay } };
  return { ctx: { orgId, runId: "r", settings, log: async (type, _m, refs) => void logs.push({ type, leadId: refs?.leadId }) }, logs };
}

function aiStub(bodies: string[]) {
  return (async (_u: unknown, init?: { body?: unknown }) => {
    bodies.push(String(init?.body));
    const decisions = [
      { leadId: A, keep: true, reason: "Boa reputação" },
      { leadId: B, keep: false, reason: "Poucas chances" },
    ];
    const chunk = { choices: [{ delta: { content: JSON.stringify({ decisions }) } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
  }) as unknown as typeof fetch;
}

const stageOf = async (id: string) => (await db.select().from(leads).where(eq(leads.id, id)))[0]!;
const siteJobs = async () => (await queue(QUEUES.sites).getJobs()).filter((j) => j.name === "generate");

beforeEach(async () => {
  await resetDb();
  const [o] = await db.insert(organizations).values({ name: "Filtro", slug: "filtro", unlimited: true, settings: defaultOrgSettings() }).returning();
  orgId = o!.id;
  A = await mkLead("Alfa", 80, "5581999990001");
  B = await mkLead("Beta", 30, "5581999990002");
  C = await mkLead("Gama", 90, null);
  process.env.LLM_PROVIDER = "none";
  delete process.env.OPENROUTER_API_KEY;
  resetEnvCache();
});
afterEach(() => {
  delete process.env.OPENROUTER_API_KEY;
  process.env.LLM_PROVIDER = "none";
  resetEnvCache();
});

describe("runFilter", () => {
  it("com IA mantém A, descarta B e descarta C sem consultar a IA", async () => {
    process.env.OPENROUTER_API_KEY = "or-test";
    process.env.LLM_PROVIDER = "";
    resetEnvCache();
    const bodies: string[] = [];
    const { ctx, logs } = makeCtx(50, 20);
    const out = await runFilter(ctx, aiStub(bodies));
    expect(out.stats).toEqual({ qualified: 1, discarded: 2, sites: 1 });
    expect((await stageOf(A)).stage).toBe("qualified");
    const b = await stageOf(B);
    expect(b.stage).toBe("lost");
    expect(b.lostReason?.startsWith("Filtro:")).toBe(true);
    expect((await stageOf(C)).stage).toBe("lost");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain(A);
    expect(bodies[0]).not.toContain(C);
    expect(await siteJobs()).toHaveLength(1);
    expect(logs.filter((l) => l.type === "qualified" && l.leadId === A)).toHaveLength(1);
    expect(logs.filter((l) => l.type === "discarded").map((l) => l.leadId).sort()).toEqual([B, C].sort());
  });

  it("sem IA usa minScore", async () => {
    const { ctx } = makeCtx(50, 20);
    const out = await runFilter(ctx);
    expect(out.stats.qualified).toBe(1);
    expect((await stageOf(A)).stage).toBe("qualified");
    expect((await stageOf(B)).stage).toBe("lost");
  });

  it("sitesPerDay 0 qualifica sem enfileirar site", async () => {
    const { ctx } = makeCtx(50, 0);
    const out = await runFilter(ctx);
    expect(out.stats.sites).toBe(0);
    expect((await stageOf(A)).stage).toBe("qualified");
    expect(await siteJobs()).toHaveLength(0);
  });

  it("marca o site como na fila e não enfileira de novo na execução seguinte", async () => {
    const { ctx } = makeCtx(50, 20);
    await runFilter(ctx);
    expect((await getSiteGen(A))?.status).toBe("queued");
    expect(await siteJobs()).toHaveLength(1);
    const again = await runFilter(ctx);
    expect(again.stats.sites).toBe(0);
    expect(await siteJobs()).toHaveLength(1);
  });

  it("pula lead cujo site o operador já pediu", async () => {
    await setSiteGen(A, { status: "running", step: "" });
    const { ctx } = makeCtx(50, 20);
    const out = await runFilter(ctx);
    expect(out.stats.sites).toBe(0);
    expect((await stageOf(A)).stage).toBe("discovered");
    expect(await siteJobs()).toHaveLength(0);
  });

  it("nunca descarta lead que o operador qualificou, mas gera o site dele", async () => {
    await db.update(leads).set({ stage: "qualified" }).where(eq(leads.id, B));
    const { ctx, logs } = makeCtx(50, 20);
    const out = await runFilter(ctx);
    const b = await stageOf(B);
    expect(b.stage).toBe("qualified");
    expect(b.lostReason).toBeNull();
    expect(logs.some((l) => l.type === "discarded" && l.leadId === B)).toBe(false);
    expect(logs.some((l) => l.type === "site" && l.leadId === B)).toBe(true);
    expect((await getSiteGen(B))?.status).toBe("queued");
    expect(out.stats.sites).toBe(2);
    expect(await siteJobs()).toHaveLength(2);
  });
});
