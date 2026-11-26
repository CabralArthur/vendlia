import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, organizations, businesses, leads, contactPoints, suppressionList, whatsappInstances, conversations, messages, products, proposals, providerEvents, websites, agentActions } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { resetEnvCache } from "@/server/env";
import { redis } from "@/server/redis";
import { queue, QUEUES } from "@/server/queue";
import { transition } from "@/server/handoff";
import { classifyByRules } from "@/server/ai/classify";
import { generateSiteForLead } from "@/server/sites/service";
import { intakeEvolutionWebhook, processProviderEvent, sendQueuedMessage } from "@/server/whatsapp/service";
import { negotiate, validateNegotiation, type NegotiationDecision } from "@/server/agents/negotiator";
import { EvolutionClient } from "@/server/whatsapp/evolution";
import { resetDb, stubFetch } from "./../helpers";

const LIST = { setupCents: 50000, monthlyCents: 5000 };
const ctx = (currentOffer: { setupCents: number; monthlyCents: number } | null = null) => ({ list: LIST, maxDiscountPct: 10, currentOffer });
const dec = (p: Partial<NegotiationDecision>): NegotiationDecision => ({ reply: "Combinado!", action: "reply", reason: "teste", ...p });

describe("validateNegotiation", () => {
  it("aceita oferta no piso de 10%", () => {
    expect(validateNegotiation(dec({ action: "offer", offerSetupCents: 45000, offerMonthlyCents: 4500 }), ctx())).toMatchObject({ ok: true });
  });
  it("recusa oferta abaixo do piso ou acima da tabela", () => {
    expect(validateNegotiation(dec({ action: "offer", offerSetupCents: 44999, offerMonthlyCents: 4500 }), ctx())).toEqual({ ok: false, escalate: "Preço fora da faixa" });
    expect(validateNegotiation(dec({ action: "offer", offerSetupCents: 50001, offerMonthlyCents: 5000 }), ctx())).toEqual({ ok: false, escalate: "Preço fora da faixa" });
    expect(validateNegotiation(dec({ action: "offer", offerSetupCents: 45000 }), ctx())).toEqual({ ok: false, escalate: "Preço fora da faixa" });
  });
  it("oferta sem produto escala", () => {
    expect(validateNegotiation(dec({ action: "offer", offerSetupCents: 45000, offerMonthlyCents: 4500 }), { ...ctx(), list: null })).toEqual({
      ok: false,
      escalate: "Sem produto cadastrado",
    });
  });
  it("valor em R$ não autorizado no texto escala", () => {
    expect(validateNegotiation(dec({ reply: "Fica R$ 400,00" }), ctx())).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
  });
  it("valores de tabela, oferta atual e oferta desta decisão são aceitos no texto", () => {
    expect(validateNegotiation(dec({ reply: "Sai por R$ 500,00 e R$ 50,00/mês" }), ctx())).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Mantemos R$ 470" }), ctx({ setupCents: 47000, monthlyCents: 5000 }))).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Faço por R$\u00a0450,00 + R$ 45,00", action: "offer", offerSetupCents: 45000, offerMonthlyCents: 4500 }), ctx())).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Fica R$ 1.234,56" }), { ...ctx(), list: { setupCents: 123456, monthlyCents: 5000 } })).toMatchObject({ ok: true });
  });
  it("valor por extenso em reais ou com espaços extras também é checado", () => {
    expect(validateNegotiation(dec({ reply: "Faço por 350 reais" }), ctx())).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "Fica R$  400,00" }), ctx())).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "Sai por 500 reais" }), ctx())).toMatchObject({ ok: true });
  });
  it("desconto fora de uma oferta escala", () => {
    expect(validateNegotiation(dec({ reply: "Te dou 40% de desconto" }), ctx())).toEqual({ ok: false, escalate: "Desconto fora de uma oferta" });
    expect(validateNegotiation(dec({ reply: "Posso ver um desconto" }), ctx())).toEqual({ ok: false, escalate: "Desconto fora de uma oferta" });
    expect(validateNegotiation(dec({ action: "edit_site", edits: { tagline: "10% off" } }), ctx())).toEqual({ ok: false, escalate: "Desconto fora de uma oferta" });
    expect(
      validateNegotiation(dec({ reply: "Com 10% de desconto fica R$ 450,00 + R$ 45,00", action: "offer", offerSetupCents: 45000, offerMonthlyCents: 4500 }), ctx()),
    ).toMatchObject({ ok: true });
  });
  it("promessa de prazo ou garantia escala", () => {
    expect(validateNegotiation(dec({ reply: "Entrego em 2 dias" }), ctx())).toEqual({ ok: false, escalate: "Promessa de prazo/garantia" });
    expect(validateNegotiation(dec({ reply: "Tem garantia total" }), ctx())).toEqual({ ok: false, escalate: "Promessa de prazo/garantia" });
  });
  it("textos do site passam pelas mesmas regras", () => {
    expect(validateNegotiation(dec({ action: "edit_site", edits: { tagline: "Sites a partir de R$ 99,00" } }), ctx())).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ action: "edit_site", edits: { about: "Atendimento em 24 horas" } }), ctx())).toEqual({ ok: false, escalate: "Promessa de prazo/garantia" });
    expect(validateNegotiation(dec({ action: "edit_site", edits: { heroSubtitle: "Satisfação garantida" } }), ctx())).toEqual({ ok: false, escalate: "Promessa de prazo/garantia" });
    expect(validateNegotiation(dec({ action: "edit_site", edits: { heroTitle: "Corte por R$ 500,00" } }), ctx())).toMatchObject({ ok: true });
  });
  it("número sem moeda perto de palavra de preço também é checado", () => {
    for (const reply of ["Faço por 397 à vista", "Dá pra fazer em 2x de 248,50", "Fica 397 no total", "Sai por 300"]) {
      expect(validateNegotiation(dec({ reply }), ctx()), reply).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    }
    expect(validateNegotiation(dec({ reply: "Faço por 500 à vista" }), ctx())).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Temos 3 modelos e 12 cores" }), ctx())).toMatchObject({ ok: true });
  });
  it("sufixos e siglas de moeda e gírias contam como valor", () => {
    for (const reply of ["Fica BRL 397", "Fica 397 R$", "São 397 contos", "Fica R$ ３９７"]) {
      expect(validateNegotiation(dec({ reply }), ctx()), reply).toMatchObject({ ok: false });
    }
    expect(validateNegotiation(dec({ reply: "Fica BRL 500" }), ctx())).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Fica 500 R$" }), ctx())).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "Fica R$ ５００" }), ctx())).toMatchObject({ ok: true });
    const usd = { ...ctx(), list: { setupCents: 29900, monthlyCents: 2900 }, currency: "USD" as const, lang: "en" as const };
    for (const reply of ["It's 300$", "Just 300 bucks", "Only 300 USD"]) {
      expect(validateNegotiation(dec({ reply }), usd), reply).toMatchObject({ ok: false });
    }
    expect(validateNegotiation(dec({ reply: "Son 300 pavos" }), { ...usd, lang: "es" as const })).toMatchObject({ ok: false });
  });
  it("valor por extenso escala", () => {
    expect(validateNegotiation(dec({ reply: "Faço por quatrocentos reais" }), ctx())).toMatchObject({ ok: false });
    expect(validateNegotiation(dec({ reply: "Fica quatrocentos e noventa e sete reais" }), ctx())).toMatchObject({ ok: false });
    expect(validateNegotiation(dec({ reply: "Son trescientos dólares" }), { ...ctx(), currency: "USD" as const, lang: "es" as const })).toMatchObject({ ok: false });
    expect(validateNegotiation(dec({ reply: "Os valores são em reais" }), ctx())).toMatchObject({ ok: true });
  });
  it("cada valor casa com o seu papel: implantação ou mensalidade", () => {
    expect(validateNegotiation(dec({ reply: "R$ 50 o site completo" }), ctx())).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "Fica R$ 50 + R$ 500/mês" }), ctx())).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "A mensalidade é R$ 500" }), ctx())).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "Fica R$ 500 + R$ 50/mês" }), ctx())).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "A mensalidade fica R$ 50 e a implantação R$ 500" }), ctx())).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ reply: "R$ 500 o site completo" }), ctx())).toMatchObject({ ok: true });
  });
  it("lista de preços com rótulos: o marcador mais perto vale, sem atravessar . , | : ou quebra de linha", () => {
    const c = { ...ctx(), list: { setupCents: 49700, monthlyCents: 4900 } };
    for (const reply of [
      "Valor de implantação: R$ 497. Mensal: R$ 49.",
      "Setup: R$ 497 | Mensal: R$ 49",
      "O site é R$ 497, mensal de R$ 49",
      "Implantação R$ 497\nMensal R$ 49",
      "Sem mensal, implantação R$ 497",
    ]) {
      expect(validateNegotiation(dec({ reply }), c), reply).toMatchObject({ ok: true });
    }
    expect(validateNegotiation(dec({ reply: "R$ 49 o site completo" }), c)).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
    expect(validateNegotiation(dec({ reply: "Valor de implantação: R$ 49. Mensal: R$ 497." }), c)).toEqual({ ok: false, escalate: "Valor não autorizado na resposta" });
  });
  it("grátis, metade e equivalentes escalam", () => {
    for (const reply of ["O primeiro mês é grátis", "Faço de graça", "Faço pela metade do preço", "First month free", "Half price today", "El primer mes gratis", "Sin costo la instalación"]) {
      expect(validateNegotiation(dec({ reply }), ctx()), reply).toMatchObject({ ok: false });
      expect(validateNegotiation(dec({ reply, action: "offer", offerSetupCents: 45000, offerMonthlyCents: 4500 }), ctx()), reply).toMatchObject({ ok: false });
    }
    expect(validateNegotiation(dec({ reply: "Feel free to ask anything!" }), { ...ctx(), currency: "USD" as const, lang: "en" as const })).toMatchObject({ ok: true });
  });
  it("desconto máximo fora de 0–90% é limitado", () => {
    expect(validateNegotiation(dec({ action: "offer", offerSetupCents: 0, offerMonthlyCents: 0 }), { ...ctx(), maxDiscountPct: 150 })).toEqual({ ok: false, escalate: "Preço fora da faixa" });
    expect(validateNegotiation(dec({ action: "offer", offerSetupCents: 5000, offerMonthlyCents: 500 }), { ...ctx(), maxDiscountPct: 90 })).toMatchObject({ ok: true });
    expect(validateNegotiation(dec({ action: "offer", offerSetupCents: 50000, offerMonthlyCents: 5000 }), { ...ctx(), maxDiscountPct: -20 })).toMatchObject({ ok: true });
  });
  it("cor inválida é removida sem escalar", () => {
    const r = validateNegotiation(dec({ action: "edit_site", edits: { accent: "red", tagline: "Nova" } }), ctx());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.decision.edits).toEqual({ tagline: "Nova" });
  });
});

