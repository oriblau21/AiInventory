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
| `LOG_LEVEL`, `LOG_SINKS`, `LOG_FORMAT` | server | Logger level, sinks (`console,sentry,mixpanel`), console format |
| `CORS_ORIGINS` | server | Allowed browser origins (comma separated) |
| `VITE_API_BASE_URL` | web | API base path (default `/api`, proxied in dev) |
| `VITE_LOG_LEVEL`, `VITE_LOG_SINKS` | web | Client logger level and sinks |

## Cross-cutting pieces

- **Logger facade** (`*/src/logger`): `log.info/warn/error` fans out to pluggable
  sinks. Console is live; Sentry and Mixpanel sinks are stubs showing where the
  SDK call goes. Adding a tool means adding one sink file.
- **Errors** (`server/src/errors`, `server/src/middleware/errorHandler.ts`): routes
  throw a typed `AppError(code)`; one handler maps codes to HTTP statuses and
  returns `{ error: { code, message, requestId, details? } }`. Unknown errors are
  logged in full and returned as a generic 500.
- **Request context**: every request gets an `X-Request-Id` and a child logger;
  entry and outcome (status, duration) are logged.
- **Client**: one `apiRequest` wrapper turns every failure (network, timeout,
  gateway, server error, malformed response) into an `ApiError` and logs it. An
  error boundary and global handlers report UI crashes.
