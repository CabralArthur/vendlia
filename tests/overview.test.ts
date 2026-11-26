import { beforeEach, describe, expect, it } from "vitest";
import { db, organizations, businesses, leads, whatsappInstances, conversations, messages, products, proposals, leadEvents } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { getOverview } from "@/server/overview";
import { resetDb } from "./helpers";

const NOW = new Date("2026-11-26T15:00:00Z"); // 12:00 no fuso do operador
const TODAY = new Date("2026-11-26T12:00:00Z");
const YESTERDAY = new Date("2026-11-25T15:00:00Z");

let orgId: string;

async function setup(enabled = true) {
  const agents = { ...defaultAgentSettings(), enabled };
  const [o] = await db.insert(organizations).values({ name: "T", slug: `t-${Math.random().toString(36).slice(2)}`, settings: { ...defaultOrgSettings(), agents } }).returning();
  orgId = o!.id;
}

async function lead(name: string, createdAt = TODAY, country = "BR") {
  const [b] = await db.insert(businesses).values({ orgId, name, normalizedName: name.toLowerCase(), country, createdAt }).returning();
  const [l] = await db.insert(leads).values({ orgId, businessId: b!.id, createdAt }).returning();
  return l!;
}

async function instance(status: "open" | "close" = "open") {
  const [i] = await db.insert(whatsappInstances).values({ orgId, name: `vd-${status}-${Math.random()}`, label: "Principal", webhookToken: "tok", status }).returning();
  return i!;
}

async function conversation(leadId: string, instanceId: string, state: "AI_ACTIVE" | "HUMAN_REQUESTED" = "AI_ACTIVE", handoffAt: Date | null = null) {
  const phone = `5281${Math.floor(Math.random() * 1e8)}`;
  const [c] = await db.insert(conversations).values({ orgId, leadId, instanceId, remoteJid: `${phone}@s.whatsapp.net`, phoneE164: phone, state, handoffAt }).returning();
  return c!;
}

beforeEach(async () => {
  await resetDb();
});

