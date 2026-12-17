# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a neighborhood tool-lending board built with Next.js (App Router), Clerk, Convex, n8n, and TypeScript. Neighbors list tools they are willing to lend, request tools for a date range, and track hand-offs. Convex enforces every permission and business rule on the server; n8n handles notifications and daily overdue reminders through signed, idempotent webhooks in both directions.

## Features

- **Public page:** LendLoop name and slogan, a read-only list of available tools showing only **name and category**, and a **Sign in to lend or borrow** button connected to Clerk. No owner data, IDs, or descriptions are exposed publicly.
- **Authenticated users:**
  - List a tool (name, category, condition, short description).
  - Browse all tools with availability and a category filter.
  - Request a tool for a date range (`YYYY-MM-DD`, not in the past, end >= start, at most 30 days).
  - **My listings:** edit and delete own listings.
  - **My requests:** track requests and their status.
  - **Incoming requests:** approve, decline, or mark an approved loan as returned.
  - Recent automation activity on each loan (for example, "Reminder sent 2 days ago" or "Automation error failed 1 h ago").
- **Roles enforced in Convex functions:**
  - `admin`: delete any listing, see all loans, mark users as **Trusted Lender**.
  - `user`: create, edit, and delete only their own listings; act only on loans they participate in.

## Architecture

```
Browser ──Clerk──► Next.js ──JWT──► Convex (data + rules + authorization)
                                      │  ▲
                   signed webhook     │  │  signed HTTP requests
                   (HMAC-SHA256)      ▼  │  (HMAC-SHA256)
                                        n8n
```

- **Next.js 16 App Router** renders the public board and the authenticated dashboard.
- **Clerk** authenticates users and issues the JWT that Convex validates (`applicationID: "convex"`).
- **Convex** is the source of truth for data, permissions, role checks, and automation state.
- **n8n** runs three workflows: loan event notifications, daily overdue reminders, and an error handler. Local n8n runs in Docker Compose behind a Cloudflare Quick Tunnel so the cloud-hosted Convex deployment can reach its webhook.

### Convex data model

| Table | Purpose |
| --- | --- |
| `users` | Minimal profile (`name`, `email`, `role`, `trustedLender`). The server decides the role; the client cannot set it. |
| `tools` | Listing owner, name, category, condition, description, availability. |
| `loans` | Tool, lender, borrower, start/end date, status (`requested` → `approved` or `declined` → `returned`), returned timestamp. |
| `automationEvents` | Audit log of notifications, reminders, and failures. `idempotencyKey` is indexed and unique in practice for deduplication. |

### Business rules (all enforced server-side)

- Only verified emails listed in `ADMIN_EMAILS` become `admin` on first sign-in; roles can also be promoted with the internal CLI mutation.
- Anonymous callers cannot write. Tool updates are owner-only; admins can remove listings but cannot edit them.
- Only the lender can approve, decline, or mark a loan returned. Borrowers cannot approve their own requests.
- A tool can be requested only while available. Approving a loan marks the tool unavailable and automatically declines all other pending requests for it.
- Dates are validated strictly: `YYYY-MM-DD`, not in the past, end >= start, at most 30 days.
- A tool with an approved loan cannot be deleted; pending requests are declined when its owner (or an admin) deletes it.
- Public listing returns only `name` and `category` for available tools.

### Files

- `app/`, `components/`, `lib/`, `proxy.ts`: Next.js UI, Clerk middleware, Convex client provider.
- `convex/schema.ts`: tables and indexes.
- `convex/lib/auth.ts`, `convex/lib/constants.ts`: identity helpers, role checks, strict date validation, input limits.
- `convex/users.ts`, `convex/tools.ts`, `convex/loans.ts`: public functions with server-side authorization.
- `convex/automation.ts`: minimal webhook payload, signed delivery to n8n with retries, idempotent audit writes, overdue queries.
- `convex/http.ts`: signed HTTP endpoints consumed by n8n.
- `convex/lib/hmac.ts`: HMAC-SHA256 and constant-time comparison.
- `tests/backend.test.ts`: Vitest + `convex-test` coverage for roles, permissions, validation, signatures, and idempotency.

