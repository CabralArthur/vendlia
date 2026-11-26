import { eq } from "drizzle-orm";
import { t } from "@/lib/i18n";
import { db, organizations, type OrgSettings } from "./db";

export const DEFAULT_OUTREACH_TEMPLATE = t("pt-BR", "outreachTemplate");

/**
 * Política de envio fixa. Horário e prazos deixaram de ser configuráveis: os valores salvos em orgs antigas
 * (businessHours*, followUpAfterHours, holdingReplyAfterMinutes, outreachTemplate) são ignorados.
 * Follow-up, mensagem de espera, resposta a dúvidas simples e contato inicial ficam sempre ligados.
 */
export const AUTO_POLICY = { businessHoursStart: 9, businessHoursEnd: 18, followUpAfterHours: 48, holdingReplyAfterMinutes: 5 } as const;

export function defaultOrgSettings(): OrgSettings {
  return {
    allowColdOutreach: true,
    autoReplyInformational: true,
    classifierConfidenceThreshold: 0.7,
    businessHoursStart: 9,
    businessHoursEnd: 18,
    outreachTemplate: DEFAULT_OUTREACH_TEMPLATE,
    followUpEnabled: true,
    followUpAfterHours: 48,
    holdingReply: true,
    holdingReplyAfterMinutes: 5,
  };
}

export async function getOrgSettings(orgId: string): Promise<OrgSettings> {
  const [o] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, orgId));
  return { ...defaultOrgSettings(), ...(o?.settings ?? {}) };
}
