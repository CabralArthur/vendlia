import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, organizations, businesses, leads, whatsappInstances, conversations, messages, products, proposals, discoveryRuns, agentActions } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { resetEnvCache } from "@/server/env";
import { MARKETS, MARKET_IDS, type MarketId } from "@/lib/markets";
import { formatBRL, formatMoney } from "@/lib/text";
import { SEGMENTS } from "@/server/discovery/segments";
import { runResearcher } from "@/server/agents/researcher";
import { negotiate, validateNegotiation, type NegotiationDecision } from "@/server/agents/negotiator";
import { upsertProduct } from "@/server/agents/status";
import type { AgentCtx } from "@/server/agents/runtime";
import { resetDb } from "./../helpers";

let orgId: string;

function aiOn() {
  process.env.OPENROUTER_API_KEY = "or-test";
  process.env.LLM_PROVIDER = "openrouter";
  resetEnvCache();
}
function aiOff() {
  delete process.env.OPENROUTER_API_KEY;
  process.env.LLM_PROVIDER = "none";
  resetEnvCache();
}

beforeEach(async () => {
  await resetDb();
  aiOff();
  const [o] = await db.insert(organizations).values({ name: "Mundo", slug: "mundo", unlimited: true, settings: defaultOrgSettings() }).returning();
  orgId = o!.id;
});
afterEach(aiOff);

describe("formatMoney", () => {
  it("formata na moeda e no idioma pedidos", () => {
    expect(formatMoney(45000, "USD", "en")).toBe("$450.00");
    const eur = formatMoney(45000, "EUR", "pt-PT");
    expect(eur).toContain("450,00");
    expect(eur).toContain("€");
    expect(formatMoney(45000, "BRL", "pt-BR")).toBe(formatBRL(45000));
  });
});

/* ------------------------------ Pesquisador ------------------------------ */

const markets = (on: MarketId[]) => Object.fromEntries(MARKET_IDS.map((id) => [id, on.includes(id)])) as Record<MarketId, boolean>;

function researcherCtx(on: MarketId[], searchesPerDay: number): { ctx: AgentCtx; logs: string[] } {
  const logs: string[] = [];
  const d = defaultAgentSettings();
  const settings = { ...d, markets: markets(on), researcher: { ...d.researcher, on: true, searchesPerDay, region: null, worldwide: true } };
  return { ctx: { orgId, runId: "r", settings, log: async (_t, m) => void logs.push(m) }, logs };
}

