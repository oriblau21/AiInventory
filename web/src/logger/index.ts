import { pino, type Logger as PinoLogger } from 'pino';
import { env, envIssues } from '../config/env';

/** The UI logger is pino (browser build). Errors go under `err`: log.error({ err }, 'msg'). */
export type Logger = PinoLogger;

/**
 * App-wide logger. Writes to the browser console today; shipping logs to a
 * monitoring tool later is pino's `browser.transmit` option, set here only.
 */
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
