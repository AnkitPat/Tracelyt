# Control plane (owner dashboard) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Tracelyt HQ so an operator can list/add clients, see usage and Stripe invoices, and creating a client provisions an isolated Kubernetes namespace running a full data-plane stack.

**Architecture:** New `hq/` package (Fastify `:4100` + Next.js `:3100`) owns `tracelyt_hq` Postgres. Provisioning is a state machine with injected Stripe and kubectl. Customer APM accepts an `hq_` bearer only on `GET /api/v1/instance/usage`. Manifests live under `infrastructure/k8s/client/`.

**Tech Stack:** Fastify, pg, Next.js 15, node:test, Stripe SDK (`stripe`), kubectl apply of YAML templates, existing `@tracelyt/sdk` / backend / frontend images.

## Global Constraints

- HQ is a separate app; never add `/owner` to the customer frontend.
- Namespace name is exactly `client-<slug>`; slug matches `^[a-z0-9-]{2,32}$`.
- Plans are only `starter` | `growth` | `enterprise` with the seat/event numbers in the spec.
- Stripe Price ids come from env; never create Products at runtime.
- CI uses fake Stripe and fake kubectl; no live cluster required.
- HQ never queries customer ClickHouse.
- Do not store raw ingest keys or raw HQ tokens in HQ Postgres (hashes only).
- Commit only if the operator asked; skip git commit steps unless requested.

## File map

- Create: `hq/package.json`, `hq/tsconfig.json`, `hq/migrations/001_clients.sql`
- Create: `hq/src/plans.ts`, `hq/src/validate.ts`, `hq/src/tokens.ts`, `hq/src/stripe.ts`, `hq/src/kubectl.ts`, `hq/src/provision.ts`, `hq/src/db.ts`, `hq/src/app.ts`, `hq/src/index.ts`
- Create: `hq/src/plans.test.ts`, `hq/src/validate.test.ts`, `hq/src/provision.test.ts`, `hq/src/app.test.ts`
- Create: `hq/web/` Next.js owner UI (list, new, detail, login)
- Create: `infrastructure/k8s/client/*.yaml` templates
- Modify: `pnpm-workspace.yaml`, root `package.json`, `.env.example`, `docs/tenancy.md`, `README.md`
- Modify: `backend/src/app.ts`, `backend/src/types.ts`, `backend/src/index.ts`, `backend/src/app.test.ts`

---

### Task 1: Plan catalog and client field validation

**Files:**
- Create: `hq/src/plans.ts`
- Create: `hq/src/validate.ts`
- Test: `hq/src/plans.test.ts`, `hq/src/validate.test.ts`

**Interfaces:**
- Produces: `PlanId`, `PLAN_CATALOG`, `planLicenseEnv(plan: PlanId): Record<string, string>`, `parseSlug(value: string): string | null`, `parseDomain(value: string): string | null`

- [ ] **Step 1: Write failing tests** for catalog numbers and slug/domain rules.

- [ ] **Step 2: Implement catalog + validators.**

- [ ] **Step 3: Run** `pnpm --filter tracelyt-hq test` (after package exists) — expected pass.

---

### Task 2: Provision state machine (fake Stripe + fake kubectl)

**Files:**
- Create: `hq/src/tokens.ts` (`generateHqToken` → `hq_…`, reuse sha256 like backend keys)
- Create: `hq/src/provision.ts`
- Test: `hq/src/provision.test.ts`

**Interfaces:**
- Consumes: `parseSlug`, `PLAN_CATALOG`
- Produces: `provisionClient(input, deps): Promise<ProvisionResult>` with statuses `provisioning` → `active` | `failed`; on k8s failure after Stripe, `deps.stripe.cancelSubscription`; retry failed client without duplicating Stripe if `stripeSubscriptionId` already set.

- [ ] **Step 1: Tests** — duplicate slug 409 path at API later; here: Stripe fail skips k8s; apply fail cancels Stripe; success returns one-time ingest key + hq token once.

