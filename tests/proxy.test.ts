import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const req = (path: string, host = "localhost:3000") => new NextRequest(`http://${host}${path}`, { headers: { host } });

describe("proxy: telas antigas", () => {
  it.each(["/discovery", "/settings", "/onboarding"])("%s redireciona (307) para /agentes no host do app", (p) => {
    const r = proxy(req(`${p}?tab=x`));
    expect(r.status).toBe(307);
    expect(new URL(r.headers.get("location")!).pathname).toBe("/agentes");
    expect(new URL(r.headers.get("location")!).search).toBe("");
  });

  it("não redireciona em domínio de cliente", () => {
    const r = proxy(req("/settings", "barbearia.com.br"));
    expect(r.status).toBe(404);
  });

  it("deixa as outras rotas do app passarem", () => {
    expect(proxy(req("/agentes")).headers.get("location")).toBeNull();
  });
});
