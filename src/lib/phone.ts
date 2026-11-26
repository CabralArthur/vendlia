import { onlyDigits } from "./text";
import { MARKETS, marketForPhone, marketOf, type MarketId } from "./markets";

/**
 * Normalizes a Brazilian phone to E.164 digits without "+" (e.g. 5581999998888).
 * Returns null when the number cannot be a valid BR phone.
 */
export function normalizeBrPhone(raw: string | null | undefined, defaultDdd?: string): string | null {
  let d = onlyDigits(raw);
  if (!d) return null;
  d = d.replace(/^0+/, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) d = d.slice(2);
  // Carrier prefix "0XX" forms like 0 21 81 9xxxx: drop 2-digit carrier code
  if (d.length === 13 || d.length === 12) d = d.slice(2);
  if ((d.length === 8 || d.length === 9) && defaultDdd) d = defaultDdd + d;
  if (d.length !== 10 && d.length !== 11) return null;
  const ddd = Number(d.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  const local = d.slice(2);
  if (local.length === 9 && local[0] !== "9") return null;
  return "55" + d;
}

/** True for BR mobile numbers (the ones that can have WhatsApp). Landlines rarely do. */
export function isBrMobile(e164: string | null | undefined): boolean {
  if (!e164) return false;
  const local = e164.slice(4);
  if (local.length === 9) return local[0] === "9";
  // Legacy 8-digit mobile (pre-9th digit) beginning with 6-9
  return local.length === 8 && /[6-9]/.test(local[0]!);
}

export function formatBrPhone(e164: string | null | undefined) {
  if (!e164) return "";
  const d = e164.startsWith("55") ? e164.slice(2) : e164;
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  if (rest.length === 9) return `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`;
  return `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
}

export function phoneFromJid(jid: string) {
  return jid.split("@")[0]!.split(":")[0]!;
}

/** BR numbers may appear with or without the 9th digit in WhatsApp JIDs. */
export function brPhoneVariants(e164: string): string[] {
  const v = new Set([e164]);
  if (e164.startsWith("55") && e164.length === 13 && e164[4] === "9") v.add(e164.slice(0, 4) + e164.slice(5));
  if (e164.startsWith("55") && e164.length === 12 && /[6-9]/.test(e164[4]!)) v.add(e164.slice(0, 4) + "9" + e164.slice(4));
  return [...v];
}

/** National part (without dial code) when `digits` is a valid number of market `id`; null otherwise. */
function nationalOf(id: MarketId, digits: string): string | null {
  const m = MARKETS[id];
  let d = digits.replace(/^0+/, "");
  // México: celulares antigos usavam 52 1 + 10 dígitos
  if (id === "MX" && d.length === 11 && d.startsWith("1")) d = d.slice(1);
  // Argentina: o WhatsApp usa 54 9 + 10 dígitos; guardamos sempre nessa forma.
  if (id === "AR") return d.length === 10 ? "9" + d : d.length === 11 && d.startsWith("9") ? d : null;
  return m.nationalLengths.includes(d.length) ? d : null;
}

/**
 * Normalizes a phone to E.164 digits without "+" for any market.
 * "+" / "00" prefix: the dial code is final (null when unknown or invalid length). Otherwise the
 * number is national for `country` (or already carries its own dial code) and never turns foreign.
 * BR keeps the original rules (including the default DDD).
 */
export function normalizePhone(raw: string | null | undefined, country: MarketId, opts: { defaultArea?: string } = {}): string | null {
  const digits = onlyDigits(raw);
  if (!digits) return null;
  const explicit = /^\s*(\+|00)/.test(raw ?? "");
  const own = marketOf(country);

  const national = (): string | null => {
    if (own.id === "BR") return normalizeBrPhone(raw, opts.defaultArea);
    // Número nacional, ou já com o código do próprio país (ex.: 521 55… no México).
    const n = nationalOf(own.id, digits) ?? (digits.startsWith(own.dialCode) ? nationalOf(own.id, digits.slice(own.dialCode.length)) : null);
    return n ? own.dialCode + n : null;
  };
  const byDialCode = (): string | null => {
    const d = explicit ? digits.replace(/^0+/, "") : digits;
    for (const m of Object.values(MARKETS)) {
      if (!d.startsWith(m.dialCode)) continue;
      if (m.id === "BR") {
        const br = d.length === 12 || d.length === 13 ? normalizeBrPhone(d) : null;
        if (br) return br;
        continue;
      }
      const n = nationalOf(m.id, d.slice(m.dialCode.length));
      if (n) return m.dialCode + n;
    }
    return null;
  };

  // Com "+"/"00" o código do país é definitivo; sem prefixo, nunca vira número estrangeiro.
  return explicit ? byDialCode() : national();
}

/** Whether the number can plausibly have WhatsApp (BR distinguishes mobile; others trust length). */
export function isLikelyMobile(e164: string | null | undefined): boolean {
  if (!e164) return false;
  const m = marketForPhone(e164);
  if (!m) return false;
  if (m.id === "BR") return isBrMobile(e164);
  return m.nationalLengths.includes(e164.length - m.dialCode.length) || (m.id === "MX" && e164.startsWith("521") && e164.length === 13);
}

function groupNational(n: string): string {
  const out: string[] = [];
  let rest = n;
  while (rest.length > 8) {
    out.push(rest.slice(0, 3));
    rest = rest.slice(3);
  }
  if (rest.length > 4) {
    const h = Math.floor(rest.length / 2);
    out.push(rest.slice(0, h), rest.slice(h));
  } else if (rest) out.push(rest);
  return out.join(" ");
}

export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = marketForPhone(e164);
  if (!m || m.id === "BR") return formatBrPhone(e164);
  return `+${m.dialCode} ${groupNational(e164.slice(m.dialCode.length))}`;
}

/** Equivalent forms of the same number as WhatsApp may report it. */
export function phoneVariants(e164: string): string[] {
  const m = marketForPhone(e164);
  if (!m || m.id === "BR") return brPhoneVariants(e164);
  const v = new Set([e164]);
  if (m.id === "MX") {
    if (e164.startsWith("521") && e164.length === 13) v.add("52" + e164.slice(3));
    else if (e164.length === 12) v.add("521" + e164.slice(2));
  }
  if (m.id === "AR") {
    if (e164.startsWith("549") && e164.length === 13) v.add("54" + e164.slice(3));
    else if (e164.length === 12) v.add("549" + e164.slice(2));
  }
  return [...v];
}
