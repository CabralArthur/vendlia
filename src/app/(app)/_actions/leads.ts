"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireSession } from "@/server/auth";
import { act, str } from "@/server/action";
import { db, businesses, leads, contactPoints, LEAD_STAGES, WEBSITE_STATUSES, suppressionList } from "@/server/db";
import { enqueue, QUEUES } from "@/server/queue";
import { SEGMENTS } from "@/server/discovery/segments";
import { rescoreLead } from "@/server/discovery/ingest";
import { setStage, logLeadEvent, audit } from "@/server/events";
import { setSiteGen } from "@/server/sites/progress";
import { llmConfigured } from "@/server/ai/llm";
import { queueOutreach } from "@/server/whatsapp/service";
import { normalizePhone } from "@/lib/phone";
import { marketOf } from "@/lib/markets";
import { normalizeName, onlyDigits } from "@/lib/text";
import { UF_DDD, type SegmentId } from "@/server/discovery/segments";

const segIds = SEGMENTS.map((s) => s.id) as [SegmentId, ...SegmentId[]];

export async function updateBusiness(fd: FormData) {
  const s = await requireSession();
  const leadId = str(fd, "leadId");
  return act(`/leads/${leadId}`, async () => {
    const [l] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.orgId, s.orgId)));
    if (!l) throw new Error("Lead não encontrado");
    const [b] = await db.select().from(businesses).where(eq(businesses.id, l.businessId));
    const state = str(fd, "state").toUpperCase() || null;
    const phoneE164 = normalizePhone(str(fd, "phone"), marketOf(b!.country).id, { defaultArea: state ? UF_DDD[state] : undefined });
    if (str(fd, "phone") && !phoneE164) throw new Error("Telefone inválido.");
    const websiteStatus = z.enum(WEBSITE_STATUSES).parse(str(fd, "websiteStatus"));
    const services = str(fd, "services").split(/\n|;/).map((x) => x.trim()).filter(Boolean).slice(0, 20);
    const cnpj = onlyDigits(str(fd, "cnpj"));
    await db
      .update(businesses)
      .set({
        name: str(fd, "name") || b!.name,
        normalizedName: normalizeName(str(fd, "name") || b!.name),
        segment: z.enum(segIds).parse(str(fd, "segment")),
        cnpj: cnpj.length === 14 ? cnpj : null,
        phone: str(fd, "phone") || null,
        phoneE164,
        email: str(fd, "email") || null,
        website: str(fd, "website") || null,
        websiteStatus,
        instagram: str(fd, "instagram").replace(/^@/, "") || null,
        address: str(fd, "address") || null,
        neighborhood: str(fd, "neighborhood") || null,
        city: str(fd, "city") || null,
        state,
        openingHours: str(fd, "openingHours") || null,
        description: str(fd, "description") || null,
        services,
        active: fd.get("active") === "on",
      })
      .where(eq(businesses.id, b!.id));
    if (phoneE164 && phoneE164 !== b!.phoneE164) {
      await db.insert(contactPoints).values({ orgId: s.orgId, businessId: b!.id, channel: "whatsapp", value: phoneE164, permission: "public_business", consentSource: "Informado/verificado pelo operador" }).onConflictDoNothing();
    }
    await rescoreLead(s.orgId, leadId);
    await logLeadEvent(s.orgId, leadId, "edit", "Dados da empresa atualizados", null, s.userId);
    return "Dados salvos e score recalculado.";
  });
}

export async function setLeadStageAction(fd: FormData) {
  const s = await requireSession();
  const leadId = str(fd, "leadId");
  const back = str(fd, "back") || `/leads/${leadId}`;
  return act(back, async () => {
    const stage = z.enum(LEAD_STAGES).parse(str(fd, "stage"));
    const [l] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.orgId, s.orgId)));
    if (!l) throw new Error("Lead não encontrado");
    if (stage === "do_not_contact") {
      const [b] = await db.select().from(businesses).where(eq(businesses.id, l.businessId));
      if (b?.phoneE164) await db.insert(suppressionList).values({ orgId: s.orgId, value: b.phoneE164, reason: "Marcado manualmente" }).onConflictDoNothing();
    }
    if (stage === "lost") await db.update(leads).set({ lostReason: str(fd, "reason") || "Marcado manualmente" }).where(eq(leads.id, leadId));
    await setStage(s.orgId, leadId, stage, s.userId, l.stage);
  });
}