/* ------------------------------ Integração ------------------------------ */

const PHONE = "5581999990001";
const TOKEN = "tok-" + "n".repeat(30);
let orgId: string;
let leadId: string;
let productId: string;
let seq = 0;

type Llm = { decision?: Partial<NegotiationDecision>; status?: number; intents?: Record<string, "no_reply"> };
let llm: Llm = {};
let prompts: string[] = [];

/** Fake OpenRouter: classification by rules, the configured negotiation decision, and a closing brief. */
const llmFetch = (async (_url: RequestInfo | URL, init: RequestInit = {}) => {
  const body = JSON.parse(String(init.body));
  const system: string = body.messages[0].content;
  const user: string = body.messages[1].content;
  let content: unknown;
  if (system.startsWith("Você classifica")) {
    const last = user.match(/<ultima_mensagem>\n([\s\S]*)\n<\/ultima_mensagem>/)![1]!;
    const { model: _m, ...c } = classifyByRules(last);
    const forced = llm.intents?.[last];
    content = forced ? { ...c, intent: forced, handoffRequired: false, confidence: 0.9 } : c;
  } else if (system.includes("Negociador")) {
    prompts.push(user);
    if (llm.status) return new Response("erro", { status: llm.status });
    content = dec(llm.decision ?? { reply: "Oi! O site custa R$ 500,00 de implantação." });
  } else {
    content = { summary: "Resumo", price: null, requests: [], nextStep: "Ligar" };
  }
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } }));
}) as typeof fetch;

