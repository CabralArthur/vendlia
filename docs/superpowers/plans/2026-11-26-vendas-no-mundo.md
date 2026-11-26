# Vendas no mundo — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Vendlia prospecta, gera site, aborda e negocia em vários países, cada lead no idioma, moeda, telefone e fuso do país dele, e o Pesquisador escolhe sozinho os mercados e segmentos com mais chance de venda rápida.

**Architecture:** Um registro de mercados (`src/lib/markets.ts`) define, por país, idioma, moeda, código de discagem, fuso e parâmetros de busca. Cada empresa ganha `country`; tudo que hoje assume Brasil (telefone, busca, horário comercial, textos, preço) passa a consultar o mercado da empresa. Brasil continua o padrão, e o comportamento brasileiro de hoje não muda.

**Tech Stack:** Next.js 16, Drizzle/Postgres, BullMQ, zod, Vitest, `Intl` (fusos e moedas). Sem dependências novas.

**Spec:** decisões da conversa de 2026-11-26 (o operador pediu "começar" e aceitou as escolhas abaixo). Branch base: `feat/sem-planos` (já sem planos/cobrança). Branch de trabalho: `feat/mundo`.

## Global Constraints

- Mercados iniciais: `BR` (pt-BR, BRL, +55, America/Sao_Paulo), `PT` (pt-PT, EUR, +351, Europe/Lisbon), `MX` (es, USD, +52, America/Mexico_City), `CO` (es, USD, +57, America/Bogota), `AR` (es, USD, +54, America/Argentina/Buenos_Aires), `CL` (es, USD, +56, America/Santiago), `PE` (es, USD, +51, America/Lima), `US` (en, USD, +1, America/New_York). Acrescentar país = uma entrada no registro.
- A IA decide sozinha onde vender: todos os mercados vêm ligados, exceto `PT` (União Europeia), que começa desligado por causa do GDPR. O Pesquisador procura no mundo todo por padrão (`researcher.worldwide = true`). A tela que liga/desliga países é da parte 2 (`2026-11-26-autonomia-e-interface.md`).
- Tudo que existe hoje para o Brasil deve continuar idêntico: `tests/flow.test.ts` e a suíte inteira passam sem mudar expectativas brasileiras.
- O que vai para o lead (mensagens, site, respostas do Negociador e recuperação) sai no idioma do mercado do lead. O que vai para o operador (painel, resumo do Fechamento, notificações, logs) continua em pt-BR.
- Moeda: o preço vem do produto ativo cuja `currency` é a do mercado do lead. Sem produto nessa moeda, usa `DEFAULT_PRICES[currency]` (em `src/lib/markets.ts`): BRL 49700 + 4900/mês, USD 29900 + 2900/mês, EUR 27900 + 2700/mês.
- Envio frio fora do Brasil: horário comercial no fuso do lead, e no máximo `market.maxColdPerDay` envios frios por dia por instância para aquele país (BR = sem limite extra; demais = 10).
- Opt-out reconhecido em todos os idiomas dos mercados (ex.: SAIR, PARAR, STOP, BAJA, CANCELAR, UNSUBSCRIBE, "no me escriban", "não quero receber").
- Nenhuma dependência nova. Nenhuma coluna apagada. Migration só adiciona colunas com default.
- Testes com Postgres/Redis reais (`DATABASE_URL=postgres://postgres@localhost:55432/vendlia_test`), IA simulada por `fetchImpl` como nos testes existentes.

## Review Focus

