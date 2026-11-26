import type { OrgSettings } from "@/server/db/schema";
import { MARKET_IDS, type MarketId } from "@/lib/markets";

export type AgentId = "researcher" | "filter" | "outreach" | "negotiator" | "closer";

export const AGENTS: Record<AgentId, { label: string; role: string; schedule: string | null }> = {
  researcher: { label: "Pesquisador", role: "Busca novos negócios locais na sua região.", schedule: "07:00" },
  filter: { label: "Filtro", role: "Escolhe os melhores leads e gera as demonstrações.", schedule: "08:30" },
  outreach: { label: "Contato", role: "Envia as mensagens de abordagem e recupera quem não respondeu.", schedule: "09:15" },
  negotiator: { label: "Negociador", role: "Conversa com quem respondeu e negocia dentro dos seus limites.", schedule: null },
  closer: { label: "Fechamento", role: "Entrega a você as conversas prontas para fechar, com um resumo.", schedule: null },
};

/** Filtro discard reason for a number on the suppression list: a reply must never reopen that lead. */
export const FILTER_SUPPRESSED = "número na lista de supressão";

export type AgentSettings = {
  enabled: boolean;
  researcher: { on: boolean; searchesPerDay: number; region: { city: string; state: string } | null; worldwide: boolean };
  filter: { on: boolean; minScore: number; sitesPerDay: number };
  outreach: { on: boolean; contactsPerDay: number; recoveryAfterDays: number; giveUpAfterDays: number };
  negotiator: { on: boolean; maxDiscountPct: number; maxRepliesPerDay: number };
  closer: { on: boolean };
  markets: Record<MarketId, boolean>;
};

export function defaultAgentSettings(): AgentSettings {
  return {
    enabled: true,
    researcher: { on: true, searchesPerDay: 2, region: null, worldwide: true },
    filter: { on: true, minScore: 50, sitesPerDay: 20 },
    outreach: { on: true, contactsPerDay: 30, recoveryAfterDays: 3, giveUpAfterDays: 10 },
    negotiator: { on: true, maxDiscountPct: 10, maxRepliesPerDay: 8 },
    closer: { on: true },
    markets: Object.fromEntries(MARKET_IDS.map((id) => [id, id !== "PT"])) as Record<MarketId, boolean>,
  };
}

/** Maximum discount the Negotiator may give, kept within 0–90% whatever was saved. */
export function clampDiscountPct(n: unknown): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return defaultAgentSettings().negotiator.maxDiscountPct;
  return Math.min(90, Math.max(0, v));
}

export function agentSettings(s: OrgSettings): AgentSettings {
  const d = defaultAgentSettings();
  const a = s.agents ?? {};
  return {
    enabled: a.enabled ?? d.enabled,
    researcher: { ...d.researcher, ...a.researcher },
    filter: { ...d.filter, ...a.filter },
    outreach: { ...d.outreach, ...a.outreach },
    negotiator: { ...d.negotiator, ...a.negotiator, maxDiscountPct: clampDiscountPct(a.negotiator?.maxDiscountPct ?? d.negotiator.maxDiscountPct) },
    closer: { ...d.closer, ...a.closer },
    markets: { ...d.markets, ...a.markets },
  };
}
