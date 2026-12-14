# Shadow AI Inventory

Ingests AI discovery events from the browser extension, rolls them up into an
inventory of AI apps per tenant, and lets a reviewer allow or block each app.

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
cp server/.env.example server/.env
cp web/.env.example web/.env
pnpm dev            # server on :4000, web on :5173 (proxies /api -> server)
```

Each package also runs on its own: `pnpm --filter ./server dev`, `pnpm --filter ./web dev`.

Other scripts: `pnpm build`, `pnpm typecheck`, `pnpm test`.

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