1. **Número estrangeiro salvo como brasileiro.** Um telefone mexicano `+52 55 1234 5678` vindo do OSM com cidade "Ciudad de México" não pode virar `55...` brasileiro. Teste na Task 2.
2. **Mensagem às 3 da manhã do lead.** Lead em Lisboa (UTC+0) com envio às 10h de Recife (UTC−3, 13h em Lisboa) passa; às 06h de Recife (09h Lisboa) passa; às 15h de Recife (18h Lisboa, fora do horário 9–18) vai para o dia seguinte. Teste na Task 3.
3. **Lead hispânico recebe português.** Lead `MX` recebe a abordagem, o site e a resposta do Negociador em espanhol. Teste nas Tasks 5 e 6.
4. **Preço em reais para estrangeiro.** Lead `US` sem produto em USD: o Negociador usa o preço padrão em USD (US$ 299 + US$ 29/mês), nunca reais. Com produto em USD, a oferta e o texto usam `US$`/`$` e a trava de preço reconhece "$450" e "450 dollars". Teste na Task 6.
5. **"STOP" / "BAJA" ignorados.** Lead `US` responde "STOP" e lead `AR` responde "baja por favor": ambos entram na supressão e nada mais é enviado. Teste na Task 5.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/lib/markets.ts` (novo) | `MarketId`, `Lang`, `Market`, `MARKETS`, `marketOf(country)`, `marketForPhone(e164)` |
| `src/lib/i18n.ts` (novo) | textos fixos voltados ao lead (site, mensagens padrão) por `Lang` |
| `src/lib/phone.ts` | `normalizePhone`, `isLikelyMobile`, `formatPhone`, `phoneVariants` (wrappers BR mantidos) |
| `src/lib/text.ts` | `formatMoney(cents, currency, lang)` (`formatBRL` vira wrapper) |
| `src/server/whatsapp/limits.ts` | funções de horário recebem `tz` |
| `src/server/discovery/*` | busca com `country`; segmentos com consultas por idioma |
| `src/server/db/schema.ts` + `drizzle/0009_*` | `businesses.country`, `products.currency`, `proposals.currency`, `SiteContent.lang` |
| `src/server/ai/*`, `src/server/agents/*` | prompts e textos no idioma do lead; Pesquisador escolhe mercados |
| `src/app/(app)/agentes`, `discovery`, `leads` | mercados liga/desliga, preço por moeda, país na busca e nos leads |

---

### Task 1: Mercados, idiomas e modelo de dados

**Files:**
- Create: `src/lib/markets.ts`, `tests/markets.test.ts`
- Modify: `src/server/db/schema.ts`, `src/lib/agents.ts`
- Create: `drizzle/0009_*.sql` + `drizzle/meta/*` (gerados)

**Interfaces:**
- Produces:
  - `type MarketId = "BR" | "PT" | "MX" | "CO" | "AR" | "CL" | "PE" | "US"`
  - `type Lang = "pt-BR" | "pt-PT" | "es" | "en"`
  - `type Market = { id: MarketId; name: string /* pt-BR, ex.: "México" */; lang: Lang; currency: "BRL" | "EUR" | "USD"; dialCode: string /* sem "+" */; tz: string; nationalLengths: number[] /* dígitos após o código do país */; maxColdPerDay: number | null; euWarning: boolean; fallbackCity: { city: string; state?: string } }`
  - `fallbackCity`: BR `{ city: "São Paulo", state: "SP" }`, PT "Lisboa", MX "Ciudad de México", CO "Bogotá", AR "Buenos Aires", CL "Santiago", PE "Lima", US "Miami"
  - `MARKETS: Record<MarketId, Market>` com os valores das Global Constraints. `nationalLengths`: BR [10,11], PT [9], MX [10], CO [10], AR [10,11], CL [9], PE [9], US [10]. `maxColdPerDay`: BR `null`, demais `10`. `euWarning`: só PT `true`.
  - `marketOf(country: string | null | undefined): Market` (desconhecido ou vazio → BR)
  - `marketForPhone(e164: string): Market | null` (pelo prefixo; `1` → US, `55` → BR etc.; prefixo mais longo vence)
  - schema: `businesses.country text not null default 'BR'`; `products.currency text not null default 'BRL'`; `proposals.currency text not null default 'BRL'`; `SiteContent.lang?: Lang` (só tipo, jsonb)
  - `AgentSettings.markets: Record<MarketId, boolean>`, padrão todos `true` exceto `PT: false`; `DEFAULT_PRICES: Record<"BRL"|"EUR"|"USD", { setupCents: number; monthlyCents: number }>` com os valores das Global Constraints; `researcher.region` passa a ser opcional (`{ city: string; state: string } | null`, mantido) e ganha `researcher.worldwide: boolean` (padrão `true`): com `true`, o Pesquisador escolhe cidades nos mercados ligados em vez de usar só a região
- [ ] **Step 1:** Testes em `tests/markets.test.ts`: `marketOf("mx").lang === "es"`; `marketOf(undefined).id === "BR"`; `marketForPhone("5215512345678")?.id === "MX"`; `marketForPhone("14155550123")?.id === "US"`; `marketForPhone("5581999998888")?.id === "BR"`; `agentSettings(defaultOrgSettings()).markets.US === true` e `.markets.PT === false`; `.researcher.worldwide === true`.
- [ ] **Step 2:** `node_modules/.bin/vitest run tests/markets.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. `agentSettings` mescla `markets` com o padrão (chave ausente = padrão).
- [ ] **Step 4:** `node_modules/.bin/drizzle-kit generate` → um `drizzle/0009_*.sql` só com os três `ADD COLUMN ... DEFAULT`. Aplicar no banco de teste (`DATABASE_URL=... node scripts/migrate.mjs`).
- [ ] **Step 5:** Suíte inteira + `tsc --noEmit` → PASS.
- [ ] **Step 6:** Commit `feat(mundo): mercados, idiomas e país no modelo de dados`.