function upsert(text: string) {
  return {
    event: "messages.upsert",
    instance: "neg-main",
    date_time: new Date().toISOString(),
    data: { key: { remoteJid: `${PHONE}@s.whatsapp.net`, fromMe: false, id: `IN${++seq}` }, pushName: "Zé", message: { conversation: text }, messageType: "conversation", messageTimestamp: Date.now() / 1000 },
  };
}

/** Delivers one inbound message and returns its row. */
async function deliver(text: string) {
  const r = await intakeEvolutionWebhook(TOKEN, upsert(text) as never);
  expect(r.body).toBe("ok");
  for (const e of await db.select().from(providerEvents)) if (!e.processedAt) await processProviderEvent(e.id, { fetchImpl: llmFetch });
  const [m] = await db.select().from(messages).where(and(eq(messages.orgId, orgId), eq(messages.providerMessageId, `IN${seq}`)));
  return m!;
}

async function conv() {
  const [c] = await db.select().from(conversations).where(eq(conversations.orgId, orgId));
  return c!;
}
const aiMsgs = () => db.select().from(messages).where(and(eq(messages.orgId, orgId), eq(messages.author, "ai")));
const job = (id: string) => queue(QUEUES.agents).getJob(id);

async function setup(negotiatorOn: boolean) {
  await resetDb();
  process.env.LLM_PROVIDER = "none";
  delete process.env.OPENROUTER_API_KEY;
  resetEnvCache();
  const d = defaultAgentSettings();
  const agents = { ...d, enabled: true, negotiator: { ...d.negotiator, on: negotiatorOn } };
  const [o] = await db.insert(organizations).values({ name: "Nego", slug: "nego", unlimited: true, settings: { ...defaultOrgSettings(), agents } }).returning();
  orgId = o!.id;
  await db.insert(whatsappInstances).values({ orgId, name: "neg-main", label: "P", status: "open", webhookToken: TOKEN, warmupStartedAt: new Date("2026-01-01") });
  const [b] = await db.insert(businesses).values({ orgId, name: "Alfa", normalizedName: "alfa", phoneE164: PHONE, city: "Recife", segment: "barbearia" }).returning();
  await db.insert(contactPoints).values({ orgId, businessId: b!.id, channel: "whatsapp", value: PHONE, waExists: true, permission: "opt_in" });
  const [l] = await db.insert(leads).values({ orgId, businessId: b!.id, score: 80 }).returning();
  leadId = l!.id;
  await generateSiteForLead(orgId, leadId);
  await db.update(leads).set({ stage: "contacted" }).where(eq(leads.id, leadId));
  const [p] = await db.insert(products).values({ orgId, name: "Site", description: "Site completo", features: ["Domínio"], setupPriceCents: 50000, monthlyPriceCents: 5000 }).returning();
  productId = p!.id;
  process.env.LLM_PROVIDER = "openrouter";
  process.env.OPENROUTER_API_KEY = "k";
  resetEnvCache();
  llm = {};
  prompts = [];
}

