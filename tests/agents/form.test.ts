import { describe, expect, it } from "vitest";
import { defaultAgentSettings } from "@/lib/agents";
import { parseAgentSettings, parseReais } from "@/lib/agent-form";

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

describe("parseAgentSettings", () => {
  const d = defaultAgentSettings();
  it("checkboxes ligam/desligam e vazio cai no padrão", () => {
    const s = parseAgentSettings(fd({ enabled: "on", "filter.on": "on", minScore: "" }), d);
    expect(s.enabled).toBe(true);
    expect(s.filter.on).toBe(true);
    expect(s.outreach.on).toBe(false);
    expect(s.filter.minScore).toBe(d.filter.minScore);
  });
  it("rejeita fora da faixa", () => {
    expect(() => parseAgentSettings(fd({ maxDiscountPct: "31" }), d)).toThrow("Desconto máximo: máximo 30.");
    expect(() => parseAgentSettings(fd({ contactsPerDay: "abc" }), d)).toThrow("informe um número");
  });
  it("cidade exige UF; cidade vazia dá região nula", () => {
    expect(() => parseAgentSettings(fd({ city: "Recife" }), d)).toThrow("UF: informe 2 letras");
    expect(parseAgentSettings(fd({ city: "Recife", state: "pe" }), d).researcher.region).toEqual({ city: "Recife", state: "PE" });
    expect(parseAgentSettings(fd({ city: "", state: "PE" }), d).researcher.region).toBeNull();
  });
  it("desistir deve ser depois de recuperar", () => {
    expect(() => parseAgentSettings(fd({ recoveryAfterDays: "5", giveUpAfterDays: "5" }), d)).toThrow("maior que");
  });
});
