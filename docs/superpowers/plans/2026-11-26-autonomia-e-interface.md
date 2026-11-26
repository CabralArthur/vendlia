# Autonomia e interface nova — Plano de Implementação (parte 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A IA decide tudo (primeira mensagem, horário, ritmo, onde buscar) e o painel vira quatro telas — Visão geral, Inbox, Agentes, Leads — num visual escuro e moderno.

**Architecture:** Executa depois da parte 1 (`2026-11-26-vendas-no-mundo.md`, Tasks 1–6), na mesma branch `feat/mundo`. Tasks A1 é servidor; A2 cria o tema e a moldura; A3–A5 refazem as telas sobre a moldura nova.

**Tech Stack:** Next.js 16 (App Router, server components, server actions), Tailwind do projeto, `next/font/google`, lucide-react (já instalado), Drizzle, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-vendlia-autonoma-design.md`

## Global Constraints

- Tema escuro e tokens exatamente como no spec (seção Visual): fundo `#09080d`; superfícies `#0b0812`/`#17141e`/`#26232d`; bordas `#26232d`/`#413e47`; texto `#f7f6f9` / `#a4a1ab`; marca `#9021f5` (hover `#a540f6`, suave `#2c1c45`); ao vivo `#21c25e`; perigo `#f04438`. Fontes Archivo (texto), Outfit (títulos), JetBrains Mono (números) via `next/font/google`.
- Menu: só Visão geral (`/dashboard`), Inbox (`/inbox`), Agentes (`/agentes`), Leads (`/leads`). Administração aparece no menu do usuário só para `isOwnerEmail`.
- Textos do painel em pt-BR. Nenhuma dependência nova.
- Nada de tela para horário, primeira mensagem, limites ou ligar/desligar agente individual. Travas de segurança do envio não mudam.
- Os sites hospedados dos clientes (`src/sites/*`) **não** mudam de visual.
- `prefers-reduced-motion` desliga animações. Contraste de texto ≥ 4.5:1 no tema.
- Suíte inteira e `tsc --noEmit` verdes ao fim de cada task; `next build` (com as variáveis do `.env.local`) nas tasks de UI.

## Review Focus

1. **Org sem WhatsApp conectado.** Agentes ligados, sem instância: a Visão geral mostra um aviso claro "Conecte seu WhatsApp" com link para Agentes; nada quebra. Teste em A3 (`getOverview` com zero instâncias → `needsWhatsapp: true`).
2. **Primeira mensagem da IA sem link ou sem saída.** Resposta do modelo sem o link do site, sem a palavra de saída do idioma, com preço ou acima de 600 caracteres → usa o texto padrão do idioma. Teste em A1.
3. **Rotas antigas.** `/discovery`, `/settings`, `/onboarding` respondem redirecionando para `/agentes` (não 404 nem erro). Teste em A2 (verificação HTTP).
4. **Mestre pausado.** Com `agents.enabled = false`, nenhum agente roda (nem por evento) e a Visão geral mostra "Agentes pausados". Teste em A1 e A3.
5. **Org antiga com configurações personalizadas.** `outreachTemplate`/horário salvos em orgs antigas são ignorados; a primeira mensagem vem da IA e o horário é o automático. Teste em A1.

---

### Task A1: Autonomia no servidor

**Files:**
- Create: `src/server/ai/firstmessage.ts`, `tests/firstmessage.test.ts`
- Modify: `src/lib/agents.ts` (padrões), `src/server/whatsapp/service.ts` (`queueOutreach`, horário), `src/server/org.ts`

**Interfaces:**
- Consumes (parte 1): `marketOf`, `Lang`, `t(lang, key, vars)`, `formatPhone`, `inBusinessHours(now,start,end,tz)`.
- Produces:
  - `writeFirstMessage(orgId: string, input: { businessName: string; city: string | null; segmentLabel: string; country: MarketId; previewLink: string; operatorName: string; rating?: number | null; reviews?: number | null }, fetchImpl?: typeof fetch): Promise<{ body: string; source: "ai" | "fallback" }>` — `llmJson(orgId, "first_message", { schema: z.object({ message: z.string().min(40).max(600) }) })`, no idioma do mercado. Aceita só se contém `previewLink`, contém a palavra de saída do idioma (`SAIR` pt, `BAJA` es, `STOP` en) e não casa `/(r\$|us\$|€|\$\s?\d|\d+\s*(reais|dólares|dollars|euros|%))/i`; senão `t(lang,"outreachTemplate", vars)`.
  - `queueOutreach` (kind `outreach`) passa a usar `writeFirstMessage`; `outreachTemplate` salvo na org é ignorado. Follow-up continua o texto de `t(lang,"followUp")`.
  - `AUTO_POLICY = { businessHoursStart: 9, businessHoursEnd: 18, followUpAfterHours: 48, holdingReplyAfterMinutes: 5 }` em `src/server/org.ts`; `service.ts` usa `AUTO_POLICY` no lugar de `settings.businessHours*`, `followUpAfterHours`, `holdingReplyAfterMinutes`, e trata `followUpEnabled`, `holdingReply`, `autoReplyInformational`, `allowColdOutreach` como `true`.
  - `defaultAgentSettings()`: `enabled: true` e todos os agentes `on: true` (o resto dos padrões da parte 1 mantém).
