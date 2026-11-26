import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";
import { db, discoveryRuns, leads, businesses } from "../db";
import { redis } from "../redis";
import { SEGMENTS, UF_DDD, type SegmentId } from "../discovery/segments";
import { DEFAULT_PRICES, MARKETS, MARKET_IDS, type MarketId } from "@/lib/markets";
import { formatMoney } from "@/lib/text";
import { extractJson, llmSiteModel, llmText } from "./llm";

export type SearchSuggestion = { country: MarketId; segment: SegmentId; city: string; state?: string; neighborhood?: string; reason: string; pitch?: string };
export type Suggestions = { createdAt: string; region: string; items: SearchSuggestion[] };

const key = (orgId: string) => `vendlia:suggest:${orgId}`;

const schema = z.object({
  suggestions: z
    .array(
      z.object({
        segment: z.string(),
        city: z.string().min(2).max(60),
        state: z.string().length(2),
        neighborhood: z.string().max(60).nullish(),
        reason: z.string().min(10).max(400),
        pitch: z.string().max(240).nullish(),
      }),
    )
    .min(1)
    .max(10),
});

const worldSchema = z.object({
  suggestions: z
    .array(
      z.object({
        country: z.string(),
        segment: z.string(),
        city: z.string().min(2).max(60),
        state: z.string().max(60).nullish(),
        neighborhood: z.string().max(60).nullish(),
        reason: z.string().min(10).max(400),
        pitch: z.string().max(240).nullish(),
      }),
    )
    .min(1)
    .max(10),
});

const SYSTEM = `Você é estrategista comercial de uma agência que vende sites para pequenos negócios locais no Brasil. O vendedor encontra empresas sem site, gera uma prévia e oferece pelo WhatsApp.

Sugira as 6 melhores buscas para ele fazer agora, na região informada. Cada busca = um tipo de negócio (somente dos ids permitidos) + cidade + bairro opcional.

Critérios (pondere todos):
- Negócios que dependem de ser achados no Google/WhatsApp e costumam não ter site (agenda, pedido, orçamento).
- Ticket e margem do cliente: quem fatura mais paga por site com mais facilidade.
- Densidade comercial do bairro: bairros com muitas lojas de rua, centros de bairro e corredores comerciais rendem mais empresas por busca. Prefira bairros específicos e reais daquela cidade, que você conhece.
- Histórico do vendedor (abaixo): repita o que deu resposta, evite repetir buscas já feitas no mesmo lugar e segmentos com muitas empresas já encontradas e nenhuma resposta.
- Variedade: não sugira 6 vezes o mesmo segmento ou o mesmo bairro.

Para cada sugestão, "reason" explica em 1 ou 2 frases por que vale a pena (sem inventar números ou estatísticas) e "pitch" dá um gancho curto para a abordagem no WhatsApp.
Responda SOMENTE com JSON: {"suggestions":[{"segment":"id","city":"…","state":"UF","neighborhood":"… ou null","reason":"…","pitch":"…"}]}`;

const WORLD_SYSTEM = `Você é estrategista comercial de uma agência que vende sites para pequenos negócios locais em vários países. O vendedor encontra empresas sem site, gera uma prévia e oferece pelo WhatsApp, no idioma do cliente.

Sugira as 6 melhores buscas para ele fazer agora, escolhendo entre os países permitidos. Cada busca = país (somente os códigos permitidos) + cidade real daquele país + tipo de negócio (somente dos ids permitidos) + bairro opcional. Para o Brasil, informe a UF em "state"; nos outros países, "state" pode ser null.

Priorize o que vende mais rápido (pondere todos):
- Lugares e segmentos com muitas empresas sem site, bem avaliadas e ativas (que dependem de ser achadas no Google/WhatsApp).
- Segmentos que já converteram no funil do vendedor (histórico abaixo); evite repetir buscas já feitas no mesmo lugar e segmentos com muitas empresas e nenhuma resposta.
- Mercados com preço maior (veja o preço de cada país).
- Variedade: não sugira 6 vezes o mesmo país, segmento ou cidade.

Para cada sugestão, "reason" explica em 1 ou 2 frases, em português do Brasil, por que vale a pena (sem inventar números ou estatísticas) e "pitch" dá um gancho curto para a abordagem, no idioma do país.
Responda SOMENTE com JSON: {"suggestions":[{"country":"XX","city":"…","state":"UF ou null","segment":"id","neighborhood":"… ou null","reason":"…","pitch":"…"}]}`;

async function history(orgId: string) {
  const runs = await db.select({ params: discoveryRuns.params, found: discoveryRuns.found, created: discoveryRuns.created, status: discoveryRuns.status }).from(discoveryRuns).where(eq(discoveryRuns.orgId, orgId)).orderBy(desc(discoveryRuns.createdAt)).limit(30);
  const funnel = await db
    .select({ segment: businesses.segment, stage: leads.stage, n: sql<number>`count(*)::int` })
    .from(leads)
    .innerJoin(businesses, eq(businesses.id, leads.businessId))
    .where(eq(leads.orgId, orgId))
    .groupBy(businesses.segment, leads.stage);
  const bySeg: Record<string, Record<string, number>> = {};
  for (const r of funnel) (bySeg[r.segment] ??= {})[r.stage] = r.n;
  return {
    buscas_recentes: runs.map((r) => {
      const p = r.params as { city?: string; state?: string; country?: string; segment?: string; neighborhood?: string };
      return { pais: p.country ?? "BR", segmento: p.segment, cidade: p.city, uf: p.state, bairro: p.neighborhood ?? null, encontradas: r.found, novas: r.created, status: r.status };
    }),
    funil_por_segmento: bySeg,
  };
}

