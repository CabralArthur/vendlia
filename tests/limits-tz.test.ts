import { beforeEach, describe, expect, it } from "vitest";
import { inBusinessHours, nextBusinessOpening, localDayKey } from "@/server/whatsapp/limits";
import { holdingText, reserveColdSlot } from "@/server/whatsapp/service";
import { redis } from "@/server/redis";
import { resetDb } from "./helpers";

const LIS = "Europe/Lisbon";

describe("horário comercial no fuso do lead", () => {
  it("Lisboa (UTC+0) numa quarta de novembro", () => {
    expect(inBusinessHours(new Date("2026-11-04T13:00:00Z"), 9, 18, LIS)).toBe(true);
    expect(inBusinessHours(new Date("2026-11-04T09:00:00Z"), 9, 18, LIS)).toBe(true);
    expect(inBusinessHours(new Date("2026-11-04T18:00:00Z"), 9, 18, LIS)).toBe(false);
    expect(nextBusinessOpening(new Date("2026-11-04T18:00:00Z"), 9, 18, LIS).toISOString()).toBe("2026-11-05T09:00:00.000Z");
  });

  it("domingo continua fora, no fuso do lead", () => {
    expect(inBusinessHours(new Date("2026-11-08T13:00:00Z"), 9, 18, LIS)).toBe(false);
    expect(nextBusinessOpening(new Date("2026-11-07T18:00:00Z"), 9, 18, LIS).toISOString()).toBe("2026-11-09T09:00:00.000Z");
  });

  it("sem tz mantém o fuso de Recife", () => {
    expect(inBusinessHours(new Date("2026-11-02T13:00:00Z"), 9, 18)).toBe(true);
    expect(inBusinessHours(new Date("2026-11-02T22:00:00Z"), 9, 18)).toBe(false);
  });

  it("atravessa o horário de verão (New York e Santiago)", () => {
    // NY: EDT (UTC-4) até 1/nov/2026, depois EST (UTC-5). Sábado 31/out 18h EDT → segunda 2/nov 9h EST = 14:00Z.
    expect(nextBusinessOpening(new Date("2026-10-31T22:00:00Z"), 9, 18, "America/New_York").toISOString()).toBe("2026-11-02T14:00:00.000Z");
    // Antes da virada: terça 27/out 9h EDT = 13:00Z.
    expect(nextBusinessOpening(new Date("2026-10-27T01:00:00Z"), 9, 18, "America/New_York").toISOString()).toBe("2026-10-27T13:00:00.000Z");
    // Santiago: verão (UTC-3) a partir de 6/set/2026. Quarta 14/out 18h = 21:00Z → quinta 9h = 12:00Z.
    expect(nextBusinessOpening(new Date("2026-10-14T21:00:00Z"), 9, 18, "America/Santiago").toISOString()).toBe("2026-10-15T12:00:00.000Z");
    // Inverno (UTC-4): quarta 24/jun 18h = 22:00Z → quinta 9h = 13:00Z.
    expect(nextBusinessOpening(new Date("2026-06-24T22:00:00Z"), 9, 18, "America/Santiago").toISOString()).toBe("2026-06-25T13:00:00.000Z");
  });

  it("mensagem de espera usa o fuso do lead", () => {
    const hours = { businessHoursStart: 9, businessHoursEnd: 18 };
    // 06h Recife = 09h Lisboa: dentro; 15h Recife = 18h Lisboa: fora.
    expect(holdingText("price_request", new Date("2026-11-04T09:00:00Z"), hours, LIS)).toMatch(/Só um instante\.$/);
    expect(holdingText("price_request", new Date("2026-11-04T18:00:00Z"), hours, LIS)).toMatch(/logo cedo, tudo bem\?$/);
  });
});

describe("limite diário de envios frios por país", () => {
  beforeEach(resetDb);
  const inst = { id: "inst-1", hourlyLimit: 1000, dailyLimit: 1000, warmupStartedAt: new Date("2025-01-01T00:00:00Z") };
  const settings = { businessHoursStart: 9, businessHoursEnd: 18 };
  // Quarta 4/nov/2026 15:00Z: 09h na Cidade do México (UTC-6), 12h em Recife.
  const now = new Date("2026-11-04T15:00:00Z");

  it("o 11º envio frio para MX atrasa; BR não é afetado", async () => {
    const r = redis();
    await r.set(`rl:${inst.id}:c:MX:${localDayKey(now)}`, "10");
    const mx = await reserveColdSlot(inst, settings, now, "MX");
    expect(mx.ok).toBe(false);
    if (!mx.ok) {
      expect(mx.until.getTime()).toBeGreaterThan(now.getTime());
      expect(mx.until.toISOString()).toBe("2026-11-05T15:00:00.000Z"); // 09h México do dia seguinte
    }
    expect(await r.get(`rl:${inst.id}:c:MX:${localDayKey(now)}`)).toBe("10");
    expect(await r.get(`rl:${inst.id}:d:${localDayKey(now)}`)).toBe("0");
    const br = await reserveColdSlot(inst, settings, now, "BR");
    expect(br.ok).toBe(true);
    expect(await r.exists(`rl:${inst.id}:c:BR:${localDayKey(now)}`)).toBe(0);
  });

  it("MX fora do horário local atrasa mesmo com a hora de Recife aberta", async () => {
    const early = new Date("2026-11-04T12:00:00Z"); // 09h Recife, 06h México
    const mx = await reserveColdSlot(inst, settings, early, "MX");
    expect(mx.ok).toBe(false);
    expect((await reserveColdSlot(inst, settings, early, "BR")).ok).toBe(true);
  });

  it("contador por país tem TTL", async () => {
    await reserveColdSlot(inst, settings, now, "MX");
    const ttl = await redis().ttl(`rl:${inst.id}:c:MX:${localDayKey(now)}`);
    expect(ttl).toBeGreaterThan(86400);
  });
});
