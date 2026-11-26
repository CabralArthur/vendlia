/** Pure helpers for outbound pacing (unit-tested). Day/hour keys use America/Recife (UTC-3, no DST); business hours can use any IANA zone. */

export const TZ_OFFSET_HOURS = -3;

const DEFAULT_TZ = "America/Recife";
const fmtCache = new Map<string, Intl.DateTimeFormat>();

function localParts(now: Date, tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", weekday: "short", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  const parts = f.formatToParts(now);
  return {
    hour: Number(parts.find((p) => p.type === "hour")!.value) % 24,
    weekday: parts.find((p) => p.type === "weekday")!.value,
  };
}

/** Local hour (0-23) in `tz` (default: the operator's zone, America/Recife). */
export function localHour(now: Date, tz = DEFAULT_TZ) {
  return localParts(now, tz).hour;
}

export function localDayKey(now: Date) {
  const d = new Date(now.getTime() + TZ_OFFSET_HOURS * 3600_000);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export function localHourKey(now: Date) {
  const d = new Date(now.getTime() + TZ_OFFSET_HOURS * 3600_000);
  return d.toISOString().slice(0, 13).replace(/[-T]/g, "");
}

/** Mon–Sat within [start, end) local hours in `tz`. Sundays are never used for cold outreach. */
export function inBusinessHours(now: Date, start: number, end: number, tz = DEFAULT_TZ) {
  const { hour, weekday } = localParts(now, tz);
  if (weekday === "Sun") return false;
  return hour >= start && hour < end;
}

/** Next instant at which business hours open in `tz` (local `start`, skipping Sunday). DST-safe: steps by the hour. */
export function nextBusinessOpening(now: Date, start: number, end: number, tz = DEFAULT_TZ): Date {
  const t = new Date(now.getTime());
  t.setUTCMinutes(0, 0, 0);
  // Some zones sit on a :30 offset; step hourly but land on the first whole UTC hour that qualifies.
  for (let i = 0; i < 24 * 8; i++) {
    t.setUTCHours(t.getUTCHours() + 1);
    if (inBusinessHours(t, start, end, tz)) return t;
  }
  return new Date(now.getTime() + 3600_000);
}

/** Warm-up: new numbers start at 10/day and grow 5/day until the configured limit. */
export function effectiveDailyLimit(dailyLimit: number, warmupStartedAt: Date, now: Date) {
  const days = Math.max(0, Math.floor((now.getTime() - warmupStartedAt.getTime()) / 86400_000));
  return Math.min(dailyLimit, 10 + days * 5);
}

/** Random human-like gap between cold messages on the same number (seconds). */
export function randomGapSeconds(min = 60, max = 240) {
  return Math.floor(min + Math.random() * (max - min));
}

export { brPhoneVariants } from "@/lib/phone";

export function renderTemplate(tpl: string, vars: Record<string, string>) {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? "");
}

export function greeting(now: Date) {
  const h = localHour(now);
  return h < 12 ? "bom dia" : h < 18 ? "boa tarde" : "boa noite";
}
