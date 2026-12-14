# Decisions log

A running record of design decisions, why we made them and what we weighed.
It feeds SOLUTION.md.

| # | Decision | Why | Alternatives considered |
| --- | --- | --- | --- |
| 1 | **Monorepo, two independent packages** (`server/`, `web/`), pnpm workspace only orchestrates | Each side has its own deps, scripts and `.env`, and can be deployed separately | Single package; shared `common/` package (may add later for API types) |
| 2 | **Express 5 + strict TypeScript** | Lightweight, familiar, and Express 5 forwards async errors natively (no `catchAsync` wrappers) | Fastify (faster, schema-first, but more framework to learn) |
| 3 | **DB behind an `InventoryStore` interface**, chosen by `DB_DRIVER` through a factory `Record<DbDriver, factory>` | The main theme: swapping the database touches one implementation and one factory entry. The full `Record` makes a new enum value fail to compile until registered | Direct SQLite calls in routes; an ORM (adds a heavy abstraction to hide one SQL dialect) |
| 4 | **SQLite (better-sqlite3, WAL)** for persistence | Zero setup for reviewers, survives restarts, transactional, fast enough for the exercise | Postgres via Docker (more realistic, more setup); JSON file (no transactions) |
| 5 | **Aggregate on write**: `app_stats`, `app_users`, `app_daily` rollups updated in the ingest transaction | Reads (`GET /apps`, detail, chart) stay O(apps), not O(events), as data grows. Writes are cheap increments | Aggregate on read with `GROUP BY` over events (simpler, slows down linearly); materialized views refreshed periodically (stale) |
| 6 | **Dedupe on `(tenant_id, event_id)`**; rollups change only for rows actually inserted | The seed re-sends ~2% of ids with a fresh "now" timestamp. Without this, every app's "last seen" would read as today | Dedupe on content hash; upsert that overwrites (would move timestamps) |
| 7 | `ON CONFLICT DO NOTHING` instead of `INSERT OR IGNORE` | `OR IGNORE` also swallows CHECK / NOT NULL violations and would count bad rows as "duplicates" (caught by a test) | — |
| 8 | **Partial acceptance per batch** (Ori): valid events stored, each invalid one reported with index, `eventId` and reasons; 400 only if none valid. `received = accepted + duplicates + rejected` | One bad event from a browser extension shouldn't drop the rest of its batch; ingest is idempotent, so the sender can fix and resend just the bad ones | All-or-nothing batch (simpler, but one bad event loses the batch); 207 Multi-Status (WebDAV semantics, unusual for JSON APIs) |
| 9 | **Reject timestamps > 5 min in the future or > 365 days old**, and log them | A future timestamp corrupts "last seen" and creates chart buckets for days that haven't happened; very old ones fall outside anything we show and are more likely replays or bugs. 5 min tolerates normal clock drift. A wrong "last seen" is worse than a missing event in a security product | Clamp future timestamps to "now"; accept and flag; no window |
| 10 | **Normalize on ingest**: trim + lower-case user, domain and enums; strip `www.` and trailing dot from domains; strict hostname check (no scheme or path) | One person or app must count once regardless of formatting | Store raw and normalize at read time (every query pays for it, and grouping is wrong) |
| 11 | **Batch limits**: 1..1000 events, 1mb body | Bounded transaction time and memory per request | Unbounded (one request can stall the writer) |
| 12 | **Tenant from `X-Tenant-Id` header** (Ori: ok), validated as a slug; an event's `tenant_id` must match it | Stands in for the authenticated session; everything is scoped by tenant | Trust `tenant_id` in each event (a client could write into another tenant) |
| 13 | **Errors on `http-errors`** (Ori's choice): `appError(status, code, message)` for anticipated failures; anything else is unexpected → logged with stack, generic 500 | Idiomatic in Express (body-parser already throws them), less custom code, clear operational vs bug split | Hand-rolled `AppError` class (first version); `@hapi/boom`; RFC 9457 problem+json (standard body, but changes the UI contract) |
| 14 | **One DB error mapper per driver** (`withStoreErrors`) | Routes never see driver errors: unique → 409, busy/locked/IO → 503, unknown → unexpected 500 | Catch driver errors in each route |
| 15 | **pino** for logging on server (with `pino-http`, `pino-pretty`) and web (browser build) | Community standard for new Node services: fast, structured JSON, request ids for free | winston (older, more downloads, slower); hand-rolled facade (first version) |
| 16 | **lodash (`lodash-es`) for checks and collection helpers** (Ori's principle) | Consistent, readable, well-tested helpers on both sides; ES build tree-shakes in the UI | Hand-written checks |
| 17 | **Offset pagination** (Ori) | Simple and readable; fine at inventory scale (one row per app) | Cursor pagination (better for huge lists, more complexity) |
| 18 | **Seed by POSTing to `/events`** | Seeding exercises the real ingest path: validation, dedupe and rollups | Direct DB insert (skips the code under test) |
| 19 | **Routes / controllers / validation / store layers** (Ori): routers only wire paths and middleware; controllers hold request logic; validation and store are separate modules | Each layer is small and testable on its own; swapping the DB or the HTTP framework touches one layer | Logic inline in route files (first version) |
| 20 | **Risk = data exposure, one number with no weights** (Ori): the app's input events (prompts and uploads sent to it) as a percentile among the tenant's apps, 0-100; 0 input events always scores 0. Levels by thirds: low < 34 ≤ medium < 67 ≤ high | Uses only a fact the extension reports (`direction`), nothing guessed; no weights to defend; easy to explain ("#3 of 40 apps by data sent") | First version: weighted mix of a hand-made vendor catalog, domain heuristics and usage signals (rejected: catalog and heuristics are guesses, weights are arbitrary); usage-only weighted mix (still arbitrary weights; on the seed, file/input shares are noise) |
| 21 | **Catalog sets a minimum level** (Ori): a hand-curated allowlist of known AI apps (`server/src/risk/catalog.ts`, name + vendor only). An app not in it is raised to at least medium (score ≥ 34); the response says `knownVendor` and why. The catalog never lowers a score and adds no weights | Closes the gap where a low-volume unknown app (the seed's `nova-ai-chat.xyz`) scored low. One yes/no fact per domain, kept explicit and editable rather than hidden in weights | Catalog as score bands (catalog dominates exposure); catalog as a separate badge only (score stays pure, but unknown apps still sort low); domain-name heuristics (guesses) |
| 22 | **Risk computed at read time** over the tenant's per-app rollups, then filter / sort / paginate in memory | A percentile is relative to the other apps, so a stored score would go stale on every ingest. One row per app per tenant (tens to low thousands) keeps it fast | Persist on write and recompute all apps per ingest |
| 23 | **Every risk comes with its basis** (`inputEvents`) and a plain reason | Score is explainable without a breakdown of weights | Score only |
| 24 | **Query params**: multi-value filters as `a,b` or repeated params; empty value = no filter; unknown values, bad numbers, `pageSize > 100` → 400 `INVALID_QUERY`; page past the end → 200 with empty items | Strict where a typo would silently show wrong data; forgiving where the intent is clear | Silently ignore bad values (hides bugs); clamp pageSize |
| 25 | **Verdict states unreviewed / allowed / blocked**; PATCH can reset to unreviewed. Missing / non-string / blank verdict → 400; well-formed but unknown value → 422 `INVALID_VERDICT` with the allowed list. `verdictUpdatedAt` only moves on a real change. Unknown app → 404 (no pre-emptive verdicts yet). Stored verdicts outside the enum read as unreviewed and are logged | Defensive on empty and unknown values (Ori's principle); 422 separates "you sent garbage" from "you sent a value we don't support" | Full verdict history table (who / when / why) — a natural next step for audit |
| 26 | **`GET /apps/:domain` chart is exactly 30 UTC days ending today, zero-filled**; top users capped at 10 | The UI can render it directly with no gaps; events older than 30 days still count in totals | Return only days with data |
| 27 | **ESLint on both packages** (Ori), typescript-eslint `recommendedTypeChecked` + `no-explicit-any`, type-only imports, `eqeqeq`, `no-console`; web adds react-hooks and react-refresh. `pnpm lint` must pass with 0 warnings. Test files may read untyped supertest / matcher values | Type-aware rules catch unsafe `any` flows and floating promises that `tsc` allows | Biome (faster, fewer type-aware rules); no lint |
| 28 | **TypeScript 6.0 instead of 7.0** | typescript-eslint supports TypeScript < 6.1 today; nothing in the code needs 7.0 | Stay on 7.0 without type-aware lint |
| 29 | **`GET /tenants` for the tenant picker**, listing tenants that have data | The picker shows real tenants instead of a hard-coded list; stands in for "organizations of the signed-in user" | Hard-coded tenant list in the UI config; free-text tenant field |
| 30 | **Inventory view state lives in the page (React state), not the URL**; the tenant choice is kept in `localStorage`; switching tenant resets filters and page | Simple and readable for one page; no router needed yet | Sync filters / sort / page to the URL (shareable links, back button): a small follow-up once the detail view adds routing |
| 31 | **Search debounced 300 ms; previous page kept on screen while loading** (TanStack `keepPreviousData`) | One request per pause in typing; no table flicker on sort / page | Search on Enter only; a spinner replacing the table |
| 32 | **The UI validates every API response with zod** (same as M0's client) | A contract drift shows a clear error instead of a broken table | Trust the response types |

## Risk score: the give and take (#20–#23)

**What we chose.** Risk is a single data-exposure number: how many input events (prompts and file uploads sent to the app) the app received, ranked as a percentile among the same tenant's apps. On top of it, a hand-curated catalog of known AI apps sets a floor: an app that isn't in it is never below medium. No weights and no domain heuristics. Every score returns its basis (`inputEvents`), `knownVendor` and a one-line reason.

**How we got here.** The first version mixed several signals (file uploads, data input, user reach, recency, a hand-picked vendor catalog and domain-name heuristics) with tuned weights. Those signals and weights were invented, not taken from the event data or any standard, so the score could not be defended. Ori chose to use only fields the events really carry, then brought the catalog back in its simplest form: a yes/no "do we know this vendor" that can only raise the level.

**What we gain**
- The ranking is built from one field every event has (`direction`); the only curated input is the catalog, and it is explicit and editable.
- No weights to tune or defend: exposure orders the apps, the catalog only sets a minimum level.
- Unknown vendors are never hidden at the bottom of the list, even with little traffic.
- Easy to explain in the UI: "N events sent data to this app, #rank of n apps in this tenant".
- Relative to the tenant, so a small and a large customer both get a usable spread of low/medium/high.
- Cheap: computed at read time from the existing per-app rollups, nothing extra stored.

**What we give up**
- The catalog is our judgment, not data: it must be maintained, a missing legitimate app shows as medium until added, and a known vendor is not graded (all known vendors are treated alike).
- Among unknown low-volume apps, the floor puts them all at the same score (34), so exposure no longer orders them.
- Uploads and typed prompts count the same, although a file can carry much more data.
- A percentile is relative: an app's score can move when other apps' traffic changes, with no change in its own usage, and "high" in a quiet tenant may be little data in absolute terms.
- Reach (number of users) and recency are not part of the score.

**How the gaps are covered without guessing**
- Unknown apps are lifted by the catalog floor; new apps are also surfaced by sorting on first seen and users, and by the review state (everything starts unreviewed).
- Bonus work: policy violations (blocked but still used) are flagged separately from risk.

**What would change it later:** replacing the hand-made catalog with a real app-risk feed (vendor reputation, data-retention terms), or content classification from the extension (e.g. "contains PII"). Either one is a new, real input that can be added next to exposure instead of a guessed one.
