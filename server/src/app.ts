import { includes } from 'lodash-es';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Env } from './config/index.js';
import type { Logger } from './logger/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requestContext } from './middleware/requestContext.js';
import { appsRouter } from './routes/apps.js';
import { eventsRouter } from './routes/events.js';
import { healthRouter } from './routes/health.js';
import { tenantsRouter } from './routes/tenants.js';
import type { InventoryStore } from './store/index.js';

export interface AppDeps {
  config: Env;
  log: Logger;
  store: InventoryStore;
}

/** Max JSON body size. Ingest batches are capped well below this. */
const JSON_BODY_LIMIT = '1mb';

/**
 * Builds the Express app without listening, so tests can drive it with
 * supertest and the entry point stays a thin shell.
 */
export function createApp({ config, log, store }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  // Standard security headers (CSP, nosniff, frame-ancestors, HSTS...). The API
  // only serves JSON, so the defaults cost nothing and harden error pages too.
  app.use(helmet());

  app.use(...requestContext(log));
  app.use(
    cors({
      origin: includes(config.CORS_ORIGINS, '*') ? true : config.CORS_ORIGINS,
      methods: ['GET', 'POST', 'PATCH'],
      exposedHeaders: ['X-Request-Id'],
      allowedHeaders: ['Content-Type', 'X-Tenant-Id', 'X-Request-Id'],
    }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.use(healthRouter(store));
  app.use(eventsRouter(store));
  app.use(tenantsRouter(store));
  app.use(appsRouter(store, log));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
