# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

Vendlia finds local businesses (prospecting), generates a demo website for each one, contacts them over WhatsApp, and publishes the site when the client closes the deal. The UI, user-facing strings, logs and README are in Brazilian Portuguese. Keep new user-facing text in pt-BR.

## Commands

Package manager: **pnpm**, Node >= 22.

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
pnpm tsx scripts/evolution-sandbox.ts       # fake Evolution API for local WhatsApp (dev only)
```

There is no linter configured. The `seed` and `e2e` scripts in package.json point to files that no longer exist.

**Tests need real Postgres and Redis.** `tests/setup-env.ts` defaults to `postgres://postgres@localhost:5432/vendlia_test` and `redis://localhost:6379/1`. `resetDb()` in `tests/helpers.ts` truncates every table and runs `FLUSHDB`, so never point tests at a real database. Files run serially (`fileParallelism: false`). Provider HTTP (Evolution, OSM and so on) is faked by injecting `stubFetch()` into clients or functions through their `fetch`/`fetchImpl` parameters. Production code stays testable by accepting an injected fetch, a client, or `now`.

## Architecture

**One Next.js 16 app plus BullMQ workers, Postgres (Drizzle) and Redis.** By default `src/instrumentation.ts` starts every worker inside the web process (`startWorkers("web")` in `src/worker/run.ts`), so a single Railway service runs the whole system. Setting `WORKER_IN_WEB=false` turns that off and expects a separate worker service (`src/worker/index.ts`, `railway.worker.json`). Queue names are defined in `src/server/queue.ts`. Repeatable maintenance jobs (follow-ups, instance sync, requeue-stuck, source-data purge, heartbeat) are scheduled in `src/worker/run.ts`.

**Layout:**
- `src/app/(app)/`: the authenticated dashboard. Mutations are server actions in `(app)/_actions/*.ts`. They follow the pattern `requireSession()`, then `act(backPath, fn)` from `src/server/action.ts`, which revalidates and redirects with a `?ok=`/`?err=` flash. Thrown `Error` messages are shown to the user.
- `src/server/`: all domain logic (server-only). `db/schema.ts` is the single schema file. `env.ts` holds the zod-validated env; call `env()`, don't read `process.env` directly.
- `src/sites/`: rendering of customer websites (themes and templates), separate from the dashboard UI.

**Multi-tenancy:** every row is scoped by `orgId`, which comes from the session (`requireSession()`). Queries must always filter by `orgId`.

**Customer site hosting:** `src/proxy.ts` (Next 16's replacement for middleware) checks the Host. App hosts (APP_URL, localhost, `*.up.railway.app`) pass through. Any other host (wildcard `<slug>.SITES_BASE_DOMAIN` or a custom domain) is rewritten to `/hosted/[host]`. Previews are served at `/s/[slug]?k=<previewToken>`. Site resolution lives in `src/sites/load.ts`.

**Pipeline:**
1. Discovery (`server/discovery/`): connectors (OSM Overpass for free, Google Places with an API key, CSV) feed `ingest.ts`, which dedupes into `businesses` and `leads`. `scoring.ts` ranks leads and decides outreach eligibility. Google data expires after 30 days (`purgeExpiredSourceData`).
2. Site generation (`server/sites/service.ts`): copy comes from `ai/sitecopy.ts` and is saved in `websites` and `websiteVersions`. Publishing (`sites/publish.ts`) marks the lead as won.
3. WhatsApp (`server/whatsapp/`): goes through a self-hosted Evolution API. `queueOutreach` creates a `messages` row and enqueues it. `sendQueuedMessage` enforces pacing (business hours Mon–Sat in UTC−3, warm-up daily limit, hourly cap, random gap) and returns `{status:"delay"}`. The outbound worker then reschedules the job instead of failing it. Outbound concurrency is intentionally 1.
4. Inbound: `/api/webhooks/evolution` calls `intakeEvolutionWebhook`. That checks the per-instance `x-vendlia-token`, stores the event in `providerEvents` (idempotent on `eventId`) and enqueues it. `processProviderEvent` handles opt-out ("SAIR"/"parar" adds the number to `suppressionList` and cancels pending sends), intent classification (`ai/classify.ts`) and handoff.

**Conversation handoff** (`server/handoff.ts`): conversation states are `AI_ACTIVE`, `HUMAN_REQUESTED`, `HUMAN_ASSIGNED`, `HUMAN_ACTIVE` and `RESOLVED`. `transition()` is a compare-and-set, so automation and a human takeover can't both win a race. Automation may only send while the state is `AI_ACTIVE` (`automationMaySpeak`). An interested reply moves the conversation to `HUMAN_REQUESTED` and stops automation.

**Lead stages** (`server/events.ts`): `advanceStage` only moves forward, and terminal stages (`won`, `lost`, `do_not_contact`) are respected. Use `setStage` for an explicit manual change. Lead history goes through `logLeadEvent`, audit entries through `audit`, and in-app alerts through `notify`.

**Realtime:** `server/realtime.ts` publishes to the Redis channel `vendlia:org:<orgId>`. `/api/events` streams that channel to the browser over SSE (`components/live.tsx`).

**LLM is optional** (`server/ai/llm.ts`): `LLM_PROVIDER` can be `anthropic`, `openai` or `none`, and there is a monthly budget cap. With `none` or no key, every AI path falls back to deterministic rules. Keep that fallback working.

**DB access:** `db` in `server/db/index.ts` is a lazy proxy, so imports and `next build` never need a database. The pool and the queues are cached on `globalThis` to survive HMR. Instances whose name starts with `demo-` (`lib/demo.ts`) never call Evolution.

## Schema changes

Edit `src/server/db/schema.ts`, then run `pnpm db:generate`, and commit the new SQL under `drizzle/` together with the updated `drizzle/meta/`. Migrations run automatically on start, both in the Dockerfile CMD and in `pnpm start`.

## Deploy

Railway uses the `Dockerfile` (see `railway.json`). The health check is `GET /api/health`. The Evolution API image must stay pinned to `evoapicloud/evolution-api:v2.3.7`, because v2.4.0 and later require license activation. Env vars are documented in `.env.example`.
