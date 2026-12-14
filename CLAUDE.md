# CLAUDE.md

Guide for agents working in this repo. Read this first, then `README.md` (API and run details) and
`docs/DECISIONS.md` (every design decision with its alternatives).

## What this is

Shadow AI Inventory: a browser extension reports AI discovery events (`user`, `app_domain`, `timestamp`,
`direction`, `content_type`). The server ingests them per tenant and rolls them up into an inventory of AI apps. A
reviewer sees each app's usage and risk and marks it allowed or blocked. Bonus features: a step-by-step risk
explanation, and detection of apps used after they were blocked.

## Repo layout

pnpm 10 workspace, two independent packages. The root only orchestrates.

```
server/   Express 5 API, SQLite store, seed scripts
web/      Vite + React 19 UI
docs/DECISIONS.md   decision log (keep it current)
SOLUTION.md         the assignment write-up
```

Root scripts: `pnpm dev` (server :4000 + web :5173), `pnpm seed:generate && pnpm seed`, `pnpm test`, `pnpm e2e`,
`pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm build`, `pnpm demo:violation -- --domain <d>`.

## server/

Request flow: `routes/` → middleware → `controllers/` → `services/` → `store/`.

| Folder           | Role                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| `config/`        | zod-parsed env (`env.ts`). Every setting has a default, so `.env` is optional                          |
| `routes/`        | Only wire paths and middleware. No logic                                                                |
| `controllers/`   | Request logic: parse, call service or store, shape the response                                         |
| `validation/`    | zod schemas for event batches (per-item errors) and query params                                        |
| `services/`      | Read model: `inventoryService` computes risk, filters, sorts and paginates the app list                 |
| `risk/`          | `score.ts` (percentile + steps), `catalog.ts` (known vendors), `config.ts` (thresholds)                  |
| `store/`         | `InventoryStore` interface (`types.ts`), driver factory (`index.ts`), `sqlite/` implementation          |
| `errors/`        | `appError(status, code, message)` on http-errors. Anything that is not an HttpError is a 500            |
| `middleware/`    | request id + pino-http, tenant header, error handler                                                    |
| `logger/`        | pino with pluggable sinks (enum + factory)                                                              |
| `domain/`        | shared types and enums (`Verdict`, `Direction`, ...)                                                    |
| `scripts/`       | `generate-seed.ts` (provided, do not edit), `seed.ts` (POSTs to /events), `demo-violation.ts`           |

Key behavior:

- **Tenant**: every tenant-scoped route needs `X-Tenant-Id` (a slug). It stands in for auth.
- **Ingest** (`POST /events`): 1..1000 events, partial acceptance (valid rows stored, invalid ones listed with
  reasons). Dedupe on `(tenant_id, event_id)`. Timestamps more than 5 min in the future or 365 days old are
  rejected. Domains and users are normalized (lower-case, no `www.`).
- **Aggregate on write**: the ingest transaction updates `app_stats`, `app_users` and `app_daily`, only for rows
  actually inserted. Reads never scan `events`.
- **Risk** (computed at read time): the app's input events as a percentile among the tenant's apps (0 inputs = 0).
  An app not in the catalog is at least 34 (medium). An allowed app is 0. Levels: low < 34 ≤ medium < 67 ≤ high.
  The response carries `risk.steps` explaining each rule.
- **Violations**: an event for a blocked app, timestamped after the block, increments
  `app_stats.violation_count` on write. Any verdict change resets it. `?violation=true` filters.
- **Schema changes**: additive columns go in `ADDED_COLUMNS` in `store/sqlite/schema.ts` and are applied on startup.
- **Errors**: body is `{ error: { code, message, requestId, details? } }`. DB errors map per driver
  (`withStoreErrors`): busy/IO → 503, unique → 409.
- **Adding a DB driver**: add it to the `DbDriver` enum, implement `InventoryStore`, register it in the factory
  `Record`. Nothing above `store/` changes.

## web/

| Path                       | Role                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `api/client.ts`            | `apiRequest`: fetch + zod validation of every response, typed `ApiError`            |
| `api/apps.ts`, `tenants.ts`| Endpoint functions and their zod schemas                                             |
| `api/queries.ts`           | All TanStack Query hooks (`useApps`, `useApp`, `useSetVerdict`, ...) and `queryKeys` |
| `features/inventory/`      | Page, filters, table, pagination, badges                                             |
| `features/detail/`         | Side panel (focus trap), 30-day Recharts bars, risk explanation, verdict buttons     |
| `hooks/`                   | `useTenant` (localStorage), `useDebouncedValue`                                      |
| `components/`              | Tenant picker, error boundary, error notice, server status                           |

Vite proxies `/api/*` to the server and strips the prefix. There is no router: the detail view is a panel over the
table. Verdict changes wait for the server, then invalidate the queries (no optimistic update).

## Tests

- `server/test/`: vitest + supertest against a real temp SQLite file. `journey.test.ts` runs the whole flow.
- `web/test/`: vitest + Testing Library.
- `web/e2e/main-flow.spec.ts`: Playwright, `pnpm e2e` (ports 4100/5180, throwaway DB). First run:
  `pnpm --filter ./web exec playwright install chromium`.
- Add tests for every edge case of a change, including empty and unknown values.

## Principles (from the owner, Ori)

- Keep it simple, robust and modular. No stub or placeholder files, no speculative abstractions.
- Brainstorm before big or design-level changes (and before swapping hand-written code for a library).
- Use lodash (`lodash-es`) wherever it fits, including type checks (`isString`, `isNil`, ...). Class checks stay
  `instanceof`.
- Functions over classes: factory functions returning plain objects on the server, function components and hooks on
  the web.
- Strict TypeScript, no `any`. TS is pinned to 6.0 because typescript-eslint needs < 6.1.
- `pnpm lint` (0 warnings), `pnpm typecheck`, `pnpm format:check` and `pnpm test` must pass before a PR.
- Proper HTTP status codes. Log every entry point and before transactions with pino. Never `console`.
- No code comments: explain in names, README.md or DECISIONS.md.
- Record each design decision, with the alternatives, in `docs/DECISIONS.md`.
- Workflow: one branch and one PR per milestone, assigned to Ori. Merge with a merge commit, only when Ori says so.
