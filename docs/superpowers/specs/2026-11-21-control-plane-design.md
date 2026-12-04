# Control plane (owner dashboard) — design

Date: 2026-11-21  
Status: draft for review  
Product: Tracelyt HQ (you), not the customer APM instance.

## Goal

You log into a **separate owner app** and see every paying company: identity, domain, plan, cached usage, Stripe invoices. **Add client** creates **isolation** as a Kubernetes **namespace** on **one cluster** (not a cluster per customer), deploys a full data-plane stack into that namespace, and creates a Stripe customer + subscription.

Customer APM instances never expose HQ. HQ never reads another tenant’s ClickHouse; it only stores a usage snapshot from each instance’s `/api/v1/instance/usage`.

## Decisions (locked)

| Topic | Choice |
|---|---|
| Isolation | Namespace per client on one Kubernetes cluster + NetworkPolicy |
| Runtime | Apply manifests with the process kubeconfig (`KUBECONFIG` or default context: kind or a real cluster) |
| Billing | Stripe customer + subscription on create; invoices listed from Stripe |
| HQ vs APM | Separate app and Postgres, not `/owner` on the customer frontend |
| Cluster per customer | Out of scope (data model may store `k8s_namespace` only) |

## Packages

New workspace package `hq/`:

- `hq/src` — Fastify API on port **4100**
- `hq/web` — Next.js owner UI on port **3100**
- HQ Postgres database `tracelyt_hq` (local: extra database on the existing Compose Postgres; not `tracelyt`)

Existing `backend`, `frontend`, `sdk` stay the **data plane**. Same container images, parameterized by env per namespace.

HQ login: env `HQ_OWNER_EMAIL` + `HQ_OWNER_PASSWORD` (single operator). Session cookie scoped to the HQ host only.

## Data model (HQ Postgres)

Table `clients`:

| Column | Rules |
|---|---|
| `id` | uuid |
| `name` | display name |
| `slug` | `[a-z0-9-]{2,32}`, unique; namespace is `client-<slug>` |
| `domain` | unique Ingress host (`observe.acme.com` or `acme.localhost`) |
| `usage_base_url` | `https://<domain>` (how HQ polls usage) |
| `plan` | `starter` \| `growth` \| `enterprise` |
| `status` | `provisioning` \| `active` \| `failed` \| `suspended` |
| `owner_email` | seed owner on the instance |
| `stripe_customer_id` | nullable until Stripe returns |
| `stripe_subscription_id` | nullable |
| `hq_token_hash` | hash of the token HQ uses to pull usage (raw token only at provision) |
| `last_usage_json` | jsonb snapshot of instance usage |
| `usage_at` | timestamptz |
| `ingest_key_last_shown_at` | timestamptz; raw ingest key is not stored |
| `created_at` | timestamptz |

No HQ table of customer events. No shared `organization_id` across paying companies.

### Plan catalog (code + Stripe Price ids in env)

| Plan | Seats | Monthly events | Events/min | Max projects | Retention |
|---|---|---|---|---|---|
| starter | 5 | 1_000_000 | 600 | 10 | 30 |
| growth | 15 | 10_000_000 | 2_000 | 25 | 90 |
| enterprise | 50 | 50_000_000 | 5_000 | 100 | 365 |

Env: `STRIPE_SECRET_KEY`, `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_GROWTH`, `STRIPE_PRICE_ENTERPRISE`. Those Price objects are created once in Stripe Dashboard, not at runtime.

On provision, HQ copies the catalog row into instance `LICENSE_*` env.

## Kubernetes isolation

Namespace: `client-<slug>`.

Resources in that namespace only:

- Secret: DB passwords, `LICENSE_*`, `INSTANCE_ORG_NAME`, `INSTANCE_OWNER_*`, `HQ_USAGE_TOKEN`, `TRACELYT_API_KEY` (generated)
- Postgres (StatefulSet or Deployment + PVC)
- ClickHouse (same)
- Backend Deployment + Service (image `tracelyt/backend`, existing app)
- Frontend Deployment + Service (image `tracelyt/frontend`)
- Job: migrate + seed (same scripts as today)
- Ingress: host = `clients.domain`
- NetworkPolicy: default deny Ingress from other `client-*` namespaces; allow Ingress from the cluster ingress controller; allow all egress inside the namespace; deny egress to other `client-*` namespaces