describe("getOverview", () => {
  it("conta leads de hoje no fuso do operador", async () => {
    await setup();
    await lead("A");
    await lead("B");
    await lead("C", YESTERDAY);
    // 02:00 UTC do dia 26 ainda é dia 25 em UTC−3
    await lead("D", new Date("2026-11-26T02:00:00Z"));
    const o = await getOverview(orgId, NOW);
    expect(o.stats.leadsToday).toBe(2);
  });

  it("conversa HUMAN_REQUESTED com proposta em USD aparece em ready com preço em $", async () => {
    await setup();
    const l = await lead("Barbería Sol", TODAY, "MX");
    const i = await instance();
    const c = await conversation(l.id, i.id, "HUMAN_REQUESTED", TODAY);
    const [p] = await db.insert(products).values({ orgId, name: "Site", description: "", setupPriceCents: 29900, monthlyPriceCents: 2900, currency: "USD" }).returning();
    await db.insert(proposals).values({ orgId, leadId: l.id, productId: p!.id, token: "t1", setupPriceCents: 29900, monthlyPriceCents: 2900, currency: "USD", expiresAt: new Date(NOW.getTime() + 86400_000) });
    const o = await getOverview(orgId, NOW);
    expect(o.stats.readyToClose).toBe(1);
    expect(o.ready).toHaveLength(1);
    expect(o.ready[0]).toMatchObject({ conversationId: c.id, business: "Barbería Sol", country: "MX" });
    expect(o.ready[0]!.price).toContain("$");
    expect(o.ready[0]!.price).toContain("299,00");
  });

  it("preço em ready ignora proposta cancelada", async () => {
    await setup();
    const l = await lead("Barbería Luna", TODAY, "MX");
    const i = await instance();
    await conversation(l.id, i.id, "HUMAN_REQUESTED", TODAY);
    const [p] = await db.insert(products).values({ orgId, name: "Site", description: "", setupPriceCents: 29900, monthlyPriceCents: 2900, currency: "USD" }).returning();
    const exp = new Date(NOW.getTime() + 86400_000);
    await db.insert(proposals).values({ orgId, leadId: l.id, productId: p!.id, token: "t-ok", setupPriceCents: 29900, monthlyPriceCents: 2900, currency: "USD", expiresAt: exp, createdAt: new Date(NOW.getTime() - 3600_000) });
    await db.insert(proposals).values({ orgId, leadId: l.id, productId: p!.id, token: "t-cancel", setupPriceCents: 19900, monthlyPriceCents: 1900, currency: "USD", status: "canceled", expiresAt: exp, createdAt: NOW });
    const o = await getOverview(orgId, NOW);
    expect(o.ready[0]!.price).toContain("299,00");
    expect(o.ready[0]!.price).not.toContain("199,00");
  });

  it("sem instância de WhatsApp → needsWhatsapp", async () => {
    await setup();
    const o = await getOverview(orgId, NOW);
    expect(o.needsWhatsapp).toBe(true);
    expect(o.paused).toBe(false);
    expect(o.live).toEqual([]);
    expect(o.ready).toEqual([]);
    await instance("open");
    expect((await getOverview(orgId, NOW)).needsWhatsapp).toBe(false);
  });

  it("mestre desligado → paused", async () => {
    await setup(false);
    expect((await getOverview(orgId, NOW)).paused).toBe(true);
  });

  it("live do mais novo para o mais velho, com quem falou", async () => {
    await setup();
    const l = await lead("Clínica Y");
    const i = await instance();
    const c = await conversation(l.id, i.id);
    const at = (min: number) => new Date(TODAY.getTime() + min * 60_000);
    await db.insert(messages).values([
      { orgId, conversationId: c.id, direction: "out", author: "ai", kind: "outreach", body: "Oi! Fiz um site para vocês.", status: "sent", sentAt: at(1), createdAt: at(0) },
      { orgId, conversationId: c.id, direction: "in", author: "lead", kind: "inbound", body: "Quanto custa?", status: "received", createdAt: at(5) },
      { orgId, conversationId: c.id, direction: "out", author: "ai", kind: "reply", body: "Sai por R$ 497,00.", status: "sent", sentAt: at(6), createdAt: at(6) },
      { orgId, conversationId: c.id, direction: "out", author: "human", kind: "reply", body: "Posso ajudar?", status: "sent", sentAt: at(9), createdAt: at(9) },
      { orgId, conversationId: c.id, direction: "out", author: "ai", kind: "followup", body: "cancelada", status: "canceled", createdAt: at(10) },
    ]);
    const o = await getOverview(orgId, NOW);
    expect(o.live.map((m) => m.agent)).toEqual(["human", "negotiator", "client", "outreach"]);
    expect(o.live[0]).toMatchObject({ conversationId: c.id, business: "Clínica Y", country: "BR", text: "Posso ajudar?" });
    const times = o.live.map((m) => m.at.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(o.stats.contactsToday).toBe(1);
    expect(o.stats.repliesToday).toBe(1);
  });

  it("vendas do mês contam leads que viraram won neste mês", async () => {
    await setup();
    const a = await lead("A");
    const b = await lead("B");
    await db.update(leads).set({ stage: "won" });
    await db.insert(leadEvents).values([
      { orgId, leadId: a.id, type: "stage", message: "won", data: { to: "won" }, createdAt: new Date("2026-11-02T12:00:00Z") },
      { orgId, leadId: b.id, type: "stage", message: "won", data: { to: "won" }, createdAt: new Date("2026-10-31T12:00:00Z") },
    ]);
    expect((await getOverview(orgId, NOW)).stats.wonThisMonth).toBe(1);
  });

  it("não vaza dados de outra org", async () => {
    await setup();
    const other = orgId;
    await lead("Outra");
    await instance();
    await setup();
    const o = await getOverview(orgId, NOW);
    expect(orgId).not.toBe(other);
    expect(o.stats.leadsToday).toBe(0);
    expect(o.needsWhatsapp).toBe(true);
  });
});
