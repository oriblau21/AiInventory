# Shadow AI Inventory

Ingests AI discovery events from the browser extension, rolls them up into an
inventory of AI apps per tenant, and lets a reviewer allow or block each app.

See [SOLUTION.md](SOLUTION.md) for the write-up and [CLAUDE.md](CLAUDE.md) for a guide for coding agents.

## Layout

```
server/   Express + TypeScript API (own package.json, .env, scripts)
web/      Vite + React + TypeScript UI (own package.json, .env, scripts)
```

The root is a pnpm workspace that only orchestrates the two packages.

## Run

Requires Node 20+ and pnpm 10.

```bash
pnpm i
pnpm dev            # server on :4000, web on :5173 (proxies /api -> server)
```

Load the seed data (with `pnpm dev` running, in a second terminal):

```bash
pnpm seed:generate  # runs the provided generator -> server/data/events.json
pnpm seed           # POSTs it to /events in batches of 500, per tenant
```

Running `pnpm seed` again is safe: every event is reported as a duplicate.

Each package also runs on its own: `pnpm --filter ./server dev`, `pnpm --filter ./web dev`.

Other scripts: `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm lint` (ESLint, must pass with 0 warnings),
`pnpm format` / `pnpm format:check` (Prettier).

### Tests

- `pnpm test`: unit and integration tests for both packages (Vitest; supertest
  against a real temp SQLite file on the server, Testing Library on the web).
  `server/test/journey.test.ts` runs the whole product flow through the API:
  ingest (twice) → inventory → detail → allow → block → violation → restart.
- `pnpm test:coverage`: the same with a coverage report (server ~97% lines, web ~91%).
- `pnpm e2e`: the same flow in a real browser (Playwright) against the real
  server and web app on ports 4100 / 5180 with a throwaway database. First run
  on a machine: `pnpm --filter ./web exec playwright install chromium`.

## API

All tenant-scoped routes require an `X-Tenant-Id` header (in production this
would come from the authenticated session).

### `POST /events`

Body: one event or an array of up to 1000 events (wire format as produced by the
extension: `event_id, tenant_id?, user, app_domain, timestamp, direction, content_type`).

- Values are normalized: `user`/`app_domain`/enums are trimmed and lower-cased,
  `www.` and a trailing dot are stripped from domains. Unknown fields are ignored.
- Partial acceptance: valid events are stored; each invalid one is reported in
  `errors` with its index, `eventId` and reasons. 400 only when no event is valid.
- Ingest is idempotent on `(tenant, event_id)`. Response
  (`received = accepted + duplicates + rejected`):
  `{ "received": 5, "accepted": 3, "duplicates": 1, "rejected": 1, "errors": [{ "index": 4, "eventId": "…", "issues": [{ "path": "direction", "message": "…" }] }] }`.

| Case | Status / code |
| --- | --- |
| Missing / malformed `X-Tenant-Id` | 400 `MISSING_TENANT` / `INVALID_TENANT` |
| Event `tenant_id` differs from header | that event rejected (in `errors`) |
| Bad JSON | 400 `INVALID_JSON` |
| Empty array | 400 `EMPTY_BATCH` |
| Invalid field, unknown enum, bad / future (>5 min) / >365-day-old timestamp | that event rejected; 400 `INVALID_EVENTS` if all are |
| More than 1000 events / body over 1mb | 413 `BATCH_TOO_LARGE` / `PAYLOAD_TOO_LARGE` |
| Not JSON content type | 415 `UNSUPPORTED_MEDIA_TYPE` |
| Database unavailable | 503 `SERVICE_UNAVAILABLE` |

### `GET /apps`

Inventory for the tenant: one row per app with aggregates, verdict and risk
(`score` 0-100, `level`, `inputEvents`, `knownVendor` and a plain-language `reason`).

| Param | Values | Default |
| --- | --- | --- |
| `verdict` | `unreviewed`, `allowed`, `blocked` (comma separated or repeated) | all |
| `risk` | `low`, `medium`, `high` (comma separated or repeated) | all |
| `search` | substring of the domain (case-insensitive) | none |
| `sort` | `risk`, `events`, `users`, `lastSeen`, `firstSeen`, `domain` | `risk` |
| `order` | `asc`, `desc` | `desc` (`asc` for `domain`) |
| `page`, `pageSize` | page ≥ 1, pageSize 1..100 | 1, 25 |

Response: `{ items, page, pageSize, total, totalPages }`. Invalid values → 400 `INVALID_QUERY`.

### `GET /apps/:domain`

The app's summary plus `topUsers` (top 10 by events) and `daily` (exactly 30
UTC days ending today, zero-filled). 404 if the tenant never used it, 400
`INVALID_DOMAIN` for a malformed domain.

### `PATCH /apps/:domain`

Body `{ "verdict": "allowed" | "blocked" | "unreviewed" }` (case-insensitive).
Returns the updated summary. Missing/blank verdict → 400, unknown value → 422
`INVALID_VERDICT`, unknown app → 404.

### Risk score

Risk is **data exposure**: how many events sent data (prompts or files) to the
app, as a percentile among the tenant's apps. 100 = the app that received the
most data; an app that received none scores 0. Levels split the tenant's apps
into thirds: low < 34, medium < 67, high ≥ 67 (`server/src/risk/config.ts`).
There are no weights. A hand-curated catalog of known AI apps
(`server/src/risk/catalog.ts`) only sets a floor: an app that isn't in it is
raised to at least medium, and `risk.knownVendor` / `risk.reason` say so.
An app your team has **allowed** scores 0 (low): its risk was reviewed and
accepted. This beats the catalog floor.