## Local setup

### Prerequisites

- Node.js 22+
- Docker and Docker Compose
- A Clerk application
- A Convex account (the free dev tier is enough)

### 1. Install dependencies and configure Clerk

```bash
npm install
cp .env.example .env.local
```

In the Clerk dashboard:

1. Create an application (or use an existing one).
2. Enable **Integrations → Convex**. This is required so Clerk issues a token with `applicationID: "convex"`.
3. Copy the Publishable Key and Secret Key into `.env.local`.
4. Copy the **Issuer URL** (Frontend API URL) into `CLERK_JWT_ISSUER_DOMAIN` in `.env.convex`.

### 2. Configure the Convex deployment

Create `.env.convex` from the template and fill in the values:

```bash
cp .env.convex.example .env.convex
```

Then run Convex once to create/select your dev deployment:

```bash
npx convex dev
```

Convex writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` to `.env.local`. Copy your deployment's HTTP Actions URL (`https://<deployment>.convex.site`) into `NEXT_PUBLIC_CONVEX_SITE_URL` in `.env.local` (it is shown in the Convex dashboard and printed by `npx convex dev`).

Generate the two independent HMAC secrets and put them in `.env.convex`:

```bash
openssl rand -hex 32   # LENDLOOP_TO_N8N_SECRET (Convex -> n8n)
openssl rand -hex 32   # N8N_TO_LENDLOOP_SECRET (n8n -> Convex)
```

Set `ADMIN_EMAILS` to a comma-separated list of verified emails that should become admins on first sign-in.

### 3. Environment variables reference

**`.env.local` (Next.js, gitignored)**

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key. |
| `CLERK_SECRET_KEY` | Clerk secret key. |
| `CONVEX_DEPLOYMENT` | Written by `npx convex dev`. |
| `NEXT_PUBLIC_CONVEX_URL` | Convex deployment URL, written by `npx convex dev`. |
| `NEXT_PUBLIC_CONVEX_SITE_URL` | Convex HTTP Actions URL (`https://<deployment>.convex.site`). |

**`.env.convex` (uploaded to the Convex deployment)**

| Variable | Description |
| --- | --- |
| `CLERK_JWT_ISSUER_DOMAIN` | Clerk issuer URL; Convex validates Clerk JWTs against it. |
| `ADMIN_EMAILS` | Comma-separated verified emails promoted to `admin` on first sign-in. |
| `N8N_WEBHOOK_URL` | Public n8n webhook URL: `${N8N_PUBLIC_URL}/webhook/lendloop-loan-events`. |
| `LENDLOOP_TO_N8N_SECRET` | HMAC secret for Convex -> n8n. |
| `N8N_TO_LENDLOOP_SECRET` | HMAC secret for n8n -> Convex. |

Upload these to Convex with:

```bash
./scripts/sync-convex-env.sh
```

**`automation/.env` (Docker Compose, gitignored)**

| Variable | Description |
| --- | --- |
| `N8N_ENCRYPTION_KEY` | Encrypts n8n credentials in its local database (`openssl rand -hex 24`). |
| `LENDLOOP_TO_N8N_SECRET` | Same value as in `.env.convex`. |
| `N8N_TO_LENDLOOP_SECRET` | Same value as in `.env.convex`. |
| `CONVEX_SITE_URL` | Same deployment HTTP Actions URL (`https://<deployment>.convex.site`). |
| `N8N_PUBLIC_URL` | Public HTTPS URL of n8n (Cloudflare Quick Tunnel or n8n Cloud). |

### 4. Start n8n with Docker Compose

```bash
cp automation/.env.example automation/.env
# Fill automation/.env (see table above), then:
cd automation
docker compose up -d
```

