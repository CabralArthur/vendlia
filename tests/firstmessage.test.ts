import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, organizations, businesses, contactPoints, leads, messages, whatsappInstances } from "@/server/db";
import { defaultOrgSettings, DEFAULT_OUTREACH_TEMPLATE } from "@/server/org";
import { writeFirstMessage } from "@/server/ai/firstmessage";
import { agentSettings } from "@/lib/agents";
import { greetingFor, t } from "@/lib/i18n";
import { localHour } from "@/server/whatsapp/limits";
import { resetEnvCache } from "@/server/env";
import { generateSiteForLead } from "@/server/sites/service";
import { EvolutionClient } from "@/server/whatsapp/evolution";
import { outreachText, queueOutreach, sendQueuedMessage } from "@/server/whatsapp/service";
import { resetDb, stubFetch } from "./helpers";

const LINK = "https://vendlia.test/s/cantina?k=abc123";
const input = (country: "MX" | "BR" | "US" | "PT", extra: Partial<Parameters<typeof writeFirstMessage>[1]> = {}) => ({
  businessName: "Taquería La Esquina",
  city: "Guadalajara",
  segmentLabel: "Restaurante",
  country,
  previewLink: LINK,
  operatorName: "Ana",
  ...extra,
});

/** Fake OpenRouter answering with the given message. */
const llmReturning = (message: string) =>
  (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ message }) } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } }))) as unknown as typeof fetch;

const GOOD_ES = `¡Hola, buenas tardes! Soy Ana. Vi Taquería La Esquina en Guadalajara y preparé una vista previa de un sitio web para ustedes: ${LINK}. Es solo una muestra, sin compromiso. Si prefieres no recibir mensajes, responde BAJA.`;

let orgId: string;

async function setupOrg(settings = defaultOrgSettings()) {
  await resetDb();
  const [o] = await db.insert(organizations).values({ name: "Auto", slug: "auto", unlimited: true, settings }).returning();
  orgId = o!.id;
}
const useAi = (on: boolean) => {
  process.env.LLM_PROVIDER = on ? "openrouter" : "none";
  if (on) process.env.OPENROUTER_API_KEY = "k";
  else delete process.env.OPENROUTER_API_KEY;
  resetEnvCache();
};

beforeAll(() => useAi(true));
afterAll(() => useAi(false));

describe("writeFirstMessage", () => {
  beforeEach(() => setupOrg());

  it("aceita mensagem válida da IA no idioma do mercado", async () => {
    const r = await writeFirstMessage(orgId, input("MX"), llmReturning(GOOD_ES));
    expect(r).toEqual({ body: GOOD_ES, source: "ai" });
  });

  it("sem o link do site usa o texto padrão do idioma", async () => {
    const r = await writeFirstMessage(orgId, input("MX"), llmReturning(GOOD_ES.replace(LINK, "mi-sitio.com")));
    expect(r.source).toBe("fallback");
    expect(r.body).toContain(LINK);
    expect(r.body).toContain("BAJA");
  });

  it("sem a palavra de saída do idioma usa o texto padrão", async () => {
    const r = await writeFirstMessage(orgId, input("MX"), llmReturning(GOOD_ES.replace("BAJA", "STOP")));
    expect(r.source).toBe("fallback");
  });

  it("com preço no texto usa o texto padrão", async () => {
    const r = await writeFirstMessage(orgId, input("MX"), llmReturning(GOOD_ES.replace("sin compromiso", "por solo US$ 299")));
    expect(r.source).toBe("fallback");
    expect(r.body).not.toMatch(/299/);
  });

  it("com mais de 600 caracteres usa o texto padrão", async () => {
    const r = await writeFirstMessage(orgId, input("MX"), llmReturning(GOOD_ES + " " + "a".repeat(700)));
    expect(r.source).toBe("fallback");
  });

  it("com desconto em % (pt-BR) usa o texto padrão", async () => {
    const msg = `Olá, boa tarde! Aqui é Ana. Montei uma prévia de site para a Barbearia Alfa com 10% de desconto: ${LINK}. Se não quiser receber mensagens, responda SAIR.`;
    const r = await writeFirstMessage(orgId, input("BR"), llmReturning(msg));
    expect(r.source).toBe("fallback");
  });

  it("com valor em euros (pt-PT) usa o texto padrão", async () => {
    const msg = `Olá, boa tarde! Fala a Ana. Preparei uma pré-visualização de site para a Pastelaria Sol por 50 euros: ${LINK}. Se não quiser receber mensagens, responda SAIR.`;
    const r = await writeFirstMessage(orgId, input("PT"), llmReturning(msg));
    expect(r.source).toBe("fallback");
  });

  it("com USD 299, 299 pesos ou prazo usa o texto padrão", async () => {
    for (const swap of ["por USD 299", "por 299 pesos", "listo en 2 días", "lista in 3 days"]) {
      const r = await writeFirstMessage(orgId, input("MX"), llmReturning(GOOD_ES.replace("sin compromiso", swap)));
      expect(r.source, swap).toBe("fallback");
    }
    const br = `Olá, boa tarde! Aqui é Ana. Montei uma prévia de site para a Barbearia Alfa, fica pronta em 2 dias: ${LINK}. Se não quiser receber mensagens, responda SAIR.`;
    expect((await writeFirstMessage(orgId, input("BR"), llmReturning(br))).source).toBe("fallback");
  });

  it("a palavra de saída precisa ser um opt-out de verdade, não negada", async () => {
    const neg = `¡Hola, buenas tardes! Soy Ana. Preparé una vista previa para Taquería La Esquina: ${LINK}. No respondas BAJA, mejor platiquemos.`;
    expect((await writeFirstMessage(orgId, input("MX"), llmReturning(neg))).source).toBe("fallback");
    const br = `Olá, boa tarde! Aqui é Ana. Montei uma prévia de site para a Barbearia Alfa: ${LINK}. Não responda SAIR, vamos conversar!`;
    expect((await writeFirstMessage(orgId, input("BR"), llmReturning(br))).source).toBe("fallback");
    const ok = `Olá, boa tarde! Aqui é Ana. Montei uma prévia de site para a Barbearia Alfa: ${LINK}. Se não quiser receber mensagens, responda SAIR.`;
    expect((await writeFirstMessage(orgId, input("BR"), llmReturning(ok))).source).toBe("ai");
  });

  it("sem IA devolve o texto padrão em pt-BR, igual ao modelo renderizado", async () => {
    useAi(false);
    const now = new Date();
    const r = await writeFirstMessage(orgId, input("BR", { businessName: "Barbearia Alfa", city: "Recife" }));
    useAi(true);
    expect(r.source).toBe("fallback");
    const expected = DEFAULT_OUTREACH_TEMPLATE.replace("{{saudacao}}", greetingFor("pt-BR", localHour(now)))
      .replace("{{operador}}", "Ana")
      .replace("{{empresa}}", "Barbearia Alfa")
      .replace("{{cidade}}", "Recife")
      .replace("{{link}}", LINK);
    expect(r.body).toBe(expected);
  });
});

