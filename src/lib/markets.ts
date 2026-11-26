export type MarketId = "BR" | "PT" | "MX" | "CO" | "AR" | "CL" | "PE" | "US";
export type Lang = "pt-BR" | "pt-PT" | "es" | "en";
export type Currency = "BRL" | "EUR" | "USD";

export type Market = {
  id: MarketId;
  /** Nome em pt-BR, para o painel. */
  name: string;
  lang: Lang;
  currency: Currency;
  /** Código do país, sem "+". */
  dialCode: string;
  tz: string;
  /** Dígitos válidos após o código do país. */
  nationalLengths: number[];
  /** Máximo de envios frios por dia por instância para o país (null = sem limite extra). */
  maxColdPerDay: number | null;
  /** Mercado na União Europeia (GDPR): começa desligado. */
  euWarning: boolean;
  fallbackCity: { city: string; state?: string };
};

export const MARKETS: Record<MarketId, Market> = {
  BR: { id: "BR", name: "Brasil", lang: "pt-BR", currency: "BRL", dialCode: "55", tz: "America/Sao_Paulo", nationalLengths: [10, 11], maxColdPerDay: null, euWarning: false, fallbackCity: { city: "São Paulo", state: "SP" } },
  PT: { id: "PT", name: "Portugal", lang: "pt-PT", currency: "EUR", dialCode: "351", tz: "Europe/Lisbon", nationalLengths: [9], maxColdPerDay: 10, euWarning: true, fallbackCity: { city: "Lisboa" } },
  MX: { id: "MX", name: "México", lang: "es", currency: "USD", dialCode: "52", tz: "America/Mexico_City", nationalLengths: [10], maxColdPerDay: 10, euWarning: false, fallbackCity: { city: "Ciudad de México" } },
  CO: { id: "CO", name: "Colômbia", lang: "es", currency: "USD", dialCode: "57", tz: "America/Bogota", nationalLengths: [10], maxColdPerDay: 10, euWarning: false, fallbackCity: { city: "Bogotá" } },
  AR: { id: "AR", name: "Argentina", lang: "es", currency: "USD", dialCode: "54", tz: "America/Argentina/Buenos_Aires", nationalLengths: [10, 11], maxColdPerDay: 10, euWarning: false, fallbackCity: { city: "Buenos Aires" } },
  CL: { id: "CL", name: "Chile", lang: "es", currency: "USD", dialCode: "56", tz: "America/Santiago", nationalLengths: [9], maxColdPerDay: 10, euWarning: false, fallbackCity: { city: "Santiago" } },
  PE: { id: "PE", name: "Peru", lang: "es", currency: "USD", dialCode: "51", tz: "America/Lima", nationalLengths: [9], maxColdPerDay: 10, euWarning: false, fallbackCity: { city: "Lima" } },
  US: { id: "US", name: "Estados Unidos", lang: "en", currency: "USD", dialCode: "1", tz: "America/New_York", nationalLengths: [10], maxColdPerDay: 10, euWarning: false, fallbackCity: { city: "Miami" } },
};

export const DEFAULT_PRICES: Record<Currency, { setupCents: number; monthlyCents: number }> = {
  BRL: { setupCents: 49700, monthlyCents: 4900 },
  USD: { setupCents: 29900, monthlyCents: 2900 },
  EUR: { setupCents: 27900, monthlyCents: 2700 },
};

export const MARKET_IDS = Object.keys(MARKETS) as MarketId[];

/** País (ISO-2, qualquer caixa) para mercado; desconhecido ou vazio cai no Brasil. */
export function marketOf(country: string | null | undefined): Market {
  const key = (country ?? "").trim().toUpperCase();
  return (MARKETS as Record<string, Market | undefined>)[key] ?? MARKETS.BR;
}

/** Mercado pelo prefixo de um número E.164 (sem "+"); o prefixo mais longo vence. */
export function marketForPhone(e164: string): Market | null {
  const digits = e164.replace(/\D/g, "");
  let best: Market | null = null;
  for (const m of Object.values(MARKETS)) {
    if (digits.startsWith(m.dialCode) && (!best || m.dialCode.length > best.dialCode.length)) best = m;
  }
  return best;
}

/** Fuso de cada estado dos EUA (o fuso da maior parte do estado). */
const US_STATE_TZ: Record<string, string> = Object.fromEntries(
  (
    [
      ["America/New_York", "CT DE DC FL GA IN KY ME MD MA MI NH NJ NY NC OH PA RI SC VT VA WV"],
      ["America/Chicago", "AL AR IL IA KS LA MN MS MO NE ND OK SD TN TX WI"],
      ["America/Denver", "CO ID MT NM UT WY"],
      ["America/Phoenix", "AZ"],
      ["America/Los_Angeles", "CA NV OR WA"],
      ["America/Anchorage", "AK"],
      ["Pacific/Honolulu", "HI"],
    ] as const
  ).flatMap(([tz, states]) => states.split(" ").map((st) => [st, tz])),
);

/** Fuso do lead: nos EUA, pelo estado (sigla) quando conhecido, senão Nova York; nos demais, o do país. */
export function leadTimeZone(country: string | null | undefined, state?: string | null): string {
  const m = marketOf(country);
  if (m.id !== "US") return m.tz;
  return US_STATE_TZ[(state ?? "").trim().toUpperCase()] ?? m.tz;
}