The stack contains:

- `n8n` (`n8nio/n8n:3.6.5`) with a persistent `n8n_data` volume, bound to `127.0.0.1:5678`. It reads secrets from `automation/.env`, allows `crypto` in Code nodes, and enables `$env` access in nodes (`N8N_BLOCK_ENV_ACCESS_IN_NODE=false`) so Code nodes can read the HMAC secrets without hardcoding them.
- `proxy` (Caddy) with an allowlist (`automation/Caddyfile`): it forwards only `POST /webhook/lendloop-loan-events` to n8n and answers 404 to everything else.
- `cloudflared` (`cloudflare/cloudflared:latest`, intentionally left unpinned because a specific release tag could not be verified) running a Quick Tunnel to the **proxy** (not to n8n) — no Cloudflare account needed. It prints a random `https://<something>.trycloudflare.com` URL. Because of the proxy, the n8n editor and REST API are never reachable from the internet; open the editor locally at `http://localhost:5678`.

Get the tunnel URL:

```bash
docker compose logs cloudflared | grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -1
```

Set that URL in **two** places:

1. `automation/.env` → `N8N_PUBLIC_URL=https://<tunnel>`
2. `.env.convex` → `N8N_WEBHOOK_URL=https://<tunnel>/webhook/lendloop-loan-events`

Recreate n8n so it picks up the new `WEBHOOK_URL` (set from `N8N_PUBLIC_URL`), then sync the Convex deployment variables:

```bash
cd automation && docker compose up -d --force-recreate n8n && cd ..
./scripts/sync-convex-env.sh
```

> Quick Tunnel URLs change whenever the `cloudflared` container is recreated. If the URL changes, update `N8N_PUBLIC_URL` and `N8N_WEBHOOK_URL`, recreate n8n, and re-run `./scripts/sync-convex-env.sh`.

### 5. Import and publish workflows

The exported workflows live in `automation/workflows/`:

- `lendloop-loan-events.json`
- `lendloop-overdue-reminders.json`
- `lendloop-error-handler.json`

With the stack running:

```bash
./automation/import-workflows.sh
```

This uses the n8n CLI to import all three workflows and publish them. The error workflow ID is pre-wired into `settings.errorWorkflow` of the other two workflows. If you import through the n8n UI instead, re-check **Workflow settings → Error Workflow** on the notification and reminder workflows and select `lendloop-error-handler`.

You can also open the n8n editor at `http://localhost:5678` (first visit creates the local owner account; it is only reachable from your machine). The exported JSON contains no secrets; it references `$env.*` only.

### 6. Run Next.js and Convex