function suggestStub(suggestions: unknown[]) {
  const sent: string[] = [];
  const f = (async (_u: RequestInfo | URL, init: RequestInit = {}) => {
    sent.push(JSON.parse(String(init.body)).messages[1].content);
    const chunk = { choices: [{ delta: { content: JSON.stringify({ suggestions }) } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
  }) as unknown as typeof fetch;
  return { f, sent };
}

const runs = () => db.select().from(discoveryRuns).where(eq(discoveryRuns.orgId, orgId));

describe("Pesquisador no mundo", () => {
  it("cria só as buscas dos mercados ligados, com o país gravado", async () => {
    aiOn();
    const r = "Muitos negócios bem avaliados sem site.";
    const { f, sent } = suggestStub([
      { country: "MX", city: "Guadalajara", segment: "barbearia", reason: r },
      { country: "US", city: "Miami", state: "FL", segment: "salao", reason: r },
      { country: "FR", city: "Paris", segment: "restaurante", reason: r },
      { country: "BR", city: "Recife", state: "PE", segment: "estetica", neighborhood: "Boa Viagem", reason: r },
    ]);
    const { ctx, logs } = researcherCtx(["BR", "MX"], 5);
    const out = await runResearcher(ctx, f);
    expect(out.stats.searches).toBe(2);
    const ps = (await runs()).map((x) => x.params as { country: string; city: string; state?: string; segment: string });
    expect(ps.map((p) => [p.country, p.city, p.segment]).sort()).toEqual([
      ["BR", "Recife", "estetica"],
      ["MX", "Guadalajara", "barbearia"],
    ]);
    expect(ps.find((p) => p.country === "BR")!.state).toBe("PE");
    expect(sent[0]).toContain("MX");
    expect(sent[0]).not.toContain('"US"');
    expect(logs).toContain(`Barbearia em Guadalajara, ${MARKETS.MX.name} — ${r}`);
  });

  it("descarta item do Brasil sem UF válida", async () => {
    aiOn();
    const { f } = suggestStub([{ country: "BR", city: "Recife", state: "XX", segment: "barbearia", reason: "Motivo qualquer aqui." }]);
    const { ctx } = researcherCtx(["BR"], 2);
    await runResearcher(ctx, f);
    // Sem item válido, cai no fallback (cidade padrão do Brasil).
    expect((await runs()).length).toBeGreaterThan(0);
    expect((await runs()).every((x) => (x.params as { city: string }).city === "São Paulo")).toBe(true);
  });

  it("sem IA cria busca na cidade padrão de cada mercado ligado", async () => {
    const { ctx } = researcherCtx(["BR", "MX"], 2);
    const out = await runResearcher(ctx);
    expect(out.stats.searches).toBe(2);
    const ps = (await runs()).map((x) => x.params as { country: string; city: string; state?: string; segment: string });
    const first = SEGMENTS.find((s) => s.priority)!.id;
    expect(ps.map((p) => [p.country, p.city, p.state ?? null, p.segment]).sort()).toEqual([
      ["BR", "São Paulo", "SP", first],
      ["MX", "Ciudad de México", null, first],
    ]);
  });

  it("dedupe de 14 dias considera o país", async () => {
    const first = SEGMENTS.find((s) => s.priority)!.id;
    await db.insert(discoveryRuns).values({ orgId, source: "osm", params: { country: "MX", city: "Ciudad de México", segment: first, limit: 60 } });
    const { ctx } = researcherCtx(["BR", "MX"], 2);
    await runResearcher(ctx);
    const ps = (await runs()).map((x) => x.params as { country: string; segment: string });
    expect(ps.filter((p) => p.country === "MX" && p.segment === first)).toHaveLength(1);
    expect(ps.filter((p) => p.country === "BR" && p.segment === first)).toHaveLength(1);
  });
});

/* ------------------------------ Trava de preço ------------------------------ */

const dec = (p: Partial<NegotiationDecision>): NegotiationDecision => ({ reply: "Ok!", action: "reply", reason: "teste", ...p });
const usd = { list: { setupCents: 45000, monthlyCents: 4500 }, maxDiscountPct: 10, currentOffer: null, currency: "USD" as const, lang: "en" as const };

describe("validateNegotiation em outras moedas", () => {
  it("reconhece $, US$ e dollars/dólares", () => {
    expect(validateNegotiation(dec({ reply: "It's $450 to set up and $45/month" }), usd)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Sale en US$ 450" }), { ...usd, lang: "es" })).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "450 dollars" }), usd)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Son 450 dólares" }), { ...usd, lang: "es" })).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Son 450 dólar" }), { ...usd, lang: "es" })).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "I can do $300" }), usd)).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "Only 300 dollars" }), usd)).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
  });

  it("lê o número no formato do idioma", () => {
    const big = { ...usd, list: { setupCents: 123456, monthlyCents: 4500 } };
    expect(validateNegotiation(dec({ reply: "$1,234.56" }), big)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "US$ 1.234,56" }), { ...big, lang: "es" })).toMatchObject({ ok: true });
    const thousand = { ...usd, list: { setupCents: 123400, monthlyCents: 4500 } };
    expect(validateNegotiation(dec({ reply: "$1,234" }), thousand)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "US$ 1.234" }), { ...thousand, lang: "es" })).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "$1.234" }), thousand)).toMatchObject({ ok: false });
    // Two final digits are always cents, whatever the language.
    expect(validateNegotiation(dec({ reply: "US$ 450.00" }), { ...usd, lang: "es" })).toMatchObject({ ok: true });
  });

  it("reconhece € e euros", () => {
    const eur = { ...usd, currency: "EUR" as const, lang: "pt-PT" as const };
    expect(validateNegotiation(dec({ reply: "Fica €450 e 45 € por mês" }), eur)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "São 450 euros" }), eur)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "São 400 euros" }), eur)).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
  });

  it("valor em outra moeda escala", () => {
    expect(validateNegotiation(dec({ reply: "Fica R$ 450,00" }), usd)).toEqual({ ok: false, escalate: "Valor em outra moeda na resposta" });
    expect(validateNegotiation(dec({ reply: "It's €450" }), usd)).toEqual({ ok: false, escalate: "Valor em outra moeda na resposta" });
    expect(validateNegotiation(dec({ reply: "Son 450 pesos" }), { ...usd, lang: "es" })).toEqual({ ok: false, escalate: "Valor em outra moeda na resposta" });
    const brl = { ...usd, currency: "BRL" as const, lang: "pt-BR" as const };
    expect(validateNegotiation(dec({ reply: "Fica US$ 450" }), brl)).toEqual({ ok: false, escalate: "Valor em outra moeda na resposta" });
    expect(validateNegotiation(dec({ reply: "Fica $450" }), brl)).toEqual({ ok: false, escalate: "Valor em outra moeda na resposta" });
  });

  it("marcadores de moeda comuns não passam batido (fix I1)", () => {
    const es = { ...usd, list: { setupCents: 29900, monthlyCents: 2900 }, lang: "es" as const };
    for (const reply of [
      "U$S 100", "u$s100", "USD$ 100", "100 dólar", "100 dolar", "100 dls", "100 dlls", "＄100", "MX$100", "MXN 100",
      "100 MXN", "COP 100.000", "ARS 100", "CLP 100", "S/ 100", "100 soles", "£100",
    ]) {
      expect(validateNegotiation(dec({ reply }), es), reply).toMatchObject({ ok: false });
    }
    expect(validateNegotiation(dec({ reply: "U$S 299 y U$D 29" }), es)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "USD$ 299 o 299 dls" }), es)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "MX$299" }), es)).toEqual({ ok: false, escalate: "Valor em outra moeda na resposta" });
    expect(validateNegotiation(dec({ reply: "S/ 299" }), es)).toEqual({ ok: false, escalate: "Valor em outra moeda na resposta" });
  });

  it("R$ em qualquer caixa e RS contam como reais", () => {
    const brl = { list: { setupCents: 49700, monthlyCents: 4900 }, maxDiscountPct: 10, currentOffer: null };
    expect(validateNegotiation(dec({ reply: "Fica r$ 497,00" }), brl)).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Fica r$ 400,00" }), brl)).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "Fica RS 400" }), brl)).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "Fica R$ 299" }), { ...usd, lang: "es" })).toEqual({ ok: false, escalate: "Valor em outra moeda na resposta" });
  });

  it("$ sozinho escala para lead hispânico e passa para lead em inglês (fix I2)", () => {
    const list = { setupCents: 29900, monthlyCents: 2900 };
    expect(validateNegotiation(dec({ reply: "Son $299" }), { ...usd, list, lang: "es" })).toEqual({ ok: false, escalate: "Valor com $ sem indicar a moeda" });
    expect(validateNegotiation(dec({ reply: "Son US$ 299" }), { ...usd, list, lang: "es" })).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "It's $299" }), { ...usd, list })).toMatchObject({ ok: true });
  });

  it("descuento, discount e % fora de uma oferta escalam", () => {
    expect(validateNegotiation(dec({ reply: "Te puedo dar un descuento" }), { ...usd, lang: "es" })).toEqual({ ok: false, escalate: "Desconto fora de uma oferta" });
    expect(validateNegotiation(dec({ reply: "I can give you a discount" }), usd)).toEqual({ ok: false, escalate: "Desconto fora de uma oferta" });
    expect(validateNegotiation(dec({ reply: "10% off today" }), usd)).toEqual({ ok: false, escalate: "Desconto fora de uma oferta" });
    expect(
      validateNegotiation(dec({ reply: "With a 10% discount it's $405 + $40.50", action: "offer", offerSetupCents: 40500, offerMonthlyCents: 4050 }), usd),
    ).toMatchObject({ ok: true });
  });

  it("prazos e garantias em espanhol e inglês escalam", () => {
    expect(validateNegotiation(dec({ reply: "Listo en 2 días" }), { ...usd, lang: "es" })).toEqual({ ok: false, escalate: "Promessa de prazo/garantia" });
    expect(validateNegotiation(dec({ reply: "Ready in 3 days" }), usd)).toEqual({ ok: false, escalate: "Promessa de prazo/garantia" });
    expect(validateNegotiation(dec({ reply: "Money-back guarantee" }), usd)).toEqual({ ok: false, escalate: "Promessa de prazo/garantia" });
  });
});

