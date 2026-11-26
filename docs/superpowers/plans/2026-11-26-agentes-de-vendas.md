# Agentes de Vendas — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cinco agentes (Pesquisador, Filtro, Contato e recuperação, Negociador, Fechamento) rodam todo dia, sozinhos, dentro do worker da Vendlia no Railway, e o operador acompanha tudo numa página **Agentes** do painel.

**Architecture:** Os agentes são funções de servidor executadas por uma nova fila BullMQ `agents`. Três deles rodam por agenda diária (seg–sáb, fuso America/Recife) e dois por evento (mensagem recebida). Cada agente faz **uma chamada `llmJson`** que devolve uma decisão estruturada, e o código valida e executa essa decisão usando as funções que já existem (`startDiscoveryRun`, fila `sites`, `queueOutreach`, `queueReply`, `saveSiteEdit`, `transition`). Não há laço de ferramentas, então funciona com qualquer provedor que o `llm.ts` já suporta (OpenRouter, Anthropic, OpenAI). Cada execução grava `agent_runs` e `agent_actions` e publica o evento realtime `agent`, que alimenta a página.

**Tech Stack:** Next.js 16 (server actions, App Router), BullMQ, Drizzle/Postgres, Redis, zod, Vitest.

**Spec:** a conversa de 2026-11-26 que definiu os cinco agentes, a execução diária no Railway, o acompanhamento dentro da Vendlia e o fechamento entregue ao operador. Os pontos decididos estão resumidos em *Global Constraints*.

## Global Constraints

- Todo texto visível ao usuário (UI, mensagens de WhatsApp, logs de ação) em pt-BR.
- Agentes **desligados por padrão**: `agents.enabled = false` e cada agente com `on = false` até o operador ligar.
- Nenhuma dependência nova no `package.json`.
- Os agentes nunca enviam WhatsApp diretamente: só por `queueOutreach` / `queueReply`, que passam por `sendQueuedMessage` (aquecimento, limite por hora, horário comercial, supressão, `automationMaySpeak`).
- O opt-out ("SAIR") e o "sem interesse" continuam decididos pelo fluxo atual em `handleUpsert`, antes de qualquer agente.
- Toda chamada de IA passa por `llmJson`/`llmText` (registro de uso e teto `LLM_MONTHLY_BUDGET_USD`). Sem IA configurada ou com o orçamento esgotado, cada agente usa sua regra determinística, e o Negociador devolve a conversa para o humano (comportamento atual).
- Todas as queries são filtradas por `orgId`. Um agente só roda se `access(await getOrg(orgId)).ok` ou `org.unlimited`.
- Agendas diárias, de segunda a sábado, `tz: "America/Recife"`: Pesquisador às 07:00, Filtro às 08:30, Contato às 09:15.
- Preço do Negociador: lista = primeiro `products` ativo da org (por `createdAt`), com desconto máximo de `negotiator.maxDiscountPct` (padrão 10). Nunca acima da lista.
- Mensagens do cliente entram nos prompts delimitadas como dados (`<historico>…</historico>`), como em `classify.ts`.
- Testes com Postgres e Redis reais (`tests/setup-env.ts`). A IA é simulada injetando `fetchImpl` no padrão `openRouterStub` de `tests/sitecopy.test.ts` (`process.env.OPENROUTER_API_KEY = "or-test"` + `resetEnvCache()`).

## Review Focus

