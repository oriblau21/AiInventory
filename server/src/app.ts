import { includes } from 'lodash-es';
import cors from 'cors';
import express, { type Express } from 'express';
import type { Env } from './config/index.js';
import type { Logger } from './logger/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requestContext } from './middleware/requestContext.js';
import { healthRouter } from './routes/health.js';

export interface AppDeps {
  config: Env;
  log: Logger;
}

/** Max JSON body size. Ingest batches are capped well below this. */
const JSON_BODY_LIMIT = '1mb';

/**
 * Builds the Express app without listening, so tests can drive it with
 * supertest and the entry point stays a thin shell.
 */
export function createApp({ config, log }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(...requestContext(log));
  app.use(
    cors({
      origin: includes(config.CORS_ORIGINS, '*') ? true : config.CORS_ORIGINS,
      exposedHeaders: ['X-Request-Id'],
    }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.use(healthRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
