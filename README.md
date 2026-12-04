# Tracelyt

Lightweight APM for GraphQL APIs. First tenant shape: **ACSI / Eurocampings**. First job: know which operation is slow or failing.

Product context and the active APM plan live in [`docs/CONTEXT.md`](docs/CONTEXT.md) and [`docs/plans/2026-11-21-apm.md`](docs/plans/2026-11-21-apm.md).

## Local demo

Docker Desktop must be running. One-time: `pnpm install` and copy `.env.example` → `.env` (HQ/Stripe if you use HQ). Postgres listens on **localhost:5433** so it does not fight other apps on 5432.

**You (owner stack):** APM + HQ.

```bash
pnpm start
```

(`owner` is reserved by npm/pnpm — use `pnpm start` or `pnpm dev:owner`.)

- APM: `http://localhost:3000` — `owner@localhost` / `devpassword`
- HQ: `http://localhost:3100` — `HQ_OWNER_EMAIL` / `HQ_OWNER_PASSWORD` from `.env`
- Ingest: `http://localhost:4000` — sample with `pnpm --filter @tracelyt/sdk sample`
- Ctrl+C stops API, UI, HQ, and HQ UI

**A client you added in HQ:** dedicated DBs, ports, and API key. Does not overwrite `frontend/.env.local`.

```bash
pnpm client siddesh
```

Then (other terminal) `pnpm sample siddesh`. Dashboard URL and login are printed. Ports stay in `var/local-instances.json`.

Manual pieces (`docker compose`, migrate, seed, `dev:*`) still work. Dedicated tenancy: [`docs/tenancy.md`](docs/tenancy.md). Events older than five minutes drop out of the default window.

## Workspace

| Package | Role |
|---|---|
| `sdk` | `@tracelyt/sdk` — Apollo Link, HTTP server hooks, batched ingest |
| `backend` | Fastify ingest + metrics (Postgres keys, ClickHouse events) |
| `frontend` | Next.js APM overview, services, operation detail |

Owner HQ (clients, Stripe, namespace provision): `pnpm dev:hq` (API :4100) and `pnpm dev:hq-web` (UI :3100). See [`docs/tenancy.md`](docs/tenancy.md).

```bash
pnpm test
```
