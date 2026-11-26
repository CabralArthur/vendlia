import { describe, expect, it } from "vitest";
import { normalizePhone, isLikelyMobile, formatPhone, phoneVariants } from "@/lib/phone";

describe("telefone internacional", () => {
  it("número mexicano com + nunca vira brasileiro", () => {
    expect(normalizePhone("+52 55 1234 5678", "BR")).toBe("525512345678");
    expect(normalizePhone("0052 55 1234 5678", "BR")).toBe("525512345678");
  });
  it("número nacional vale para o país informado, mesmo com prefixo de outro mercado", () => {
    expect(normalizePhone("55 1234 5678", "MX")).toBe("525512345678");
    expect(normalizePhone("+52 55 1234 5678", "MX")).toBe("525512345678");
  });
  it("mantém as regras do Brasil", () => {
    expect(normalizePhone("(81) 99999-8888", "BR")).toBe("5581999998888");
    expect(normalizePhone("99999-8888", "BR", { defaultArea: "81" })).toBe("5581999998888");
    expect(normalizePhone("55 81 99999-8888", "BR")).toBe("5581999998888");
    expect(normalizePhone("51 99999-8888", "BR")).toBe("5551999998888");
  });
  it("normaliza os demais mercados", () => {
    expect(normalizePhone("912 345 678", "PT")).toBe("351912345678");
    expect(normalizePhone("(415) 555-0123", "US")).toBe("14155550123");
    expect(normalizePhone("+1 415 555 0123", "BR")).toBe("14155550123");
    expect(normalizePhone("5215512345678", "MX")).toBe("525512345678");
  });
  it("rejeita número inválido", () => {
    expect(normalizePhone("123", "US")).toBeNull();
    expect(normalizePhone(null, "US")).toBeNull();
    expect(normalizePhone("+52 123", "BR")).toBeNull();
  });
  it("sem prefixo nunca vira número estrangeiro", () => {
    expect(normalizePhone("(11) 88888-7777", "BR")).toBeNull();
    expect(normalizePhone("(51) 88888-7777", "BR")).toBeNull();
    expect(normalizePhone("5581999998888", "MX")).toBeNull();
  });
  it("com + o código do país é definitivo", () => {
    for (const c of ["BR", "MX", "US"] as const) expect(normalizePhone("+47 912 34 567", c)).toBeNull();
    expect(normalizePhone("+55 81 99999-8888", "MX")).toBe("5581999998888");
  });
  it("formata e detecta celular", () => {
    expect(formatPhone("14155550123")).toBe("+1 415 555 0123");
    expect(formatPhone("351912345678")).toBe("+351 912 345 678");
    expect(formatPhone("5581999998888")).toBe("(81) 99999-8888");
    expect(isLikelyMobile("525512345678")).toBe(true);
    expect(isLikelyMobile("558133334444")).toBe(false);
    expect(isLikelyMobile("5581999998888")).toBe(true);
    expect(isLikelyMobile("52123")).toBe(false);
  });
  it("variantes", () => {
    expect(phoneVariants("5215512345678")).toContain("525512345678");
    expect(phoneVariants("525512345678")).toContain("5215512345678");
    expect(phoneVariants("14155550123")).toEqual(["14155550123"]);
    expect(phoneVariants("5581999998888")).toEqual(["5581999998888", "558199998888"]);
  });
  it("Argentina: celular fica com 549 e as variantes cobrem 54 e 549", () => {
    expect(normalizePhone("+54 11 2345 6789", "BR")).toBe("5491123456789");
    expect(normalizePhone("+54 9 11 2345 6789", "BR")).toBe("5491123456789");
    expect(normalizePhone("11 2345 6789", "AR")).toBe("5491123456789");
    expect(normalizePhone("5491123456789", "AR")).toBe("5491123456789");
    expect(phoneVariants("5491123456789")).toEqual(expect.arrayContaining(["5491123456789", "541123456789"]));
    expect(phoneVariants("541123456789")).toEqual(expect.arrayContaining(["541123456789", "5491123456789"]));
    expect(isLikelyMobile("5491123456789")).toBe(true);
  });
});