---

### Task 2: Telefone internacional

**Files:**
- Modify: `src/lib/phone.ts`, `src/server/whatsapp/limits.ts` (`brPhoneVariants`), call sites listados abaixo
- Test: `tests/phone-intl.test.ts`

**Interfaces:**
- Consumes: `Market`, `MARKETS`, `marketOf`, `marketForPhone` (Task 1)
- Produces:
  - `normalizePhone(raw: string | null | undefined, country: MarketId, opts?: { defaultArea?: string }): string | null` — dígitos E.164 sem "+". Se `raw` começa com "+" ou com o `dialCode` de algum mercado e o resto tem comprimento válido para esse mercado, usa esse mercado; senão trata como número nacional de `country` (remove zeros/prefixos de tronco, aplica `defaultArea` em BR). BR delega para a regra atual de `normalizeBrPhone` (inclusive DDD padrão).
  - `isLikelyMobile(e164: string | null | undefined): boolean` — BR: regra atual de `isBrMobile`; MX/CO/AR/CL/PE/PT/US: `true` quando o comprimento nacional é válido (não dá para distinguir com segurança; o WhatsApp confirma depois).
  - `formatPhone(e164: string | null | undefined): string` — BR: formato atual de `formatBrPhone`; outros: `+<dialCode> <nacional em grupos de 3–4>`.
  - `phoneVariants(e164: string): string[]` — BR: variantes do 9º dígito (regra atual); MX: também `521…`/`52…`; demais: `[e164]`.
  - `normalizeBrPhone`, `isBrMobile`, `formatBrPhone`, `brPhoneVariants` continuam exportados como wrappers (BR), para nada quebrar.
