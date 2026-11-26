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
});