/* ------------------------------ Negociador ------------------------------ */

let calls: { system: string; user: string }[] = [];
let decision: Partial<NegotiationDecision> = {};

const llmFetch = (async (_url: RequestInfo | URL, init: RequestInit = {}) => {
  const body = JSON.parse(String(init.body));
  const system: string = body.messages[0].content;
  const user: string = body.messages[1].content;
  calls.push({ system, user });
  const content = system.includes("Negociador") ? dec(decision) : { summary: "Resumo", price: null, requests: [], nextStep: "Ligar" };
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } }));
}) as typeof fetch;

/** An AI_ACTIVE conversation with a lead from `country` and one inbound message. */
async function negotiationSetup(country: MarketId, phone: string) {
  const d = defaultAgentSettings();
  await db
    .update(organizations)
    .set({ settings: { ...defaultOrgSettings(), agents: { ...d, enabled: true, negotiator: { ...d.negotiator, on: true }, closer: { on: true } } } })
    .where(eq(organizations.id, orgId));
  const [inst] = await db.insert(whatsappInstances).values({ orgId, name: "mundo-main", label: "P", status: "open", webhookToken: "tok-" + "m".repeat(30) }).returning();
  const [b] = await db.insert(businesses).values({ orgId, name: "Acme", normalizedName: "acme", phoneE164: phone, city: "Miami", segment: "barbearia", country }).returning();
  const [l] = await db.insert(leads).values({ orgId, businessId: b!.id, score: 80, stage: "interested" }).returning();
  const [c] = await db
    .insert(conversations)
    .values({ orgId, leadId: l!.id, instanceId: inst!.id, remoteJid: `${phone}@s.whatsapp.net`, phoneE164: phone, lastInboundAt: new Date() })
    .returning();
  const [m] = await db.insert(messages).values({ orgId, conversationId: c!.id, direction: "in", author: "lead", kind: "inbound", body: "how much?", status: "received" }).returning();
  aiOn();
  calls = [];
  return { leadId: l!.id, conversationId: c!.id, messageId: m!.id };
}