- [ ] **Step 1:** Testes: stub devolvendo mensagem válida em espanhol para lead MX → `source:"ai"`; sem link → fallback; com "US$ 299" → fallback; 700 caracteres → fallback; sem IA → fallback em pt-BR igual ao `DEFAULT_OUTREACH_TEMPLATE` renderizado (Review Focus 2); org com `outreachTemplate: "X"` e `businessHoursStart: 3` salvos → mensagem não é "X" e envio às 05:00 do lead vira `delay` (Review Focus 5); `agentSettings(defaultOrgSettings()).enabled === true`; com `enabled:false`, `runAgent` pula e `handleUpsert` não enfileira `negotiate` (Review Focus 4).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** suíte + tsc PASS (ajustar testes existentes que dependiam de horário/template configurável, sem mudar as expectativas de segurança).
- [ ] **Step 5:** Commit `feat(autonomia): IA escreve a primeira mensagem e política automática de envio`.

---

### Task A2: Tema escuro, fontes e moldura de navegação

**Files:**
- Modify: `src/app/globals.css`, `src/app/layout.tsx`, `src/app/(app)/layout.tsx`, `src/components/nav.tsx`, `src/components/ui.tsx`, `src/app/(auth)/*` (login/signup no tema novo), `src/app/page.tsx`
- Delete: `src/app/(app)/discovery/`, `src/app/(app)/settings/`, `src/app/(app)/onboarding/` (páginas); manter server actions que outras telas usam (`_actions/settings.ts` → mover as ações de instância/WhatsApp e operador para `_actions/whatsapp.ts`; apagar as de template/horário/equipe/IA-teste)
- Create: `src/app/(app)/discovery/page.tsx`, `settings/page.tsx`, `onboarding/page.tsx` como redirects de uma linha para `/agentes`

**Interfaces:**
- Produces:
  - Tokens CSS no `:root` com os valores das Global Constraints (`--bg`, `--surface`, `--surface-2`, `--surface-3`, `--line`, `--line-strong`, `--ink`, `--muted`, `--brand`, `--brand-hover`, `--brand-soft`, `--live`, `--danger`), mapeados nas classes que `components/ui.tsx` já usa, de modo que telas não refeitas ainda funcionem no tema escuro.
  - `ui.tsx` mantém os nomes exportados (`PageHeader`, `Card`, `Stat`, `Badge`, `Notice`, `Field`, `Section` etc.) com o visual novo; acrescenta `LiveDot` e `Flag({ country })` (emoji de bandeira pelo código ISO).
  - Moldura: barra superior fixa com logo "Vendlia", as quatro abas (ativa com sublinhado violeta), `LiveDot` "ao vivo" e menu do usuário (nome, Administração se owner, Sair). Sem barra lateral. Mobile: abas roláveis.
  - `/` redireciona: com sessão → `/dashboard`; sem → `/login`.
- [ ] **Step 1:** `tsc` + `next build` (com env) PASS.
- [ ] **Step 2:** Verificação HTTP com o dev server e uma sessão de teste: `/discovery`, `/settings`, `/onboarding` → 307 para `/agentes` (Review Focus 3); `/dashboard` 200 contendo os quatro rótulos do menu e não contendo "Prospecção" nem "Configurações".
- [ ] **Step 3:** Commit `feat(interface): tema escuro, fontes novas e navegação no topo`.

---

### Task A3: Visão geral ao vivo

**Files:**
- Create: `src/server/overview.ts`, `tests/overview.test.ts`
- Modify: `src/app/(app)/dashboard/page.tsx`, `src/components/agent-office.tsx` (só cores para o tema escuro)

**Interfaces:**
- Consumes: `getAgentStatuses`, `getAgentFeed` (status.ts), `marketOf`, `formatMoney`.
- Produces:
  - `getOverview(orgId: string, now = new Date()): Promise<{ paused: boolean; needsWhatsapp: boolean; stats: { leadsToday: number; contactsToday: number; repliesToday: number; readyToClose: number; wonThisMonth: number }; live: { conversationId: string; business: string; country: MarketId; agent: "negotiator" | "outreach" | "human" | "client"; text: string; at: Date }[]; ready: { conversationId: string; business: string; country: MarketId; price: string | null; since: Date }[] }>` — "hoje"/"mês" no fuso do operador (`localDayKey`); `live` = últimas 20 mensagens de conversas da org (quem falou: inbound → `client`, `author:"ai"` → agente do kind, `human` → `human`); `ready` = conversas `HUMAN_REQUESTED` mais recentes primeiro com o preço da última proposta em `formatMoney`.
  - Página: linha de 5 números grandes (mono) com legenda; avisos no topo (`paused` → "Agentes pausados" + botão Ligar; `needsWhatsapp` → "Conecte seu WhatsApp" com link para `/agentes`); `AgentOffice`; duas colunas: "Conversas agora" (bolhas com bandeira, empresa, quem falou e o texto, link para `/inbox?c=`) e "Prontos para fechar" (cartões com preço e botão "Abrir conversa"). `<Live refreshOn={["agent","message","conversation"]} />` (usar os tipos de evento realtime que já existem).
