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
pnpm seed                # POSTs it to /events in batches, safe to run again (all duplicates)
```

Open http://localhost:5173 and pick a tenant (`acme-corp` by default). `.env` files are optional, since every setting has
a default (see `server/.env.example`, `web/.env.example`).

**Try the policy-violation bonus:** open `nova-ai-chat.xyz` in the UI and click **Block**. Then run

```bash
pnpm demo:violation -- --domain nova-ai-chat.xyz     # posts 3 fresh events for acme-corp
```

The table shows a red "Used after block · 3" tag, the "Used after block" chip filters to it, and the panel shows a
notice. Allowing or unblocking the app resets the count.

**Checks:** `pnpm test` (server + web, 326 tests), `pnpm e2e` (Playwright, the main flow in a real browser. First
run `pnpm --filter ./web exec playwright install chromium`), `pnpm lint`, `pnpm typecheck`.

## Key decisions (most important first)

1. **Aggregate on write.** Ingest updates per-app rollups (`app_stats`, `app_users`, `app_daily`) in the same
   transaction, only for newly inserted rows. _Trade-off:_ reads stay O(apps) as events grow, at the cost of a
   slower write and a schema tied to the queries we serve today.
2. **Database behind an `InventoryStore` interface, SQLite behind it.** The driver is picked by `DB_DRIVER` through a
   factory. _Trade-off:_ zero setup for reviewers and a one-file swap to Postgres later, but no real concurrent writers.
3. **Idempotent, partially accepting ingest.** Dedupe on `(tenant, event_id)`. A batch stores its valid events and
   lists each rejected one with reasons. Timestamps far in the future or past are rejected. _Trade-off:_ the client
   must read per-item results, but one bad event never drops a whole batch, and replays are safe.
4. **Tenant from the `X-Tenant-Id` header.** _Trade-off:_ a stand-in for auth that keeps every query tenant-scoped
   now. Real identity is still to do.
5. **Risk computed at read time** from the rollups (see the hard decision below). _Trade-off:_ always fresh and nothing
   to recompute on a verdict change, but it ranks all of a tenant's apps in memory on each list request.
6. **Errors on `http-errors`, logging on `pino`, validation on `zod`** (server and UI responses). _Trade-off:_ three
   small dependencies instead of hand-written code, in return for one error shape with a request id everywhere.
7. **UI: side panel instead of a router, refetch after a verdict instead of an optimistic update.** _Trade-off:_ no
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
  after the block and reset on any verdict change, with a `?violation=true` filter, a tag, a chip and a panel notice. Done on
  write rather than by scanning events at read time so it holds at scale.

## What I'd do next

1. **Precompute the risk score asynchronously.** Today `GET /apps` scores, filters and pages all of a tenant's apps in
   memory on every request, because a percentile needs every app. I'd store the score in `app_stats` and have a
   worker recompute the tenant's ranks after each ingest batch or verdict change. The list then becomes a plain
   indexed SQL query (`WHERE` / `ORDER BY` / `LIMIT`), and its cost no longer grows with the number of apps.
2. **Put a queue in front of ingest.** `POST /events` would validate, enqueue and return 202. Workers would write in
   large batches, so bursts don't hit the database directly and writers can scale on their own.
3. **Move storage off SQLite** through the store interface: a database with many writers for the rollups, raw events
   partitioned by tenant and day with a retention TTL.
4. **Isolate tenants:** take the tenant from real auth, and add per-tenant rate limits and quotas so one noisy tenant
   can't slow the others.

## At 10M events/day across hundreds of tenants

- **Ingest:** an API that validates and drops batches onto a queue (Kafka/SQS) and returns 202. Workers dedupe and
  write. Dedupe moves to a keyed store or the warehouse's merge.
- **Storage:** raw events in a columnar store (ClickHouse/BigQuery) partitioned by tenant and day, with TTL. Rollups
  as materialized views or worker-maintained tables in Postgres, implemented as a new `InventoryStore` driver.
- **Reads:** risk percentiles recomputed per tenant on a schedule or on rollup change and stored, so the list is a
  plain indexed query with keyset pagination and caching per tenant.
- **Isolation:** per-tenant quotas, and sharding hot tenants.

## Known limitations

- SQLite: one writer, one node. Fine here, and the first thing the store interface would replace.
- Risk is relative to the tenant and uses one signal. The catalog is curated by hand.
- Violations count events, not distinct users, and only since the latest block.
- No auth, no rate limiting, no migrations beyond additive columns applied on startup.
- Filter and panel state live in React state, not the URL.

## How AI was used

I used Claude Code as my pair throughout. I set the direction and made the calls. It proposed options, implemented
and tested. I worked in three phases:

1. **Design before code.**
   - _Problem:_ I brainstormed the requirements, edge cases, and where the design would break at scale.
   - _Data:_ I experimented with the seed to find its traps (duplicate ids with a fresh timestamp, three tenants,
     planted unknown domains). They shaped my approach to dedupe, tenant scoping and the risk score.
   - _Product:_ I walked through the reviewer's journey in the UI and ranked the bonus options by customer value.
2. **Ground rules.** I weighed the trade-offs of each technology and architecture choice, then set the principles:
   swappable components through factories, lean code, a layered project structure, and a consistent style. I kept
   them in `docs/DECISIONS.md` and `CLAUDE.md`.
3. **Build in milestones.** I split the work into small deliverable milestones and ran each through the same loop:
   agree on the tests, have it implemented, review the PR, test by hand, merge. My reviews often sent the design
   back. The risk score went through four versions before it was simple and defensible.

## Time

About 3.5 hours. The extra half hour went to the risk-score iterations and the bonus with its journey and e2e tests.
