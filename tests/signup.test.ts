import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, organizations, users } from "@/server/db";
import { env, resetEnvCache } from "@/server/env";
import { signupAction } from "@/app/(auth)/actions";
import { resetDb } from "./helpers";

// "server-only" refuses to load outside a React Server Components build.
vi.mock("server-only", () => ({}));

function form() {
  const fd = new FormData();
  fd.set("name", "Fulano de Tal");
  fd.set("orgName", "Empresa X");
  fd.set("email", "fulano@x.test");
  fd.set("password", "senha-forte-123");
  fd.set("terms", "on");
  return fd;
}

/** The redirect target a server action threw (Next encodes it in the error digest). */
async function redirectOf(p: Promise<unknown>): Promise<string> {
  const e = (await p.then(() => null, (err: unknown) => err)) as { digest?: string } | null;
  expect(e?.digest, "a ação deveria redirecionar").toMatch(/^NEXT_REDIRECT/);
  return e!.digest!.split(";")[2]!;
}

describe("cadastro público", () => {
  const saved = process.env.ALLOW_SIGNUP;
  beforeEach(async () => {
    await resetDb();
    resetEnvCache();
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.ALLOW_SIGNUP;
    else process.env.ALLOW_SIGNUP = saved;
    resetEnvCache();
  });

  for (const value of [undefined, "false"]) {
    it(`desligado (ALLOW_SIGNUP=${value ?? "ausente"}): retorna erro e não cria usuário nem organização`, async () => {
      if (value === undefined) delete process.env.ALLOW_SIGNUP;
      else process.env.ALLOW_SIGNUP = value;
      const to = await redirectOf(signupAction(form()));
      expect(to).toMatch(/^\/login\?err=/);
      expect(decodeURIComponent(to)).toContain("Cadastro desativado");
      expect(await db.select().from(users)).toEqual([]);
      expect(await db.select().from(organizations)).toEqual([]);
    });
  }
});

describe("ALLOW_SIGNUP tolerante", () => {
  const saved = process.env.ALLOW_SIGNUP;
  afterEach(() => {
    if (saved === undefined) delete process.env.ALLOW_SIGNUP;
    else process.env.ALLOW_SIGNUP = saved;
    resetEnvCache();
  });

  const cases: [string | undefined, boolean][] = [
    [undefined, false],
    ["", false],
    ["1", false],
    ["false", false],
    ["False", false],
    ["TRUE", true],
    [" true ", true],
    ["true", true],
  ];
  for (const [value, on] of cases) {
    it(`ALLOW_SIGNUP=${JSON.stringify(value ?? "ausente")} não derruba o env e liga=${on}`, () => {
      if (value === undefined) delete process.env.ALLOW_SIGNUP;
      else process.env.ALLOW_SIGNUP = value;
      resetEnvCache();
      expect(() => env()).not.toThrow();
      expect(env().ALLOW_SIGNUP).toBe(on);
    });
  }
});