- [ ] **Step 1:** Testes de `getOverview`: org com 2 leads criados hoje e 1 ontem → `leadsToday 2`; 1 conversa `HUMAN_REQUESTED` com proposta USD → `ready[0].price` contém "$"; zero instâncias → `needsWhatsapp true` (Review Focus 1); `enabled:false` → `paused true` (Review Focus 4); `live` ordenado do mais novo para o mais velho.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** suíte + tsc + build PASS; GET `/dashboard` com sessão → 200 contendo "Prontos para fechar".
- [ ] **Step 5:** Commit `feat(interface): visão geral com os agentes conversando ao vivo`.

---

### Task A4: Página Agentes — ligar/pausar, WhatsApp, países e preço

**Files:**
- Modify: `src/app/(app)/agentes/page.tsx`, `src/app/(app)/_actions/agents.ts`, `src/app/(app)/_actions/whatsapp.ts` (da A2), `src/lib/agent-form.ts`
- Test: `tests/agents/form.test.ts` (ampliar)

**Interfaces:**
- Consumes: `MARKETS`, `DEFAULT_PRICES`, `AgentSettings.markets`, `upsertProduct(orgId, p & { currency })`, ações de instância (criar, QR, pausar, desconectar).
- Produces:
  - Topo: botão grande **Ligar agentes / Pausar agentes** (`toggleAgents`), com o estado atual.
  - Card **WhatsApp**: instâncias com status, QR quando conectando, pausar/retomar, criar nova; campo "Seu WhatsApp para alertas" (`operatorWhatsapp`, normalizado com `normalizePhone`, aceita "+").
  - Card **Países**: chips com bandeira e nome, ligados/desligados (`setMarket(fd)`); PT com o aviso GDPR. Não permite desligar todos ("Deixe pelo menos um país ligado.").
  - Card **Preço do site**: uma linha por moeda (BRL, USD, EUR) mostrando o preço atual (produto ou padrão, com a etiqueta "padrão") e editar inline (`saveProduct` com `currency`).
  - Cards dos 5 agentes: só leitura (papel, estado, última ação, números de hoje) + "Rodar agora" nos agendados. Sem interruptores nem limites.
  - Feed de atividades mantido.
  - Remover `saveAgentSettings` e o formulário de limites; `parseAgentSettings` fica só com o que ainda é usado (ou é removido se nada usar).
- [ ] **Step 1:** Testes: `setMarket` desligando o último país → erro; ligando MX → `markets.MX true`; `saveProduct` USD cria produto `currency:"USD"` sem tocar no BRL; `operatorWhatsapp` "+1 415 555 0123" → `"14155550123"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** suíte + tsc + build PASS; GET `/agentes` com sessão → 200 contendo "Países" e "Preço do site".
- [ ] **Step 5:** Commit `feat(interface): agentes com ligar/pausar, WhatsApp, países e preço`.

---

### Task A5: Inbox e Leads no visual novo, com país

**Files:**
- Modify: `src/app/(app)/inbox/page.tsx`, `src/components/composer.tsx`, `src/app/(app)/leads/page.tsx`, `src/app/(app)/leads/[id]/page.tsx`, `src/app/(app)/_actions/leads.ts` (remover ações de busca/CSV/sugestões que ficaram sem tela)

**Interfaces:**
- Consumes: `Flag`, `formatPhone`, `marketOf`, componentes da A2.
- Produces:
  - Inbox: lista à esquerda (bandeira, empresa, último trecho, estado como etiqueta: IA respondendo / Você / Pronto para fechar), conversa à direita com bolhas — cliente à esquerda, IA em violeta suave com etiqueta do agente, você em violeta; botões "Assumir" e "Devolver para a IA"; filtro "Prontos para fechar".
  - Leads: tabela com bandeira, empresa, segmento, cidade, nota Google, etapa (chip), último contato; filtros por etapa e por país; busca por nome. Sem botões de prospecção/importação.
  - Lead: cabeçalho com bandeira e etapa; prévia do site; link "Editar site no Studio"; histórico.
  - Ações de servidor sem uso (startDiscovery, importCsv, suggestSearchesAction, bulkAction se ficar sem tela) removidas junto com seus testes de action (os testes do serviço de discovery continuam).
- [ ] **Step 1:** tsc + suíte + build PASS.
- [ ] **Step 2:** GET `/inbox` e `/leads` com sessão → 200; `/leads?country=MX` filtra (HTML contém só leads MX criados no seed do teste).
- [ ] **Step 3:** Commit `feat(interface): inbox e leads no visual novo com país`.