1. **Cliente manda 3 mensagens em 10 s.** Esperado: um único job do Negociador responde, considerando as três. Teste na Task 6.
2. **Humano assume enquanto o job do Negociador está atrasado.** Esperado: nenhuma resposta da IA sai (o job pula, e se a mensagem já estiver na fila, `sendQueuedMessage` cancela). Teste na Task 6.
3. **Cliente responde "SAIR" no meio da negociação.** Esperado: supressão aplicada, resposta pendente da IA cancelada, nenhum job de negociação novo. Teste na Task 6.
4. **O modelo escreve um preço abaixo do piso ou um prazo ("em 2 dias") no texto da resposta.** Esperado: a resposta não é enviada e a conversa vai para o Fechamento como escalonamento. Teste na Task 6.
5. **A agenda dispara duas vezes no mesmo dia (deploy ou restart) ou "Rodar agora" é clicado durante uma execução.** Esperado: uma execução só por (org, agente, dia) na agenda, e a manual recusada enquanto houver outra rodando. Teste na Task 2.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/lib/agents.ts` (novo) | `AgentId`, `AGENTS` (rótulos, papel e horário em pt-BR), `AgentSettings`, `defaultAgentSettings()`, `agentSettings(settings)`. Usado pelo servidor e pela UI |
| `src/server/db/schema.ts` | tabelas `agentRuns`, `agentActions`; `OrgSettings.agents?`; `messages.kind` ganha `"recovery"` |
| `src/server/agents/runtime.ts` (novo) | `runAgent`, trava Redis, gravação de runs/ações, evento realtime |
| `src/server/agents/schedule.ts` (novo) | constantes de agenda, fan-out por org, `enqueueAgentRun` |
| `src/server/agents/researcher.ts` (novo) | Pesquisador |
| `src/server/agents/filter.ts` (novo) | Filtro |
| `src/server/agents/outreach.ts` (novo) | Contato e recuperação |
| `src/server/agents/negotiator.ts` (novo) | Negociador e `validateNegotiation` (função pura) |
| `src/server/agents/closer.ts` (novo) | Fechamento (resumo para o operador e handoff) |
| `src/server/agents/status.ts` (novo) | dados da página (status por agente e feed) |
| `src/server/discovery/start.ts` (novo) | `startDiscoveryRun`, extraído da action `startDiscovery` |
| `src/server/whatsapp/service.ts` | parâmetro `kind` no `queueReply`, gancho do Negociador no `handleUpsert`, `alertOperator` extraído |
| `src/server/queue.ts`, `src/worker/run.ts` | fila `agents`, worker e agendas |
| `src/server/realtime.ts` | evento `{ type: "agent" }` |
| `src/app/(app)/agentes/page.tsx` (novo), `src/app/(app)/_actions/agents.ts` (novo) | página, liga/desliga, limites, "Rodar agora" |
| `src/components/agent-office.tsx` (novo), `src/components/nav.tsx` | visual do escritório, item no menu |
| `tests/agents/*.test.ts` (novos) | um arquivo por task |

---

### Task 1: Modelo de dados e configurações dos agentes

**Files:**
- Create: `src/lib/agents.ts`
- Modify: `src/server/db/schema.ts` (tipo `OrgSettings`, `messages.kind`, novas tabelas)
- Create: `drizzle/0008_*.sql` + `drizzle/meta/*` (gerados)
- Test: `tests/agents/settings.test.ts`

**Interfaces:**
- Produces:
  - `type AgentId = "researcher" | "filter" | "outreach" | "negotiator" | "closer"`
  - `AGENTS: Record<AgentId, { label: string; role: string; schedule: string | null }>`, com rótulos `Pesquisador`, `Filtro`, `Contato`, `Negociador`, `Fechamento`. `schedule` é `"07:00"`, `"08:30"`, `"09:15"`, `null`, `null`.
  - `type AgentSettings = { enabled: boolean; researcher: { on: boolean; searchesPerDay: number; region: { city: string; state: string } | null }; filter: { on: boolean; minScore: number; sitesPerDay: number }; outreach: { on: boolean; contactsPerDay: number; recoveryAfterDays: number; giveUpAfterDays: number }; negotiator: { on: boolean; maxDiscountPct: number; maxRepliesPerDay: number }; closer: { on: boolean } }`
  - `defaultAgentSettings(): AgentSettings` com os padrões `enabled:false`, todos `on:false`, `searchesPerDay:2`, `region:null`, `minScore:50`, `sitesPerDay:20`, `contactsPerDay:30`, `recoveryAfterDays:3`, `giveUpAfterDays:10`, `maxDiscountPct:10`, `maxRepliesPerDay:8`
  - `agentSettings(s: OrgSettings): AgentSettings`: mescla em profundidade, por agente, com os padrões
  - `OrgSettings.agents?: Partial<AgentSettings>` (jsonb, sem migration)
  - tabela `agentRuns` (`agent_runs`): `id`, `orgId`, `agent` (text enum AgentId), `trigger` (`"schedule"|"event"|"manual"`), `status` (`"running"|"done"|"failed"`), `summary` text null, `stats` jsonb `Record<string, number>` default `{}`, `error` text null, `startedAt` default now, `finishedAt` null. Índice `(orgId, agent, startedAt)`
  - tabela `agentActions` (`agent_actions`): `id`, `orgId`, `runId` → agent_runs (cascade, null), `agent`, `type` text, `message` text, `leadId` null (→ leads, set null), `conversationId` null (→ conversations, set null), `data` jsonb null, `createdAt`. Índice `(orgId, createdAt)`
  - `messages.kind` aceita `"recovery"` (a coluna é `text` sem CHECK no `0000_init.sql`, então só muda o tipo TS)

- [ ] **Step 1: Teste que falha.** Em `tests/agents/settings.test.ts`, `agentSettings({ ...defaultOrgSettings(), agents: { enabled: true, negotiator: { on: true } as any } })` retorna `enabled: true`, `negotiator.on: true` e `negotiator.maxDiscountPct: 10` (padrão preservado), e `agentSettings(defaultOrgSettings()).researcher.on === false`.
- [ ] **Step 2:** `pnpm vitest run tests/agents/settings.test.ts`. Esperado: FAIL (módulo inexistente).
- [ ] **Step 3:** Implementar `src/lib/agents.ts` e as mudanças no schema.
- [ ] **Step 4:** `pnpm db:generate`. Esperado: um novo `drizzle/0008_*.sql` criando só `agent_runs` e `agent_actions`. Depois rodar `pnpm db:migrate` contra o banco de teste (`DATABASE_URL=postgres://postgres@localhost:5432/vendlia_test pnpm db:migrate`).
- [ ] **Step 5:** `pnpm vitest run tests/agents/settings.test.ts && pnpm typecheck`. Esperado: PASS e sem erros.
- [ ] **Step 6:** Commit `feat(agentes): modelo de dados e configurações`.

---

### Task 2: Runtime, fila e agenda

**Files:**
- Create: `src/server/agents/runtime.ts`, `src/server/agents/schedule.ts`
- Modify: `src/server/queue.ts` (adicionar `agents: "agents"` em `QUEUES`), `src/server/realtime.ts`, `src/worker/run.ts`
- Test: `tests/agents/runtime.test.ts`

**Interfaces:**
- Consumes: `AgentId`, `agentSettings`, `agentRuns`, `agentActions` (Task 1); `getOrg`, `access` (`server/billing`); `getOrgSettings`.
- Produces:
  - `RealtimeEvent` ganha `| { type: "agent"; agent: AgentId; status: "running" | "done" | "failed" | "action" }`
  - `type AgentCtx = { orgId: string; runId: string; settings: AgentSettings; log(type: string, message: string, refs?: { leadId?: string; conversationId?: string; data?: unknown }): Promise<void> }`
  - `type AgentOutcome = { summary: string; stats: Record<string, number> }`
  - `runAgent(orgId: string, agent: AgentId, trigger: "schedule"|"event"|"manual", fn: (ctx: AgentCtx) => Promise<AgentOutcome>): Promise<{ status: "done"; runId: string; outcome: AgentOutcome } | { status: "skipped"; reason: string } | { status: "failed"; runId: string; error: string }>`
    - pula (sem gravar run) quando `!settings.enabled`, quando `!settings[agent].on`, ou quando o acesso de cobrança não está ok (exceto `org.unlimited`)
    - trava Redis `vendlia:agent:<orgId>:<agent>` com `SET NX EX 900`. Ocupada → `skipped` com `"Já está rodando"`. Liberar no `finally`
    - grava a run como `running` e publica `{type:"agent",status:"running"}`. Ao final grava `done` (summary, stats, finishedAt) ou `failed` (error), publicando o status
    - `ctx.log` insere em `agent_actions` e publica `status:"action"`
  - `AGENT_SCHEDULES: { researcher: "0 7 * * 1-6"; filter: "30 8 * * 1-6"; outreach: "15 9 * * 1-6" }` com `AGENT_TZ = "America/Recife"`
  - `enqueueAgentRun(orgId: string, agent: AgentId, trigger: "schedule"|"manual", now = new Date())`: jobId `agent-<agent>-<orgId>-<localDayKey(now)>` para `schedule` e `agent-<agent>-<orgId>-m<now.getTime()>` para `manual`. Nome do job `"run"`, dados `{ orgId, agent, trigger }`, `attempts: 1`
  - `fanOut(agent: AgentId, now = new Date()): Promise<number>`: para cada org com `agentSettings(...).enabled && [agent].on`, chama `enqueueAgentRun(orgId, agent, "schedule", now)`. Retorna a contagem
  - `AGENT_RUNNERS: Partial<Record<"researcher" | "filter" | "outreach", (ctx: AgentCtx) => Promise<AgentOutcome>>>`: registro que as Tasks 3–5 preenchem. O job `run` chama `runAgent(orgId, agent, trigger, AGENT_RUNNERS[agent]!)`. Um agente sem runner registrado → `skipped` com `"Agente ainda não disponível"`
- No `src/worker/run.ts`: `make(QUEUES.agents, 2, …)` tratando os nomes de job `"tick"` (`fanOut(job.data.agent)`), `"run"`, `"negotiate"` e `"close"` (as Tasks 6–7 ligam os dois últimos). Em `schedule()`: `upsertJobScheduler("agent-<id>", { pattern: AGENT_SCHEDULES[id], tz: AGENT_TZ }, { name: "tick", data: { agent: id }, opts })` para os três agentes com agenda.

- [ ] **Step 1: Testes que falham** em `tests/agents/runtime.test.ts` (org com `unlimited: true` e agentes ligados):
  - `runAgent` com fn que chama `ctx.log("x","y")` e retorna `{summary:"ok",stats:{a:1}}` → `status:"done"`. A tabela `agent_runs` tem 1 linha `done` com `stats.a === 1`, e `agent_actions` tem 1 linha.
  - Com `agents.enabled=false` → `{status:"skipped"}` e 0 linhas em `agent_runs`.
  - Duas chamadas concorrentes (`Promise.all`) com fn que espera 200 ms → uma `done` e uma `skipped` com `reason: "Já está rodando"` (Review Focus 5).
  - fn que lança `Error("boom")` → `status:"failed"`, linha com `error: "boom"`, e a trava liberada (uma nova chamada roda).
  - `enqueueAgentRun(org, "filter", "schedule", d)` duas vezes no mesmo dia → `(await queue(QUEUES.agents).getJobs()).length === 1` (Review Focus 5).
- [ ] **Step 2:** `pnpm vitest run tests/agents/runtime.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** Implementar runtime, schedule e a fiação no worker.
- [ ] **Step 4:** O mesmo comando, mais `pnpm typecheck`. Esperado: PASS.
- [ ] **Step 5:** Commit `feat(agentes): runtime, fila e agenda diária`.

---

### Task 3: Pesquisador

**Files:**
- Create: `src/server/discovery/start.ts`, `src/server/agents/researcher.ts`
- Modify: `src/app/(app)/_actions/leads.ts` (`startDiscovery` passa a chamar `startDiscoveryRun`), `src/server/agents/schedule.ts` (registrar runner)
- Test: `tests/agents/researcher.test.ts`

**Interfaces:**
- Consumes: `suggestSearches(orgId, {city,state}, fetchImpl)` de `server/ai/prospect.ts`; `assertQuota`/`consumeQuota`; `SEGMENTS`; `AgentCtx`.
- Produces:
  - `startDiscoveryRun(orgId: string, p: { source: "osm"|"google_places"; city: string; state: string; segment: SegmentId; neighborhood?: string; limit: number }): Promise<{ runId: string }>`: exatamente o corpo atual da action (checa Google key, `assertQuota("search")`, insere com o log inicial, `consumeQuota`, enfileira `disc-<id>`). A action vira `requireSession` + zod + `startDiscoveryRun`.
  - `runResearcher(ctx: AgentCtx, fetchImpl?: typeof fetch): Promise<AgentOutcome>`
    - sem `researcher.region` → `ctx.log("config","Defina a região do Pesquisador")` e retorna `stats {searches:0}`
    - candidatos = `suggestSearches(...).data.items`. Se vier `error` (sem IA), usa o fallback: segmentos de `SEGMENTS` em ordem, na cidade da região, sem bairro
    - descarta os candidatos iguais (segment + city + neighborhood, sem diferenciar maiúsculas) a uma `discoveryRuns` da org nos últimos 14 dias
    - inicia até `searchesPerDay`, com source `google_places` se `env().GOOGLE_PLACES_API_KEY` senão `osm`, `limit: 60`. `QuotaError` encerra o laço e é registrada via `ctx.log("quota", …)`
    - um `ctx.log("search", "<Segmento> em <bairro, >cidade/UF — <reason>")` por busca. `stats: { searches }`

- [ ] **Step 1: Testes que falham:**
  - com o stub OpenRouter devolvendo 3 sugestões e `searchesPerDay: 2` → 2 linhas novas em `discovery_runs` e `stats.searches === 2`
  - com uma run já existente há 3 dias para a 1ª sugestão → ela é pulada e as runs criadas são a 2ª e a 3ª
  - sem `OPENROUTER_API_KEY` → cria `searchesPerDay` runs usando os primeiros segmentos de `SEGMENTS`
  - `region: null` → 0 runs e uma ação `type:"config"`
- [ ] **Step 2:** `pnpm vitest run tests/agents/researcher.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** Implementar, e rodar também `pnpm vitest run tests/discovery-run.test.ts` para confirmar que a action extraída não quebrou nada.
- [ ] **Step 4:** Esperado: PASS nos dois arquivos.
- [ ] **Step 5:** Commit `feat(agentes): Pesquisador`.

---

### Task 4: Filtro

**Files:**
- Create: `src/server/agents/filter.ts`
- Modify: `src/server/agents/schedule.ts`
- Test: `tests/agents/filter.test.ts`

**Interfaces:**
- Consumes: `llmJson`; `setStage`, `logLeadEvent`; `isSuppressed` (exportar de `whatsapp/service.ts` se ainda não for exportado); `assertQuota("site")`, `QuotaError`; `enqueue(QUEUES.sites, "generate", { orgId, leadId, mode: "ai" }, { jobId: \`site-${leadId}-${Date.now()}\`, attempts: 1 })` (igual a `_actions/leads.ts:203`).
- Produces: `runFilter(ctx: AgentCtx, fetchImpl?: typeof fetch): Promise<AgentOutcome>`
  - candidatos: leads da org com stage em `discovered`/`qualified` **sem linha em `websites`**, ordenados por `score desc`, limite 40
  - pré-filtro determinístico: sem `phoneE164`, ou suprimido, ou `contactPoints.waExists === false` → descartar com o motivo correspondente
  - julgamento com IA em lotes de 20: `llmJson(orgId, "agent_filter", { schema: z.object({ decisions: z.array(z.object({ leadId: z.string(), keep: z.boolean(), reason: z.string().min(3).max(200) })) }) })`. O prompt recebe, por lead: id, nome, segmento, cidade, score, `scoreFactors`, nota e avaliações do Google, se tem site. Lead ausente da resposta → regra
  - regra (sem IA ou lead ausente): `keep = score >= filter.minScore`
  - manter: `setStage(...,"qualified")` se ainda `discovered`, depois enfileirar o site enquanto `enqueued < sitesPerDay` e `assertQuota` passar. A ação é `type:"qualified"`
  - descartar: `leads.lostReason = "Filtro: <reason>"`, `setStage(...,"lost")`, ação `type:"discarded"`
  - `stats: { qualified, discarded, sites }`

- [ ] **Step 1: Testes que falham** (3 leads: A score 80 com telefone, B score 30 com telefone, C sem telefone; IA simulada com `A keep`, `B discard`):
  - A → `qualified` e 1 job `generate` na fila `sites`; B → `lost` com `lostReason` começando por `"Filtro:"`; C → `lost` sem chamar a IA para ele (o corpo enviado ao stub não contém o id de C)
  - sem IA e `minScore: 50` → A mantido, B descartado
  - `sitesPerDay: 0` → A `qualified` e nenhum job na fila `sites`
- [ ] **Step 2:** `pnpm vitest run tests/agents/filter.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Esperado: PASS.
- [ ] **Step 5:** Commit `feat(agentes): Filtro`.

---

### Task 5: Contato e recuperação

**Files:**
- Create: `src/server/agents/outreach.ts`
- Modify: `src/server/whatsapp/service.ts` (`queueReply` ganha `kind`), `src/server/agents/schedule.ts`
- Test: `tests/agents/outreach.test.ts`

**Interfaces:**
- Consumes: `queueOutreach(orgId, leadId, null)`, `queueReply`, `llmJson`, `setStage`.
- Produces:
  - `queueReply(orgId, conversationId, body, author, actorId, kind: "reply" | "recovery" = "reply")`: só grava `kind`. As regras de envio continuam as de mensagens não frias
  - `runOutreach(ctx: AgentCtx, opts?: { now?: Date; fetchImpl?: typeof fetch }): Promise<AgentOutcome>`, em três etapas, cada uma com suas ações:
    1. **Contato**: leads `preview_ready` por `score desc`, limite `contactsPerDay` → `queueOutreach`. Ação `type:"contacted"` (ok) ou `type:"skipped"` com o `reason` devolvido
    2. **Recuperação**: conversas da org com `state = "AI_ACTIVE"`, lead em `replied`/`interested`/`proposal_sent`/`negotiation`, `lastInboundAt < now - recoveryAfterDays`, última mensagem `direction = "out"` e nenhuma mensagem `kind = "recovery"` na conversa. O texto vem de `llmJson(orgId,"agent_recovery",{ schema: z.object({ message: z.string().min(10).max(400) }) })`, com as últimas 10 mensagens como `<historico>`. Fallback: `"Oi! Passando para saber se ficou alguma dúvida sobre o site da {{empresa}}. Se preferir, é só responder SAIR."`. Rejeitar o texto da IA se casar com `/(r\$|\d+\s*(reais|%)|desconto)/i` e usar o fallback. Enviar com `queueReply(..., "ai", null, "recovery")`. Ação `type:"recovery"`
    3. **Desistência**: leads `contacted` cujo follow-up foi enviado há mais de `giveUpAfterDays` sem nenhuma mensagem recebida, e conversas cuja `recovery` saiu há mais de `giveUpAfterDays` sem resposta depois dela → `lostReason = "Sem resposta"`, `setStage("lost")`, ação `type:"gave_up"`
    - `stats: { contacted, recovered, gaveUp }`

- [ ] **Step 1: Testes que falham** (instância e site como em `tests/flow.test.ts`, com a mesma org de plano que permite envio):
  - 2 leads `preview_ready`, `contactsPerDay: 1` → 1 mensagem `outreach` `queued` (a do maior score)
  - conversa `AI_ACTIVE`, lead `interested`, último inbound há 4 dias e última mensagem `out` → 1 mensagem `kind:"recovery"`, `author:"ai"`. Rodar de novo → continua 1
  - a mesma conversa em `HUMAN_ACTIVE` → nenhuma mensagem `recovery`
  - a IA devolvendo `"Faço por R$ 200"` → o corpo enviado é o fallback
  - lead `contacted` com follow-up `sent` há 11 dias e sem inbound → `lost`, `lostReason:"Sem resposta"`
- [ ] **Step 2:** `pnpm vitest run tests/agents/outreach.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Esperado: PASS, e `pnpm vitest run tests/flow.test.ts` continua passando.
- [ ] **Step 5:** Commit `feat(agentes): Contato e recuperação`.

---

### Task 6: Negociador

**Files:**
- Create: `src/server/agents/negotiator.ts`
- Modify: `src/server/whatsapp/service.ts` (`handleUpsert`), `src/worker/run.ts` (job `negotiate`)
- Test: `tests/agents/negotiator.test.ts`

**Interfaces:**
- Consumes: `runAgent` (trigger `"event"`), `queueReply`, `saveSiteEdit`, `previewUrl`, `advanceStage`, `products`, `proposals`, `randomToken`, `formatBRL`; `runCloser` (Task 7: implementar a Task 7 antes ou criar um stub que só chama `transition(...,"HUMAN_REQUESTED")`).
- Produces:
  - `NEGOTIABLE_INTENTS: Intent[] = ["initial_interest","demo_request","price_request","objection","negotiation","informational_question"]`
  - `shouldNegotiate(a: AgentSettings, state: ConversationState, intent: Intent, leadId: string | null): boolean`, que é `a.enabled && a.negotiator.on && llmConfigured() && !!leadId && state === "AI_ACTIVE" && NEGOTIABLE_INTENTS.includes(intent)`
  - gancho em `handleUpsert`, logo depois de gravar a classificação e de ler `state`, **depois** dos ramos de `stop_request` e `not_interested`:
    - `purchase_intent` com agentes e Fechamento ligados, e `state === "AI_ACTIVE"` → `advanceStage(...,"negotiation")`, enfileirar `close` `{ orgId, conversationId, reason: "Cliente quer fechar" }` com jobId `close-<msg.id>`, e `return`
    - `shouldNegotiate(...)` → `advanceStage(...,"interested")`, enfileirar `negotiate` `{ orgId, conversationId, messageId: msg.id }` com jobId `neg-<msg.id>` e `delay: 20_000`, e `return` (não roda handoff, mensagem de espera nem alerta ao operador)
    - os outros casos seguem exatamente o fluxo atual
  - `type NegotiationDecision = { reply: string; action: "reply"|"edit_site"|"offer"|"close"|"escalate"; edits?: Partial<Pick<SiteContent,"tagline"|"heroTitle"|"heroSubtitle"|"about">> & { accent?: string; instagram?: string; openingHours?: string }; offerSetupCents?: number; offerMonthlyCents?: number; reason: string }`, validado por zod com `reply` entre 1 e 700 caracteres
  - `validateNegotiation(d: NegotiationDecision, ctx: { list: { setupCents: number; monthlyCents: number } | null; maxDiscountPct: number; currentOffer: { setupCents: number; monthlyCents: number } | null }): { ok: true; decision: NegotiationDecision } | { ok: false; escalate: string }`, uma função pura:
    - `offer` sem `list` → escalar `"Sem produto cadastrado"`
    - `offer` fora de `[list*(1-maxDiscountPct/100), list]` (setup e mensal, arredondados para baixo em centavos) → escalar `"Preço fora da faixa"`
    - todo valor `R$ x` no `reply` (regex `/R\$\s?([\d.]+(?:,\d{2})?)/g`, convertido para centavos) precisa ser igual a um dos valores de `list`, `currentOffer` ou da oferta desta decisão → senão escalar `"Valor não autorizado na resposta"`
    - `reply` casando com `/\b\d+\s*(dias?|horas?|semanas?)\b/i` ou `/garant/i` → escalar `"Promessa de prazo/garantia"`
    - `edits.accent` fora de `/^#[0-9a-fA-F]{6}$/` → remover o campo (não escala)
  - `negotiate(orgId: string, conversationId: string, messageId: string, opts?: { fetchImpl?: typeof fetch; now?: Date }): Promise<void>`, que roda dentro de `runAgent(orgId,"negotiator","event",…)`:
    - existe inbound mais novo que `messageId` na conversa → sai (debounce, Review Focus 1)
    - `state !== "AI_ACTIVE"` → sai (Review Focus 2)
    - respostas `author:"ai"` nesta conversa desde a meia-noite local ≥ `maxRepliesPerDay` → `runCloser(..., "Limite de respostas do agente")`
    - contexto do prompt: dados do negócio, link da prévia, produto (nome, descrição, features, preços em `formatBRL`), oferta atual (última `proposals` `sent` do lead), as últimas 20 mensagens como `<historico>`, e as regras de preço e de proibições
    - `llmJson(orgId,"agent_negotiate",…)` devolvendo `null` → `runCloser(...,"IA indisponível")`
    - validação falhou → `runCloser(..., escalate)` sem enviar `reply`
    - `edit_site`: mesclar `edits` no `content` do site mais recente (`instagram`/`openingHours` vão em `content.contact`), `saveSiteEdit(orgId, siteId, {content, template, accent}, "Ajuste pedido pelo cliente (agente)")`, e acrescentar `previewUrl(site)` ao `reply` se ainda não estiver nele
    - `offer`: inserir em `proposals` (`token: randomToken()`, `productId`, os preços, `websiteId`, `expiresAt: now + 7 dias`) e `advanceStage(...,"proposal_sent")`
    - enviar `queueReply(orgId, conversationId, reply, "ai", null)`
    - `close` ou `escalate` vindos do modelo → enviar o `reply` (já validado) e chamar `runCloser(..., d.reason)`
    - cada passo gera ações (`reply`, `site_edit`, `offer`, `escalate`) com `leadId` e `conversationId`

- [ ] **Step 1: Testes puros** de `validateNegotiation` com `list {setup: 50000, monthly: 5000}` e `maxDiscountPct: 10`:
  - oferta de 45000/4500 → ok; 44999 → `"Preço fora da faixa"`; 50001 → fora da faixa
  - `reply: "Fica R$ 400,00"` sem oferta → `"Valor não autorizado na resposta"` (Review Focus 4)
  - `reply: "Entrego em 2 dias"` → `"Promessa de prazo/garantia"` (Review Focus 4)
  - `accent: "red"` → ok, com `edits.accent` removido
- [ ] **Step 2: Testes de integração** (mesma base de `tests/flow.test.ts`: org, instância, lead com site, produto ativo, `agents.enabled` e `negotiator.on`; `deliver(upsert(...))` + processamento):
  - uma mensagem `"quanto custa?"` → 1 job `neg-<id>` na fila `agents`, estado da conversa ainda `AI_ACTIVE`, nenhuma mensagem `holding`
  - três inbound seguidos, depois `negotiate` executado para os três ids → exatamente 1 mensagem `author:"ai"` `queued` (Review Focus 1)
  - IA simulada com `action:"offer"`, 45000/4500 → 1 linha em `proposals` e o lead em `proposal_sent`
  - `transition(...,"HUMAN_ACTIVE")` antes de executar `negotiate` → 0 mensagens da IA (Review Focus 2)
  - depois de enfileirada a resposta da IA, chega `"SAIR"` → a mensagem da IA fica `canceled` e não há job `negotiate` novo para o "SAIR" (Review Focus 3)
  - IA simulada com `reply: "Faço por R$ 100,00"` → nenhuma mensagem da IA, conversa em `HUMAN_REQUESTED` (Review Focus 4)
  - stub que devolve HTTP 500 → conversa em `HUMAN_REQUESTED` (IA indisponível)
  - `negotiator.on = false` → o fluxo atual (`HUMAN_REQUESTED` e mensagem `holding` quando ligada) continua idêntico
- [ ] **Step 3:** `pnpm vitest run tests/agents/negotiator.test.ts`. Esperado: FAIL.
- [ ] **Step 4:** Implementar o negociador, o gancho e o job.
- [ ] **Step 5:** `pnpm vitest run tests/agents/negotiator.test.ts tests/flow.test.ts`. Esperado: PASS.
- [ ] **Step 6:** Commit `feat(agentes): Negociador com limites de preço e escalonamento`.

---

### Task 7: Fechamento

**Files:**
- Create: `src/server/agents/closer.ts`
- Modify: `src/server/whatsapp/service.ts` (extrair `alertOperator`), `src/worker/run.ts` (job `close`)
- Test: `tests/agents/closer.test.ts`

**Interfaces:**
- Consumes: `transition`, `advanceStage`, `notify`, `logLeadEvent`, `llmJson`, `proposals`.
- Produces:
  - `alertOperator(inst: { name: string }, orgId: string, text: string): Promise<void>`: o bloco `operatorWhatsapp` atual de `handleUpsert`, extraído sem mudar o comportamento
  - `type CloseBrief = { summary: string; price: string | null; requests: string[]; nextStep: string }`
  - `runCloser(orgId: string, conversationId: string, reason: string, opts?: { fetchImpl?: typeof fetch }): Promise<CloseBrief>`, que roda em `runAgent(orgId,"closer","event",…)`. Com o Fechamento desligado, o handoff acontece do mesmo jeito, mas sem resumo da IA:
    - resumo vindo de `llmJson(orgId,"agent_close",{ schema })` sobre as últimas 30 mensagens e a última proposta. Fallback: `summary = conversations.summary ?? último inbound`, `price = formatBRL` da última proposta ou `null`, `requests = []`, `nextStep = "Confirmar preço e enviar cobrança"`
    - `transition(orgId, conversationId, "HUMAN_REQUESTED", \`Fechamento: ${reason}\`)`, `advanceStage(leadId,"negotiation")` e `conversations.summary = brief.summary`
    - `notify` com `type:"ready_to_close"`, `title: "💰 Pronto para fechar: <empresa>"`, `body` com preço e próximo passo, `link: /inbox?c=<id>`, `priority:"high"`
    - `alertOperator` com o mesmo texto, ação `type:"brief"` com `data: brief`, e `logLeadEvent(...,"handoff", "Agente de fechamento: <reason>")`

- [ ] **Step 1: Testes que falham:**
  - com a IA simulada → conversa em `HUMAN_REQUESTED`, lead em `negotiation`, 1 notificação `ready_to_close` com `priority:"high"` e 1 ação `brief` cujo `data.nextStep` é o do stub
  - sem IA e com uma proposta de 45000 → `brief.price === formatBRL(45000)`
  - com `closer.on = false` → o handoff acontece e nenhuma linha nova em `agent_runs` do tipo `closer`
  - `tests/flow.test.ts` inalterado e passando (garante que extrair `alertOperator` não mudou nada)
- [ ] **Step 2:** `pnpm vitest run tests/agents/closer.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** Implementar, e trocar o stub da Task 6 pelo `runCloser` real.
- [ ] **Step 4:** `pnpm vitest run tests/agents tests/flow.test.ts`. Esperado: PASS.
- [ ] **Step 5:** Commit `feat(agentes): Fechamento entrega o lead pronto para o operador`.

---

### Task 8: Página Agentes (status, configuração, feed ao vivo)

**Files:**
- Create: `src/server/agents/status.ts`, `src/app/(app)/agentes/page.tsx`, `src/app/(app)/_actions/agents.ts`
- Modify: `src/components/nav.tsx` (item `{ href: "/agentes", label: "Agentes", icon: Bot }` em `MAIN`, depois de Inbox)
- Test: `tests/agents/status.test.ts`

**Interfaces:**
- Consumes: `agentRuns`, `agentActions`, `AGENTS`, `agentSettings`, `enqueueAgentRun`, `Live`, `act`, `requireSession`, os componentes de `components/ui`.
- Produces:
  - `type AgentStatus = { agent: AgentId; on: boolean; state: "off" | "idle" | "working" | "error"; lastRun: { startedAt: Date; finishedAt: Date | null; summary: string | null; error: string | null } | null; today: Record<string, number>; lastAction: string | null }`
  - `getAgentStatuses(orgId: string, now = new Date()): Promise<AgentStatus[]>`, na ordem de `AGENTS`. `state` vale: `off` se o master ou o agente estiver desligado; `working` se a última run está `running` e começou há menos de 15 min; `error` se a última run é `failed`; senão `idle`. `today` soma os `stats` das runs desde a meia-noite local
  - `getAgentFeed(orgId: string, limit = 50)`: últimas ações com o nome da empresa (join opcional em leads e businesses)
  - server actions (todas por `act("/agentes", …)`): `saveAgentSettings(fd)` (valida com zod os campos de `AgentSettings`: limites inteiros `contactsPerDay` 0–200, `maxDiscountPct` 0–30, `searchesPerDay` 0–10, `sitesPerDay` 0–100, UF com 2 letras) e grava em `organizations.settings.agents`; `runAgentNow(fd)` com `agent` ∈ `researcher|filter|outreach`, que chama `enqueueAgentRun(orgId, agent, "manual")` e devolve `"<Agente> vai começar em instantes."`; `saveProduct(fd)` com `name` (3–80), `description` (até 500), `features` (uma por linha), `setupPrice` e `monthlyPrice` em reais (convertidos para centavos inteiros ≥ 0), que atualiza o primeiro `products` ativo da org ou cria um se não houver (hoje não existe tela de produto, e o Negociador depende dele)
  - a página contém: o interruptor geral; o formulário **Preço do site** (`saveProduct`), com o aviso "O Negociador não fala de preço sem isso" quando não há produto; um card por agente (rótulo, papel, horário ou "quando o cliente responde", estado, resumo da última run, contagens de hoje, interruptor, limites, botão "Rodar agora" nos agentes com agenda); o feed de atividades; e `<Live refreshOn={["agent"]} />`

- [ ] **Step 1: Testes que falham.** Para `saveProduct`, extrair a lógica para `upsertProduct(orgId, p: { name; description; features: string[]; setupPriceCents; monthlyPriceCents })` em `status.ts` e testar que duas chamadas resultam em 1 linha em `products` com os valores da segunda. De `getAgentStatuses`: org com o Filtro ligado, uma run `done` hoje com `stats {qualified:3}` e uma de ontem com `{qualified:5}` → Filtro `state:"idle"`, `today.qualified === 3`; Pesquisador `state:"off"`; uma run `running` iniciada agora → `working`; a última `failed` → `error`.
- [ ] **Step 2:** `pnpm vitest run tests/agents/status.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `status.ts`, as actions, a página e o item no menu. Seguir o padrão visual de `src/app/(app)/dashboard/page.tsx` (`PageHeader`, `Card`, `Stat`, `Badge`).
- [ ] **Step 4:** Rodar `pnpm vitest run tests/agents/status.test.ts && pnpm typecheck && pnpm build`, sem erros. Depois verificar no navegador com o skill `run`: `/agentes` carrega, ligar o Filtro e salvar persiste, e "Rodar agora" no Filtro cria um card `working` e depois `idle`, com ações aparecendo no feed sem recarregar a página.
- [ ] **Step 5:** Commit `feat(agentes): página Agentes com status e atividade ao vivo`.

---

### Task 9: Escritório (visual dos agentes)

**Files:**
- Create: `src/components/agent-office.tsx`
- Modify: `src/app/(app)/agentes/page.tsx` (renderizar acima dos cards)

**Interfaces:**
- Consumes: `AgentStatus[]` (Task 8).
- Produces: `AgentOffice({ statuses }: { statuses: AgentStatus[] })`, um componente de servidor sem estado que mostra cinco mesas em estilo pixel. Os personagens são SVG inline de 16×16 desenhados com `<rect>`, ampliados com `image-rendering: pixelated`, com um tom de cor por agente. A mesa reflete o estado:
  - `working`: animação CSS de digitação, mais um balão com `lastAction`
  - `idle`: personagem parado
  - `off`: cadeira vazia
  - `error`: balão vermelho com "!"
  - com `prefers-reduced-motion`, a animação fica desligada
  - a atualização ao vivo vem do `Live` que já está na página. O componente não tem `useEffect` próprio

- [ ] **Step 1:** Implementar o componente e colocá-lo na página.
- [ ] **Step 2:** Rodar `pnpm typecheck && pnpm build`, sem erros. Depois verificar no navegador: com o Filtro rodando manualmente, a mesa dele anima e mostra o balão com a última ação; desligado, a cadeira fica vazia.
- [ ] **Step 3:** Commit `feat(agentes): escritório visual`.

---

## Depois do plano (operação, fora do código)

1. Deploy no Railway, que aplica a migration no start.
2. Em **Agentes**, definir a região do Pesquisador, cadastrar um produto com preço (o Negociador depende dele), ligar os agentes um por um e, por último, o interruptor geral.
3. Na primeira semana, ligar só Pesquisador, Filtro e Contato. Ligar o Negociador e o Fechamento depois de revisar algumas conversas no feed.
