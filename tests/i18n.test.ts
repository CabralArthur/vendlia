import { beforeAll, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { and, eq } from "drizzle-orm";
import { businesses, contactPoints, conversations, db, leads, memberships, messages, organizations, providerEvents, suppressionList, users, whatsappInstances, type SiteContent } from "@/server/db";
import { DEFAULT_OUTREACH_TEMPLATE, defaultOrgSettings } from "@/server/org";
import { greetingFor, segmentText, t } from "@/lib/i18n";
import { holdingText, intakeEvolutionWebhook, processProviderEvent, queueDueFollowUps, queueOutreach } from "@/server/whatsapp/service";
import { classifyByRules } from "@/server/ai/classify";
import { buildRuleContent, copyIsGrounded } from "@/server/ai/sitecopy";
import { checkDesign } from "@/server/ai/sitedesign";
import { humanHours, SiteRender } from "@/sites/render";
import { ingestCandidates } from "@/server/discovery/ingest";
import { generateSiteForLead } from "@/server/sites/service";
import type { Candidate } from "@/server/discovery/connectors";
import { SEGMENTS } from "@/server/discovery/segments";
import { resetDb } from "./helpers";

const LEGACY_PT_BR =
  "Olá, {{saudacao}}! Aqui é {{operador}}. Vi a {{empresa}} aqui em {{cidade}} e montei uma demonstração de como poderia ficar um site para vocês: {{link}}\n\nÉ só uma prévia, sem compromisso. Se quiser, te explico como funciona. Caso prefira não receber mensagens, é só responder SAIR.";

describe("dicionário", () => {
  const vars = { saudacao: "buenos días", operador: "Rafael", empresa: "Barbería Roma", cidade: "Ciudad de México", link: "https://x.test/s/roma?k=1" };

  it("abordagem em espanhol traz demostración e o link", () => {
    const text = t("es", "outreachTemplate", vars);
    expect(text).toContain("demostración");
    expect(text).toContain(vars.link);
    expect(text).toContain("BAJA");
    expect(text).not.toContain("{{");
  });

  it("pt-BR é idêntico ao texto atual", () => {
    expect(t("pt-BR", "outreachTemplate")).toBe(DEFAULT_OUTREACH_TEMPLATE);
    expect(DEFAULT_OUTREACH_TEMPLATE).toBe(LEGACY_PT_BR);
    expect(t("pt-BR", "followUp", { saudacao: "bom dia", empresa: "X", link: "L" })).toBe(
      "Oi, bom dia! Conseguiu ver a demonstração do site da X? L\n\nSe não fizer sentido agora, sem problemas — é só responder SAIR que não envio mais nada.",
    );
  });

  it("saudação pela hora local do lead", () => {
    expect([greetingFor("pt-BR", 8), greetingFor("pt-BR", 12), greetingFor("pt-BR", 18)]).toEqual(["bom dia", "boa tarde", "boa noite"]);
    expect(greetingFor("es", 9)).toBe("buenos días");
    expect(greetingFor("en", 20)).toBe("good evening");
  });

  it("pt-PT distingue o que muda em Portugal", () => {
    expect(t("pt-PT", "phone")).toBe("Telemóvel");
    expect(t("pt-PT", "outreachTemplate")).not.toBe(t("pt-BR", "outreachTemplate"));
  });

  it("mensagem de espera no idioma do lead e igual à atual em pt-BR", () => {
    const hours = { businessHoursStart: 9, businessHoursEnd: 18 };
    expect(holdingText("price_request", new Date("2026-11-04T13:00:00Z"), hours)).toBe("Oi! Já vou te passar os valores certinhos. Só um instante.");
    expect(holdingText("price_request", new Date("2026-11-04T16:00:00Z"), hours, "America/Mexico_City", "es")).toBe("¡Hola! Ya te paso los valores exactos. Un momento.");
    expect(holdingText("x", new Date("2026-11-04T23:00:00Z"), hours, "America/New_York", "en")).toMatch(/first thing in the morning, okay\?$/);
  });

  it("segmentos têm rótulo e serviços nos 4 idiomas", () => {
    for (const s of SEGMENTS) for (const l of ["pt-BR", "pt-PT", "es", "en"] as const) expect(segmentText(l, s.id).services.length).toBe(s.defaultServices.length);
    for (const s of SEGMENTS) expect(segmentText("pt-BR", s.id)).toEqual({ label: s.label, services: s.defaultServices });
  });
});

describe("site no idioma do lead", () => {
  const facts = { name: "Taller Roma", segment: "barbearia", city: "Ciudad de México", neighborhood: "Roma Norte", phoneE164: "525512345678", openingHours: "Mo-Fr 11:00-15:00", address: "Calle 1", services: [] as string[] };

  it("regras geram texto em espanhol e inglês, com serviços traduzidos", () => {
    const es = buildRuleContent({ ...facts, country: "MX" });
    expect(es.lang).toBe("es");
    expect(es.tagline).toBe("Barbería");
    expect(es.services.map((s) => s.name)).toEqual(["Corte de pelo", "Barba", "Corte + barba"]);
    expect(es.faq[0]!.question).toBe("¿Dónde queda?");
    expect(JSON.stringify(es)).not.toMatch(/Barbearia|Telefone|Onde fica/);
    // O que é para o operador continua em pt-BR.
    expect(es.pendingReview.join(" ")).toContain("Serviços sugeridos para barbearia");
    const en = buildRuleContent({ ...facts, country: "US" });
    expect(en.lang).toBe("en");
    expect(en.heroTitle).toBe("Barbershop in Roma Norte");
    expect(copyIsGrounded({ a: "Best barbershop, $20" }, facts)).toBe(false);
  });

  it("Brasil continua igual", () => {
    const br = buildRuleContent({ ...facts, country: "BR" });
    expect(br.heroTitle).toBe("Barbearia em Roma Norte");
    expect(br.faq.map((f) => f.question)).toEqual(["Onde fica?", "Qual o horário de atendimento?", "Como entro em contato?"]);
    expect(humanHours("Mo-Fr 11:00-15:00; Sa 11:00-16:00")).toBe("Seg a Sex 11h–15h · Sáb 11h–16h");
    expect(humanHours("Mo-Fr 11:00-15:30", "es")).toBe("Lun a Vie 11:00–15:30");
    expect(humanHours("Mo-Fr 11:00-15:30", "en")).toBe("Mon to Fri 11 am–3:30 pm");
  });

  it("nome curto só sai como palavra inteira; faixa 9-18 do pt-BR não muda", () => {
    const bar = { ...facts, name: "Bar", country: "US" };
    expect(copyIsGrounded({ a: "Bar open; free barbershop" }, bar)).toBe(false);
    expect(copyIsGrounded({ a: "Bar in town. Barbershop, no extras." }, bar)).toBe(true);
    expect(humanHours("Mo-Fr 9-18")).toBe("Seg a Sex 9-18");
  });

  it("a checagem de afirmações usa a lista do idioma e ignora o nome do negócio", () => {
    const star = { ...facts, name: "Star Barbearia", country: "BR" };
    expect(copyIsGrounded({ a: "Star Barbearia na Roma Norte. Free Style e Best Burger na vizinhança, uma oferta de $ e garantía de sorriso." }, star)).toBe(true);
    expect(copyIsGrounded({ a: "Star Barbearia: o melhor da cidade" }, star)).toBe(false);
    const us = { ...facts, name: "Miami Cuts", country: "US" };
    expect(copyIsGrounded({ a: "Miami Cuts is the best in town." }, us)).toBe(false);
    expect(copyIsGrounded({ a: "Miami Cuts is a barbershop in Miami." }, us)).toBe(true);
    const html = (txt: string) => `<style>.vai{}</style><main>${txt} {{WA}} ${"x ".repeat(2500)}</main>`;
    expect(checkDesign(html("Star Barbearia, Free Style e Best Burger"), star, { whatsapp: "5581999991002" })).toEqual([]);
    expect(checkDesign(html("Miami Cuts, the best in town"), us, { whatsapp: "13055551234" }).join(" ")).toContain("afirmação não comprovada");
  });

  it("render com lang en mostra Phone/Contact e não Telefone", () => {
    const base = buildRuleContent({ ...facts, country: "US", phoneE164: "13055551234", address: undefined });
    const c: SiteContent = { ...base, contact: { ...base.contact, whatsapp: undefined } };
    const html = renderToStaticMarkup(SiteRender({ content: c, template: "barber", accent: "#c9a25e", demo: true }) as never);
    expect(html).toContain("Phone");
    expect(html).toContain("Contact");
    expect(html).toContain("Demo preview");
    expect(html).not.toMatch(/Telefone|Contato|Prévia/);
  });
});

describe("idioma na abordagem e no opt-out", () => {
  let orgId: string;
  let userId: string;
  let token: string;
  const phones = { MX: "525512345678", US: "13055551234", AR: "5491123456789" };
  const lead: Record<string, string> = {};

  async function inbound(id: string, phone: string, text: string) {
    const payload = {
      event: "messages.upsert",
      instance: "vendlia-main",
      date_time: new Date().toISOString(),
      data: { key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: false, id }, pushName: "X", message: { conversation: text }, messageType: "conversation", messageTimestamp: Date.now() / 1000 },
    };
    await intakeEvolutionWebhook(token, payload);
    for (const e of await db.select().from(providerEvents)) if (!e.processedAt) await processProviderEvent(e.id);
  }

  beforeAll(async () => {
    await resetDb();
    const [u] = await db.insert(users).values({ email: "op@vendlia.test", name: "Rafael Operador", passwordHash: "x" }).returning();
    userId = u!.id;
    const [o] = await db.insert(organizations).values({ name: "Vendlia", slug: "vendlia", settings: defaultOrgSettings(), unlimited: true }).returning();
    orgId = o!.id;
    await db.insert(memberships).values({ userId, orgId, role: "owner" });
    token = "tok-" + "b".repeat(30);
    await db.insert(whatsappInstances).values({ orgId, name: "vendlia-main", label: "Principal", status: "open", webhookToken: token, warmupStartedAt: new Date("2026-01-01") });
    const mk = (country: "MX" | "US" | "AR", name: string, city: string, phone: string): Candidate => ({ source: "osm", externalId: `node/${country}`, country, license: "x", payload: {}, name, segment: "barbearia", phone, city });
    await ingestCandidates(orgId, [mk("MX", "Barbería Roma", "Ciudad de México", "55 1234 5678"), mk("US", "Miami Cuts", "Miami", "+1 305 555 1234"), mk("AR", "Barbería Palermo", "Buenos Aires", "+54 9 11 2345 6789")]);
    for (const b of await db.select().from(businesses).where(eq(businesses.orgId, orgId))) {
      const [l] = await db.select().from(leads).where(eq(leads.businessId, b.id));
      lead[b.country] = l!.id;
      await generateSiteForLead(orgId, l!.id);
    }
  });

  it("queueOutreach para MX grava o corpo em espanhol (e o site também)", async () => {
    const r = await queueOutreach(orgId, lead.MX!, userId);
    expect(r).toMatchObject({ ok: true });
    const [m] = await db.select().from(messages).where(eq(messages.id, (r as { messageId: string }).messageId));
    expect(m!.body).toContain("demostración");
    expect(m!.body).toContain("BAJA");
    expect(m!.body).toMatch(/buenos días|buenas tardes|buenas noches/);
    expect(m!.body).toContain("Rafael");
    expect(m!.body).not.toMatch(/demonstração|SAIR/);
    const site = await db.query.websites.findFirst({ where: (w, { eq: e }) => e(w.leadId, lead.MX!) });
    expect(site!.content.lang).toBe("es");
  });

  it("queueOutreach para US sai em inglês", async () => {
    const r = await queueOutreach(orgId, lead.US!, userId);
    expect(r).toMatchObject({ ok: true });
    const [m] = await db.select().from(messages).where(eq(messages.id, (r as { messageId: string }).messageId));
    expect(m!.body).toContain("demo");
    expect(m!.body).toContain("STOP");
  });

  it("regras reconhecem STOP, baja e no me escriban como pedido de parar", () => {
    for (const x of ["STOP", "baja por favor", "no me escriban más", "Unsubscribe", "Darme de baja", "cancelar", "não quero receber", "SAIR"]) {
      expect(classifyByRules(x).intent, x).toBe("stop_request");
    }
    expect(classifyByRules("baja el precio?").intent).not.toBe("stop_request");
  });

  it("palavras soltas no meio de uma pergunta não suprimem o lead", () => {
    for (const x of [
      "posso cancelar quando quiser?",
      "se eu quiser cancelar depois, como faço?",
      "e se eu cancelar a assinatura?",
      "cancelar la cita?",
      "puedo cancelar cuando quiera?",
      "estamos en temporada baja",
      "la calidad baja?",
      "no me mandes el precio todavía",
      "don't call me, text me",
      "no more messages until monday",
    ]) {
      expect(classifyByRules(x).intent, x).not.toBe("stop_request");
    }
    for (const x of ["cancelar", "Baja.", "unsubscribe me", "stop texting me", "quiero darme de baja", "no me manden más", "parar", "no me escriban", "no me manden mensajes", "no me contacten", "no quiero recibir mensajes", "dejen de escribirme"]) {
      expect(classifyByRules(x).intent, x).toBe("stop_request");
    }
  });

  it("US responde STOP e AR responde baja por favor: entram na supressão e recebem a confirmação no idioma", async () => {
    await queueOutreach(orgId, lead.AR!, userId);
    await inbound("IN-US", phones.US, "STOP");
    await inbound("IN-AR", phones.AR, "baja por favor");
    const sup = (await db.select().from(suppressionList).where(eq(suppressionList.orgId, orgId))).map((s) => s.value);
    expect(sup).toEqual(expect.arrayContaining([phones.US, phones.AR]));
    for (const v of [phones.US, phones.AR]) {
      const [cp] = await db.select().from(contactPoints).where(eq(contactPoints.value, v));
      expect(cp!.permission).toBe("opted_out");
    }
    const ack = async (leadId: string) => {
      const [conv] = await db.select().from(conversations).where(eq(conversations.leadId, leadId));
      expect(conv!.state).toBe("RESOLVED");
      const out = await db.select().from(messages).where(and(eq(messages.conversationId, conv!.id), eq(messages.author, "system"), eq(messages.kind, "reply")));
      expect(out).toHaveLength(1);
      const queued = await db.select().from(messages).where(and(eq(messages.conversationId, conv!.id), eq(messages.status, "queued")));
      expect(queued.map((q) => q.id)).toEqual([out[0]!.id]);
      return out[0]!.body;
    };
    expect(await ack(lead.US!)).toBe(t("en", "optOutAck"));
    expect(await ack(lead.AR!)).toBe(t("es", "optOutAck"));
    expect((await queueOutreach(orgId, lead.US!, userId)).ok).toBe(false);
  });
});

