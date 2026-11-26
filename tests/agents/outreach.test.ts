import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, organizations, businesses, leads, contactPoints, suppressionList, whatsappInstances, conversations, messages } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { generateSiteForLead } from "@/server/sites/service";
import { resetEnvCache } from "@/server/env";
import { runOutreach } from "@/server/agents/outreach";
import { sendQueuedMessage } from "@/server/whatsapp/service";
import type { AgentCtx } from "@/server/agents/runtime";
import { resetDb } from "./../helpers";

const NOW = new Date("2026-11-10T13:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400_000);
const FALLBACK = "Oi! Passando para saber se ficou alguma dúvida sobre o site da Alfa. Se preferir, é só responder SAIR.";

let orgId: string;
let instanceId: string;
let n = 0;

async function mkLead(name: string, score: number, stage: "preview_ready" | "contacted" | "interested") {
  const phone = `55819999${String(90000 + ++n)}`;
  const [b] = await db.insert(businesses).values({ orgId, name, normalizedName: name.toLowerCase(), phoneE164: phone, city: "Recife", segment: "barbearia" }).returning();
  await db.insert(contactPoints).values({ orgId, businessId: b!.id, channel: "whatsapp", value: phone, waExists: true, permission: "opt_in" });
  const [l] = await db.insert(leads).values({ orgId, businessId: b!.id, score }).returning();
  await generateSiteForLead(orgId, l!.id);
  await db.update(leads).set({ stage }).where(eq(leads.id, l!.id));
  return { leadId: l!.id, phone };
}

async function mkConv(leadId: string, phone: string, state: "AI_ACTIVE" | "HUMAN_ACTIVE", lastInboundAt: Date | null) {
  const [c] = await db.insert(conversations).values({ orgId, leadId, instanceId, remoteJid: `${phone}@s.whatsapp.net`, phoneE164: phone, state, lastInboundAt }).returning();
  return c!.id;
}

async function msg(conversationId: string, direction: "in" | "out", kind: "outreach" | "followup" | "reply" | "inbound" | "recovery", at: Date, status: "sent" | "received" = direction === "in" ? "received" : "sent", body = "texto") {
  await db.insert(messages).values({
    orgId,
    conversationId,
    direction,
    author: direction === "in" ? "lead" : "system",
    kind,
    body,
    status,
    sentAt: direction === "out" ? at : null,
    createdAt: at,
  });
}

function makeCtx(contactsPerDay = 30) {
  const logs: { type: string; leadId?: string }[] = [];
  const d = defaultAgentSettings();
  const settings = { ...d, outreach: { ...d.outreach, on: true, contactsPerDay } };
  const ctx: AgentCtx = { orgId, runId: "r", settings, log: async (type, _m, refs) => void logs.push({ type, leadId: refs?.leadId }) };
  return { ctx, logs };
}

function aiStub(message: string) {
  return (async () => {
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ message }) } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } }));
  }) as unknown as typeof fetch;
}

const msgsOf = async (kind: "outreach" | "recovery") => db.select().from(messages).where(and(eq(messages.orgId, orgId), eq(messages.kind, kind)));

beforeEach(async () => {
  await resetDb();
  const [o] = await db.insert(organizations).values({ name: "Contato", slug: "contato", unlimited: true, settings: defaultOrgSettings() }).returning();
  orgId = o!.id;
  const [i] = await db
    .insert(whatsappInstances)
    .values({ orgId, name: "contato-main", label: "Principal", status: "open", webhookToken: "tok-" + "b".repeat(30), warmupStartedAt: new Date("2026-01-01") })
    .returning();
  instanceId = i!.id;
  process.env.LLM_PROVIDER = "none";
  delete process.env.OPENROUTER_API_KEY;
  resetEnvCache();
});