const negotiatorCalls = () => calls.filter((c) => c.system.includes("Negociador"));
const aiMsgs = () => db.select().from(messages).where(and(eq(messages.orgId, orgId), eq(messages.author, "ai")));
const convState = async (id: string) => (await db.select().from(conversations).where(eq(conversations.id, id)))[0]!.state;

describe("Negociador na moeda do lead (Review Focus 4)", () => {
  it("lead US só com produto em reais usa o preço padrão em dólar", async () => {
    await db.insert(products).values({ orgId, name: "Site", description: "Site completo", features: [], setupPriceCents: 50000, monthlyPriceCents: 5000 });
    const s = await negotiationSetup("US", "13055550123");
    decision = { action: "offer", reply: "I can do $269.10 to set up and $26.10/month.", offerSetupCents: 26910, offerMonthlyCents: 2610 };
    await negotiate(orgId, s.conversationId, s.messageId, { fetchImpl: llmFetch });
    const user = negotiatorCalls()[0]!.user;
    expect(user).toContain("$299.00");
    expect(user).toContain("$29.00");
    expect(user).not.toContain("R$");
    const ps = await db.select().from(proposals).where(eq(proposals.orgId, orgId));
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ setupPriceCents: 26910, monthlyPriceCents: 2610, currency: "USD" });
    const [usdProduct] = await db.select().from(products).where(and(eq(products.orgId, orgId), eq(products.currency, "USD")));
    expect(usdProduct).toMatchObject({ name: "Site profissional", setupPriceCents: 29900, monthlyPriceCents: 2900, active: true });
    expect(ps[0]!.productId).toBe(usdProduct!.id);
    expect(await aiMsgs()).toHaveLength(1);
    const [offerLog] = await db.select().from(agentActions).where(and(eq(agentActions.orgId, orgId), eq(agentActions.type, "offer")));
    expect(offerLog!.message).toContain("US$");
  });

  it("lead US sem nenhum produto também usa o preço padrão; ofertas seguidas não duplicam o produto", async () => {
    const s = await negotiationSetup("US", "13055550123");
    decision = { action: "offer", reply: "It's $299 + $29/month.", offerSetupCents: 29900, offerMonthlyCents: 2900 };
    await negotiate(orgId, s.conversationId, s.messageId, { fetchImpl: llmFetch });
    expect(negotiatorCalls()[0]!.user).toContain("Site profissional");
    const [m2] = await db.insert(messages).values({ orgId, conversationId: s.conversationId, direction: "in", author: "lead", kind: "inbound", body: "ok?", status: "received" }).returning();
    decision = { action: "offer", reply: "It's $269.10 + $26.10/month.", offerSetupCents: 26910, offerMonthlyCents: 2610 };
    await negotiate(orgId, s.conversationId, m2!.id, { fetchImpl: llmFetch });
    expect(await db.select().from(products).where(eq(products.orgId, orgId))).toHaveLength(1);
    expect(await db.select().from(proposals).where(eq(proposals.orgId, orgId))).toHaveLength(2);
  });

  it("com produto em dólar, \"$450\" é enviado e \"$300\" escala", async () => {
    await db.insert(products).values({ orgId, name: "Site", description: "Site", features: [], setupPriceCents: 50000, monthlyPriceCents: 5000 });
    await upsertProduct(orgId, { name: "Website", description: "Full site", features: [], setupPriceCents: 45000, monthlyPriceCents: 4500, currency: "USD" });
    const s = await negotiationSetup("US", "13055550123");
    decision = { reply: "It's $450 to set up" };
    await negotiate(orgId, s.conversationId, s.messageId, { fetchImpl: llmFetch });
    expect(negotiatorCalls()[0]!.user).toContain("$450.00");
    const sent = await aiMsgs();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toBe("It's $450 to set up");

    const [m2] = await db.insert(messages).values({ orgId, conversationId: s.conversationId, direction: "in", author: "lead", kind: "inbound", body: "cheaper?", status: "received" }).returning();
    decision = { reply: "I can do $300" };
    await negotiate(orgId, s.conversationId, m2!.id, { fetchImpl: llmFetch });
    expect(await aiMsgs()).toHaveLength(1);
    expect(await convState(s.conversationId)).toBe("HUMAN_REQUESTED");
  });

  it("prompt do Negociador para lead MX manda responder em espanhol (Review Focus 3)", async () => {
    await db.insert(products).values({ orgId, name: "Site", description: "Site", features: [], setupPriceCents: 50000, monthlyPriceCents: 5000 });
    const s = await negotiationSetup("MX", "525512345678");
    decision = { reply: "¡Hola! Con gusto te ayudo." };
    await negotiate(orgId, s.conversationId, s.messageId, { fetchImpl: llmFetch });
    const sys = negotiatorCalls()[0]!.system;
    expect(sys).toMatch(/responda .*espanhol/i);
    expect(sys).not.toContain("cordialidade, em português do Brasil");
    expect(sys).toContain("Escreva sempre US$, nunca só $");
    expect(sys).not.toContain("US$ ou $");
  });

  it("Fechamento: resumo em pt-BR com preço na moeda da proposta e idioma da conversa", async () => {
    await db.insert(products).values({ orgId, name: "Site", description: "Site", features: [], setupPriceCents: 50000, monthlyPriceCents: 5000 });
    const s = await negotiationSetup("MX", "525512345678");
    decision = { action: "offer", reply: "Te lo dejo en US$ 299 y US$ 29 al mes.", offerSetupCents: 29900, offerMonthlyCents: 2900 };
    await negotiate(orgId, s.conversationId, s.messageId, { fetchImpl: llmFetch });
    expect((await db.select().from(proposals).where(eq(proposals.orgId, orgId)))[0]!.currency).toBe("USD");

    const { runCloser } = await import("@/server/agents/closer");
    calls = [];
    const brief = await runCloser(orgId, s.conversationId, "Cliente quer fechar", { fetchImpl: llmFetch });
    expect(brief!.summary).toContain("Conversa em espanhol");
    const closeCall = calls.find((c) => !c.system.includes("Negociador"))!;
    expect(closeCall.user).toContain("US$");
    expect(closeCall.user).not.toContain("R$");
  });
});

describe("upsertProduct por moeda", () => {
  it("mantém um produto ativo por moeda", async () => {
    await upsertProduct(orgId, { name: "Site", description: "a", features: [], setupPriceCents: 100, monthlyPriceCents: 10 });
    await upsertProduct(orgId, { name: "Website", description: "b", features: [], setupPriceCents: 200, monthlyPriceCents: 20, currency: "USD" });
    await upsertProduct(orgId, { name: "Website 2", description: "c", features: [], setupPriceCents: 300, monthlyPriceCents: 30, currency: "USD" });
    const rows = await db.select().from(products).where(eq(products.orgId, orgId));
    expect(rows.map((r) => [r.currency, r.name, r.setupPriceCents]).sort()).toEqual([
      ["BRL", "Site", 100],
      ["USD", "Website 2", 300],
    ]);
  });
});
