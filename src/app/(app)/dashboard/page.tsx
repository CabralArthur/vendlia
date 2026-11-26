import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { requireSession } from "@/server/auth";
import { getOverview, type LiveSpeaker, type Overview } from "@/server/overview";
import { getAgentFeed, getAgentStatuses } from "@/server/agents/status";
import { AGENTS, type AgentId } from "@/lib/agents";
import { AgentOffice } from "@/components/agent-office";
import { Live } from "@/components/live";
import { Flash } from "@/components/flash";
import { Badge, Flag, Notice, PageHeader, Section, Stat, cx, timeAgo } from "@/components/ui";
import { toggleAgent } from "../_actions/agents";

export const metadata = { title: "Visão geral" };

const SPEAKER: Record<LiveSpeaker, { label: string; tone: "neutral" | "blue" | "dark" | "green" }> = {
  client: { label: "Cliente", tone: "neutral" },
  negotiator: { label: "Negociador", tone: "blue" },
  outreach: { label: "Contato", tone: "dark" },
  human: { label: "Você", tone: "green" },
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const [o, statuses, [latest]] = await Promise.all([getOverview(s.orgId), getAgentStatuses(s.orgId), getAgentFeed(s.orgId, 1)]);
  const n = (v: number) => v.toLocaleString("pt-BR");

  return (
    <>
      <PageHeader
        title="Visão geral"
        subtitle="Os agentes prospectam e conversam sozinhos. Você entra quando um cliente quer fechar."
        actions={
          <Link href="/inbox" className="btn btn-secondary">
            <MessagesSquare size={16} aria-hidden /> Abrir Inbox
          </Link>
        }
      />
      <Flash sp={sp} />

      {(o.paused || o.needsWhatsapp) && (
        <div className="mb-6 grid gap-3">
          {o.paused && (
            <Notice tone="warn" title="Agentes pausados">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>Nenhum agente está prospectando nem respondendo clientes.</span>
                <form action={toggleAgent}>
                  <input type="hidden" name="agent" value="master" />
                  <input type="hidden" name="value" value="1" />
                  <button className="btn btn-primary btn-sm">Ligar agentes</button>
                </form>
              </div>
            </Notice>
          )}
          {o.needsWhatsapp && (
            <Notice tone="info" title="Conecte seu WhatsApp">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>Sem um número conectado, o Contato não consegue enviar as primeiras mensagens.</span>
                <Link href="/agentes" className="btn btn-secondary btn-sm">Conectar em Agentes</Link>
              </div>
            </Notice>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Leads hoje" value={n(o.stats.leadsToday)} />
        <Stat label="Contatos hoje" value={n(o.stats.contactsToday)} />
        <Stat label="Respostas hoje" value={n(o.stats.repliesToday)} />
        <Stat label="Prontos para fechar" value={n(o.stats.readyToClose)} emphasis={o.stats.readyToClose > 0} />
        <Stat label="Vendas no mês" value={n(o.stats.wonThisMonth)} />
      </div>

      <div className="mt-6">
        <AgentOffice statuses={statuses} />
        {latest && (
          <p className="-mt-3 mb-6 truncate px-1 text-[0.8125rem] text-[var(--muted)]">
            <span className="font-medium text-[var(--ink)]">{AGENTS[latest.agent as AgentId]?.label ?? latest.agent}</span>
            {": "}
            {latest.message}
            <span className="subtle"> · {timeAgo(latest.createdAt)}</span>
          </p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Section
          className="lg:order-2"
          title="Prontos para fechar"
          description="Clientes que querem comprar. A IA parou e espera você."
        >
          <ReadyList ready={o.ready} />
        </Section>
        <Section className="lg:order-1" title="Conversas agora" description="As últimas mensagens entre os agentes e os clientes.">
          <LiveStream live={o.live} />
        </Section>
      </div>

      <Live refreshOn={["agent", "message", "conversation"]} />
    </>
  );
}

function Quiet({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[var(--radius-lg)] border border-dashed border-[var(--line-strong)] px-5 py-8 text-center text-sm leading-6 text-[var(--muted)]">{children}</p>;
}

function LiveStream({ live }: { live: Overview["live"] }) {
  if (!live.length) return <Quiet>Nenhuma conversa ainda. Assim que o Contato enviar as primeiras mensagens, elas aparecem aqui.</Quiet>;
  return (
    <ol className="panel scroll-thin max-h-[36rem] divide-y divide-[var(--line)] overflow-y-auto">
      {live.map((m, i) => {
        const who = SPEAKER[m.agent];
        const fromClient = m.agent === "client";
        return (
          <li key={`${m.conversationId}-${m.at.getTime()}-${i}`}>
            <Link href={`/inbox?c=${m.conversationId}`} className="group block px-4 py-3 transition-colors hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]">
              <div className="flex min-w-0 items-center gap-2 text-[0.8125rem]">
                <Flag country={m.country} />
                <span className="min-w-0 truncate font-medium group-hover:text-[var(--brand-ink)]">{m.business}</span>
                <Badge tone={who.tone}>{who.label}</Badge>
                <time dateTime={m.at.toISOString()} className="subtle ml-auto shrink-0 text-[0.75rem]">{timeAgo(m.at)}</time>
              </div>
              <p
                className={cx(
                  "mt-2 line-clamp-2 w-fit max-w-[92%] rounded-[var(--radius)] border px-3 py-2 text-[0.8125rem] leading-5",
                  fromClient
                    ? "rounded-tl-[4px] border-[var(--line-strong)] bg-[var(--surface-2)]"
                    : "ml-auto rounded-tr-[4px] border-[color-mix(in_oklab,var(--brand)_30%,var(--line))] bg-[var(--brand-soft)]",
                )}
              >
                {m.text}
              </p>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

function ReadyList({ ready }: { ready: Overview["ready"] }) {
  if (!ready.length) return <Quiet>Ninguém pronto para fechar agora. Quando um cliente mostrar interesse, a IA pausa a conversa e ele aparece aqui.</Quiet>;
  return (
    <ul className="grid gap-3">
      {ready.map((r) => (
        <li
          key={r.conversationId}
          className="rounded-[var(--radius-lg)] border border-[color-mix(in_oklab,var(--brand)_45%,var(--line))] bg-[linear-gradient(160deg,var(--brand-soft),var(--surface)_70%)] p-4 shadow-[var(--glow)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Flag country={r.country} />
            <span className="min-w-0 truncate font-display text-[0.9375rem] font-medium">{r.business}</span>
          </div>
          <div className={cx("mt-2 text-[0.9375rem]", r.price ? "num text-[var(--ink)]" : "text-[var(--muted)]")}>{r.price ?? "Ainda sem proposta de preço"}</div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <time dateTime={r.since.toISOString()} className="text-[0.75rem] text-[var(--muted)]">Chamou você {timeAgo(r.since)}</time>
            <Link href={`/inbox?c=${r.conversationId}`} className="btn btn-primary btn-sm">Abrir conversa</Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