describe("runOutreach", () => {
  it("contata só o lead de maior score dentro do limite diário", async () => {
    const low = await mkLead("Beta", 30, "preview_ready");
    const high = await mkLead("Alfa", 90, "preview_ready");
    const { ctx, logs } = makeCtx(1);
    const out = await runOutreach(ctx, { now: NOW });
    expect(out.stats.contacted).toBe(1);
    const sent = await msgsOf("outreach");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.status).toBe("queued");
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, sent[0]!.conversationId));
    expect(conv!.leadId).toBe(high.leadId);
    expect(logs.filter((l) => l.type === "contacted").map((l) => l.leadId)).toEqual([high.leadId]);
    void low;
  });

  it("lead que não pode receber não consome o limite diário", async () => {
    const blocked = await mkLead("Alfa", 90, "preview_ready");
    const ok = await mkLead("Beta", 30, "preview_ready");
    await db.insert(suppressionList).values({ orgId, value: blocked.phone, reason: "teste" });
    const { ctx, logs } = makeCtx(1);
    const out = await runOutreach(ctx, { now: NOW });
    expect(out.stats.contacted).toBe(1);
    const sent = await msgsOf("outreach");
    expect(sent).toHaveLength(1);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, sent[0]!.conversationId));
    expect(conv!.leadId).toBe(ok.leadId);
    expect(logs.some((l) => l.type === "skipped" && l.leadId === blocked.leadId)).toBe(true);
  });

  it("recupera conversa parada uma única vez, com texto de fallback sem IA", async () => {
    const { leadId, phone } = await mkLead("Alfa", 50, "interested");
    const c = await mkConv(leadId, phone, "AI_ACTIVE", daysAgo(4));
    await msg(c, "in", "inbound", daysAgo(4));
    await msg(c, "out", "reply", daysAgo(3.9));
    const { ctx } = makeCtx();
    const out = await runOutreach(ctx, { now: NOW });
    expect(out.stats.recovered).toBe(1);
    const rec = await msgsOf("recovery");
    expect(rec).toHaveLength(1);
    expect(rec[0]!.author).toBe("ai");
    expect(rec[0]!.body).toBe(FALLBACK);
    await runOutreach(ctx, { now: NOW });
    expect(await msgsOf("recovery")).toHaveLength(1);
  });

  it("limita as recuperações por execução a contactsPerDay", async () => {
    for (const name of ["Alfa", "Beta", "Gama"]) {
      const { leadId, phone } = await mkLead(name, 50, "interested");
      const c = await mkConv(leadId, phone, "AI_ACTIVE", daysAgo(4));
      await msg(c, "in", "inbound", daysAgo(4));
      await msg(c, "out", "reply", daysAgo(3.9));
    }
    const out = await runOutreach(makeCtx(2).ctx, { now: NOW });
    expect(out.stats.recovered).toBe(2);
    expect(await msgsOf("recovery")).toHaveLength(2);
  });

  it("não reaviva conversa parada há mais que giveUpAfterDays", async () => {
    const { leadId, phone } = await mkLead("Alfa", 50, "interested");
    const c = await mkConv(leadId, phone, "AI_ACTIVE", daysAgo(30));
    await msg(c, "in", "inbound", daysAgo(30));
    await msg(c, "out", "reply", daysAgo(29.9));
    const out = await runOutreach(makeCtx().ctx, { now: NOW });
    expect(out.stats.recovered).toBe(0);
    expect(await msgsOf("recovery")).toHaveLength(0);
  });

  it("mensagem de recuperação respeita o horário comercial", async () => {
    const { leadId, phone } = await mkLead("Alfa", 50, "interested");
    const c = await mkConv(leadId, phone, "AI_ACTIVE", daysAgo(4));
    await msg(c, "in", "inbound", daysAgo(4));
    await msg(c, "out", "reply", daysAgo(3.9));
    await runOutreach(makeCtx().ctx, { now: NOW });
    const [rec] = await msgsOf("recovery");
    const night = new Date("2026-11-10T02:00:00Z"); // 23:00 em Brasília
    const out = await sendQueuedMessage(rec!.id, { now: night });
    expect(out.status).toBe("delay");
    expect((await msgsOf("recovery"))[0]!.status).toBe("queued");
  });

  it("não recupera conversa com humano", async () => {
    const { leadId, phone } = await mkLead("Alfa", 50, "interested");
    const c = await mkConv(leadId, phone, "HUMAN_ACTIVE", daysAgo(4));
    await msg(c, "in", "inbound", daysAgo(4));
    await msg(c, "out", "reply", daysAgo(3.9));
    await runOutreach(makeCtx().ctx, { now: NOW });
    expect(await msgsOf("recovery")).toHaveLength(0);
  });

  it("usa o fallback quando a IA cita preço, e a mensagem da IA quando é segura", async () => {
    const { leadId, phone } = await mkLead("Alfa", 50, "interested");
    const l2 = await mkLead("Gama", 40, "interested");
    process.env.OPENROUTER_API_KEY = "or-test";
    process.env.LLM_PROVIDER = "";
    resetEnvCache();
    const c = await mkConv(leadId, phone, "AI_ACTIVE", daysAgo(4));
    await msg(c, "in", "inbound", daysAgo(4));
    await msg(c, "out", "reply", daysAgo(3.9));
    await runOutreach(makeCtx().ctx, { now: NOW, fetchImpl: aiStub("Faço por R$ 200") });
    expect((await msgsOf("recovery"))[0]!.body).toBe(FALLBACK);

    const c2 = await mkConv(l2.leadId, l2.phone, "AI_ACTIVE", daysAgo(4));
    await msg(c2, "in", "inbound", daysAgo(4));
    await msg(c2, "out", "reply", daysAgo(3.9));
    await runOutreach(makeCtx().ctx, { now: NOW, fetchImpl: aiStub("Oi! Conseguiu ver o site? Qualquer dúvida estou por aqui.") });
    const bodies = (await msgsOf("recovery")).map((m) => m.body);
    expect(bodies).toContain("Oi! Conseguiu ver o site? Qualquer dúvida estou por aqui.");
  });

  it("desiste de lead contatado cujo follow-up ficou sem resposta", async () => {
    const { leadId, phone } = await mkLead("Alfa", 50, "contacted");
    const c = await mkConv(leadId, phone, "AI_ACTIVE", null);
    await msg(c, "out", "outreach", daysAgo(20));
    await msg(c, "out", "followup", daysAgo(11));
    const out = await runOutreach(makeCtx().ctx, { now: NOW });
    expect(out.stats.gaveUp).toBe(1);
    const [l] = await db.select().from(leads).where(eq(leads.id, leadId));
    expect(l!.stage).toBe("lost");
    expect(l!.lostReason).toBe("Sem resposta");
  });

  it("não desiste se o lead respondeu", async () => {
    const { leadId, phone } = await mkLead("Alfa", 50, "contacted");
    const c = await mkConv(leadId, phone, "AI_ACTIVE", daysAgo(5));
    await msg(c, "out", "followup", daysAgo(11));
    await msg(c, "in", "inbound", daysAgo(5));
    await runOutreach(makeCtx().ctx, { now: NOW });
    const [l] = await db.select().from(leads).where(eq(leads.id, leadId));
    expect(l!.stage).toBe("contacted");
  });

  it("desiste de conversa cuja recuperação ficou sem resposta", async () => {
    const { leadId, phone } = await mkLead("Alfa", 50, "interested");
    const c = await mkConv(leadId, phone, "AI_ACTIVE", daysAgo(15));
    await msg(c, "in", "inbound", daysAgo(15));
    await msg(c, "out", "recovery", daysAgo(11));
    const out = await runOutreach(makeCtx().ctx, { now: NOW });
    expect(out.stats.gaveUp).toBe(1);
    expect((await db.select().from(leads).where(eq(leads.id, leadId)))[0]!.stage).toBe("lost");
  });
});