- Call sites a migrar para as versões novas, passando o país da empresa quando houver: `src/server/discovery/ingest.ts`, `src/app/(app)/_actions/leads.ts`, `src/app/(app)/_actions/settings.ts` (operador: país BR padrão, aceita "+"), `src/server/scoring.ts`, `src/server/whatsapp/service.ts` (variantes e `formatPhone`), telas `leads`, `leads/[id]`, `inbox`, `dashboard`, `settings`, `src/server/ai/sitecopy.ts`, `src/server/ai/sitedesign.ts`, `src/sites/render.tsx`.
- [ ] **Step 1:** Testes: `normalizePhone("+52 55 1234 5678","BR") === "525512345678"` (Review Focus 1); `normalizePhone("55 1234 5678","MX") === "525512345678"`; `normalizePhone("(81) 99999-8888","BR") === "5581999998888"`; `normalizePhone("912 345 678","PT") === "351912345678"`; `normalizePhone("(415) 555-0123","US") === "14155550123"`; `normalizePhone("123","US") === null`; `formatPhone("14155550123") === "+1 415 555 0123"`; `phoneVariants("5215512345678")` contém `"525512345678"`; os casos BR que já existem em `tests/unit.test.ts` continuam passando.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar e migrar os call sites. **Step 4:** suíte + tsc PASS.
- [ ] **Step 5:** Commit `feat(mundo): telefone internacional`.

---

### Task 3: Horário comercial no fuso do lead e ritmo por país

**Files:**
- Modify: `src/server/whatsapp/limits.ts`, `src/server/whatsapp/service.ts` (`reserveColdSlot` e a mensagem de espera)
- Test: `tests/limits-tz.test.ts`

**Interfaces:**
- Consumes: `marketOf`, `Market.tz`, `Market.maxColdPerDay` (Task 1)
- Produces:
  - `localHour(now: Date, tz = "America/Recife")`, `inBusinessHours(now, start, end, tz = "America/Recife")`, `nextBusinessOpening(now, start, end, tz = "America/Recife")` — mesmo comportamento atual quando `tz` é omitido; com `tz`, calculam com `Intl.DateTimeFormat(..., { timeZone: tz, hour: "numeric", weekday: "short", hourCycle: "h23" })`. Domingo continua fora.
  - `localDayKey`/`localHourKey` **não mudam** (limites diário/por hora da instância seguem no fuso do operador).
  - `reserveColdSlot(...)` recebe o país do lead (pela empresa da mensagem) e usa `marketOf(country).tz` no horário comercial; se `maxColdPerDay` não for `null`, conta em Redis `rl:<instanceId>:c:<country>:<localDayKey>` e devolve `{ ok:false, until: próxima abertura no fuso do lead no dia seguinte }` quando estourar.
- [ ] **Step 1:** Testes puros (Review Focus 2) com `start=9,end=18,tz="Europe/Lisbon"` em uma quarta-feira de novembro (Lisboa = UTC+0): `13:00Z` → true; `09:00Z` → true; `18:00Z` → false; `nextBusinessOpening` a partir de `18:00Z` → `09:00Z` do dia seguinte. Sem `tz`: os casos atuais de `tests/unit.test.ts` continuam iguais. Teste de integração: lead `MX` com 10 envios frios já contados hoje na instância → o 11º devolve `delay`; lead `BR` não é afetado pelo contador do MX.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** suíte + tsc PASS (inclui `tests/flow.test.ts` sem mudança).
- [ ] **Step 5:** Commit `feat(mundo): horário comercial no fuso do lead e limite por país`.

---

### Task 4: Busca em qualquer país

**Files:**
- Modify: `src/server/discovery/connectors.ts`, `src/server/discovery/segments.ts`, `src/server/discovery/ingest.ts`, `src/server/discovery/start.ts`, `src/server/discovery/run.ts`, `src/app/(app)/discovery/page.tsx`, `src/app/(app)/_actions/leads.ts`
- Test: `tests/discovery-intl.test.ts`

**Interfaces:**
- Consumes: `MarketId`, `marketOf`, `Lang` (Task 1); `normalizePhone` (Task 2)
- Produces:
  - `DiscoveryParams` ganha `country: MarketId` (padrão `"BR"`); `state` vira opcional fora do Brasil.
  - `Segment.googleQuery` vira `Record<Lang, string>` (ex.: barbearia → pt-BR "barbearia", pt-PT "barbearia", es "barbería", en "barbershop"); todos os segmentos preenchidos. Tags OSM não mudam.
  - Nominatim: `countrycodes` = país em minúsculas; nome do estado só para BR (UF_NAME); fora do BR consulta `city` + país.
  - Google Places: `regionCode` = país, `languageCode` = `lang` do mercado, `textQuery` = `<googleQuery[lang]> <conector do idioma> <cidade>` ("em"/"en"/"in").
  - `Candidate.country`; `ingest` grava `businesses.country` e normaliza telefone com `normalizePhone(c.phone, country, { defaultArea })` (DDD só em BR).
  - `startDiscoveryRun(orgId, p)` aceita `country`; a página de busca ganha um seletor de país (só mercados ligados em `agents.markets`, BR sempre) e o campo UF só aparece para BR.