afterEach(() => {
  process.env.LLM_PROVIDER = "none";
  delete process.env.OPENROUTER_API_KEY;
  resetEnvCache();
  vi.restoreAllMocks();
});

describe("Negociador ligado", () => {
  beforeEach(() => setup(true));

  it("pergunta de preço vira job atrasado e a conversa segue com a IA", async () => {
    const m = await deliver("quanto custa?");
    const j = await job(`neg-${m.id}`);
    expect(j?.name).toBe("negotiate");
    expect(j?.opts.delay).toBe(20_000);
    expect((await conv()).state).toBe("AI_ACTIVE");
    expect(await db.select().from(messages).where(eq(messages.kind, "holding"))).toHaveLength(0);
    const [l] = await db.select().from(leads).where(eq(leads.id, leadId));
    expect(l!.stage).toBe("interested");
  });

  it("três mensagens seguidas geram uma só resposta que considera as três (Review Focus 1)", async () => {
    const ms = [await deliver("quanto custa?"), await deliver("tem desconto?"), await deliver("e como funciona?")];
    const c = await conv();
    for (const m of ms) await negotiate(orgId, c.id, m.id, { fetchImpl: llmFetch });
    const ai = await aiMsgs();
    expect(ai).toHaveLength(1);
    expect(ai[0]!.status).toBe("queued");
    expect(prompts).toHaveLength(1);
    for (const t of ["quanto custa?", "tem desconto?", "e como funciona?"]) expect(prompts[0]).toContain(t);
    const acts = await db.select().from(agentActions).where(eq(agentActions.orgId, orgId));
    expect(acts.map((a) => a.type)).toEqual(["reply"]);
    expect(acts[0]!.conversationId).toBe(c.id);
    expect(acts[0]!.leadId).toBe(leadId);
  });

  it("oferta dentro da faixa cria proposta e avança o lead", async () => {
    llm.decision = { action: "offer", reply: "Consigo fazer por R$ 450,00 e R$ 45,00 por mês.", offerSetupCents: 45000, offerMonthlyCents: 4500 };
    const m = await deliver("tem desconto?");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch });
    const ps = await db.select().from(proposals).where(eq(proposals.orgId, orgId));
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ productId, setupPriceCents: 45000, monthlyPriceCents: 4500, status: "sent" });
    const [l] = await db.select().from(leads).where(eq(leads.id, leadId));
    expect(l!.stage).toBe("proposal_sent");
    expect(await aiMsgs()).toHaveLength(1);
  });

  it("ajuste do site salva nova versão e manda o link da prévia", async () => {
    llm.decision = { action: "edit_site", reply: "Pronto, mudei a cor!", edits: { accent: "#112233", instagram: "@alfa" } };
    const m = await deliver("pode mudar a cor?");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch });
    const [w] = await db.select().from(websites).where(eq(websites.leadId, leadId));
    expect(w!.accent).toBe("#112233");
    expect(w!.content.contact.instagram).toBe("@alfa");
    expect(w!.version).toBe(2);
    const [ai] = await aiMsgs();
    expect(ai!.body).toContain(`/s/${w!.slug}?k=${w!.previewToken}`);
  });

  it("humano assumiu antes do job: nenhuma resposta da IA (Review Focus 2)", async () => {
    const m = await deliver("quanto custa?");
    const c = await conv();
    await transition(orgId, c.id, "HUMAN_ACTIVE", "teste");
    await negotiate(orgId, c.id, m.id, { fetchImpl: llmFetch });
    expect(await aiMsgs()).toHaveLength(0);
    expect(prompts).toHaveLength(0);
  });

  it("SAIR cancela a resposta pendente da IA e não cria job novo (Review Focus 3)", async () => {
    const m = await deliver("quanto custa?");
    const c = await conv();
    await negotiate(orgId, c.id, m.id, { fetchImpl: llmFetch });
    expect((await aiMsgs())[0]!.status).toBe("queued");
    const stop = await deliver("SAIR");
    expect((await aiMsgs())[0]!.status).toBe("canceled");
    expect(await job(`neg-${stop.id}`)).toBeUndefined();
    expect((await conv()).state).toBe("RESOLVED");
  });

  it("preço inventado no texto não é enviado e vai para o Fechamento (Review Focus 4)", async () => {
    llm.decision = { reply: "Faço por R$ 100,00" };
    const m = await deliver("tem desconto?");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch });
    expect(await aiMsgs()).toHaveLength(0);
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
    const acts = await db.select().from(agentActions).where(and(eq(agentActions.orgId, orgId), eq(agentActions.type, "escalate")));
    expect(acts[0]!.message).toContain("Valor não autorizado na resposta");
  });

  it("cliente quer fechar: a resposta sai antes do handoff para o Fechamento", async () => {
    llm.decision = { action: "close", reply: "Perfeito! Vou te passar para o responsável finalizar.", reason: "Cliente aceitou" };
    const evo = stubFetch({ "POST /message/sendText/.*": () => ({ key: { id: "OUT1", remoteJid: `${PHONE}@s.whatsapp.net`, fromMe: true }, status: "PENDING" }) });
    const m = await deliver("tem desconto?");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch, client: new EvolutionClient("http://evolution.test", "k", evo.fetch) });
    const ai = await aiMsgs();
    expect(ai).toHaveLength(1);
    expect(ai[0]!.status).toBe("sent");
    expect(evo.calls).toHaveLength(1);
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });

  it("IA fora do ar escala para o humano", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    llm.status = 500;
    const m = await deliver("quanto custa?");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch });
    expect(await aiMsgs()).toHaveLength(0);
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });

  it("limite diário de respostas escala sem chamar a IA", async () => {
    const m = await deliver("quanto custa?");
    const c = await conv();
    const max = defaultAgentSettings().negotiator.maxRepliesPerDay;
    for (let i = 0; i < max; i++) await db.insert(messages).values({ orgId, conversationId: c.id, direction: "out", author: "ai", kind: "reply", body: "oi", status: "sent", createdAt: new Date(m.createdAt.getTime() - 1000) });
    await negotiate(orgId, c.id, m.id, { fetchImpl: llmFetch });
    expect(prompts).toHaveLength(0);
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });

  it("mensagem nova sem job (ex.: \"ok obrigado\") não deixa o lead sem resposta", async () => {
    llm.intents = { "ok obrigado": "no_reply" };
    const first = await deliver("quanto custa?");
    const second = await deliver("ok obrigado");
    expect(await job(`neg-${second.id}`)).toBeUndefined();
    const c = await conv();
    expect(c.state).toBe("AI_ACTIVE");
    await negotiate(orgId, c.id, first.id, { fetchImpl: llmFetch });
    const ai = await aiMsgs();
    expect(ai).toHaveLength(1);
    expect(prompts[0]).toContain("quanto custa?");
    expect(prompts[0]).toContain("ok obrigado");
  });

  it("produto em reais cadastrado vale mais que o preço padrão", async () => {
    // R$ 500,00 is above the default R$ 497,00: only the org's own product allows it.
    llm.decision = { action: "offer", reply: "Fica R$ 500,00 e R$ 50,00 por mês.", offerSetupCents: 50000, offerMonthlyCents: 5000 };
    const m = await deliver("tem desconto?");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch });
    const ps = await db.select().from(proposals).where(eq(proposals.orgId, orgId));
    expect(ps[0]).toMatchObject({ productId, setupPriceCents: 50000, currency: "BRL" });
    expect(prompts[0]).toContain("implantação R$\u00a0500,00");
    expect(await db.select().from(products).where(eq(products.orgId, orgId))).toHaveLength(1);
  });

  it("sem produto cadastrado usa o preço padrão em reais (R$ 497 + R$ 49/mês)", async () => {
    await db.delete(products).where(eq(products.orgId, orgId));
    llm.decision = { action: "offer", reply: "Consigo R$ 447,30 e R$ 44,10 por mês.", offerSetupCents: 44730, offerMonthlyCents: 4410 };
    const m = await deliver("tem desconto?");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch });
    expect(prompts[0]).toContain("implantação R$\u00a0497,00, mensalidade R$\u00a049,00");
    const [p] = await db.select().from(products).where(eq(products.orgId, orgId));
    expect(p).toMatchObject({ name: "Site profissional", description: "Site profissional com domínio, hospedagem e suporte.", features: [], currency: "BRL", setupPriceCents: 49700, monthlyPriceCents: 4900 });
    const ps = await db.select().from(proposals).where(eq(proposals.orgId, orgId));
    expect(ps[0]).toMatchObject({ productId: p!.id, setupPriceCents: 44730, monthlyPriceCents: 4410, currency: "BRL" });
  });

  it("nova oferta cancela a anterior", async () => {
    llm.decision = { action: "offer", reply: "Fica R$ 480,00.", offerSetupCents: 48000, offerMonthlyCents: 5000 };
    const m1 = await deliver("tem desconto?");
    await negotiate(orgId, (await conv()).id, m1.id, { fetchImpl: llmFetch });
    llm.decision = { action: "offer", reply: "Consigo R$ 450,00.", offerSetupCents: 45000, offerMonthlyCents: 4500 };
    const m2 = await deliver("faz por menos?");
    await negotiate(orgId, (await conv()).id, m2.id, { fetchImpl: llmFetch });
    const ps = await db.select().from(proposals).where(eq(proposals.orgId, orgId));
    expect(ps.map((p) => [p.setupPriceCents, p.status]).sort()).toEqual([
      [45000, "sent"],
      [48000, "canceled"],
    ]);
  });

  it("oferta não é registrada se a resposta não puder ser enfileirada", async () => {
    llm.decision = { action: "offer", reply: "Consigo R$ 450,00.", offerSetupCents: 45000, offerMonthlyCents: 4500 };
    const m = await deliver("tem desconto?");
    await db.insert(suppressionList).values({ orgId, value: PHONE, reason: "teste" });
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch });
    expect(await db.select().from(proposals).where(eq(proposals.orgId, orgId))).toHaveLength(0);
    expect(await aiMsgs()).toHaveLength(0);
  });

  it("fechamento com envio falhando registra que o cliente ficou sem resposta", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    llm.decision = { action: "close", reply: "Perfeito! Vou te passar para o responsável.", reason: "Cliente aceitou" };
    const evo = stubFetch({});
    const m = await deliver("tem desconto?");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch, client: new EvolutionClient("http://evolution.test", "k", evo.fetch) });
    const [act] = await db.select().from(agentActions).where(and(eq(agentActions.orgId, orgId), eq(agentActions.type, "escalate")));
    expect(act!.message).toContain("Cliente aceitou (resposta não enviada)");
    expect((act!.data as { delivery: string }).delivery).not.toBe("sent");
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });

  it("agentes desligados depois do enfileiramento: entrega a conversa ao humano", async () => {
    const m = await deliver("quanto custa?");
    const [o] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    await db.update(organizations).set({ settings: { ...o!.settings, agents: { ...o!.settings.agents, enabled: false } } }).where(eq(organizations.id, orgId));
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch });
    expect(await aiMsgs()).toHaveLength(0);
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });

  it("mensagem sumiu: entrega a conversa ao humano", async () => {
    await deliver("quanto custa?");
    await negotiate(orgId, (await conv()).id, "nao-existe", { fetchImpl: llmFetch });
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });

  it("ocupado na última tentativa: entrega a conversa ao humano", async () => {
    const m = await deliver("quanto custa?");
    await redis().set(`vendlia:agent:${orgId}:negotiator`, "1");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch, lastAttempt: true });
    expect(await aiMsgs()).toHaveLength(0);
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });

  it("erro fora do agente: tenta de novo e, na última tentativa, entrega ao humano", async () => {
    const m = await deliver("quanto custa?");
    await deliver("tem como mudar a cor?");
    vi.spyOn(queue(QUEUES.agents), "getJob").mockRejectedValue(new Error("Redis fora do ar"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch })).rejects.toThrow("Redis fora do ar");
    expect((await conv()).state).toBe("AI_ACTIVE");
    await negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch, lastAttempt: true });
    expect(await aiMsgs()).toHaveLength(0);
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });

  it("outra conversa negociando: o job falha para o BullMQ tentar de novo", async () => {
    const m = await deliver("quanto custa?");
    await redis().set(`vendlia:agent:${orgId}:negotiator`, "1");
    await expect(negotiate(orgId, (await conv()).id, m.id, { fetchImpl: llmFetch })).rejects.toThrow("Negociador ocupado");
    expect(await aiMsgs()).toHaveLength(0);
    expect((await conv()).state).toBe("AI_ACTIVE");
  });
});

