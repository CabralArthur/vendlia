import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, organizations, agentRuns, products } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { getAgentStatuses, upsertProduct } from "@/server/agents/status";
import { resetDb } from "./../helpers";

let orgId: string;
const NOW = new Date("2026-11-26T15:00:00Z"); // 12:00 local
const YESTERDAY = new Date("2026-11-25T15:00:00Z");

async function setup(filterOn = true) {
  const d = defaultAgentSettings();
  const agents = { ...d, enabled: true, researcher: { ...d.researcher, on: false }, filter: { ...d.filter, on: filterOn } };
  const [o] = await db.insert(organizations).values({ name: "T", slug: "t", settings: { ...defaultOrgSettings(), agents } }).returning();
  orgId = o!.id;
}
const run = (agent: "filter" | "researcher", status: "running" | "done" | "failed", startedAt: Date, stats: Record<string, number> = {}) =>
  db.insert(agentRuns).values({ orgId, agent, trigger: "manual", status, stats, startedAt });

beforeEach(async () => {
  await resetDb();
});

describe("getAgentStatuses", () => {
  it("soma só as runs de hoje e marca desligado/idle", async () => {
    await setup();
    await run("filter", "done", YESTERDAY, { qualified: 5 });
    await run("filter", "done", new Date("2026-11-26T13:00:00Z"), { qualified: 3 });
    const st = await getAgentStatuses(orgId, NOW);
    expect(st.map((s) => s.agent)).toEqual(["researcher", "filter", "outreach", "negotiator", "closer"]);
    const f = st.find((s) => s.agent === "filter")!;
    expect(f.state).toBe("idle");
    expect(f.today.qualified).toBe(3);
    expect(st.find((s) => s.agent === "researcher")!.state).toBe("off");
  });

  it("working para run em andamento recente; error para a última falha", async () => {
    await setup();
    await run("filter", "running", new Date(NOW.getTime() - 60_000));
    expect((await getAgentStatuses(orgId, NOW)).find((s) => s.agent === "filter")!.state).toBe("working");
    await run("filter", "failed", new Date(NOW.getTime() + 1000));
    expect((await getAgentStatuses(orgId, NOW)).find((s) => s.agent === "filter")!.state).toBe("error");
  });

  it("off quando o interruptor geral está desligado", async () => {
    await setup();
    const d = defaultAgentSettings();
    await db.update(organizations).set({ settings: { ...defaultOrgSettings(), agents: { ...d, enabled: false, filter: { ...d.filter, on: true } } } }).where(eq(organizations.id, orgId));
    expect((await getAgentStatuses(orgId, NOW)).find((s) => s.agent === "filter")!.state).toBe("off");
  });
});

describe("upsertProduct", () => {
  it("duas chamadas resultam em uma linha com os valores da segunda", async () => {
    await setup();
    await upsertProduct(orgId, { name: "Site A", description: "a", features: ["x"], setupPriceCents: 100, monthlyPriceCents: 10 });
    await upsertProduct(orgId, { name: "Site B", description: "b", features: ["y", "z"], setupPriceCents: 200, monthlyPriceCents: 20 });
    const rows = await db.select().from(products).where(eq(products.orgId, orgId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Site B", features: ["y", "z"], setupPriceCents: 200, monthlyPriceCents: 20 });
  });
});
