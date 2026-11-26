import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { businesses, db, leads } from "@/server/db";
import { QuotaError, assertQuota } from "@/server/billing";
import { llmJson } from "@/server/ai/llm";
import { setStage } from "@/server/events";
import { QUEUES, enqueue } from "@/server/queue";
import { isSuppressed } from "@/server/whatsapp/service";
import type { AgentCtx, AgentOutcome } from "./runtime";

const CANDIDATE_LIMIT = 40;
const BATCH = 20;

const decisionsSchema = z.object({
  decisions: z.array(z.object({ leadId: z.string(), keep: z.boolean(), reason: z.string().min(3).max(200) })),
});

const SYSTEM = `Você é o Filtro de uma equipe de vendas que oferece sites para negócios locais brasileiros.
Para cada lead decida se vale a pena gerar uma demonstração de site e abordar o dono: mantenha negócios ativos, com boa reputação e sem site bom; descarte os que dificilmente fecham.
Responda somente JSON: {"decisions":[{"leadId":"...","keep":true,"reason":"motivo curto em português"}]} com uma decisão para cada lead.`;

type Candidate = {
  id: string;
  score: number;
  stage: string;
  name: string;
  segment: string;
  city: string | null;
  phoneE164: string | null;
  website: string | null;
  rating: number | null;
  ratingCount: number | null;
  factors: { label: string; points: number }[];
  waExists: boolean | null;
};

/** Qualifies or discards the best undiscovered leads and queues demo-site generation for the ones kept. */
export async function runFilter(ctx: AgentCtx, fetchImpl?: typeof fetch): Promise<AgentOutcome> {
  const { minScore, sitesPerDay } = ctx.settings.filter;
  const { orgId } = ctx;

  const rows: Candidate[] = await db
    .select({
      id: leads.id,
      score: leads.score,
      stage: leads.stage,
      name: businesses.name,
      segment: businesses.segment,
      city: businesses.city,
      phoneE164: businesses.phoneE164,
      website: businesses.website,
      rating: businesses.rating,
      ratingCount: businesses.ratingCount,
      factors: leads.scoreFactors,
      waExists: sql<boolean | null>`(select wa_exists from contact_points cp where cp.business_id = ${businesses.id} and cp.channel = 'whatsapp' limit 1)`,
    })
    .from(leads)
    .innerJoin(businesses, eq(businesses.id, leads.businessId))
    .where(
      and(
        eq(leads.orgId, orgId),
        inArray(leads.stage, ["discovered", "qualified"]),
        sql`not exists (select 1 from websites w where w.lead_id = ${leads.id})`,
      ),
    )
    .orderBy(desc(leads.score))
    .limit(CANDIDATE_LIMIT);

  let qualified = 0;
  let discarded = 0;
  let sites = 0;
  let quotaHit = false;

  const discard = async (c: Candidate, reason: string) => {
    await db.update(leads).set({ lostReason: `Filtro: ${reason}` }).where(and(eq(leads.id, c.id), eq(leads.orgId, orgId)));
    await setStage(orgId, c.id, "lost", null, c.stage);
    await ctx.log("discarded", `${c.name} descartado — ${reason}`, { leadId: c.id });
    discarded++;
  };

  const keep = async (c: Candidate, reason: string) => {
    if (c.stage === "discovered") await setStage(orgId, c.id, "qualified", null, c.stage);
    let siteNote = "";
    if (sites < sitesPerDay && !quotaHit) {
      try {
        await assertQuota(orgId, "site");
        await enqueue(QUEUES.sites, "generate", { orgId, leadId: c.id, mode: "ai" }, { jobId: `site-${c.id}-${Date.now()}`, attempts: 1 });
        sites++;
        siteNote = " — site na fila";
      } catch (e) {
        if (!(e instanceof QuotaError)) throw e;
        quotaHit = true;
        await ctx.log("quota", e.message);
      }
    }
    await ctx.log("qualified", `${c.name} qualificado — ${reason}${siteNote}`, { leadId: c.id });
    qualified++;
  };

  // Deterministic pre-filter: only reachable leads go to the AI.
  const reachable: Candidate[] = [];
  for (const c of rows) {
    if (!c.phoneE164) await discard(c, "sem telefone");
    else if (await isSuppressed(orgId, c.phoneE164)) await discard(c, "número na lista de supressão");
    else if (c.waExists === false) await discard(c, "número sem WhatsApp");
    else reachable.push(c);
  }

  for (let i = 0; i < reachable.length; i += BATCH) {
    const batch = reachable.slice(i, i + BATCH);
    const payload = batch.map((c) => ({
      leadId: c.id,
      nome: c.name,
      segmento: c.segment,
      cidade: c.city,
      score: c.score,
      fatores: c.factors.map((f) => `${f.label} (${f.points})`),
      notaGoogle: c.rating,
      avaliacoesGoogle: c.ratingCount,
      temSite: !!c.website,
    }));
    const ai = await llmJson(orgId, "agent_filter", { system: SYSTEM, user: JSON.stringify(payload), schema: decisionsSchema, maxTokens: 2000 }, fetchImpl);
    const byId = new Map(ai?.data.decisions.map((d) => [d.leadId, d]) ?? []);
    for (const c of batch) {
      const d = byId.get(c.id);
      const ok = d ? d.keep : c.score >= minScore;
      const reason = d ? d.reason : ok ? `score ${c.score} acima do mínimo` : `score ${c.score} abaixo do mínimo`;
      if (ok) await keep(c, reason);
      else await discard(c, reason);
    }
  }

  return { summary: `${qualified} qualificados, ${discarded} descartados, ${sites} sites na fila`, stats: { qualified, discarded, sites } };
}
