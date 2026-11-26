"use server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { requireRole, requireSession } from "@/server/auth";
import { act, str } from "@/server/action";
import { db, organizations } from "@/server/db";
import { AGENTS, agentSettings, defaultAgentSettings, type AgentId, type AgentSettings } from "@/lib/agents";
import { enqueueAgentRun } from "@/server/agents/schedule";
import { upsertProduct } from "@/server/agents/status";
import { audit } from "@/server/events";

/** Parses and turns a zod failure into its first (pt-BR) message, which the flash shows. */
function check<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new Error(r.error.issues[0]?.message ?? "Valor inválido.");
  return r.data;
}

const int = (min: number, max: number, label: string, fallback: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : fallback),
    z.number({ error: `${label}: informe um número.` }).int(`${label}: use um número inteiro.`).min(min, `${label}: mínimo ${min}.`).max(max, `${label}: máximo ${max}.`),
  );

export async function saveAgentSettings(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act("/agentes", async () => {
    const d = defaultAgentSettings();
    const on = (k: string) => fd.get(k) === "on";
    const n = (k: string, min: number, max: number, label: string, fallback: number) => check(int(min, max, label, fallback), str(fd, k));
    const city = str(fd, "city");
    const state = str(fd, "state").toUpperCase();
    if (city && !/^[A-Z]{2}$/.test(state)) throw new Error("UF: informe 2 letras (ex.: PE).");
    const next: AgentSettings = {
      enabled: on("enabled"),
      researcher: { on: on("researcher.on"), searchesPerDay: n("searchesPerDay", 0, 10, "Buscas por dia", d.researcher.searchesPerDay), region: city ? { city: city.slice(0, 80), state } : null },
      filter: { on: on("filter.on"), minScore: n("minScore", 0, 100, "Nota mínima", d.filter.minScore), sitesPerDay: n("sitesPerDay", 0, 100, "Sites por dia", d.filter.sitesPerDay) },
      outreach: {
        on: on("outreach.on"),
        contactsPerDay: n("contactsPerDay", 0, 200, "Contatos por dia", d.outreach.contactsPerDay),
        recoveryAfterDays: n("recoveryAfterDays", 1, 30, "Recuperar após (dias)", d.outreach.recoveryAfterDays),
        giveUpAfterDays: n("giveUpAfterDays", 1, 60, "Desistir após (dias)", d.outreach.giveUpAfterDays),
      },
      negotiator: { on: on("negotiator.on"), maxDiscountPct: n("maxDiscountPct", 0, 30, "Desconto máximo", d.negotiator.maxDiscountPct), maxRepliesPerDay: n("maxRepliesPerDay", 1, 50, "Respostas por dia", d.negotiator.maxRepliesPerDay) },
      closer: { on: on("closer.on") },
    };
    await db.update(organizations).set({ settings: sql`jsonb_set(${organizations.settings}, '{agents}', ${JSON.stringify(next)}::jsonb)` }).where(eq(organizations.id, s.orgId));
    await audit(s.orgId, s.userId, "agents.settings");
    return "Agentes atualizados.";
  });
}

/** Master switch and one agent's switch, without touching the other fields. */
export async function toggleAgent(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act("/agentes", async () => {
    const agent = check(z.enum(["master", "researcher", "filter", "outreach", "negotiator", "closer"]), str(fd, "agent"));
    const value = str(fd, "value") === "1";
    const [o] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, s.orgId));
    const cur = agentSettings(o?.settings ?? {});
    if (agent === "master") cur.enabled = value;
    else cur[agent].on = value;
    await db.update(organizations).set({ settings: sql`jsonb_set(${organizations.settings}, '{agents}', ${JSON.stringify(cur)}::jsonb)` }).where(eq(organizations.id, s.orgId));
    await audit(s.orgId, s.userId, "agents.toggle", agent, { value });
    return agent === "master" ? (value ? "Agentes ligados." : "Agentes desligados.") : `${AGENTS[agent].label} ${value ? "ligado" : "desligado"}.`;
  });
}

export async function runAgentNow(fd: FormData) {
  const s = await requireSession();
  return act("/agentes", async () => {
    const agent: AgentId = check(z.enum(["researcher", "filter", "outreach"]), str(fd, "agent"));
    await enqueueAgentRun(s.orgId, agent, "manual");
    return `${AGENTS[agent].label} vai começar em instantes.`;
  });
}

const reais = (label: string) =>
  z.preprocess(
    (v) => (typeof v === "string" ? Number(v.replace(/\./g, "").replace(",", ".")) : NaN),
    z.number({ error: `${label}: informe um valor em reais.` }).min(0, `${label}: não pode ser negativo.`).max(1_000_000, `${label}: valor muito alto.`),
  );

export async function saveProduct(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act("/agentes", async () => {
    const p = check(
      z.object({
        name: z.string().min(3, "Nome: mínimo 3 caracteres.").max(80, "Nome: máximo 80 caracteres."),
        description: z.string().max(500, "Descrição: máximo 500 caracteres."),
        setup: reais("Valor de implantação"),
        monthly: reais("Mensalidade"),
      }),
      { name: str(fd, "name"), description: str(fd, "description"), setup: str(fd, "setupPrice") || "0", monthly: str(fd, "monthlyPrice") || "0" },
    );
    const features = str(fd, "features").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 20);
    await upsertProduct(s.orgId, { name: p.name, description: p.description, features, setupPriceCents: Math.round(p.setup * 100), monthlyPriceCents: Math.round(p.monthly * 100) });
    await audit(s.orgId, s.userId, "product.save");
    return "Preço do site salvo.";
  });
}