describe("Argentina: WhatsApp responde de 549 para um lead guardado como 54", () => {
  it("BAJA vindo de 549 marca o lead como não contatar e não sai follow-up para 54", async () => {
    await resetDb();
    const [o] = await db.insert(organizations).values({ name: "Vendlia", slug: "vendlia", settings: defaultOrgSettings(), unlimited: true }).returning();
    const orgId = o!.id;
    const token = "tok-" + "c".repeat(30);
    await db.insert(whatsappInstances).values({ orgId, name: "vendlia-main", label: "Principal", status: "open", webhookToken: token, warmupStartedAt: new Date("2026-01-01") });
    await ingestCandidates(orgId, [{ source: "osm", externalId: "node/AR2", country: "AR", license: "x", payload: {}, name: "Barbería Recoleta", segment: "barbearia", phone: "+54 11 2345 6789", city: "Buenos Aires" }]);
    const [b] = await db.select().from(businesses).where(eq(businesses.orgId, orgId));
    // Dado antigo: guardado sem o 9 do celular.
    await db.update(businesses).set({ phoneE164: "541123456789" }).where(eq(businesses.id, b!.id));
    await db.update(contactPoints).set({ value: "541123456789" }).where(eq(contactPoints.businessId, b!.id));
    const [l] = await db.select().from(leads).where(eq(leads.businessId, b!.id));
    await generateSiteForLead(orgId, l!.id);
    const r = await queueOutreach(orgId, l!.id, null);
    expect(r.ok).toBe(true);
    const sentAt = new Date(Date.now() - 10 * 24 * 3600_000);
    await db.update(messages).set({ status: "sent", sentAt }).where(eq(messages.id, (r as { messageId: string }).messageId));
    await db.update(leads).set({ stage: "contacted" }).where(eq(leads.id, l!.id));

    const payload = {
      event: "messages.upsert",
      instance: "vendlia-main",
      date_time: new Date().toISOString(),
      data: { key: { remoteJid: "5491123456789@s.whatsapp.net", fromMe: false, id: "IN-AR-549" }, pushName: "X", message: { conversation: "BAJA" }, messageType: "conversation", messageTimestamp: Date.now() / 1000 },
    };
    await intakeEvolutionWebhook(token, payload);
    for (const e of await db.select().from(providerEvents)) if (!e.processedAt) await processProviderEvent(e.id);

    const [after] = await db.select().from(leads).where(eq(leads.id, l!.id));
    expect(after!.stage).toBe("do_not_contact");
    expect(await queueDueFollowUps()).toBe(0);
    expect((await queueOutreach(orgId, l!.id, null, "followup")).ok).toBe(false);
    const followups = await db.select().from(messages).where(and(eq(messages.orgId, orgId), eq(messages.kind, "followup")));
    expect(followups).toEqual([]);
    expect(await db.select().from(conversations).where(eq(conversations.orgId, orgId))).toHaveLength(1);
  });
});