- [ ] **Step 1:** Testes: `buildOverpassQuery`/resolução de cidade com `country:"MX"` usa `countrycodes=mx` (fetch stub verifica a URL); Google stub recebe `regionCode:"MX"`, `languageCode:"es"` e `textQuery` contendo "barbería"; ingest de candidato MX com telefone "55 1234 5678" grava `country:"MX"` e `phoneE164:"525512345678"`; uma busca BR continua igual (`tests/discovery-run.test.ts` sem mudança).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** suíte + tsc PASS. **Step 5:** Commit `feat(mundo): busca em qualquer país`.

---

### Task 5: Idioma do lead (site, abordagem, follow-up, opt-out)

**Files:**
- Create: `src/lib/i18n.ts`
- Modify: `src/server/ai/sitecopy.ts`, `src/server/ai/sitedesign.ts`, `src/sites/render.tsx`, `src/server/whatsapp/service.ts` (texto de abordagem padrão, follow-up, mensagem de espera), `src/server/ai/classify.ts`
- Test: `tests/i18n.test.ts`

**Interfaces:**
- Consumes: `Lang`, `marketOf` (Task 1); `formatPhone` (Task 2)
- Produces:
  - `t(lang: Lang, key: SiteKey | MsgKey, vars?: Record<string,string>): string` em `src/lib/i18n.ts`, com dicionários completos para `pt-BR` (textos atuais, idênticos), `pt-PT`, `es`, `en`. Chaves: os rótulos fixos do site em `render.tsx` (telefone, WhatsApp, endereço, horário, "Como entro em contato?", botões etc.), `outreachTemplate`, `followUp`, `holding`, `recoveryFallback`, `optOutAck`.
  - Geração de site: o prompt pede o texto no idioma do mercado da empresa; o `SiteContent` salvo ganha `lang`. `render.tsx` usa `t(content.lang ?? "pt-BR", …)` e `<html lang>` do site hospedado com o mesmo idioma.
  - Abordagem: se a org tem `outreachTemplate` próprio, ele vale só para `pt-BR`; os outros idiomas usam `t(lang,"outreachTemplate")`. Mesmas variáveis de hoje (`saudacao`, `operador`, `empresa`, `cidade`, `link`), com `saudacao` no idioma (Bom dia/Buenos días/Good morning, pelo fuso do lead).
  - `classify.ts`: regex de opt-out multilíngue (stop, unsubscribe, baja, darme de baja, cancelar, "no me (escriban|manden|contacten)", "não quero receber", sair, parar) e o prompt passa a dizer que a mensagem pode estar em português, espanhol ou inglês; `suggestedReply` no idioma do lead.
- [ ] **Step 1:** Testes: `t("es","outreachTemplate",vars)` contém "demostración" e o link; `t("pt-BR","outreachTemplate")` é igual ao `DEFAULT_OUTREACH_TEMPLATE` atual; render de um `SiteContent` com `lang:"en"` mostra "Phone"/"Contact" e não "Telefone"; `queueOutreach` para empresa `MX` grava corpo em espanhol (Review Focus 3); classificação por regra de "STOP", "baja por favor" e "no me escriban más" → `stop_request` e o fluxo de inbound põe o número na supressão (Review Focus 5); `tests/flow.test.ts` sem mudança.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** suíte + tsc PASS. **Step 5:** Commit `feat(mundo): site e mensagens no idioma do lead`.

