import type { ReactNode } from "react";
import { eq } from "drizzle-orm";
import { requireSession } from "@/server/auth";
import { getOrgSettings } from "@/server/org";
import { env } from "@/server/env";
import { db, whatsappInstances } from "@/server/db";
import { AGENTS, agentSettings } from "@/lib/agents";
import { DEFAULT_PRICES, MARKETS, MARKET_IDS, type Currency } from "@/lib/markets";
import { isDemoInstance } from "@/lib/demo";
import { formatPhone } from "@/lib/phone";
import { formatMoney } from "@/lib/text";
import { getActiveProduct, getAgentFeed, getAgentStatuses, type AgentStatus } from "@/server/agents/status";
import { runAgentNow, saveProduct, setMarket, toggleAgent } from "../_actions/agents";
import { createInstanceAction, instanceAction, saveOperatorWhatsapp } from "../_actions/whatsapp";
import { changePassword } from "../_actions/account";
import { Badge, Card, Field, Flag, INSTANCE_LABEL, LiveDot, Notice, PageHeader, Stat, cx, timeAgo } from "@/components/ui";
import { Flash } from "@/components/flash";
import { Submit } from "@/components/submit";
import { Pause, Play, Power, QrCode, RefreshCw, Trash2, Unplug } from "lucide-react";

export const metadata = { title: "Agentes" };

