# Solution

An inventory of AI apps per tenant: events are ingested through `POST /events`, rolled up on write, scored for risk,
and reviewed in a React UI (filter, sort, page, open an app, allow or block it).

## How to run it (from zero)

Requires Node 20+ and pnpm 10 (`npm i -g pnpm@10` if you don't have it). On macOS, if `better-sqlite3` fails to
build, run `xcode-select --install` first.

```bash
pnpm i
pnpm dev                 # API on :4000, UI on http://localhost:5173
```

In a second terminal, seed the database (it persists in `server/data/inventory.db`):

```bash
pnpm seed:generate       # runs the provided generator -> server/data/events.json
pnpm seed                # POSTs it to /events in batches; safe to run again (all duplicates)
```

Open http://localhost:5173 and pick a tenant (`acme-corp` by default). `.env` files are optional; every setting has
a default (see `server/.env.example`, `web/.env.example`).

**Try the policy-violation bonus:** open `nova-ai-chat.xyz` in the UI and click **Block**. Then run

```bash
pnpm demo:violation -- --domain nova-ai-chat.xyz     # posts 3 fresh events for acme-corp
```

The table shows a red "Used after block · 3" tag, the "Used after block" chip filters to it, and the panel shows a
notice. Allowing or unblocking the app resets the count.

**Checks:** `pnpm test` (server + web, 326 tests), `pnpm e2e` (Playwright, the main flow in a real browser; first
run `pnpm --filter ./web exec playwright install chromium`), `pnpm lint`, `pnpm typecheck`.

## Key decisions (most important first)

1. **Aggregate on write.** Ingest updates per-app rollups (`app_stats`, `app_users`, `app_daily`) in the same
   transaction, only for newly inserted rows. _Trade-off:_ reads stay O(apps) as events grow, at the cost of a
   slower write and a schema tied to the queries we serve today.
2. **Database behind an `InventoryStore` interface, SQLite behind it.** The driver is picked by `DB_DRIVER` through a
   factory. _Trade-off:_ zero setup for reviewers and a one-file swap to Postgres later, but no real concurrent writers.
3. **Idempotent, partially accepting ingest.** Dedupe on `(tenant, event_id)`; a batch stores its valid events and
   lists each rejected one with reasons; timestamps far in the future or past are rejected. _Trade-off:_ the client
   must read per-item results, but one bad event never drops a whole batch, and replays are safe.
4. **Tenant from the `X-Tenant-Id` header.** _Trade-off:_ a stand-in for auth that keeps every query tenant-scoped
   now; real identity is still to do.
5. **Risk computed at read time** from the rollups (see the hard decision below). _Trade-off:_ always fresh and nothing
   to recompute on a verdict change, but it ranks all of a tenant's apps in memory on each list request.
6. **Errors on `http-errors`, logging on `pino`, validation on `zod`** (server and UI responses). _Trade-off:_ three
   small dependencies instead of hand-written code, in return for one error shape with a request id everywhere.
7. **UI: side panel instead of a router; refetch after a verdict instead of an optimistic update.** _Trade-off:_ no
   deep links to an app yet, but the table keeps its state and the score shown is always the server's.

The full log (48 entries with alternatives) is in [docs/DECISIONS.md](docs/DECISIONS.md).

## One hard decision: the risk score

The first version mixed several signals (uploads, reach, recency, vendor catalog, domain-name heuristics) with tuned
weights. They looked smart but were guesses we couldn't defend. We replaced them with **one number, no weights**:
the app's input events (prompts and uploads sent to it) as a percentile among the tenant's apps. Two explicit rules
sit on top: an app missing from a hand-curated vendor catalog is at least medium, and an app the team **allowed**
scores 0. _Alternatives weighed:_ weighted multi-signal score (more nuance, arbitrary weights), absolute thresholds
(not comparable across tenants), catalog only (misses heavy use of known tools). _Cost:_ popular sanctioned tools
rank high until someone allows them, and the score is relative, so a tenant with few apps always has a "high" one.

## Bonus (built after the core worked)

- **Risk explanation** (picked first because a score nobody can explain won't be trusted): the API returns
  `risk.steps` (exposure → catalog floor → allowed override, with the score after each), shown as "Why this score".
- **Policy violations, blocked but still used:** counted on write when an event for a blocked app arrives timestamped
  after the block; reset on any verdict change; `?violation=true` filter, a tag, a chip and a panel notice. Done on
  write rather than by scanning events at read time so it holds at scale.

## What I'd do next

1. **Real auth and tenant isolation** (tenant from the session, not a header), then rate limiting per tenant.
2. CI running lint, typecheck, tests and e2e on every PR.
3. Shared API types between server and UI (one zod package) and proper DB migrations.
4. Deep links (URL state for filters and the open app), and distinct users seen after a block.

## At 10M events/day across hundreds of tenants

- **Ingest:** an API that validates and drops batches onto a queue (Kafka/SQS) and returns 202; workers dedupe and
  write. Dedupe moves to a keyed store or the warehouse's merge.
- **Storage:** raw events in a columnar store (ClickHouse/BigQuery) partitioned by tenant and day, with TTL; rollups
  as materialized views or worker-maintained tables in Postgres, implemented as a new `InventoryStore` driver.
- **Reads:** risk percentiles recomputed per tenant on a schedule or on rollup change and stored, so the list is a
  plain indexed query with keyset pagination; caching per tenant.
- **Isolation:** per-tenant quotas, and sharding hot tenants.

## Known limitations

- SQLite: one writer, one node. Fine here; it's the first thing the store interface would replace.
- Risk is relative to the tenant and uses one signal; the catalog is curated by hand.
- Violations count events, not distinct users, and only since the latest block.
- No auth, no rate limiting, no migrations beyond additive columns applied on startup.
- Filter and panel state live in React state, not the URL.

## How AI was used

I built this with Claude Code as a pair, in one long conversation, with me as the reviewer and decision maker.

- **Brainstorm first.** I shared the PDF, the seed generator and the README and asked the AI to brainstorm and keep
  asking questions before any code. It analysed the seed and flagged its traps (3 tenants, ~2% duplicate event ids
  with a "now" timestamp that would corrupt "last seen", planted sketchy domains). I challenged the options and
  decided: SQLite over Mongo, a store interface picked by `.env`, Express + React, separate server and web packages,
  tenant scoping, aggregate on write, three verdict states, offset pagination, seeding through `POST /events`. The AI
  ranked bonus ideas by customer value and I picked the two above.
- **Milestones with agreed tests.** Work went M0 scaffold → M1 ingest → M2 read/verdict API → M3 table → M4 detail →
  bonus. For each one the AI proposed the edge-case tests, I approved them, and it stopped for my testing.
- **PR per milestone.** Every milestone was a branch and a PR that I reviewed on GitHub. My review comments drove
  real changes: pino instead of a hand-written logger, enums + factories for sinks and drivers, no stub files,
  controllers split out of routes, lodash everywhere, http-errors instead of a custom error class, ESLint, Prettier,
  helmet, a focus trap and custom query hooks.
- **Brainstorm before swaps.** When I asked about a library or a design change, the AI laid out options with
  trade-offs and waited for my pick. For error handling I brought in an article on Express practices; the AI mapped
  which principles applied and compared packages, and I chose http-errors.
- **Pushing back.** The AI's first risk score used signals and weights it had invented. I asked where they came from,
  rejected the guesses, and we iterated to the simpler score above (four versions). I also moved the violation count
  from read time to write time for scale.
- **Decision log.** The AI kept every decision with its alternatives in `docs/DECISIONS.md`, which this file is
  distilled from, and a `CLAUDE.md` so future agents can pick up the project.

I directed and decided; the AI proposed, implemented and tested. It wrote most of the code, tests and docs, and I owned
the scope, the architecture, the reviews and every merge.

## Time

About 3.5 hours. The extra half hour went to the risk-score iterations and the bonus with its journey and e2e tests.
