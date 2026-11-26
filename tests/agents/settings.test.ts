import { describe, expect, it } from "vitest";
import { agentSettings } from "@/lib/agents";
import { defaultOrgSettings } from "@/server/org";

describe("agentSettings", () => {
  it("mescla em profundidade com os padrões", () => {
    const s = agentSettings({
      ...defaultOrgSettings(),
      agents: { enabled: true, negotiator: { on: true } as any },
    });
    expect(s.enabled).toBe(true);
    expect(s.negotiator.on).toBe(true);
    expect(s.negotiator.maxDiscountPct).toBe(10);
  });

  it("padrões: tudo ligado", () => {
    const s = agentSettings(defaultOrgSettings());
    expect(s.enabled).toBe(true);
    for (const a of ["researcher", "filter", "outreach", "negotiator", "closer"] as const) expect(s[a].on).toBe(true);
    expect(s.researcher.region).toBeNull();
  });
  it("desconto máximo lido fica entre 0 e 90%", () => {
    const at = (n: number) => agentSettings({ ...defaultOrgSettings(), agents: { negotiator: { maxDiscountPct: n } as any } }).negotiator.maxDiscountPct;
    expect(at(150)).toBe(90);
    expect(at(-5)).toBe(0);
    expect(at(25)).toBe(25);
    expect(agentSettings({ ...defaultOrgSettings(), agents: { negotiator: { maxDiscountPct: Number.NaN } as any } }).negotiator.maxDiscountPct).toBe(10);
  });
});