HQ itself runs **outside** client namespaces (Compose on the operator laptop, or a `tracelyt-hq` namespace). Each client row stores `usage_base_url = https://<domain>`. HQ always calls `{usage_base_url}/api/v1/instance/usage` with `Authorization: Bearer <hq_token>`. Local kind: add `<domain>` to `/etc/hosts` (or use `*.nip.io`) pointing at the Ingress controller. HQ does not port-forward as a fallback.

The data plane must accept that HQ bearer **in addition to** ingest API keys, only on `/api/v1/instance/usage` (new `findHqToken` check). Ingest keys stay for events/metrics. Humans still use `sess_` cookies on the **customer** host.

## Owner screens

1. **List** `/` — table: name, domain, plan, status, events used/cap (from snapshot), Stripe collection status (`ok` / `past_due` / `none`).
2. **Add** `/clients/new` — name, slug, domain, plan, owner email. Submit starts provision (async: API returns `201` with `status: provisioning`; UI polls until `active` or `failed`).
3. **Detail** `/clients/[slug]` — domain, namespace, plan entitlements, last usage + `usage_at`, Stripe invoices (id, period, amount, paid/open), actions: refresh usage, suspend, (no delete in v1). After provision succeeds, the response includes **once**: ingest URL, project id, ingest API key, owner temp password if generated. Refreshing the page does not show the ingest key again.

Suspend: scale backend/frontend to 0, `pause` Stripe subscription, status `suspended`. No unsuspend in v1 unless it is a one-line inverse (scale back + resume Stripe); include **Resume** as the inverse so a misclick is recoverable.

## Add-client sequence

1. Validate unique slug and domain; slug becomes DNS-label-safe.
2. Insert row `status=provisioning`.
3. Stripe: `customers.create` + `subscriptions.create` with the plan Price. Save ids. If Stripe fails, row `failed`, no k8s.
4. Generate `hq_token` (`hq_…`) and ingest key (`tl_…`); store hashes only in HQ / k8s Secret.
5. Apply namespace + all manifests.
6. Poll backend `/api/health` for up to 5 minutes. Timeout → `failed`, **cancel the Stripe subscription** (do not leave a charging sub on a dead namespace). Leave the namespace for debugging (no auto-delete).
7. Wait for migrate/seed Job complete.
8. Pull usage once; set `status=active`.
9. Return one-time secrets to the operator UI.

## Error handling

| Failure | Behavior |
|---|---|
| Duplicate slug/domain | `409`, no Stripe, no k8s |
| Stripe down / card-on-file missing | `failed`, message from Stripe; no k8s |
| `kubectl` apply error | `failed`, cancel Stripe sub if created |
| Health timeout | `failed`, cancel Stripe sub, keep namespace |
| Usage poll while active instance down | list still shows last snapshot; detail shows stale + error; status stays `active` |
| HQ token mismatch | instance `401`; HQ records poll error, does not mark client failed |

Provisioner is **idempotent on slug**: retry of a `failed` client re-applies the same namespace and retries Stripe only if subscription id is empty.

## Testing

- HQ unit: slug/domain validation, plan → `LICENSE_*` mapping, add-client state machine with **fake** Stripe + **fake** kubectl.
- HQ API: list/detail shape; duplicate 409.
- No live Stripe or live cluster required in CI.
- Optional manual: kind cluster + `hq` against it (documented, not CI).

## Out of scope (v1)

- Cluster-per-customer (EKS/GKE)
- Stripe Checkout / customer self-serve
- DNS provider APIs (operator points the domain at Ingress themselves; local uses `/etc/hosts` or `nip.io`)
- Email sending
- Deleting a namespace from the UI
- Reading customer events in HQ
- Putting HQ routes on the customer Next.js app

## Success criteria

Operator can add “ACME”, set domain `acme.localhost`, pick `starter`, and (with a kubecontext) get a namespace `client-acme` whose Postgres/ClickHouse are not the ACME-neighbor’s. HQ list shows ACME usage snapshot and Stripe invoices. Logging into ACME’s dashboard cannot open HQ.
