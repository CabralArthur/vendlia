import { and, count, countDistinct, desc, eq, gte, inArray, ne, notInArray, sql } from "drizzle-orm";
import { businesses, conversations, db, leadEvents, leads, messages, proposals, whatsappInstances } from "@/server/db";
import { getOrgSettings } from "@/server/org";
import { agentSettings } from "@/lib/agents";
import { marketForPhone, marketOf, type Currency, type MarketId } from "@/lib/markets";
import { formatMoney } from "@/lib/text";
import { localDayKey } from "@/server/whatsapp/limits";

export type LiveSpeaker = "negotiator" | "outreach" | "human" | "client";

export type Overview = {
  paused: boolean;
  needsWhatsapp: boolean;
  stats: { leadsToday: number; contactsToday: number; repliesToday: number; readyToClose: number; wonThisMonth: number };
  live: { conversationId: string; business: string; country: MarketId; agent: LiveSpeaker; text: string; at: Date }[];
  ready: { conversationId: string; business: string; country: MarketId; price: string | null; since: Date }[];
};

const LIVE_LIMIT = 20;
const READY_LIMIT = 12;
/** Mensagens das campanhas do Contato; o resto que a IA envia é conversa do Negociador. */
const OUTREACH_KINDS = ["outreach", "followup", "recovery"];

/** Meia-noite (dia) e dia 1 (mês) no fuso do operador, a partir de localDayKey (UTC−3). */
function operatorBounds(now: Date) {
  const key = localDayKey(now);
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(4, 6)) - 1;
  const d = Number(key.slice(6, 8));
  return { dayStart: new Date(Date.UTC(y, m, d, 3)), monthStart: new Date(Date.UTC(y, m, 1, 3)) };
}

function speaker(m: { direction: string; author: string; kind: string }): LiveSpeaker {
  if (m.direction === "in") return "client";
  if (m.author === "human") return "human";
  return OUTREACH_KINDS.includes(m.kind) ? "outreach" : "negotiator";
}

function countryOf(country: string | null, phone: string): MarketId {
  return country ? marketOf(country).id : (marketForPhone(phone)?.id ?? "BR");
}

export async function getOverview(orgId: string, now = new Date()): Promise<Overview> {
  const { dayStart, monthStart } = operatorBounds(now);
  const at = sql<Date>`coalesce(${messages.sentAt}, ${messages.createdAt})`;

  const [settings, [openInstance], [leadsToday], [contactsToday], [repliesToday], [readyCount], [won], liveRows, readyRows] = await Promise.all([
    getOrgSettings(orgId),
    db.select({ id: whatsappInstances.id }).from(whatsappInstances).where(and(eq(whatsappInstances.orgId, orgId), eq(whatsappInstances.status, "open"))).limit(1),
    db.select({ n: count() }).from(leads).where(and(eq(leads.orgId, orgId), gte(leads.createdAt, dayStart))),
    db.select({ n: count() }).from(messages).where(and(eq(messages.orgId, orgId), eq(messages.direction, "out"), eq(messages.kind, "outreach"), gte(messages.sentAt, dayStart))),
    db.select({ n: count() }).from(messages).where(and(eq(messages.orgId, orgId), eq(messages.direction, "in"), gte(messages.createdAt, dayStart))),
    db.select({ n: count() }).from(conversations).where(and(eq(conversations.orgId, orgId), eq(conversations.state, "HUMAN_REQUESTED"))),
    db
      .select({ n: countDistinct(leadEvents.leadId) })
      .from(leadEvents)
      .innerJoin(leads, and(eq(leads.id, leadEvents.leadId), eq(leads.orgId, orgId)))
      .where(and(eq(leadEvents.orgId, orgId), eq(leadEvents.type, "stage"), sql`${leadEvents.data}->>'to' = 'won'`, gte(leadEvents.createdAt, monthStart), eq(leads.stage, "won"))),
    db
      .select({
        conversationId: messages.conversationId,
        direction: messages.direction,
        author: messages.author,
        kind: messages.kind,
        body: messages.body,
        at,
        name: businesses.name,
        country: businesses.country,
        contactName: conversations.contactName,
        phone: conversations.phoneE164,
      })
      .from(messages)
      .innerJoin(conversations, and(eq(conversations.id, messages.conversationId), eq(conversations.orgId, orgId)))
      .leftJoin(leads, eq(leads.id, conversations.leadId))
      .leftJoin(businesses, eq(businesses.id, leads.businessId))
      .where(and(eq(messages.orgId, orgId), notInArray(messages.status, ["queued", "canceled", "failed"]), notInArray(messages.author, ["system"])))
      .orderBy(desc(at), desc(messages.createdAt))
      .limit(LIVE_LIMIT),
    db
      .select({
        conversationId: conversations.id,
        leadId: conversations.leadId,
        since: sql<Date>`coalesce(${conversations.handoffAt}, ${conversations.lastMessageAt})`,
        name: businesses.name,
        country: businesses.country,
        contactName: conversations.contactName,
        phone: conversations.phoneE164,
      })
      .from(conversations)
      .leftJoin(leads, eq(leads.id, conversations.leadId))
      .leftJoin(businesses, eq(businesses.id, leads.businessId))
      .where(and(eq(conversations.orgId, orgId), eq(conversations.state, "HUMAN_REQUESTED")))
      .orderBy(sql`coalesce(${conversations.handoffAt}, ${conversations.lastMessageAt}) desc`)
      .limit(READY_LIMIT),
  ]);

  const leadIds = readyRows.map((r) => r.leadId).filter((x): x is string => !!x);
  const props = leadIds.length
    ? await db
        .select({ leadId: proposals.leadId, setup: proposals.setupPriceCents, monthly: proposals.monthlyPriceCents, currency: proposals.currency })
        .from(proposals)
        // A canceled proposal was replaced or withdrawn: its price is not the one on the table.
        .where(and(eq(proposals.orgId, orgId), inArray(proposals.leadId, leadIds), ne(proposals.status, "canceled")))
        .orderBy(desc(proposals.createdAt))
    : [];
  const lastProposal = new Map<string, (typeof props)[number]>();
  for (const p of props) if (!lastProposal.has(p.leadId)) lastProposal.set(p.leadId, p);

  const price = (p: (typeof props)[number] | undefined) => {
    if (!p) return null;
    const cur = p.currency as Currency;
    const setup = formatMoney(p.setup, cur, "pt-BR");
    return p.monthly > 0 ? `${setup} + ${formatMoney(p.monthly, cur, "pt-BR")}/mês` : setup;
  };

  return {
    paused: !agentSettings(settings).enabled,
    needsWhatsapp: !openInstance,
    stats: {
      leadsToday: leadsToday?.n ?? 0,
      contactsToday: contactsToday?.n ?? 0,
      repliesToday: repliesToday?.n ?? 0,
      readyToClose: readyCount?.n ?? 0,
      wonThisMonth: won?.n ?? 0,
    },
    live: liveRows.map((m) => ({
      conversationId: m.conversationId,
      business: m.name ?? m.contactName ?? m.phone,
      country: countryOf(m.country, m.phone),
      agent: speaker(m),
      text: m.body,
      at: new Date(m.at),
    })),
    ready: readyRows.map((r) => ({
      conversationId: r.conversationId,
      business: r.name ?? r.contactName ?? r.phone,
      country: countryOf(r.country, r.phone),
      price: price(r.leadId ? lastProposal.get(r.leadId) : undefined),
      since: new Date(r.since),
    })),
  };
}
