import Link from "next/link";
import { and, asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { requireSession } from "@/server/auth";
import { db, conversations, messages, leads, businesses, intentClassifications, whatsappInstances, websites, users, type ConversationState } from "@/server/db";
import { Badge, Empty, Flag, StageBadge, cx, timeAgo, INTENT_LABEL } from "@/components/ui";
import { Flash } from "@/components/flash";
import { Submit } from "@/components/submit";
import { Composer, ScrollBottom } from "@/components/composer";
import { formatPhone } from "@/lib/phone";
import { marketForPhone, marketOf } from "@/lib/markets";
import { AGENTS } from "@/lib/agents";
import { takeOverAction, setConversationState } from "../_actions/inbox";
import { previewUrl } from "@/server/whatsapp/service";
import { isDemoInstance } from "@/lib/demo";
import { Check, CheckCheck, Clock, AlertTriangle, Bot, Hand, MessagesSquare, ExternalLink } from "lucide-react";

export const metadata = { title: "Inbox" };

type Tone = "neutral" | "blue" | "green" | "signal";

/** Etiqueta de estado da conversa, do ponto de vista de quem está falando com o cliente. */
const STATE: Record<ConversationState, [string, Tone]> = {
  AI_ACTIVE: ["IA respondendo", "blue"],
  HUMAN_REQUESTED: ["Pronto para fechar", "signal"],
  HUMAN_ASSIGNED: ["Você", "green"],
  HUMAN_ACTIVE: ["Você", "green"],
  RESOLVED: ["Encerrada", "neutral"],
};

const FILTERS = [
  { id: "all", label: "Todas" },
  { id: "ready", label: "Prontos para fechar" },
  { id: "mine", label: "Com você" },
  { id: "resolved", label: "Encerradas" },
] as const;

/** Mensagens de campanha (primeiro contato e retomadas) são do agente Contato; o resto da IA é do Negociador. */
const OUTREACH_KINDS = ["outreach", "followup", "recovery"];

function agentLabel(m: { author: string; kind: string }) {
  if (m.author === "system") return "Sistema";
  return OUTREACH_KINDS.includes(m.kind) ? AGENTS.outreach.label : AGENTS.negotiator.label;
}

function countryOf(country: string | null | undefined, phone: string) {
  return country ? marketOf(country).id : (marketForPhone(phone)?.id ?? "BR");
}

const clock = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ c?: string; tab?: string; ok?: string; err?: string }> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const tab = FILTERS.some((f) => f.id === sp.tab) ? sp.tab! : "all";
  const where: SQL[] = [eq(conversations.orgId, s.orgId)];
  if (tab === "ready") where.push(eq(conversations.state, "HUMAN_REQUESTED"));
  if (tab === "mine") where.push(inArray(conversations.state, ["HUMAN_ASSIGNED", "HUMAN_ACTIVE"]));
  if (tab === "resolved") where.push(eq(conversations.state, "RESOLVED"));

  const [list, [ready]] = await Promise.all([
    db
      .select({
        c: conversations,
        name: businesses.name,
        country: businesses.country,
        last: sql<string | null>`(select body from messages m where m.conversation_id = ${conversations.id} order by created_at desc limit 1)`,
      })
      .from(conversations)
      .leftJoin(leads, eq(leads.id, conversations.leadId))
      .leftJoin(businesses, eq(businesses.id, leads.businessId))
      .where(and(...where))
      .orderBy(desc(conversations.priority), desc(conversations.lastMessageAt))
      .limit(150),
    db.select({ n: count() }).from(conversations).where(and(eq(conversations.orgId, s.orgId), eq(conversations.state, "HUMAN_REQUESTED"))),
  ]);

  const activeId = sp.c ?? list[0]?.c.id;
  const [active] = activeId
    ? await db
        .select({ c: conversations, lead: leads, b: businesses, inst: whatsappInstances, assignee: users.name })
        .from(conversations)
        .innerJoin(whatsappInstances, eq(whatsappInstances.id, conversations.instanceId))
        .leftJoin(leads, eq(leads.id, conversations.leadId))
        .leftJoin(businesses, eq(businesses.id, leads.businessId))
        .leftJoin(users, eq(users.id, conversations.assigneeId))
        .where(and(eq(conversations.id, activeId), eq(conversations.orgId, s.orgId)))
    : [];
  const [thread, [cls], [site]] = active
    ? await Promise.all([
        db.select().from(messages).where(and(eq(messages.conversationId, active.c.id), eq(messages.orgId, s.orgId))).orderBy(asc(messages.createdAt)).limit(500),
        db.select().from(intentClassifications).where(and(eq(intentClassifications.conversationId, active.c.id), eq(intentClassifications.orgId, s.orgId))).orderBy(desc(intentClassifications.createdAt)).limit(1),
        active.lead ? db.select().from(websites).where(and(eq(websites.leadId, active.lead.id), eq(websites.orgId, s.orgId))).orderBy(desc(websites.createdAt)).limit(1) : Promise.resolve([]),
      ])
    : [[], [], []];
  if (active && active.c.unread > 0 && active.c.state !== "HUMAN_REQUESTED") await db.update(conversations).set({ unread: 0 }).where(and(eq(conversations.id, active.c.id), eq(conversations.orgId, s.orgId)));

  const readyCount = ready?.n ?? 0;
  const activeName = active ? (active.b?.name ?? active.c.contactName ?? formatPhone(active.c.phoneE164)) : "";

  return (
    <>
      <Flash sp={sp} />
      <div className="panel grid overflow-hidden lg:h-[calc(100vh-10rem)] lg:min-h-[560px] lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Lista de conversas */}
        <div className="flex min-h-0 flex-col border-b border-[var(--line)] lg:border-r lg:border-b-0">
          <div className="border-b border-[var(--line)] px-4 pt-4 pb-3">
            <h1 className="text-[1.125rem] font-semibold">Inbox</h1>
            <nav aria-label="Filtrar conversas" className="no-scrollbar -mx-1 mt-3 flex gap-1 overflow-x-auto">
              {FILTERS.map((f) => (
                <Link
                  key={f.id}
                  href={f.id === "all" ? "/inbox" : `/inbox?tab=${f.id}`}
                  aria-current={tab === f.id ? "page" : undefined}
                  className={cx(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[0.8125rem] font-medium ring-1 ring-inset transition-colors",
                    tab === f.id ? "bg-[var(--surface-3)] text-[var(--ink)] ring-[var(--line-strong)]" : "text-[var(--muted)] ring-transparent hover:text-[var(--ink)]",
                  )}
                >
                  {f.label}
                  {f.id === "ready" && readyCount > 0 && <span className="num rounded-full bg-[var(--brand)] px-1.5 text-[0.6875rem] leading-4 text-[var(--ink)]">{readyCount}</span>}
                </Link>
              ))}
            </nav>
          </div>
          <ul className="scroll-thin max-h-[42vh] min-h-0 flex-1 overflow-y-auto lg:max-h-none">
            {list.length === 0 && (
              <li className="muted px-6 py-10 text-center text-sm">
                {tab === "ready" ? "Nenhum cliente pronto para fechar agora. Quando alguém quiser fechar, a conversa aparece aqui." : "Nenhuma conversa aqui."}
              </li>
            )}
            {list.map(({ c, name, country, last }) => {
              const [label, tone] = STATE[c.state];
              const selected = c.id === activeId;
              return (
                <li key={c.id}>
                  <Link
                    href={`/inbox?${tab === "all" ? "" : `tab=${tab}&`}c=${c.id}`}
                    aria-current={selected ? "true" : undefined}
                    className={cx(
                      "relative flex gap-3 border-b border-[var(--line)] px-4 py-3 transition-colors",
                      selected ? "bg-[var(--surface-2)]" : "hover:bg-[color-mix(in_oklab,var(--surface-2)_60%,transparent)]",
                      c.state === "HUMAN_REQUESTED" && "before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-[var(--brand)]",
                    )}
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[var(--radius-sm)] bg-[var(--surface-2)] text-[1.125rem] ring-1 ring-[var(--line)]">
                      <Flag country={countryOf(country, c.phoneE164)} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium">{name ?? c.contactName ?? formatPhone(c.phoneE164)}</span>
                        <span className="num shrink-0 text-[0.6875rem] text-[var(--muted)]">{timeAgo(c.lastMessageAt)}</span>
                      </span>
                      <span className="muted mt-0.5 block truncate text-[0.8125rem]">{last ?? "Sem mensagens"}</span>
                      <span className="mt-1.5 flex items-center gap-1.5">
                        <Badge tone={tone}>{label}</Badge>
                        {c.unread > 0 && <span className="num rounded-full bg-[var(--surface-3)] px-1.5 text-[0.6875rem] leading-4 text-[var(--ink)]" aria-label={`${c.unread} não lidas`}>{c.unread}</span>}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Conversa */}
        <div className="flex min-h-[520px] flex-col lg:min-h-0">
          {!active ? (
            <div className="grid flex-1 place-items-center p-6">
              <Empty title="Nenhuma conversa ainda" icon={<MessagesSquare size={18} />}>
                As respostas dos clientes aparecem aqui. A IA conversa sozinha e avisa quando alguém estiver pronto para fechar.
              </Empty>
            </div>
          ) : (
            <>
              <header className="border-b border-[var(--line)] px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Flag country={countryOf(active.b?.country, active.c.phoneE164)} className="text-[1.375rem]" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="truncate text-[1rem] font-semibold">{activeName}</h2>
                        <Badge tone={STATE[active.c.state][1]}>{STATE[active.c.state][0]}</Badge>
                      </div>
                      <div className="muted text-[0.75rem]">
                        <span className="num">{formatPhone(active.c.phoneE164)}</span>
                        {active.assignee && (active.c.state === "HUMAN_ACTIVE" || active.c.state === "HUMAN_ASSIGNED") ? `, com ${active.assignee}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {active.c.state !== "HUMAN_ACTIVE" && (
                      <form action={takeOverAction} data-tour="takeover">
                        <input type="hidden" name="conversationId" value={active.c.id} />
                        <Submit className="btn btn-primary btn-sm" pendingText="Assumindo…"><Hand size={14} aria-hidden /> Assumir</Submit>
                      </form>
                    )}
                    {active.c.state !== "AI_ACTIVE" && active.c.state !== "RESOLVED" && (
                      <form action={setConversationState}>
                        <input type="hidden" name="conversationId" value={active.c.id} />
                        <input type="hidden" name="to" value="AI_ACTIVE" />
                        <Submit className="btn btn-secondary btn-sm" pendingText="Devolvendo…"><Bot size={14} aria-hidden /> Devolver para a IA</Submit>
                      </form>
                    )}
                    {active.c.state !== "RESOLVED" && (
                      <form action={setConversationState}>
                        <input type="hidden" name="conversationId" value={active.c.id} />
                        <input type="hidden" name="to" value="RESOLVED" />
                        <Submit className="btn btn-quiet btn-sm" pendingText="Encerrando…">Encerrar</Submit>
                      </form>
                    )}
                  </div>
                </div>
                {(active.lead || cls) && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.8125rem]">
                    {active.lead && <StageBadge stage={active.lead.stage} />}
                    {cls && (
                      <span className="text-[var(--muted)]">
                        Cliente: <span className="text-[var(--ink)]">{INTENT_LABEL[cls.intent] ?? cls.intent}</span>
                        {cls.urgency === "high" && <span className="text-[var(--warn)]">, responder logo</span>}
                      </span>
                    )}
                    <span className="ml-auto flex items-center gap-4">
                      {site && (
                        <a href={previewUrl(site)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[var(--muted)] hover:text-[var(--ink)]">
                          Site enviado <ExternalLink size={12} aria-hidden />
                        </a>
                      )}
                      {active.lead && <Link href={`/leads/${active.lead.id}`} className="font-medium text-[var(--brand-ink)] hover:underline">Abrir lead</Link>}
                    </span>
                  </div>
                )}
              </header>

              <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto bg-[var(--bg)] px-5 py-5" aria-label={`Conversa com ${activeName}`}>
                {thread
                  .filter((m) => !(m.kind === "holding" && m.status === "canceled"))
                  .map((m) => {
                    const fromClient = m.direction === "in";
                    const human = m.direction === "out" && m.author === "human";
                    return (
                      <div key={m.id} className={cx("flex flex-col", fromClient ? "items-start" : "items-end")}>
                        {!fromClient && (
                          <span className={cx("mb-1 inline-flex items-center gap-1 px-1 text-[0.6875rem] font-medium", human ? "text-[var(--muted)]" : "text-[var(--brand-ink)]")}>
                            {human ? "Você" : <><Bot size={11} aria-hidden /> {agentLabel(m)}</>}
                          </span>
                        )}
                        <div
                          className={cx(
                            "max-w-[78%] rounded-[var(--radius)] px-3.5 py-2 text-sm leading-relaxed",
                            fromClient && "rounded-bl-[4px] bg-[var(--surface-2)] ring-1 ring-[var(--line)]",
                            human && "rounded-br-[4px] bg-[var(--brand)] text-[var(--ink)]",
                            !fromClient && !human && "rounded-br-[4px] bg-[var(--brand-soft)] ring-1 ring-[color-mix(in_oklab,var(--brand)_35%,var(--line))]",
                          )}
                        >
                          <div className="whitespace-pre-wrap break-words">{m.body}</div>
                          <div className={cx("mt-1 flex items-center justify-end gap-1 text-[0.6875rem]", human ? "text-[color-mix(in_oklab,var(--ink)_85%,transparent)]" : "text-[var(--muted)]")}>
                            {m.kind === "holding" && <span>{m.status === "queued" ? "espera, sai se você não responder" : "espera"}</span>}
                            <span className="num">{clock(new Date(m.createdAt))}</span>
                            {m.direction === "out" &&
                              (m.status === "queued" ? <Clock size={11} aria-label="Na fila" />
                              : m.status === "failed" ? <AlertTriangle size={11} className="text-[var(--danger-ink)]" aria-label="Falhou" />
                              : m.status === "read" ? <CheckCheck size={12} aria-label="Lida" />
                              : m.status === "delivered" ? <CheckCheck size={12} aria-label="Entregue" />
                              : m.status === "canceled" ? <span>cancelada</span>
                              : <Check size={12} aria-label="Enviada" />)}
                          </div>
                          {m.status === "failed" && m.error && <div className="mt-1 text-[0.6875rem] text-[var(--danger-ink)]">{m.error.slice(0, 120)}</div>}
                        </div>
                      </div>
                    );
                  })}
                <ScrollBottom dep={thread.length} />
              </div>

              {active.c.state === "AI_ACTIVE" && (
                <p className="border-t border-[var(--line)] px-5 pt-3 text-[0.75rem] text-[var(--muted)]">A IA está respondendo. Se você enviar uma mensagem, assume a conversa e a IA para.</p>
              )}
              <Composer
                conversationId={active.c.id}
                suggestion={cls?.suggestedReply}
                disabled={
                  isDemoInstance(active.inst.name)
                    ? "Conversa de exemplo. Com um número real conectado, sua resposta sai pelo WhatsApp."
                    : active.lead?.stage === "do_not_contact"
                      ? "Este contato pediu para não receber mensagens."
                      : undefined
                }
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}