describe("Negociador desligado", () => {
  beforeEach(() => setup(false));

  it("mantém o fluxo atual: handoff e mensagem de espera", async () => {
    const m = await deliver("quanto custa?");
    expect(await job(`neg-${m.id}`)).toBeUndefined();
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
    const holding = await db.select().from(messages).where(and(eq(messages.orgId, orgId), eq(messages.kind, "holding")));
    expect(holding).toHaveLength(1);
  });
});

describe("Mestre pausado (Review Focus 4)", () => {
  beforeEach(async () => {
    await setup(true);
    const [o] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    await db.update(organizations).set({ settings: { ...o!.settings, agents: { ...o!.settings.agents!, enabled: false } } }).where(eq(organizations.id, orgId));
  });

  it("pergunta de preço não enfileira o Negociador", async () => {
    const m = await deliver("quanto custa?");
    expect(await job(`neg-${m.id}`)).toBeUndefined();
    expect((await conv()).state).toBe("HUMAN_REQUESTED");
  });
});

describe("Fechamento ligado", () => {
  beforeEach(async () => {
    await setup(true);
    const [o] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    const agents = { ...o!.settings.agents!, closer: { on: true } };
    await db.update(organizations).set({ settings: { ...o!.settings, agents } }).where(eq(organizations.id, orgId));
  });

  it("cliente quer fechar: vai para o Fechamento e recebe a mensagem de espera", async () => {
    const m = await deliver("quero fechar");
    expect(await job(`close-${m.id}`)).toBeDefined();
    const holding = await db.select().from(messages).where(and(eq(messages.orgId, orgId), eq(messages.kind, "holding")));
    expect(holding).toHaveLength(1);
    expect(holding[0]!.status).toBe("queued");
  });
});