---

### Task 6: Agentes globais e preço por moeda

**Files:**
- Modify: `src/lib/text.ts`, `src/server/ai/prospect.ts`, `src/server/agents/researcher.ts`, `filter.ts`, `outreach.ts`, `negotiator.ts`, `closer.ts`, `src/server/agents/status.ts` (`upsertProduct`)
- Test: `tests/agents/global.test.ts` (+ ajustes pontuais nos testes de agentes existentes, sem mudar expectativas BR)

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  - `formatMoney(cents: number, currency: "BRL"|"EUR"|"USD", lang: Lang): string` via `Intl.NumberFormat`; `formatBRL(c)` = `formatMoney(c,"BRL","pt-BR")`.
  - `suggestSearches(orgId, input: { markets: MarketId[]; city?: string; state?: string; country?: MarketId }, fetchImpl?)` — com `markets` (modo mundo), a IA devolve itens `{ country, city, state?, segment, neighborhood?, reason }` priorizando venda rápida: muitas empresas sem site, bem avaliadas e ativas, segmentos que já converteram no funil da org, e mercados com preço maior. Itens fora dos mercados ligados são descartados. O modo atual (uma região BR) continua.
  - `runResearcher`: `researcher.worldwide && markets ligados` → modo mundo; senão comportamento atual. Fallback sem IA no modo mundo: para cada mercado ligado (ordem do registro), a `Market.fallbackCity` (Task 1) com os segmentos prioritários. Dedupe de 14 dias passa a considerar `country`.
  - Filtro: inclui `country` no prompt; nada mais muda.
  - Recuperação e Negociador: o system prompt manda responder no idioma do mercado do lead; o fallback de recuperação vem de `t(lang,"recoveryFallback")`.
  - Preço: o produto usado é o ativo mais antigo com `currency = marketOf(lead).currency`. Sem produto → usa `DEFAULT_PRICES[currency]` como lista (mesma faixa de desconto). `validateNegotiation` recebe `currency` e reconhece, além de `R$`, `US$`/`$`/`€` e as palavras `dólares|dollars|euros|reais`; o mesmo conjunto permitido de valores. Ofertas gravam `proposals.currency`.
  - Fechamento: resumo continua em pt-BR; o preço usa `formatMoney` na moeda da proposta e o resumo diz o idioma da conversa (ex.: "Conversa em espanhol").
  - `upsertProduct(orgId, p & { currency })`: um produto ativo por moeda.
- [ ] **Step 1:** Testes: researcher modo mundo com stub devolvendo itens MX/US/FR (FR fora do registro) e mercados `{BR,MX}` ligados → cria só as buscas MX/BR, com `country` gravado; sem IA → cria busca na `fallbackCity` de cada mercado ligado; negotiator com lead `US` e só produto BRL → a lista usada é US$ 299 + US$ 29, e oferta de 26910/2610 é aceita (Review Focus 4); com produto USD 45000/4500 e reply "It's $450 to set up" → enviado; reply "I can do $300" → escalado; prompt do Negociador para lead `MX` contém instrução de responder em espanhol (Review Focus 3); `formatMoney(45000,"USD","en") === "$450.00"`, `formatMoney(45000,"EUR","pt-PT")` contém "450,00" e "€".
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** suíte + tsc PASS. **Step 5:** Commit `feat(mundo): agentes escolhem mercados e negociam na moeda do lead`.

---

### Task 7: (movida)

A tela de mercados, preços por moeda e país nos leads foi para a parte 2: `docs/superpowers/plans/2026-11-26-autonomia-e-interface.md`.

---

## Depois do plano (operação)

1. Ligar só os mercados que você consegue atender e cadastrar o preço em USD/EUR antes de ligar o Negociador para eles.
2. Para enviar fora do Brasil de verdade, o ideal é um número de WhatsApp por região. O limite de 10 envios frios/dia por país existe para proteger o número enquanto isso.
