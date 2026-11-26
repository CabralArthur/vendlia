import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, organizations, businesses, leads, whatsappInstances, conversations, messages, notifications, agentActions, agentRuns, products, proposals } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { formatBRL } from "@/lib/text";
import { resetEnvCache } from "@/server/env";
import { runCloser } from "@/server/agents/closer";
import { resetDb } from "./../helpers";

let orgId: string;
let leadId: string;
let convId: string;

async function setup(closerOn: boolean) {
  await resetDb();
  const d = defaultAgentSettings();
  const agents = { ...d, enabled: true, closer: { on: closerOn } };
  const [o] = await db.insert(organizations).values({ name: "Fecha", slug: "fecha", unlimited: true, settings: { ...defaultOrgSettings(), agents } }).returning();
  orgId = o!.id;
  const [i] = await db.insert(whatsappInstances).values({ orgId, name: "fecha-main", label: "P", status: "open", webhookToken: "tok-" + "c".repeat(30) }).returning();
  const [b] = await db.insert(businesses).values({ orgId, name: "Alfa", normalizedName: "alfa", phoneE164: "5581999990001", segment: "barbearia" }).returning();
  const [l] = await db.insert(leads).values({ orgId, businessId: b!.id, stage: "interested" }).returning();
  leadId = l!.id;
  const [c] = await db.insert(conversations).values({ orgId, leadId, instanceId: i!.id, remoteJid: "5581999990001@s.whatsapp.net", phoneE164: "5581999990001", state: "AI_ACTIVE" }).returning();
  convId = c!.id;
  await db.insert(messages).values({ orgId, conversationId: convId, direction: "in", author: "lead", kind: "inbound", body: "Fechado, pode mandar a cobrança", status: "received" });
  process.env.LLM_PROVIDER = "none";
  delete process.env.OPENROUTER_API_KEY;
  resetEnvCache();
}

async function addProposal(cents: number) {
  const [p] = await db.insert(products).values({ orgId, name: "Site", description: "d", setupPriceCents: cents, monthlyPriceCents: 5000 }).returning();
  await db.insert(proposals).values({ orgId, leadId, productId: p!.id, token: "t-" + Math.random(), setupPriceCents: cents, monthlyPriceCents: 5000, expiresAt: new Date(Date.now() + 86400_000) });
}

function aiStub() {
  const brief = { summary: "Cliente aceitou o preço", price: "R$ 450,00", requests: ["logo azul"], nextStep: "Enviar link de pagamento" };
  return (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(brief) } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } }))) as unknown as typeof fetch;
}

async function state() {
  const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
  const [l] = await db.select().from(leads).where(eq(leads.id, leadId));
  return { c: c!, l: l! };
}

describe("runCloser", () => {
  beforeEach(() => setup(true));

  it("com IA: entrega a conversa, avança o lead e registra o resumo", async () => {
    process.env.LLM_PROVIDER = "openrouter";
    process.env.OPENROUTER_API_KEY = "k";
    resetEnvCache();
    const brief = await runCloser(orgId, convId, "cliente aceitou", { fetchImpl: aiStub() });
    expect(brief!.nextStep).toBe("Enviar link de pagamento");
    const { c, l } = await state();
    expect(c.state).toBe("HUMAN_REQUESTED");
    expect(c.summary).toBe("Cliente aceitou o preço");
    expect(l.stage).toBe("negotiation");
    const ns = await db.select().from(notifications).where(and(eq(notifications.orgId, orgId), eq(notifications.type, "ready_to_close")));
    expect(ns).toHaveLength(1);
    expect(ns[0]!.priority).toBe("high");
    expect(ns[0]!.title).toBe("💰 Pronto para fechar: Alfa");
    const acts = await db.select().from(agentActions).where(and(eq(agentActions.orgId, orgId), eq(agentActions.type, "brief")));
    expect(acts).toHaveLength(1);
    expect((acts[0]!.data as { nextStep: string }).nextStep).toBe("Enviar link de pagamento");
  });

  it("sem IA: usa o preço da última proposta", async () => {
    await addProposal(45000);
    const brief = await runCloser(orgId, convId, "cliente aceitou");
    expect(brief!.price).toBe(formatBRL(45000));
    expect(brief!.summary).toBe("Fechado, pode mandar a cobrança");
    expect(brief!.nextStep).toBe("Confirmar preço e enviar cobrança");
  });

  const readyAlerts = () => db.select().from(notifications).where(and(eq(notifications.orgId, orgId), eq(notifications.type, "ready_to_close")));

  it("conversa já encerrada (opt-out) não é reaberta nem gera alerta", async () => {
    await db.update(conversations).set({ state: "RESOLVED", summary: "antes" }).where(eq(conversations.id, convId));
    expect(await runCloser(orgId, convId, "cliente aceitou")).toBeNull();
    const { c, l } = await state();
    expect(c.state).toBe("RESOLVED");
    expect(c.summary).toBe("antes");
    expect(l.stage).toBe("interested");
    expect(await readyAlerts()).toHaveLength(0);
  });

  it("conversa com humano não gera alerta", async () => {
    await db.update(conversations).set({ state: "HUMAN_ACTIVE" }).where(eq(conversations.id, convId));
    expect(await runCloser(orgId, convId, "cliente aceitou")).toBeNull();
    expect((await state()).c.state).toBe("HUMAN_ACTIVE");
    expect(await readyAlerts()).toHaveLength(0);
  });

  it("dois fechamentos simultâneos geram um único alerta", async () => {
    const results = await Promise.all([runCloser(orgId, convId, "primeiro"), runCloser(orgId, convId, "segundo")]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await state()).c.state).toBe("HUMAN_REQUESTED");
    expect(await readyAlerts()).toHaveLength(1);
  });

  it("segundo \"quero fechar\" depois do handoff não repete o alerta", async () => {
    await runCloser(orgId, convId, "primeiro");
    expect(await runCloser(orgId, convId, "segundo")).toBeNull();
    expect(await readyAlerts()).toHaveLength(1);
  });
});

describe("runCloser com Fechamento desligado", () => {
  beforeEach(() => setup(false));

  it("faz o handoff sem criar agent_run nem ação brief", async () => {
    await runCloser(orgId, convId, "cliente aceitou");
    const { c, l } = await state();
    expect(c.state).toBe("HUMAN_REQUESTED");
    expect(l.stage).toBe("negotiation");
    expect(await db.select().from(notifications).where(eq(notifications.type, "ready_to_close"))).toHaveLength(1);
    expect(await db.select().from(agentRuns).where(and(eq(agentRuns.orgId, orgId), eq(agentRuns.agent, "closer")))).toHaveLength(0);
    expect(await db.select().from(agentActions).where(eq(agentActions.orgId, orgId))).toHaveLength(0);
  });
});