describe("Lead perdido pelos agentes responde", () => {
  beforeEach(() => setup(false));
  const lead = async () => (await db.select().from(leads).where(eq(leads.id, leadId)))[0]!;

  it.each(["Sem resposta", "Filtro: poucas chances"])("reabre lead perdido com motivo \"%s\"", async (lostReason) => {
    await db.update(leads).set({ stage: "lost", lostReason }).where(eq(leads.id, leadId));
    await deliver("oi, ainda dá pra ver o site?");
    const l = await lead();
    expect(l.stage).not.toBe("lost");
    expect(l.lostReason).toBeNull();
  });

  it.each([
    ["lost", "Marcado manualmente"],
    ["lost", "Descartado pelo operador"],
    ["lost", "Filtro: número na lista de supressão"],
    ["won", null],
    ["do_not_contact", null],
  ] as const)("não reabre lead em %s (%s)", async (stage, lostReason) => {
    await db.update(leads).set({ stage, lostReason }).where(eq(leads.id, leadId));
    await deliver("oi, ainda dá pra ver o site?");
    const l = await lead();
    expect(l.stage).toBe(stage);
    expect(l.lostReason).toBe(lostReason);
  });
});

describe("Recuperação na fila", () => {
  beforeEach(() => setup(false));
  const recovery = async (convId: string, createdAt: Date) =>
    (await db.insert(messages).values({ orgId, conversationId: convId, direction: "out", author: "ai", kind: "recovery", body: "Passando para saber se ficou alguma dúvida", status: "queued", createdAt }).returning())[0]!;
  const statusOf = async (id: string) => (await db.select().from(messages).where(eq(messages.id, id)))[0]!;

  it("é cancelada quando o lead responde e nunca é enviada", async () => {
    await deliver("oi");
    const c = await conv();
    const rec = await recovery(c.id, new Date());
    await deliver("vi o site, gostei");
    expect((await statusOf(rec.id)).status).toBe("canceled");
    const sendText = vi.fn();
    const out = await sendQueuedMessage(rec.id, { client: { sendText } as unknown as EvolutionClient });
    expect(out.status).toBe("skipped");
    expect(sendText).not.toHaveBeenCalled();
  });

  it("no envio, é cancelada se o lead respondeu depois de ela entrar na fila", async () => {
    await deliver("oi");
    const c = await conv();
    const rec = await recovery(c.id, new Date(Date.now() - 3600_000));
    await db.update(conversations).set({ state: "AI_ACTIVE", lastInboundAt: new Date() }).where(eq(conversations.id, c.id));
    const sendText = vi.fn();
    const out = await sendQueuedMessage(rec.id, { client: { sendText } as unknown as EvolutionClient });
    expect(out).toEqual({ status: "skipped", reason: "Lead respondeu" });
    expect((await statusOf(rec.id)).status).toBe("canceled");
    expect(sendText).not.toHaveBeenCalled();
  });
});
