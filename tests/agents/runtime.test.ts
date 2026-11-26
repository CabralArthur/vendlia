import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, organizations, agentRuns, agentActions } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { QUEUES, queue } from "@/server/queue";
import { runAgent } from "@/server/agents/runtime";
import { redis } from "@/server/redis";
import { enqueueAgentRun, fanOut } from "@/server/agents/schedule";
import { resetDb } from "./../helpers";

let orgId: string;

async function makeOrg(enabled = true) {
  const agents = { ...defaultAgentSettings(), enabled, outreach: { ...defaultAgentSettings().outreach, on: false }, filter: { ...defaultAgentSettings().filter, on: true }, researcher: { ...defaultAgentSettings().researcher, on: true } };
  const [o] = await db
    .insert(organizations)
    .values({ name: "Agência A", slug: `ag-${Math.random().toString(36).slice(2, 8)}`, unlimited: true, settings: { ...defaultOrgSettings(), agents } })
    .returning();
  return o!.id;
}

beforeEach(async () => {
  await resetDb();
  orgId = await makeOrg();
});

describe("runAgent", () => {
  it("grava a run e as ações", async () => {
    const out = await runAgent(orgId, "researcher", "manual", async (ctx) => {
      await ctx.log("x", "y");
      return { summary: "ok", stats: { a: 1 } };
    });
    expect(out.status).toBe("done");
    const runs = await db.select().from(agentRuns).where(eq(agentRuns.orgId, orgId));
    expect(runs).toHaveLength(1);
    expect(runs[0]!.status).toBe("done");
    expect(runs[0]!.stats.a).toBe(1);
    expect(runs[0]!.finishedAt).not.toBeNull();
    expect(await db.select().from(agentActions).where(eq(agentActions.orgId, orgId))).toHaveLength(1);
  });

  it("pula quando os agentes estão desligados", async () => {
    const off = await makeOrg(false);
    const out = await runAgent(off, "researcher", "manual", async () => ({ summary: "", stats: {} }));
    expect(out.status).toBe("skipped");
    expect(await db.select().from(agentRuns).where(eq(agentRuns.orgId, off))).toHaveLength(0);
  });

  it("não roda duas vezes ao mesmo tempo", async () => {
    const fn = async () => {
      await new Promise((r) => setTimeout(r, 200));
      return { summary: "ok", stats: {} };
    };
    const res = await Promise.all([runAgent(orgId, "filter", "manual", fn), runAgent(orgId, "filter", "manual", fn)]);
    expect(res.filter((r) => r.status === "done")).toHaveLength(1);
    const skipped = res.find((r) => r.status === "skipped");
    expect(skipped).toMatchObject({ reason: "Já está rodando" });
  });

  it("não apaga a trava de outra execução quando a sua expirou", async () => {
    const key = `vendlia:agent:${orgId}:filter`;
    const out = await runAgent(orgId, "filter", "manual", async () => {
      // Simula a trava expirando no meio da execução e outra execução pegando a vez.
      await redis().set(key, "outra-execucao", "EX", 60);
      return { summary: "ok", stats: {} };
    });
    expect(out.status).toBe("done");
    expect(await redis().get(key)).toBe("outra-execucao");
  });

  it("registra falha e libera a trava", async () => {
    const out = await runAgent(orgId, "filter", "manual", async () => {
      throw new Error("boom");
    });
    expect(out.status).toBe("failed");
    const [run] = await db.select().from(agentRuns).where(eq(agentRuns.orgId, orgId));
    expect(run!.status).toBe("failed");
    expect(run!.error).toBe("boom");
    const again = await runAgent(orgId, "filter", "manual", async () => ({ summary: "ok", stats: {} }));
    expect(again.status).toBe("done");
  });
});

describe("mestre pausado (Review Focus 4)", () => {
  it("com enabled=false nenhum agente roda, nem por evento", async () => {
    const paused = await makeOrg(false);
    for (const agent of ["researcher", "filter"] as const) {
      const out = await runAgent(paused, agent, "event", async () => ({ summary: "ok", stats: {} }));
      expect(out.status).toBe("skipped");
    }
  });
});

describe("agenda", () => {
  it("enfileira uma vez por dia", async () => {
    const d = new Date("2026-11-02T12:00:00Z");
    await enqueueAgentRun(orgId, "filter", "schedule", d);
    await enqueueAgentRun(orgId, "filter", "schedule", d);
    expect((await queue(QUEUES.agents).getJobs()).length).toBe(1);
  });

  it("fanOut conta só orgs com o agente ligado", async () => {
    await makeOrg(false);
    expect(await fanOut("filter", new Date("2026-11-02T12:00:00Z"))).toBe(1);
    expect(await fanOut("outreach", new Date("2026-11-02T12:00:00Z"))).toBe(0);
  });
});