export async function addNote(fd: FormData) {
  const s = await requireSession();
  const leadId = str(fd, "leadId");
  return act(`/leads/${leadId}`, async () => {
    const note = str(fd, "note");
    if (!note) throw new Error("Nota vazia");
    const [l] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.orgId, s.orgId)));
    if (!l) throw new Error("Lead não encontrado");
    await logLeadEvent(s.orgId, leadId, "note", note.slice(0, 2000), null, s.userId);
    return "Nota adicionada.";
  });
}

export async function generatePreview(fd: FormData) {
  const s = await requireSession();
  const leadId = str(fd, "leadId");
  return act(`/leads/${leadId}`, async () => {
    const [l] = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.id, leadId), eq(leads.orgId, s.orgId)));
    if (!l) throw new Error("Lead não encontrado");
    const choice = str(fd, "template");
    const mode = !choice || choice === "ai" ? "ai" : "template";
    const template = mode === "template" ? choice : undefined;
    await setSiteGen(leadId, { status: "queued", step: "", mode: mode === "ai" && llmConfigured() ? "ai" : "template", startedAt: Date.now() });
    await enqueue(QUEUES.sites, "generate", { orgId: s.orgId, leadId, mode, template }, { jobId: `site-${leadId}-${Date.now()}`, attempts: 1 });
    return mode === "ai" && llmConfigured() ? "A IA está criando o site. Leva de 1 a 4 minutos; acompanhe abaixo." : "Gerando o site…";
  });
}

export async function sendOutreach(fd: FormData) {
  const s = await requireSession();
  const leadId = str(fd, "leadId");
  return act(`/leads/${leadId}`, async () => {
    const r = await queueOutreach(s.orgId, leadId, s.userId);
    if (!r.ok) throw new Error(`Não foi possível enfileirar: ${r.reason}`);
    return "Contato enfileirado. O envio respeita horário comercial e limites do número.";
  });
}

export async function setContactPermission(fd: FormData) {
  const s = await requireSession();
  const leadId = str(fd, "leadId");
  return act(`/leads/${leadId}`, async () => {
    const permission = z.enum(["public_business", "opt_in", "opted_out"]).parse(str(fd, "permission"));
    const cpId = str(fd, "contactId");
    const [cp] = await db.select().from(contactPoints).where(and(eq(contactPoints.id, cpId), eq(contactPoints.orgId, s.orgId)));
    if (!cp) throw new Error("Contato não encontrado");
    await db.update(contactPoints).set({ permission, consentSource: str(fd, "source") || `Alterado por ${s.user.name}` }).where(eq(contactPoints.id, cp.id));
    if (permission === "opted_out") await db.insert(suppressionList).values({ orgId: s.orgId, value: cp.value, reason: "Marcado manualmente" }).onConflictDoNothing();
    if (permission !== "opted_out") await db.delete(suppressionList).where(and(eq(suppressionList.orgId, s.orgId), eq(suppressionList.value, cp.value)));
    await audit(s.orgId, s.userId, "contact.permission", cp.id, { permission });
    await logLeadEvent(s.orgId, leadId, "consent", `Permissão de contato: ${permission}`, null, s.userId);
    return "Permissão atualizada.";
  });
}

export async function discardLead(fd: FormData) {
  const s = await requireSession();
  const leadId = str(fd, "leadId");
  return act("/leads", async () => {
    const [l] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.orgId, s.orgId)));
    if (!l) throw new Error("Lead não encontrado");
    await db.update(leads).set({ lostReason: "Descartado pelo operador" }).where(eq(leads.id, leadId));
    await setStage(s.orgId, leadId, "lost", s.userId, l.stage);
    return "Lead descartado. Ele fica em Etapa → Descartados, se precisar recuperar.";
  });
}

/** The operator sent the first contact from their own phone: record it and move the lead forward. */
export async function markContacted(fd: FormData) {
  const s = await requireSession();
  const leadId = str(fd, "leadId");
  return act(`/leads/${leadId}`, async () => {
    const [l] = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.id, leadId), eq(leads.orgId, s.orgId)));
    if (!l) throw new Error("Lead não encontrado");
    await db.update(leads).set({ lastContactAt: new Date() }).where(eq(leads.id, leadId));
    await logLeadEvent(s.orgId, leadId, "sent", "Primeiro contato enviado pelo celular do operador", null, s.userId);
    await setStage(s.orgId, leadId, "contacted", s.userId);
    return "Marcado como contatado.";
  });
}
