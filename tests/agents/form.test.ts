import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, organizations, products } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { defaultAgentSettings } from "@/lib/agents";
import { MARKET_IDS } from "@/lib/markets";
import { parseOperatorWhatsapp, parsePriceForm, parseReais, withMarket } from "@/lib/agent-form";
import { savePrice, upsertProduct } from "@/server/agents/status";
import { resetDb } from "./../helpers";

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("parseReais", () => {
  it.each([
    ["500", 500], ["49,90", 49.9], ["49.90", 49.9], ["1.234,56", 1234.56], ["1.500", 1500], ["199.5", 199.5], ["R$ 1.299,00", 1299],
  ])("%s", (i, o) => expect(parseReais(i)).toBe(o));
  it.each(["", "abc"])("%j é NaN", (i) => expect(parseReais(i)).toBeNaN());
});

describe("withMarket", () => {
  const d = defaultAgentSettings().markets;
  it("liga MX", () => {
    const off = { ...d, MX: false };
    expect(withMarket(off, fd({ market: "MX", value: "1" })).MX).toBe(true);
  });
  it("desliga um país sem mexer nos outros", () => {
    const next = withMarket(d, fd({ market: "US", value: "0" }));
    expect(next.US).toBe(false);
    expect(next.BR).toBe(true);
  });
  it("não deixa desligar o último país", () => {
    const onlyBr = Object.fromEntries(MARKET_IDS.map((id) => [id, id === "BR"])) as typeof d;
    expect(() => withMarket(onlyBr, fd({ market: "BR", value: "0" }))).toThrow("Deixe pelo menos um país ligado.");
  });
  it("rejeita país desconhecido", () => {
    expect(() => withMarket(d, fd({ market: "XX", value: "1" }))).toThrow();
  });
});

describe("parseOperatorWhatsapp", () => {
  it("aceita número com + de outro país", () => expect(parseOperatorWhatsapp("+1 415 555 0123")).toBe("14155550123"));
  it("número sem + é brasileiro", () => expect(parseOperatorWhatsapp("(81) 99999-8888")).toBe("5581999998888"));
  it("vazio remove", () => expect(parseOperatorWhatsapp("")).toBeNull());
  it("inválido dá erro", () => expect(() => parseOperatorWhatsapp("123")).toThrow("Número inválido"));
});

describe("parsePriceForm", () => {
  it("lê moeda e valores em centavos", () => {
    expect(parsePriceForm(fd({ currency: "USD", setupPrice: "299,00", monthlyPrice: "29" }))).toEqual({ currency: "USD", setupPriceCents: 29900, monthlyPriceCents: 2900 });
  });
  it("rejeita moeda desconhecida e valor inválido", () => {
    expect(() => parsePriceForm(fd({ currency: "JPY", setupPrice: "1", monthlyPrice: "1" }))).toThrow();
    expect(() => parsePriceForm(fd({ currency: "BRL", setupPrice: "abc", monthlyPrice: "1" }))).toThrow("Implantação");
  });
});

describe("savePrice", () => {
  let orgId: string;
  beforeEach(async () => {
    await resetDb();
    const [o] = await db.insert(organizations).values({ name: "Preço", slug: "preco", settings: defaultOrgSettings() }).returning();
    orgId = o!.id;
  });

  it("USD cria produto em dólar sem tocar no BRL", async () => {
    await upsertProduct(orgId, { name: "Site BR", description: "desc", features: ["a"], setupPriceCents: 49700, monthlyPriceCents: 4900 });
    await savePrice(orgId, parsePriceForm(fd({ currency: "USD", setupPrice: "299", monthlyPrice: "29" })));
    const usd = await db.select().from(products).where(and(eq(products.orgId, orgId), eq(products.currency, "USD")));
    expect(usd).toHaveLength(1);
    expect(usd[0]).toMatchObject({ currency: "USD", setupPriceCents: 29900, monthlyPriceCents: 2900 });
    const [brl] = await db.select().from(products).where(and(eq(products.orgId, orgId), eq(products.currency, "BRL")));
    expect(brl).toMatchObject({ name: "Site BR", description: "desc", features: ["a"], setupPriceCents: 49700, monthlyPriceCents: 4900 });
  });

  it("editar o preço mantém nome, descrição e itens do produto", async () => {
    await upsertProduct(orgId, { name: "Site BR", description: "desc", features: ["a"], setupPriceCents: 49700, monthlyPriceCents: 4900 });
    await savePrice(orgId, { currency: "BRL", setupPriceCents: 60000, monthlyPriceCents: 5900 });
    const all = await db.select().from(products).where(eq(products.orgId, orgId));
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ name: "Site BR", description: "desc", features: ["a"], setupPriceCents: 60000, monthlyPriceCents: 5900 });
  });
});
