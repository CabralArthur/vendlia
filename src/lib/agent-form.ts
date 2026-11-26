import { z } from "zod";
import type { AgentSettings } from "@/lib/agents";

/** "49,90", "49.90", "1.234,56", "1.500", "199.5" → reais as a number; NaN when it is not a number. */
export function parseReais(raw: string): number {
  const v = raw.trim().replace(/^R\$\s*/i, "");
  if (!v) return NaN;
  let norm: string;
  if (v.includes(",")) norm = v.replace(/\./g, "").replace(",", ".");
  else if (/^\d+\.\d{1,2}$/.test(v)) norm = v;
  else norm = v.replace(/\./g, "");
  return /^\d+(\.\d+)?$/.test(norm) ? Number(norm) : NaN;
}

const trim = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};

function check<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new Error(r.error.issues[0]?.message ?? "Valor inválido.");
  return r.data;
}

/** Builds a complete, valid AgentSettings from the form; blank numbers keep `current`. Throws pt-BR messages. */
export function parseAgentSettings(fd: FormData, current: AgentSettings): AgentSettings {
  const on = (k: string) => fd.get(k) === "on";
  const n = (k: string, min: number, max: number, label: string, fallback: number) => {
    const raw = trim(fd, k);
    return check(
      z.number({ error: `${label}: informe um número.` }).int(`${label}: use um número inteiro.`).min(min, `${label}: mínimo ${min}.`).max(max, `${label}: máximo ${max}.`),
      raw === "" ? fallback : Number(raw),
    );
  };
  const city = trim(fd, "city");
  const state = trim(fd, "state").toUpperCase();
  if (city && !/^[A-Z]{2}$/.test(state)) throw new Error("UF: informe 2 letras (ex.: PE).");
  const c = current;
  const recoveryAfterDays = n("recoveryAfterDays", 1, 30, "Recuperar após (dias)", c.outreach.recoveryAfterDays);
  const giveUpAfterDays = n("giveUpAfterDays", 1, 60, "Desistir após (dias)", c.outreach.giveUpAfterDays);
  if (giveUpAfterDays <= recoveryAfterDays) throw new Error("Desistir após (dias) precisa ser maior que Recuperar após (dias).");
  return {
    enabled: on("enabled"),
    researcher: { on: on("researcher.on"), searchesPerDay: n("searchesPerDay", 0, 10, "Buscas por dia", c.researcher.searchesPerDay), region: city ? { city: city.slice(0, 80), state } : null, worldwide: c.researcher.worldwide },
    filter: { on: on("filter.on"), minScore: n("minScore", 0, 100, "Nota mínima", c.filter.minScore), sitesPerDay: n("sitesPerDay", 0, 100, "Sites por dia", c.filter.sitesPerDay) },
    outreach: { on: on("outreach.on"), contactsPerDay: n("contactsPerDay", 0, 200, "Contatos por dia", c.outreach.contactsPerDay), recoveryAfterDays, giveUpAfterDays },
    negotiator: { on: on("negotiator.on"), maxDiscountPct: n("maxDiscountPct", 0, 30, "Desconto máximo", c.negotiator.maxDiscountPct), maxRepliesPerDay: n("maxRepliesPerDay", 1, 50, "Respostas por dia", c.negotiator.maxRepliesPerDay) },
    closer: { on: on("closer.on") },
    markets: c.markets,
  };
}
