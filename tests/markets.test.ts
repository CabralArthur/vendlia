import { describe, expect, it } from "vitest";
import { marketOf, marketForPhone } from "@/lib/markets";
import { agentSettings } from "@/lib/agents";
import { defaultOrgSettings } from "@/server/org";

describe("mercados", () => {
  it("resolve país para mercado", () => {
    expect(marketOf("mx").lang).toBe("es");
    expect(marketOf(undefined).id).toBe("BR");
    expect(marketOf("XX").id).toBe("BR");
  });
  it("resolve mercado pelo prefixo do telefone", () => {
    expect(marketForPhone("5215512345678")?.id).toBe("MX");
    expect(marketForPhone("14155550123")?.id).toBe("US");
    expect(marketForPhone("5581999998888")?.id).toBe("BR");
    expect(marketForPhone("999")).toBeNull();
  });
  it("configurações dos agentes trazem mercados e busca mundial", () => {
    const a = agentSettings(defaultOrgSettings());
    expect(a.markets.US).toBe(true);
    expect(a.markets.PT).toBe(false);
    expect(a.researcher.worldwide).toBe(true);
    const merged = agentSettings({ ...defaultOrgSettings(), agents: { markets: { PT: true } as never } });
    expect(merged.markets.PT).toBe(true);
    expect(merged.markets.MX).toBe(true);
  });
});