- [ ] **Step 2: Implement** `provision.ts` against `ClientStore`, `StripeBilling`, `Cluster`.

- [ ] **Step 3: Tests pass.**

---

### Task 3: HQ Fastify API + Postgres

**Files:**
- Create: `hq/migrations/001_clients.sql`, `hq/src/db.ts`, `hq/src/app.ts`, `hq/src/index.ts`, `hq/package.json`, `hq/tsconfig.json`
- Test: `hq/src/app.test.ts` (in-memory store)

**Routes:**
- `POST /api/login` `{ email, password }` vs `HQ_OWNER_EMAIL` / `HQ_OWNER_PASSWORD` → `hq_sess_` cookie/token
- `GET /api/clients` list
- `POST /api/clients` add (202/201 provisioning, kicks provision in background or sync in tests)
- `GET /api/clients/:slug`
- `POST /api/clients/:slug/refresh-usage`
- `POST /api/clients/:slug/suspend` and `/resume`
- `GET /api/clients/:slug/invoices`

- [ ] **Step 1: API tests** with fake provisioner.
- [ ] **Step 2: Implement app + db.**
- [ ] **Step 3: Tests pass.**

---

### Task 4: Data plane accepts HQ usage token

**Files:**
- Modify: `backend/src/types.ts` (`findHqToken?: (token: string) => Promise<boolean>`)
- Modify: `backend/src/app.ts` (`GET /api/v1/instance/usage` allows ingest key **or** `hq_` token)
- Modify: `backend/src/index.ts` (`HQ_USAGE_TOKEN` hash compare)
- Test: `backend/src/app.test.ts`

- [ ] **Step 1: Test** usage with `Bearer hq_test` when `findHqToken` returns true; 401 when false.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Backend tests pass.**

---

### Task 5: Kubernetes client templates + real kubectl adapter

**Files:**
- Create: `infrastructure/k8s/client/namespace.yaml`, `secret.yaml`, `postgres.yaml`, `clickhouse.yaml`, `backend.yaml`, `frontend.yaml`, `migrate-job.yaml`, `ingress.yaml`, `networkpolicy.yaml`
- Create: `hq/src/kubectl.ts` — `renderTemplates(vars)` + `applyYaml(yaml)` via `kubectl apply -f -`
- Templates use `{{SLUG}}`, `{{DOMAIN}}`, `{{NAMESPACE}}` placeholders.

- [ ] **Step 1: Unit test** render replaces slug/domain and NetworkPolicy name `client-acme`.
- [ ] **Step 2: Write YAML + renderer.**

---

### Task 6: HQ Next.js UI + wiring

**Files:**
- Create: `hq/web/` list, add, detail, login pages (navy admin, not customer APM chrome)
- Modify: `pnpm-workspace.yaml` (`- hq`), root scripts `dev:hq`, `migrate` includes hq
- Modify: `.env.example`, `docs/tenancy.md`, `README.md`
- Compose: HQ uses `postgres://postgres:postgres@localhost:5432/tracelyt_hq`; `db.ts` `CREATE DATABASE` if missing

- [ ] **Step 1: Pages** call HQ API with session cookie.
- [ ] **Step 2: Document** `pnpm dev:hq`, Stripe env, kubeconfig, `/etc/hosts`.

---

## Spec coverage

| Spec item | Task |
|---|---|
| Separate HQ app + ports | 3, 6 |
| clients table | 3 |
| Plan catalog numbers | 1 |
| Stripe on add / invoices / pause | 2, 3 |
| Namespace + NetworkPolicy | 5 |
| Usage poll via hq_ token | 2, 4 |
| List / add / detail / suspend / resume | 3, 6 |
| One-time ingest key | 2, 3 |
| Failed provision cancels Stripe | 2 |
| CI fakes | 2, 3 |
| Out of scope left out | — |