Every score explains itself: `risk.steps` lists the three rules in order
(`exposure`, `catalogFloor`, `allowedOverride`), each with `applied`, the
`score` after it and a plain-language `detail`. The detail panel shows them as
"Why this score".

### Policy violations (blocked but still used)

An app with verdict `blocked` that gets events timestamped **after** the block
has `violation: { events, blockedAt, lastSeen }` (otherwise `null`). It is
counted on ingest (one extra update per event, nothing scanned on read), so
duplicates and late events from before the block never count. Any verdict
change resets it. Filter with `GET /apps?violation=true` (or `false`).

The seed data is all historical, so to see one: block an app in the UI, then

```bash
pnpm demo:violation -- --domain nova-ai-chat.xyz   # posts 3 fresh events (optional --tenant, --count)
```

### `GET /tenants`

`200 { tenants: ["acme-corp", ...] }`: tenants that have data, sorted, for the
UI's tenant picker. No tenant header needed (in production this would be the
signed-in user's organizations).

### `GET /health`

`200 { status: "ok", db: "sqlite", ... }`, or 503 when the database can't be reached.

## UI

The inventory page (`web/src/features/inventory/`) lists the selected tenant's
apps, riskiest first:

- **Tenant picker** in the header; the choice is remembered in `localStorage`.
- **Filters**: search by domain (debounced 300 ms), risk level and verdict chips
  (multi-select; none selected = no filter). Any change goes back to page 1.
- **Sort** by clicking a column header (App, Risk, Events, Users, First / Last
  seen); a second click flips the order.
- **Pagination**: 25 per page; the current rows stay visible while the next page loads.
- **Risk badge** shows level and score; hover for the reason. Apps missing from
  the catalog get an "Unknown vendor" tag.
- Loading, empty ("no apps yet" vs "no match"), and error states, with the
  request id and a retry.
- **App details**: click an app to open a side panel with its counts, a
  step-by-step "Why this score", a 30-day events-per-day chart (Recharts), and the top 10
  users. Close with ×, Escape, or a click outside.
- **Policy violations**: a blocked app used after the block gets a red "Used after
  block · N" tag, a "Used after block" filter chip, and a notice in its panel.
- **Verdicts**: Allow / Block / Mark unreviewed in the panel. After the server
  confirms, the panel and the table refresh (an allowed app drops to 0).

## Data model (SQLite, aggregate on write)

`events` (PK `tenant_id, event_id`) is the source of truth. Each ingest batch runs in
one transaction that inserts new events and, only for rows actually inserted, updates
three rollups: `app_stats` (one row per app: counts, distinct users, first/last seen,
verdict), `app_users` (per user per app) and `app_daily` (per UTC day per app). Reads
never scan raw events.

The store sits behind the `InventoryStore` interface (`server/src/store`). `DB_DRIVER`
picks the implementation through a factory map; a new database is a new
implementation plus one factory entry. Each driver maps its own errors to HTTP
errors in one place (`store/sqlite/errors.ts`).

Design decisions and the alternatives considered are logged in
[docs/DECISIONS.md](docs/DECISIONS.md).

## Configuration

All configuration comes from each package's `.env`, validated at startup with
zod (`server/src/config/env.ts`, `web/src/config/env.ts`). The server refuses to
start on invalid config and lists every problem.

| Variable | Package | Purpose |
| --- | --- | --- |
| `DB_DRIVER`, `DB_URL` | server | Which store implementation to use and where it lives |
| `LOG_LEVEL`, `LOG_SINKS`, `LOG_FORMAT` | server | Logger level, sinks (`console`), console format |
| `CORS_ORIGINS` | server | Allowed browser origins (comma separated) |
| `VITE_API_BASE_URL` | web | API base path (default `/api`, proxied in dev) |
| `VITE_LOG_LEVEL` | web | Client logger level |

## Cross-cutting pieces

- **Logging** ([pino](https://getpino.io) on both sides, `*/src/logger`): structured
  JSON logs, pretty-printed in dev (`LOG_FORMAT=pretty`). On the server,
  `LOG_SINKS` values (a `LogSinkType` enum) map to pino transports in
  `sinkFactory.ts`, so adding a monitoring tool is an enum value plus its
  transport. `pino-http` assigns request ids and logs each request's outcome.
- **Errors** ([http-errors](https://github.com/jshttp/http-errors), `server/src/errors`,
  `server/src/middleware/errorHandler.ts`): anticipated failures are HttpErrors
  created with `appError(status, code, message)`. One final middleware
  normalizes, logs and responds with `{ error: { code, message, requestId, details? } }`.
  Anything thrown that is not an HttpError is a bug: logged with its stack and
  `unexpected: true`, answered with a generic 500.
- **DB errors**: each store driver has one mapper that turns native errors into
  HttpErrors (`server/src/store/sqlite/errors.ts`: unique/PK → 409, busy/locked/IO
  → 503, anything else stays unexpected → 500). Store methods run through
  `withStoreErrors`, so routes never see driver errors.
- **Request context**: every request gets an `X-Request-Id` (reused if the
  caller sent a safe one) and a child logger; entry and outcome (status,
  duration) are logged.
- **Client**: one `apiRequest` wrapper turns every failure (network, timeout,
  gateway, server error, malformed response) into an `ApiError` and logs it. An
  error boundary and global handlers report UI crashes.
