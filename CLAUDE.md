# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

Vendlia is an autonomous sales system for one operator (the owner). Agents find local businesses worldwide, generate a demo website for each one, write the first WhatsApp message in the lead's language, negotiate, and hand the ready lead to the operator, who closes the deal. The operator's panel (Portuguese) has four screens: Visão geral, Inbox, Agentes and Leads.

**Language rule:** operator-facing text (panel, logs, notifications, closer summary) is pt-BR. Lead-facing text (site, WhatsApp messages, negotiation replies, opt-out acknowledgement) follows the lead's market language (pt-BR, pt-PT, es, en). Brazilian output must stay byte-identical when a change is not about it.

## Product scope (decided)

- **Single operator.** No signup for anyone else (`ALLOW_SIGNUP=false` by default). The owner is listed in `OWNER_EMAILS`; that account has `unlimited` access (`/admin` > "Acesso total").
- **No plans, billing or trial.** Asaas, plan quotas and trial banners were removed. Do not reintroduce them.
- **The AI decides.** Where to search (worldwide, or a region if the operator sets one), what to write, when to send (lead's business hours), how to negotiate. The operator only turns agents on/off, enables countries, sets the site price per currency, and connects WhatsApp.
- **Fixed copy is deterministic.** Opt-out acknowledgement, follow-up, holding reply, outreach fallback and site labels come from `src/lib/i18n.ts` (`t(lang, key, vars)`), not from the LLM. The LLM writes only personalised text (first message, site copy, negotiation replies, recovery).

## Commands

Package manager: **pnpm**, Node >= 22. Call binaries from `node_modules/.bin` directly if the pnpm wrapper fails.

```bash
pnpm dev                 # Next dev server (background workers start inside it, see below)
pnpm dev:worker          # standalone worker with watch (only if WORKER_IN_WEB=false)
pnpm build / pnpm start  # start runs migrations first, then `next start`
pnpm typecheck           # tsc --noEmit
pnpm test                # vitest run (all tests)
pnpm vitest run tests/unit.test.ts          # one file
pnpm vitest run tests/flow.test.ts -t "<test name>"   # one test
pnpm db:generate         # drizzle-kit: generate SQL migration from src/server/db/schema.ts into drizzle/
pnpm db:migrate          # apply migrations (scripts/migrate.mjs, uses an advisory lock)
pnpm tsx scripts/evolution-sandbox.ts       # fake Evolution API for local WhatsApp (dev only, port 8089)
```

There is no linter configured. The `seed` and `e2e` scripts in package.json point to files that no longer exist.

**Tests need real Postgres and Redis.** `tests/setup-env.ts` defaults to `postgres://postgres@localhost:5432/vendlia_test` and `redis://localhost:6379/1`; override with `DATABASE_URL`. `resetDb()` in `tests/helpers.ts` truncates every table and runs `FLUSHDB`, so never point tests at a database with data you want. Files run serially (`fileParallelism: false`). Provider HTTP (Evolution, OSM, OpenRouter, Google) is faked by injecting `stubFetch()` / `fetchImpl` into the function under test. Production code stays testable by accepting an injected fetch, a client, or `now`.

**Local development:** `.env.local` (gitignored) holds `DATABASE_URL`, `REDIS_URL`, `APP_URL`, `OWNER_EMAILS`, `LLM_PROVIDER=openrouter` with `OPENROUTER_API_KEY`, `EVOLUTION_API_URL=http://localhost:8089` and `EVOLUTION_API_KEY=sandbox-key`, plus `DEV_IGNORE_BUSINESS_HOURS=true` to send outside business hours while testing. The dev bypass is ignored when `NODE_ENV=production`.

## Architecture

**One Next.js 16 app plus BullMQ workers, Postgres (Drizzle) and Redis.** By default `src/instrumentation.ts` starts every worker inside the web process (`startWorkers("web")` in `src/worker/run.ts`), so a single Railway service runs the whole system. Setting `WORKER_IN_WEB=false` turns that off and expects a separate worker service (`src/worker/index.ts`, `railway.worker.json`). Queue names are in `src/server/queue.ts`. Repeatable jobs are scheduled in `src/worker/run.ts`: the agents' daily ticks (America/Recife, Mon–Sat: Pesquisador 07:00, Filtro 08:30, Contato 09:15), plus maintenance (follow-ups, instance sync, requeue-stuck, source-data purge, heartbeat).

**Layout:**
- `src/app/(app)/`: the authenticated panel. Screens: `dashboard` (Visão geral), `inbox`, `agentes`, `leads` (+ `leads/[id]`), `studio/[id]` (manual site editor, reachable from a lead), `admin` (owner only). Mutations are server actions in `(app)/_actions/*.ts`: `requireSession()` (or `requireRole("owner","admin")` for WhatsApp, agents and prices), then `act(backPath, fn)` from `src/server/action.ts`, which revalidates and redirects with a `?ok=`/`?err=` flash. Thrown `Error` messages are shown to the user.
- Removed screens redirect to `/agentes` (307 from `src/proxy.ts`, app hosts only): `/discovery`, `/settings`, `/onboarding`.
- `src/server/`: all domain logic (server-only). `db/schema.ts` is the single schema file. `env.ts` holds the zod-validated env; call `env()`, don't read `process.env` directly (the dev bypass is the only exception, and it checks `NODE_ENV`).
- `src/sites/`: rendering of customer websites. Its CSS (`legacy-base.css`) is isolated from the dark panel theme (`.vd-app`). Customer sites must keep their own look.
- `src/lib/`: shared, pure code used by server and client: `markets.ts` (market registry: language, currency, dial code, timezone, cold-send cap, `DEFAULT_PRICES`, `fallbackCity`), `i18n.ts`, `phone.ts`, `text.ts` (`formatMoney`), `agents.ts` (`AgentSettings`, defaults, merge), `agent-form.ts` (form parsing).

**Multi-tenancy:** every row is scoped by `orgId`, which comes from the session (`requireSession()`). Queries must always filter by `orgId`, including raw SQL subqueries and joins.

**Customer site hosting:** `src/proxy.ts` (Next 16's replacement for middleware) checks the Host. App hosts (APP_URL, localhost, `*.up.railway.app`) pass through. Any other host (wildcard `<slug>.SITES_BASE_DOMAIN` or a custom domain) is rewritten to `/hosted/[host]`. Previews are served at `/s/[slug]?k=<previewToken>`. Site resolution lives in `src/sites/load.ts`.

**Markets (worldwide):** `src/lib/markets.ts` defines BR, PT, MX, CO, AR, CL, PE, US. Adding a country is one entry. Every lead has `businesses.country`; phone normalisation (`normalizePhone`), business hours (`inBusinessHours(now, start, end, tz)`), cold-send cap (`maxColdPerDay`, 10/day outside BR), lead language and currency all come from the lead's market. PT starts disabled (GDPR); the operator toggles countries on the Agentes screen. Timezone for US leads follows the state when known (`businesses.state`), otherwise New York.

**Phone:** `normalizePhone(raw, country)` is strict: a "+"/"00" prefix makes the dial code final; without it the number must be valid national for the given country (no fallback to another country, so a malformed BR number becomes null). WhatsApp JIDs have variants that must match on lookup and suppression: BR 9th digit, MX `521`, AR `54`/`549` (`phoneVariants`).

**Pipeline:**
1. Discovery (`server/discovery/`): connectors (OSM Overpass for free, Google Places with an API key, CSV) feed `ingest.ts`, which dedupes into `businesses` and `leads` and stores the country. `scoring.ts` ranks leads and decides outreach eligibility. Google data expires after 30 days (`purgeExpiredSourceData`).
2. Site generation (`server/sites/service.ts`): copy comes from `ai/sitecopy.ts` (AI, with deterministic fallback) in the lead's language and is saved in `websites` and `websiteVersions`. Publishing (`sites/publish.ts`) marks the lead as won.
3. Agents (`server/agents/`): Pesquisador (`researcher.ts`, starts discovery runs, worldwide mode or region), Filtro (`filter.ts`, qualifies/discards and queues sites), Contato (`outreach.ts`, first contact, recovery of stalled conversations, give-up), Negociador (`negotiator.ts`, answers interested leads, edits the site, makes offers, escalates), Fechamento (`closer.ts`, hands the ready lead to the operator with a summary). Each run goes through `runAgent` (`runtime.ts`): a Redis lock per (org, agent), `agent_runs`/`agent_actions` rows, and a realtime `agent` event. Agents never send WhatsApp directly; they use `queueOutreach` / `queueReply`.
4. WhatsApp (`server/whatsapp/`): through a self-hosted Evolution API. `sendQueuedMessage` enforces pacing for cold messages (outreach, follow-up, recovery): the lead's business hours, warm-up daily limit, hourly cap, the per-country cap, a random gap, and `automationMaySpeak`. A reply to a client who just wrote is not paced by business hours. Pacing returns `{status:"delay"}` and the outbound worker reschedules the job. Outbound concurrency is intentionally 1.
5. Inbound: `/api/webhooks/evolution` calls `intakeEvolutionWebhook`. That checks the per-instance `x-vendlia-token`, stores the event in `providerEvents` (idempotent on `eventId`) and enqueues it. `processProviderEvent` handles opt-out (`classify.ts` keyword rules come before the LLM; the acknowledgement skips the suppression check), intent classification and handoff. Opt-out words are per language (SAIR, PARAR, STOP, BAJA, UNSUBSCRIBE, "no me escriban", "não quero receber" …); bare words like "cancelar" or "parece" must not trigger it.

**Money and promises (`negotiator.ts`, `validateNegotiation`):** the list price is the active product in the lead's currency, or `DEFAULT_PRICES[currency]`. The discount is capped by `negotiator.maxDiscountPct`. Any amount in a reply or site edit must be within the allowed range and in the lead's currency; amounts in other currencies, bare `$` for Spanish leads, discount words, deadlines and guarantees escalate to the operator instead of being sent. Offers are recorded only after the reply is queued.

**Conversation handoff** (`server/handoff.ts`): conversation states are `AI_ACTIVE`, `HUMAN_REQUESTED`, `HUMAN_ASSIGNED`, `HUMAN_ACTIVE` and `RESOLVED`. `transition()` is a compare-and-set, so automation and a human takeover can't both win a race. Automation may only send while the state is `AI_ACTIVE` (`automationMaySpeak`). An interested reply moves the conversation to `HUMAN_REQUESTED` and stops automation.

**Lead stages** (`server/events.ts`): `advanceStage` only moves forward, and terminal stages (`won`, `lost`, `do_not_contact`) are respected. Leads auto-marked lost ("Sem resposta", "Filtro: …") reopen when they reply. Use `setStage` for an explicit manual change. Lead history goes through `logLeadEvent`, audit entries through `audit`, and in-app alerts through `notify`.

**Realtime:** `server/realtime.ts` publishes to the Redis channel `vendlia:org:<orgId>`. `/api/events` streams it over SSE. The `(app)` layout mounts the only `<Live>` (components/live.tsx); pages must not mount their own, or notifications appear twice.

**LLM is optional** (`server/ai/llm.ts`): `LLM_PROVIDER` can be `openrouter`, `anthropic`, `openai` or `none`, with a monthly budget cap (`LLM_MONTHLY_BUDGET_USD`). OpenRouter is the operator's provider. With `none`, no key, or budget exhausted, every AI path falls back to deterministic rules. Keep that fallback working. Never call the LLM from a page render.

**DB access:** `db` in `server/db/index.ts` is a lazy proxy, so imports and `next build` never need a database. The pool and the queues are cached on `globalThis` to survive HMR. Instances whose name starts with `demo-` (`lib/demo.ts`) never call Evolution.

## Schema changes

Edit `src/server/db/schema.ts`, then run `pnpm db:generate`, and commit the new SQL under `drizzle/` together with the updated `drizzle/meta/`. Migrations only add tables and columns with defaults (never drop data). They run automatically on start, both in the Dockerfile CMD and in `pnpm start`. Plan and billing columns (`plan`, `billingStatus`, `trialEndsAt`, `usageRecords` quotas) remain in the schema but are no longer read.

## Deploy

Railway uses the `Dockerfile` (see `railway.json`). The health check is `GET /api/health`. The Evolution API image must stay pinned to `evoapicloud/evolution-api:v2.3.7`, because v2.4.0 and later require license activation. Env vars are documented in `.env.example`; set `ALLOW_SIGNUP=false`, `OWNER_EMAILS` to the owner's email, and `OPENROUTER_API_KEY` for AI. Do not set `DEV_IGNORE_BUSINESS_HOURS` in production.
