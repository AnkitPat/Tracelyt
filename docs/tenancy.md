# Dedicated white-label tenancy

Paying **companies** are isolated by **instance**, not by a shared `organization_id` in one cluster.

- **Control plane (you):** customer record, sold plan, license, hostname, invoice. Not the APM UI. Can start as a spreadsheet plus a license key.
- **Data plane (what they buy):** this repo, deployed once per company, with its own Postgres, ClickHouse, domain, and ingest keys.

Inside an instance, [Postgres identity](../backend/migrations/postgres/001_identity.sql) is **that company’s** world: one (or a few) orgs, many **projects** (apps). ACSI is the instance; Eurocampings GraphQL is a project. Another of their apps is another project, not another paying customer.

## Isolation

- Separate Postgres and ClickHouse (or at least separate database + credentials) per instance.
- Unique hostname (`acsi.tracelyt.io` or `observe.customer.tld`).
- API keys minted only on that instance.
- Dashboard cookies are scoped to that host.
- SDK `endpoint` is the customer ingest URL.

`organization_id` on ClickHouse events is for multi-app grouping **inside** the company. It is not the SaaS tenant id.

## White-label

One container image. Brand with env (see `.env.example`): product name, primary color, org name. Do not fork the repo per customer.

## Plans (entitlements)

Enforced on the instance from `LICENSE_*` env (stand-in for a license file until the control plane exists).

| Dimension | Env | Enforce |
|---|---|---|
| Plan name | `LICENSE_PLAN_NAME` | Settings display |
| Seats | `LICENSE_SEATS` | User invite |
| Monthly ingest events | `LICENSE_MONTHLY_EVENTS` | `POST /api/v1/events` → 429 |
| Peak events / minute | `LICENSE_EVENTS_PER_MINUTE` | Same, 429 |
| Max projects | `LICENSE_MAX_PROJECTS` | `POST /api/v1/projects` |
| Retention days | `LICENSE_RETENTION_DAYS` | ClickHouse TTL |

Meter **accepted events**, not “GraphQL operations in the customer app.” Over cap: HTTP 429 and `retryAfter`. The SDK already re-queues failed batches.

Cheap plans can later sample (keep 10% of successful queries, 100% of errors). Not enforced yet.

Later (not v1): SSO, data residency, AI credits, RUM page views, alert destinations.

## License handshake (v1)

There is no live control-plane API yet. Each instance reads entitlements from env at boot (`loadLicenseFromEnv`) and applies them in Fastify. Cache-to-disk and `TRACELYT_LICENSE_KEY` fetch belong with the future control plane; do not call Stripe on ingest.

Settings (`GET /api/v1/instance/usage`) shows plan name, events this month vs cap, projects, seats, retention, ingest paused vs 80% warning.

## Dashboard users (inside the instance)

Humans are not ingest keys. `users` / `memberships` / `sessions` live in that company’s Postgres. Roles: owner, admin, analyst, viewer. Seat count is active memberships vs `LICENSE_SEATS`. Seed creates `INSTANCE_OWNER_EMAIL` (default `owner@localhost` / `devpassword`).

## Owner dashboard (HQ)

The operator UI is a **separate** app (`hq/`, ports 4100/3100), not a tab on the customer APM. See [superpowers/specs/2026-11-21-control-plane-design.md](./superpowers/specs/2026-11-21-control-plane-design.md).

- List/add clients, domain, plan, cached usage, Stripe invoices.
- Add client creates Kubernetes namespace `client-<slug>` (Postgres, ClickHouse, backend, frontend, Ingress, NetworkPolicy) and a Stripe customer + subscription.
- HQ polls `{https://domain}/api/v1/instance/usage` with an `hq_` token.

```bash
pnpm start
```

After you add a client in HQ (`HQ_PROVISIONER=local` creates `client_<slug>` databases):

```bash
pnpm client <slug>
pnpm sample <slug>
```

Manual: `pnpm --filter tracelyt-hq migrate`, `pnpm dev:hq`, `pnpm dev:hq-web`.

Point kubeconfig at your cluster. Point the client domain at Ingress (`/etc/hosts` for `*.localhost`). Set `STRIPE_SECRET_KEY` and `STRIPE_PRICE_*`.

## Selling motion

You add the company in HQ (or still provision by hand). They paste ingest URL + API key into Apollo. They never see another customer’s data because that data is not on their servers.