describe("política automática (org antiga com configurações personalizadas)", () => {
  const PHONE = "5581999990001";
  const evo = stubFetch({
    "POST /message/sendText/.*": (_u, init: any) => ({ key: { id: "OUT1", remoteJid: `${init.body.number}@s.whatsapp.net`, fromMe: true }, status: "PENDING" }),
  });
  const client = new EvolutionClient("http://evolution.test", "k", evo.fetch);
  let leadId: string;

  beforeEach(async () => {
    await setupOrg({ ...defaultOrgSettings(), outreachTemplate: "X", businessHoursStart: 3 });
    useAi(false);
    await db.insert(whatsappInstances).values({ orgId, name: "auto-main", label: "P", status: "open", webhookToken: "tok-" + "a".repeat(30), warmupStartedAt: new Date("2026-01-01") });
    const [b] = await db.insert(businesses).values({ orgId, name: "Alfa", normalizedName: "alfa", phoneE164: PHONE, city: "Recife", segment: "barbearia" }).returning();
    await db.insert(contactPoints).values({ orgId, businessId: b!.id, channel: "whatsapp", value: PHONE, waExists: true, permission: "opt_in" });
    const [l] = await db.insert(leads).values({ orgId, businessId: b!.id, score: 80 }).returning();
    leadId = l!.id;
    await generateSiteForLead(orgId, leadId);
  });

  it("ignora o texto salvo e o horário salvo", async () => {
    const q = await queueOutreach(orgId, leadId, null);
    expect(q.ok).toBe(true);
    const id = (q as { messageId: string }).messageId;
    const [m] = await db.select().from(messages).where(eq(messages.id, id));
    expect(m!.body).not.toBe("X");
    expect(m!.body).toContain("SAIR");
    // 05:00 no horário do lead: o horário salvo (3h) seria aceito, o automático (9h) não.
    const early = await sendQueuedMessage(id, { client, now: new Date("2026-11-02T08:00:00Z") });
    expect(early.status).toBe("delay");
    const open = await sendQueuedMessage(id, { client, now: new Date("2026-11-02T13:00:00Z") });
    expect(open.status).toBe("sent");
  });
});

describe("outreachText (página do lead)", () => {
  it("nunca chama a IA: devolve o texto padrão, ou o corpo já enfileirado", async () => {
    await setupOrg();
    useAi(true);
    const [b] = await db.insert(businesses).values({ orgId, name: "Alfa", normalizedName: "alfa", phoneE164: "5581999990001", city: "Recife", segment: "barbearia" }).returning();
    const [l] = await db.insert(leads).values({ orgId, businessId: b!.id, score: 80 }).returning();
    useAi(false);
    await generateSiteForLead(orgId, l!.id);
    useAi(true);
    let calls = 0;
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls++;
      throw new Error("IA não deve ser chamada");
    }) as typeof fetch;
    try {
      const text = await outreachText(orgId, l!.id, "Ana Souza");
      expect(text).toContain("Alfa");
      expect(text).toContain("Aqui é Ana.");
      expect(text).toContain("SAIR");
      expect(calls).toBe(0);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("agentes ligados por padrão", () => {
  it("agentSettings(defaultOrgSettings()).enabled é true", () => {
    expect(agentSettings(defaultOrgSettings()).enabled).toBe(true);
  });
  it("t(pt-BR, outreachTemplate) segue sendo o texto padrão da org", () => {
    expect(DEFAULT_OUTREACH_TEMPLATE).toBe(t("pt-BR", "outreachTemplate"));
  });
});
