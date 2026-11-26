import { z } from "zod";
import type { AgentSettings } from "@/lib/agents";
import { MARKET_IDS, type Currency } from "@/lib/markets";
import { normalizePhone } from "@/lib/phone";

/** "49,90", "49.90", "1.234,56", "1.500", "199.5" → reais as a number; NaN when it is not a number. */
export function parseReais(raw: string): number {
  const v = raw.trim().replace(/^(R\$|US\$|\$|€)\s*/i, "");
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

/** Liga ou desliga um país (`market`, `value` "1"/"0"); nunca deixa todos desligados. */
export function withMarket(current: AgentSettings["markets"], fd: FormData): AgentSettings["markets"] {
  const id = check(z.enum(MARKET_IDS as [string, ...string[]], { error: "País inválido." }), trim(fd, "market")) as keyof AgentSettings["markets"];
  const next = { ...current, [id]: trim(fd, "value") === "1" };
  if (!MARKET_IDS.some((m) => next[m])) throw new Error("Deixe pelo menos um país ligado.");
  return next;
}

/** Número do operador para alertas: vazio remove (null); com "+" aceita qualquer país, sem "+" é brasileiro. */
export function parseOperatorWhatsapp(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const op = normalizePhone(v, "BR");
  if (!op) throw new Error("Número inválido. Use DDD e número, ou +código do país.");
  return op;
}

const money = (label: string) =>
  z.preprocess(
    (v) => (typeof v === "string" ? parseReais(v) : NaN),
    z.number({ error: `${label}: informe um valor.` }).min(0, `${label}: não pode ser negativo.`).max(1_000_000, `${label}: valor muito alto.`),
  );

/** Preço do site numa moeda: implantação e mensalidade, em centavos. Vazio vale 0. */
export function parsePriceForm(fd: FormData): { currency: Currency; setupPriceCents: number; monthlyPriceCents: number } {
  const p = check(
    z.object({ currency: z.enum(["BRL", "USD", "EUR"], { error: "Moeda inválida." }), setup: money("Implantação"), monthly: money("Mensalidade") }),
    { currency: trim(fd, "currency"), setup: trim(fd, "setupPrice") || "0", monthly: trim(fd, "monthlyPrice") || "0" },
  );
  return { currency: p.currency, setupPriceCents: Math.round(p.setup * 100), monthlyPriceCents: Math.round(p.monthly * 100) };
}
