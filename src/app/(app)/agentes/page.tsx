import { requireSession } from "@/server/auth";
import { getOrgSettings } from "@/server/org";
import { AGENTS, agentSettings, type AgentId } from "@/lib/agents";
import { getActiveProduct, getAgentFeed, getAgentStatuses, type AgentStatus } from "@/server/agents/status";
import { runAgentNow, saveAgentSettings, saveProduct, toggleAgent } from "../_actions/agents";
import { Badge, Card, Check, Field, Notice, PageHeader, Stat, timeAgo } from "@/components/ui";
import { Flash } from "@/components/flash";
import { Live } from "@/components/live";
import { AgentOffice } from "@/components/agent-office";
import { Play } from "lucide-react";

export const metadata = { title: "Agentes" };

const STATE: Record<AgentStatus["state"], [string, "neutral" | "green" | "blue" | "red"]> = {
  off: ["Desligado", "neutral"],
  idle: ["Em espera", "green"],
  working: ["Trabalhando", "blue"],
  error: ["Com erro", "red"],
};
const STAT_LABEL: Record<string, string> = {
  searches: "buscas", qualified: "qualificados", discarded: "descartados", sites: "sites", contacted: "contatados",
  recovered: "recuperados", gaveUp: "desistências", escalations: "escalados", handoffs: "entregues", replies: "respostas",
  edits: "ajustes no site", offers: "propostas",
};
const reais = (cents: number) => (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function num(name: string, label: string, v: number, min: number, max: number, hint?: string) {
  return (
    <Field label={label} hint={hint} className="w-36">
      <input className="field" name={name} type="number" min={min} max={max} step={1} defaultValue={v} />
    </Field>
  );
}

export default async function AgentesPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const [org, statuses, feed, product] = await Promise.all([getOrgSettings(s.orgId), getAgentStatuses(s.orgId), getAgentFeed(s.orgId), getActiveProduct(s.orgId, "BRL")]);
  const cfg = agentSettings(org);

  const fields: Record<AgentId, React.ReactNode> = {
    researcher: (
      <>
        {num("searchesPerDay", "Buscas por dia", cfg.researcher.searchesPerDay, 0, 10)}
        <Field label="Cidade" optional className="w-44"><input className="field" name="city" maxLength={80} defaultValue={cfg.researcher.region?.city ?? ""} /></Field>
        <Field label="UF" className="w-20"><input className="field uppercase" name="state" maxLength={2} defaultValue={cfg.researcher.region?.state ?? ""} /></Field>
      </>
    ),
    filter: (
      <>
        {num("minScore", "Nota mínima", cfg.filter.minScore, 0, 100)}
        {num("sitesPerDay", "Sites por dia", cfg.filter.sitesPerDay, 0, 100)}
      </>
    ),
    outreach: (
      <>
        {num("contactsPerDay", "Contatos por dia", cfg.outreach.contactsPerDay, 0, 200)}
        {num("recoveryAfterDays", "Recuperar após (dias)", cfg.outreach.recoveryAfterDays, 1, 30)}
        {num("giveUpAfterDays", "Desistir após (dias)", cfg.outreach.giveUpAfterDays, 1, 60)}
      </>
    ),
    negotiator: (
      <>
        {num("maxDiscountPct", "Desconto máximo (%)", cfg.negotiator.maxDiscountPct, 0, 30)}
        {num("maxRepliesPerDay", "Respostas por dia", cfg.negotiator.maxRepliesPerDay, 1, 50)}
      </>
    ),
    closer: null,
  };

  /** Each card posts the whole settings object, so keep the other agents' values as hidden inputs. */
  const hidden = (except: AgentId) => (
    <>
      {cfg.enabled && <input type="hidden" name="enabled" value="on" />}
      {(Object.keys(AGENTS) as AgentId[]).filter((a) => a !== except && cfg[a].on).map((a) => <input key={a} type="hidden" name={`${a}.on`} value="on" />)}
      {except !== "researcher" && (
        <>
          <input type="hidden" name="searchesPerDay" value={cfg.researcher.searchesPerDay} />
          <input type="hidden" name="city" value={cfg.researcher.region?.city ?? ""} />
          <input type="hidden" name="state" value={cfg.researcher.region?.state ?? ""} />
        </>
      )}
      {except !== "filter" && (
        <>
          <input type="hidden" name="minScore" value={cfg.filter.minScore} />
          <input type="hidden" name="sitesPerDay" value={cfg.filter.sitesPerDay} />
        </>
      )}
      {except !== "outreach" && (
        <>
          <input type="hidden" name="contactsPerDay" value={cfg.outreach.contactsPerDay} />
          <input type="hidden" name="recoveryAfterDays" value={cfg.outreach.recoveryAfterDays} />
          <input type="hidden" name="giveUpAfterDays" value={cfg.outreach.giveUpAfterDays} />
        </>
      )}
      {except !== "negotiator" && (
        <>
          <input type="hidden" name="maxDiscountPct" value={cfg.negotiator.maxDiscountPct} />
          <input type="hidden" name="maxRepliesPerDay" value={cfg.negotiator.maxRepliesPerDay} />
        </>
      )}
    </>
  );

  return (
    <>
      <PageHeader
        title="Agentes"
        subtitle="Cinco agentes cuidam da prospecção até o fechamento. Você define os limites."
        actions={
          <form action={toggleAgent}>
            <input type="hidden" name="agent" value="master" />
            <input type="hidden" name="value" value={cfg.enabled ? "0" : "1"} />
            <button className={`btn ${cfg.enabled ? "btn-secondary" : "btn-primary"}`}>{cfg.enabled ? "Desligar todos" : "Ligar agentes"}</button>
          </form>
        }
      />
      <Flash sp={sp} />
      {!cfg.enabled && <div className="mb-5"><Notice tone="warn">Os agentes estão desligados. Ligue o interruptor geral e cada agente que quiser usar.</Notice></div>}

      <AgentOffice statuses={statuses} />

      <Card
        className="mb-6"
        title="Preço do site"
        description="O Negociador usa estes valores nas conversas."
      >
        {!product && <div className="mb-4"><Notice tone="warn">O Negociador não fala de preço sem isso.</Notice></div>}
        <form action={saveProduct} className="grid gap-4 md:grid-cols-2">
          <Field label="Nome do produto"><input className="field" name="name" required minLength={3} maxLength={80} defaultValue={product?.name ?? "Site profissional"} /></Field>
          <Field label="Descrição" optional><input className="field" name="description" maxLength={500} defaultValue={product?.description ?? ""} /></Field>
          <Field label="Implantação (R$)"><input className="field" name="setupPrice" inputMode="decimal" defaultValue={product ? reais(product.setupPriceCents) : ""} placeholder="0,00" /></Field>
          <Field label="Mensalidade (R$)"><input className="field" name="monthlyPrice" inputMode="decimal" defaultValue={product ? reais(product.monthlyPriceCents) : ""} placeholder="0,00" /></Field>
          <Field label="O que está incluso" optional hint="Um item por linha." className="md:col-span-2">
            <textarea className="field" name="features" rows={3} defaultValue={(product?.features ?? []).join("\n")} />
          </Field>
          <div className="md:col-span-2"><button className="btn btn-primary">Salvar preço</button></div>
        </form>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {statuses.map((st) => {
          const a = AGENTS[st.agent];
          const [stateLabel, tone] = STATE[st.state];
          const todayEntries = Object.entries(st.today);
          return (
            <Card
              key={st.agent}
              title={<span className="flex items-center gap-2">{a.label} <Badge tone={tone}>{stateLabel}</Badge></span>}
              description={`${a.role} ${a.schedule ? `Roda todo dia às ${a.schedule}.` : "Roda quando o cliente responde."}`}
              action={
                a.schedule && (
                  <form action={runAgentNow}>
                    <input type="hidden" name="agent" value={st.agent} />
                    <button className="btn btn-secondary btn-sm" disabled={!cfg.enabled || !st.on}><Play size={14} /> Rodar agora</button>
                  </form>
                )
              }
            >
              <div className="mb-4 text-[0.8125rem]">
                {st.lastRun ? (
                  <p>
                    <span className="muted">Última execução {timeAgo(st.lastRun.startedAt)}: </span>
                    {st.lastRun.error ?? st.lastRun.summary ?? (st.lastRun.finishedAt ? "Concluída." : "Em andamento.")}
                  </p>
                ) : (
                  <p className="muted">Ainda não rodou.</p>
                )}
                {st.lastAction && <p className="muted mt-1 truncate">Última ação: {st.lastAction}</p>}
                {todayEntries.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {todayEntries.slice(0, 6).map(([k, v]) => <Stat key={k} label={`${STAT_LABEL[k] ?? k} hoje`} value={v} />)}
                  </div>
                )}
              </div>
              <form action={saveAgentSettings} className="flex flex-wrap items-end gap-3 border-t border-[var(--line)] pt-4">
                {hidden(st.agent)}
                <Check name={`${st.agent}.on`} label="Ligado" defaultChecked={cfg[st.agent].on} />
                {fields[st.agent]}
                <button className="btn btn-secondary btn-sm ml-auto">Salvar</button>
              </form>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6" title="Atividade" description="O que os agentes fizeram, do mais recente para o mais antigo." flush>
        {feed.length === 0 ? (
          <p className="muted p-5 text-sm">Nada por aqui ainda. Rode um agente para ver a atividade.</p>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {feed.map((f) => (
              <li key={f.id} className="flex items-start gap-3 px-5 py-3 text-sm">
                <Badge>{AGENTS[f.agent].label}</Badge>
                <div className="min-w-0 flex-1">
                  {f.message}
                  {f.businessName && <span className="muted"> · {f.businessName}</span>}
                </div>
                <span className="subtle w-16 shrink-0 text-right text-[0.75rem]">{timeAgo(f.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Live refreshOn={["agent"]} />
    </>
  );
}
