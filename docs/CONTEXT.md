# Tracelyt — start here

Read this file (and the linked plan) at the beginning of a session instead of rediscovering the product from scratch.

## What we are building

A lightweight observability platform inspired by New Relic, **not** a New Relic clone.

First customer-shaped tenant: **ACSI / Eurocampings**. First job: if campsite search takes 8 seconds, know **which API is slow or failing** — not that a Kubernetes pod is Ready.

Product principle: monitor the application experience (browser → API → services → data), not infrastructure alone.

## Current focus

**APM only** (Phase 1 of the product). Active plan: [plans/2026-11-21-apm.md](./plans/2026-11-21-apm.md).

Tenancy model: [tenancy.md](./tenancy.md) — dedicated instance per paying company, `LICENSE_*` quotas, dashboard users/seats. Owner HQ (`hq/`, :3100/:4100) lists clients and provisions Kubernetes namespaces.

## Repo shape

pnpm workspace: `backend` (Fastify), `frontend` (Next.js dashboard), `sdk` (`@tracelyt/sdk`).

- Postgres: orgs, projects, hashed API keys (`backend/migrations/postgres/`)
- ClickHouse: `api_events` (`backend/migrations/clickhouse/`)
- Local DBs: `docker-compose.yml`
- Ingest: `POST /api/v1/events` (Bearer API key)
- Metrics: `GET /api/v1/projects/:id/metrics?window=5m`
- Apollo client instrumentation: `sdk/src/apollo.ts`
- Dev seed: ACSI org, Eurocampings GraphQL project (`backend/src/seed.ts`)

## Honest baseline (as of 2026-11-21, after APM plan)

Implemented in-repo APM (see `docs/plans/2026-11-21-apm.md`): ingest, 5m/15m/1h metrics + time series, operation drill-down, services view, Fastify server SDK (`registerFastifyMonitoring`), deterministic incident banner.

Client Apollo duration still includes network + server + parse. Compare `source=apollo-client` vs `source=http-server` to split client time from server time. Full OTel waterfalls remain Phase 4.

## Local demo loop (intended)

```bash
docker compose up -d
pnpm migrate
pnpm seed
pnpm dev:backend
pnpm dev:frontend
pnpm --filter @tracelyt/sdk sample
```

Dashboard: `http://localhost:3000`. API: `http://localhost:4000`.

## Later product phases (do not implement in the APM plan)

2. Frontend / RUM  
3. Kubernetes infrastructure  
4. OpenTelemetry distributed tracing  
5. Alerting and incidents  
6. AI root-cause investigation  

Paying customers are isolated by dedicated instance, not a shared cluster. Never persist GraphQL variables, cookies, or Authorization headers.