export type SuggestInput = { markets?: MarketId[]; city?: string; state?: string; country?: MarketId; focus?: string };

/**
 * Asks the AI where to search next. With `markets` (worldwide mode) it picks country + city among
 * the enabled markets; otherwise it suggests searches inside one Brazilian region (`city` + `state`).
 */
export async function suggestSearches(orgId: string, input: SuggestInput, fetchImpl?: typeof fetch): Promise<{ data?: Suggestions; error?: string }> {
  if (input.markets?.length) return suggestWorldwide(orgId, { ...input, markets: input.markets }, fetchImpl);
  if (!input.city || !input.state) return { error: "informe a cidade e a UF" };
  const uf = input.state.toUpperCase();
  const allowed = SEGMENTS.map((s) => `${s.id} (${s.label})`).join(", ");
  const r = await askAi(orgId, SYSTEM, { regiao: { cidade: input.city, uf }, prioridade_do_vendedor: input.focus || null, ids_permitidos: allowed, historico: await history(orgId) }, fetchImpl);
  if (r.error) return { error: r.error };
  const parsed = schema.safeParse(r.json);
  if (!parsed.success) return { error: "a IA respondeu fora do formato" };
  const ids = new Set(SEGMENTS.map((s) => s.id));
  const items = parsed.data.suggestions
    .filter((s) => ids.has(s.segment as SegmentId) && UF_DDD[s.state.toUpperCase()] !== undefined)
    .map((s) => ({ country: "BR" as const, segment: s.segment as SegmentId, city: s.city.trim(), state: s.state.toUpperCase(), neighborhood: s.neighborhood?.trim() || undefined, reason: s.reason.trim(), pitch: s.pitch?.trim() || undefined }))
    .slice(0, 8);
  if (!items.length) return { error: "a IA não trouxe sugestões válidas" };
  const data: Suggestions = { createdAt: new Date().toISOString(), region: `${input.city}/${uf}`, items };
  await redis().set(key(orgId), JSON.stringify(data), "EX", 60 * 60 * 24 * 14).catch(() => {});
  return { data };
}

async function askAi(orgId: string, system: string, user: unknown, fetchImpl?: typeof fetch): Promise<{ json?: unknown; error?: string }> {
  let err = "";
  const r = await llmText(
    orgId,
    "prospect_suggest",
    { system, user: JSON.stringify(user), model: llmSiteModel(), maxTokens: 2500, timeoutMs: 120_000, stream: true, onError: (m) => (err = m) },
    fetchImpl,
  );
  if (!r) return { error: err || "a IA não respondeu" };
  try {
    return { json: extractJson(r.text) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "resposta inválida" };
  }
}

async function suggestWorldwide(orgId: string, input: SuggestInput & { markets: MarketId[] }, fetchImpl?: typeof fetch): Promise<{ data?: Suggestions; error?: string }> {
  const enabled = new Set(input.markets);
  const markets = MARKET_IDS.filter((id) => enabled.has(id)).map((id) => {
    const m = MARKETS[id];
    const p = DEFAULT_PRICES[m.currency];
    return { codigo: id, pais: m.name, idioma: m.lang, preco: `${formatMoney(p.setupCents, m.currency, "pt-BR")} + ${formatMoney(p.monthlyCents, m.currency, "pt-BR")}/mês` };
  });
  const allowed = SEGMENTS.map((s) => `${s.id} (${s.label})`).join(", ");
  const preferred = input.city ? { cidade: input.city, uf: input.state ?? null, pais: input.country ?? null } : null;
  const r = await askAi(
    orgId,
    WORLD_SYSTEM,
    { paises_permitidos: markets, regiao_preferida: preferred, prioridade_do_vendedor: input.focus || null, ids_permitidos: allowed, historico: await history(orgId) },
    fetchImpl,
  );
  if (r.error) return { error: r.error };
  const parsed = worldSchema.safeParse(r.json);
  if (!parsed.success) return { error: "a IA respondeu fora do formato" };
  const ids = new Set(SEGMENTS.map((s) => s.id));
  const items: SearchSuggestion[] = [];
  for (const s of parsed.data.suggestions) {
    const country = s.country.trim().toUpperCase() as MarketId;
    if (!enabled.has(country) || !ids.has(s.segment as SegmentId)) continue;
    const state = s.state?.trim() || undefined;
    if (country === "BR" && (!state || UF_DDD[state.toUpperCase()] === undefined)) continue;
    items.push({
      country,
      segment: s.segment as SegmentId,
      city: s.city.trim(),
      state: country === "BR" ? state!.toUpperCase() : state,
      neighborhood: s.neighborhood?.trim() || undefined,
      reason: s.reason.trim(),
      pitch: s.pitch?.trim() || undefined,
    });
  }
  if (!items.length) return { error: "a IA não trouxe sugestões válidas" };
  const data: Suggestions = { createdAt: new Date().toISOString(), region: `Mundo (${[...enabled].join(", ")})`, items: items.slice(0, 8) };
  await redis().set(key(orgId), JSON.stringify(data), "EX", 60 * 60 * 24 * 14).catch(() => {});
  return { data };
}

export async function getSuggestions(orgId: string): Promise<Suggestions | null> {
  const raw = await redis().get(key(orgId)).catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Suggestions;
  } catch {
    return null;
  }
}
