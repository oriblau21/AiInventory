import { pino, type Logger as PinoLogger } from 'pino';
import { env, envIssues } from '../config/env';

export type Logger = PinoLogger;

export const log: Logger = pino({
  level: env.VITE_LOG_LEVEL,
  browser: {
    asObject: true,
    serialize: true,
  },
});

if (envIssues.length > 0) {
  log.warn({ issues: envIssues }, 'invalid client config, using defaults');
}