```bash
# Terminal 1 — Convex dev server (also pushes functions on changes)
npx convex dev

# Terminal 2 — Next.js dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

If your admin email did not come through the Clerk token (for example, no verified email claim), promote yourself after signing in once:

```bash
npx convex run users:promoteByEmail '{"email":"you@example.com"}'
```

### 7. Run checks

```bash
npm test       # backend permission, signature, and idempotency tests
npm run lint
npm run build
```

The same checks run in GitHub Actions (`.github/workflows/ci.yml`) on every push to `main` and every pull request. CI uses placeholder public Clerk/Convex values for the build because `next build` prerenders without contacting either service.

## n8n integration design

### Convex → n8n: loan event notifications (`lendloop-loan-events`)

When a loan is requested, approved, declined, or returned, Convex schedules a signed webhook to `N8N_WEBHOOK_URL`:

- Headers: `x-lendloop-timestamp` (ms since epoch), `x-lendloop-signature: sha256=<hex>`, `x-lendloop-event-id`.
- Signature: `HMAC-SHA256(LENDLOOP_TO_N8N_SECRET, "<timestamp>.<raw-body>")`.
- Body — only what the notification needs:

```json
{
  "eventId": "notify:<loanId>:<status>",
  "event": "loan.requested",
  "loan": { "toolName": "...", "status": "requested", "startDate": "...", "endDate": "..." },
  "recipient": { "name": "...", "email": "..." }
}
```

- Recipient: the lender for `requested`; the borrower for `approved`, `declined`, and `returned`.
- Retries: if n8n is unreachable, responds non-2xx, or takes longer than 10 s, Convex retries after 30 s, 2 min, 10 min, and 1 h (5 attempts total). After the last failure it writes a `failed` row to `automationEvents`. A `sent` row is never downgraded by a later retry.
- Workflow nodes: **Webhook** (POST, `rawBody: true`) → **Code** (recompute HMAC over the exact raw bytes with `crypto.timingSafeEqual`, check 5-minute timestamp window, validate JSON, drop duplicate `eventId`s using workflow static data) → **IF** valid → **Code** simulated notification log → **Respond to Webhook 200**; invalid → **Respond 401**.

### n8n → Convex: signed HTTP endpoints

All n8n requests carry `x-lendloop-timestamp` and `x-lendloop-signature: sha256=<hex>`.

- Signature: `HMAC-SHA256(N8N_TO_LENDLOOP_SECRET, "<timestamp>.<METHOD>.<path>.<body>")`.
  - `GET /api/overdue-loans` with empty body signs `"<ts>.GET./api/overdue-loans."`.
  - Only the path is signed (no host), so it works behind the public Convex site URL.
- Timestamp window: 5 minutes. The signature is bound to both method and path, so a valid signature for one endpoint cannot be replayed on another.

| Endpoint | Purpose | Body |
| --- | --- | --- |
| `GET /api/overdue-loans` | Approved loans whose end date has passed | — |
| `POST /api/reminder-result` | Record reminder delivery result | `{ "loanId", "date": "YYYY-MM-DD", "outcome": "sent"\|"failed", "detail"? }` |
| `POST /api/automation-failure` | Called by the n8n error workflow | `{ "workflow", "executionId", "message"? }` |

`GET /api/overdue-loans` returns:

```json
{
  "date": "YYYY-MM-DD",
  "loans": [
    {
      "loanId": "...",
      "toolName": "...",
      "endDate": "...",
      "daysOverdue": 3,
      "borrower": { "name": "...", "email": "..." },
      "alreadyRemindedToday": false
    }
  ]
}
```

**Idempotency:** the server derives the key `overdue:<loanId>:<date>`. Repeating the same call returns `{ "ok": true, "duplicate": true }` and does not create another row; `alreadyRemindedToday` also lets the workflow skip loans already reminded that UTC day.

### n8n → Convex: daily overdue reminders (`lendloop-overdue-reminders`)

Workflow nodes:

1. **Schedule Trigger** — daily at 09:00 UTC (`0 9 * * *`).
2. **Code: Sign overdue request** — computes timestamp and HMAC for `GET /api/overdue-loans`.
3. **HTTP Request** — signed GET to `${CONVEX_SITE_URL}/api/overdue-loans`, with `Retry On Fail` (3 tries).
4. **Code + Split Out** — filters out `alreadyRemindedToday = true` and splits the remaining loans into individual items.
5. **Code: Send reminder (simulated)** — logs the reminder using only borrower name, tool name, end date, and days overdue. Swapping this for a real email/Discord node is a one-node change.
6. **Code: Sign reminder result** — builds and signs the exact JSON body for `POST /api/reminder-result`.
7. **HTTP Request** — signed POST with `outcome: "sent"` (or `"failed"` with a safe detail message if delivery threw), with `Retry On Fail`.

### Error handling workflow (`lendloop-error-handler`)

- **Error Trigger** → **Code** signs the payload containing the workflow name, execution ID, and error message (truncated to 300 chars) → **HTTP Request** POSTs to `/api/automation-failure` with retries → **Code** writes a visible operator alert log. It is assigned as the **Error Workflow** for the two main workflows. Convex stores each failure idempotently (`failure:<workflow>:<executionId>`) so retries do not duplicate rows, and the failure appears in recent loan activity / admin visibility.

## Security decisions and data minimization

- **Defense in depth in Convex:** role and ownership checks are implemented in Convex mutations/queries, not just hidden in the UI. Unauthenticated mutations fail closed. Role comes from the `users` table and is only assigned server-side from verified, allow-listed emails; the client cannot pass a role.
- **Minimal public exposure:** the unauthenticated query returns only `{ name, category }` for available tools. Admin user listings return names and flags, never email addresses. Loan lists are scoped to the participant or admin.
- **Minimal automation payloads:** notification payloads include only recipient name/email, tool name, status, and dates — no internal IDs of the other party, addresses, or descriptions. Overdue responses include only what a reminder needs. Activity details are truncated (300 chars).
- **Bidirectional HMAC authentication:** both directions use separate secrets, timestamped signatures, and constant-time comparison. Convex→n8n signs the exact raw body (Webhook node `Raw Body` option); n8n→Convex binds method, path, and body. Five-minute windows limit replay; invalid/missing signatures get `401` and unconfigured integrations get `503`.
- **Secret hygiene:** real secrets live only in gitignored `.env.local`, `.env.convex`, and `automation/.env`, and in Convex deployment env vars / n8n container env. Workflow JSON references only `$env.*` names and contains no real secrets or private URLs. Template files (`*.example`) are committed.
- **Idempotent write-backs:** retries never duplicate notifications' audit rows or reminders. The server derives idempotency keys (`notify:<loanId>:<status>`, `overdue:<loanId>:<date>`, `failure:<workflow>:<executionId>`) and the workflow also drops duplicate `eventId`s.
- **Visible failures, no silent errors:** Convex notification retries use exponential-ish backoff and record a final `failed` event; n8n HTTP nodes retry 3 times; the error workflow reports failures back to Convex and logs a visible alert. Failures are marked in red in the loan activity UI.

## What I'd change for production

- **Separate environments** for dev/staging/prod in Convex, Clerk, and n8n, with secrets in a managed secret store (AWS Secrets Manager, Vault, Doppler) and periodic rotation of the two HMAC secrets and Clerk/Convex keys.
- **Replace the Cloudflare Quick Tunnel** with self-hosted n8n behind a stable HTTPS domain and real authentication/ingress controls (the Caddy allowlist is a demo-grade stand-in for this); pin the `cloudflared:latest` image to a verified release tag; run n8n with PostgreSQL instead of SQLite and automated backups of `n8n_data`/the database.
- **Real notification delivery:** a transactional email provider or Discord/Slack webhook with a verified sending domain (SPF/DKIM) instead of simulated log nodes; store provider credentials as n8n credentials encrypted with `N8N_ENCRYPTION_KEY`.
- **Rate limiting and abuse controls** on the public query, the signed HTTP endpoints, and user mutations (per-user and per-IP), plus request size limits and alerting on repeated 401s.
- **Better observability:** structured audit logs, Sentry/Datadog/OTel for automation failures, dashboards and alerts on `automationEvents` failures, and a dead-letter queue or scheduled reconciliation for events that exhaust retries. Today, if Convex itself is unreachable, the error workflow cannot report back and the failure is visible only in n8n's execution log.
- **Pagination:** `GET /api/overdue-loans` returns at most 200 loans per call; production would page through the rest.
- **Time zones per user** for overdue calculation and reminder scheduling (currently UTC); store user timezone preferences and send reminders at a local hour.
- **Privacy and retention:** define a retention policy for `automationEvents` and personal data, add account deletion/export flows, and avoid storing borrower emails longer than needed.
- **Automated E2E tests in CI:** Playwright happy-path tests (sign in, list, request, approve, return) against ephemeral environments, plus workflow JSON schema/signature integration tests and dependency/secret scanning.