const STATE: Record<AgentStatus["state"], [string, "neutral" | "green" | "blue" | "red"]> = {
  off: ["Pausado", "neutral"],
  idle: ["Em espera", "green"],
  working: ["Trabalhando", "blue"],
  error: ["Com erro", "red"],
};
const STAT_LABEL: Record<string, string> = {
  searches: "buscas", qualified: "qualificados", discarded: "descartados", sites: "sites", contacted: "contatados",
  recovered: "recuperados", gaveUp: "desistências", escalations: "escalados", handoffs: "entregues", replies: "respostas",
  edits: "ajustes no site", offers: "propostas",
};
const CURRENCIES: { id: Currency; label: string }[] = [
  { id: "BRL", label: "Real (BRL)" },
  { id: "USD", label: "Dólar (USD)" },
  { id: "EUR", label: "Euro (EUR)" },
];
const money = (cents: number, c: Currency) => formatMoney(cents, c, "pt-BR");
const decimal = (cents: number) => (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function InstanceOp({ id, op, children, className = "btn btn-secondary btn-sm", confirm }: { id: string; op: string; children: ReactNode; className?: string; confirm?: string }) {
  return (
    <form action={instanceAction}>
      <input type="hidden" name="instanceId" value={id} />
      <input type="hidden" name="op" value={op} />
      <Submit className={className} confirm={confirm}>{children}</Submit>
    </form>
  );
}

export default async function AgentesPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = s.role !== "operator";
  const e = env();
  const evoReady = !!(e.EVOLUTION_API_URL && e.EVOLUTION_API_KEY);
  const [org, statuses, feed, instances, ...products] = await Promise.all([
    getOrgSettings(s.orgId),
    getAgentStatuses(s.orgId),
    getAgentFeed(s.orgId),
    db.select().from(whatsappInstances).where(eq(whatsappInstances.orgId, s.orgId)).then((l) => l.filter((i) => !isDemoInstance(i.name))),
    ...CURRENCIES.map((c) => getActiveProduct(s.orgId, c.id)),
  ]);
  const cfg = agentSettings(org);
  const connected = instances.some((i) => i.status === "open");

  return (
    <>
      <PageHeader title="Agentes" subtitle="Cinco agentes cuidam da prospecção até o fechamento, sozinhos. Você só liga, conecta o WhatsApp e fecha as vendas." />
      <Flash sp={sp} />

      {/* Ligar / pausar */}
      <section
        className={cx(
          "panel mb-6 flex flex-wrap items-center justify-between gap-4 px-5 py-5",
          cfg.enabled && "border-[color-mix(in_oklab,var(--brand)_45%,var(--line))] shadow-[var(--glow)]",
        )}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-[1.25rem] font-medium">{cfg.enabled ? "Agentes ligados" : "Agentes pausados"}</h2>
            {cfg.enabled ? <LiveDot label="trabalhando" /> : <Badge tone="amber">Pausados</Badge>}
          </div>
          <p className="muted mt-1 text-[0.8125rem]">
            {cfg.enabled
              ? "Eles buscam negócios, criam os sites, mandam a primeira mensagem e respondem os clientes."
              : "Nenhum agente está prospectando nem respondendo clientes."}
          </p>
        </div>
        {admin && (
          <form action={toggleAgent}>
            <input type="hidden" name="agent" value="master" />
            <input type="hidden" name="value" value={cfg.enabled ? "0" : "1"} />
            <Submit className={cx("btn", cfg.enabled ? "btn-secondary" : "btn-primary")} pendingText={cfg.enabled ? "Pausando…" : "Ligando…"}>
              {cfg.enabled ? <><Pause size={16} aria-hidden /> Pausar agentes</> : <><Power size={16} aria-hidden /> Ligar agentes</>}
            </Submit>
          </form>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* WhatsApp */}
        <div id="whatsapp" className="scroll-mt-24">
          <Card
            title={<span className="flex items-center gap-2">WhatsApp {connected ? <Badge tone="green">Conectado</Badge> : <Badge tone="amber">Não conectado</Badge>}</span>}
            description="O número que envia o primeiro contato e recebe as respostas. Use um chip só para isso, nunca o seu número pessoal."
          >
            <div className="space-y-4">
              {!evoReady && (
                <Notice tone="warn" title="Evolution API não configurada">
                  Preencha EVOLUTION_API_URL e EVOLUTION_API_KEY no serviço web do Railway para conectar um número.
                </Notice>
              )}
              {evoReady && instances.length === 0 && <Notice tone="info">Conecte um número para os agentes começarem a mandar mensagens.</Notice>}

              {instances.map((i) => {
                const [statusLabel, tone] = INSTANCE_LABEL[i.status] ?? [i.status, "neutral"];
                return (
                  <div key={i.id} className="rounded-[var(--radius-lg)] border border-[var(--line)]">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                      <div className="min-w-0">
                        <div className="font-medium">{i.label}</div>
                        <div className="muted num text-[0.8125rem]">{i.phone ? formatPhone(i.phone) : "O número aparece depois de conectar"}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {i.paused && <Badge tone="amber">Envios pausados</Badge>}
                        <Badge tone={tone}>{statusLabel}</Badge>
                      </div>
                    </div>

                    {i.status !== "open" && i.qrBase64 && (
                      <div className="flex flex-col items-center gap-4 border-t border-[var(--line)] bg-[var(--surface-2)] px-4 py-5 sm:flex-row sm:items-start">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={i.qrBase64.startsWith("data:") ? i.qrBase64 : `data:image/png;base64,${i.qrBase64}`}
                          alt="QR code para conectar o WhatsApp"
                          className="h-48 w-48 rounded-[var(--radius)] bg-white p-2"
                        />
                        <ol className="list-decimal space-y-1.5 pl-5 text-[0.8125rem]">
                          <li>Abra o WhatsApp no celular do chip comercial.</li>
                          <li>Toque em <b>Aparelhos conectados</b> e depois em <b>Conectar aparelho</b>.</li>
                          <li>Aponte a câmera para este código.</li>
                          <li className="muted">O código expira em cerca de 40 segundos. Se expirar, gere outro.</li>
                        </ol>
                      </div>
                    )}

                    {admin && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-3">
                        {i.status !== "open" && <InstanceOp id={i.id} op="qr" className="btn btn-primary btn-sm"><QrCode size={14} aria-hidden /> Gerar QR code</InstanceOp>}
                        <InstanceOp id={i.id} op="refresh" className="btn btn-quiet btn-sm"><RefreshCw size={14} aria-hidden /> Atualizar status</InstanceOp>
                        <InstanceOp id={i.id} op="pause" className="btn btn-quiet btn-sm">
                          {i.paused ? <><Play size={14} aria-hidden /> Retomar envios</> : <><Pause size={14} aria-hidden /> Pausar envios</>}
                        </InstanceOp>
                        <div className="ml-auto flex gap-2">
                          {i.status === "open" && (
                            <InstanceOp id={i.id} op="logout" className="btn btn-quiet btn-sm" confirm="Desconectar este número?"><Unplug size={14} aria-hidden /> Desconectar</InstanceOp>
                          )}
                          <InstanceOp id={i.id} op="delete" className="btn btn-danger btn-sm" confirm="Remover este número? O histórico de conversas dele também será apagado.">
                            <Trash2 size={14} aria-hidden /> Remover
                          </InstanceOp>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {admin && evoReady && (
                <form action={createInstanceAction} className="flex flex-wrap items-end gap-3">
                  <Field label={instances.length ? "Conectar outro número" : "Conectar um número"} className="min-w-56 flex-1">
                    <input className="field" name="label" maxLength={60} placeholder="Apelido, ex.: Comercial 1" />
                  </Field>
                  <Submit className={instances.length ? "btn btn-secondary" : "btn btn-primary"} pendingText="Conectando…"><QrCode size={16} aria-hidden /> Conectar número</Submit>
                </form>
              )}

              <form action={saveOperatorWhatsapp} className="flex flex-wrap items-end gap-3 border-t border-[var(--line)] pt-4">
                <Field label="Seu WhatsApp para alertas" optional hint="Avisamos aqui quando um cliente quer fechar. Com DDD, ou +código do país." className="min-w-56 flex-1">
                  <input className="field" name="operatorWhatsapp" inputMode="tel" maxLength={30} defaultValue={org.operatorWhatsapp ? `+${org.operatorWhatsapp}` : ""} placeholder="(81) 99999-8888" disabled={!admin} />
                </Field>
                {admin && <Submit className="btn btn-secondary">Salvar</Submit>}
              </form>

              <p className="subtle text-[0.75rem]">
                A conexão pela Evolution API não é oficial do WhatsApp. Envio frio em volume pode bloquear o número; por isso a Vendlia envia devagar e para na hora com quem pede para sair.
              </p>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          {/* Países */}
          <Card title="Países" description="Onde os agentes procuram clientes. Cada país recebe mensagens no próprio idioma.">
            <ul className="flex flex-wrap gap-2">
              {MARKET_IDS.map((id) => {
                const m = MARKETS[id];
                const on = cfg.markets[id];
                return (
                  <li key={id}>
                    <form action={setMarket}>
                      <input type="hidden" name="market" value={id} />
                      <input type="hidden" name="value" value={on ? "0" : "1"} />
                      <button
                        className={cx(
                          "inline-flex h-[var(--control-h-sm)] items-center gap-2 rounded-full border px-3 text-[0.8125rem] font-medium transition-colors",
                          on
                            ? "border-[color-mix(in_oklab,var(--brand)_55%,var(--line))] bg-[var(--brand-soft)] text-[var(--ink)]"
                            : "border-[var(--line-strong)] bg-transparent text-[var(--muted)] hover:text-[var(--ink)]",
                        )}
                        aria-pressed={on}
                        disabled={!admin}
                        title={on ? `Desligar ${m.name}` : `Ligar ${m.name}`}
                      >
                        <Flag country={id} />
                        {m.name}
                        <span className={cx("text-[0.6875rem]", on ? "text-[var(--live)]" : "subtle")}>{on ? "ligado" : "desligado"}</span>
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
            {MARKET_IDS.filter((id) => MARKETS[id].euWarning).map((id) => (
              <div key={id} className="mt-4">
                <Notice tone="warn" title={`${MARKETS[id].name} segue a GDPR`}>
                  Na União Europeia, mensagem fria para empresas exige mais cuidado com a lei de proteção de dados. Por isso {MARKETS[id].name} começa desligado.
                </Notice>
              </div>
            ))}
          </Card>

          {/* Preço do site */}
          <Card title="Preço do site" description="O Negociador usa o preço da moeda de cada cliente. Sem preço salvo, vale o padrão.">
            <ul className="divide-y divide-[var(--line)]">
              {CURRENCIES.map((c, idx) => {
                const p = products[idx];
                const setup = p?.setupPriceCents ?? DEFAULT_PRICES[c.id].setupCents;
                const monthly = p?.monthlyPriceCents ?? DEFAULT_PRICES[c.id].monthlyCents;
                return (
                  <li key={c.id} className="py-3 first:pt-0 last:pb-0">
                    <details className="group">
                      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium">{c.label}</span>
                        <span className="flex items-center gap-2 text-sm">
                          <span className="num">{money(setup, c.id)}</span>
                          <span className="muted">+ <span className="num">{money(monthly, c.id)}</span>/mês</span>
                          {!p && <Badge>padrão</Badge>}
                          {admin && <span className="subtle text-[0.75rem] group-open:hidden">editar</span>}
                        </span>
                      </summary>
                      {admin && (
                        <form action={saveProduct} className="mt-3 flex flex-wrap items-end gap-3">
                          <input type="hidden" name="currency" value={c.id} />
                          <Field label="Implantação" className="w-32"><input className="field num" name="setupPrice" inputMode="decimal" required defaultValue={decimal(setup)} /></Field>
                          <Field label="Mensalidade" className="w-32"><input className="field num" name="monthlyPrice" inputMode="decimal" required defaultValue={decimal(monthly)} /></Field>
                          <Submit className="btn btn-secondary btn-sm">Salvar</Submit>
                        </form>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>

      {/* Agentes (só leitura) */}
      <h2 className="mt-10 mb-3 text-[1.0625rem] font-medium">O que cada agente faz</h2>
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
                admin && a.schedule && (
                  <form action={runAgentNow}>
                    <input type="hidden" name="agent" value={st.agent} />
                    <Submit className="btn btn-secondary btn-sm" pendingText="Enviando…"><Play size={14} aria-hidden /> Rodar agora</Submit>
                  </form>
                )
              }
            >
              <div className="text-[0.8125rem]">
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
            </Card>
          );
        })}
      </div>

      <Card className="mt-6" title="Atividade" description="O que os agentes fizeram, do mais recente para o mais antigo." flush>
        {feed.length === 0 ? (
          <p className="muted p-5 text-sm">Nada por aqui ainda. Ligue os agentes para ver a atividade.</p>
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

      {/* Sua conta */}
      <Card className="mt-6" title="Sua conta" description={`Conectado como ${s.user.email}.`}>
        <form action={changePassword} className="flex flex-wrap items-end gap-3">
          <Field label="Nova senha" hint="Mínimo de 8 caracteres." className="min-w-56 flex-1">
            <input className="field" name="password" type="password" minLength={8} required autoComplete="new-password" />
          </Field>
          <Submit className="btn btn-secondary">Alterar senha</Submit>
        </form>
      </Card>
    </>
  );
}
