import { map } from 'lodash-es';
import { pino } from 'pino';
import type { Env } from '../config/index.js';
import { createSink } from './sinkFactory.js';
import type { Logger } from './types.js';

export { createSink } from './sinkFactory.js';
export { LogSinkType } from './types.js';
export type { Logger } from './types.js';

/** Builds the app logger (pino) from config: LOG_SINKS decides where entries go. */
export function createLoggerFromConfig(config: Env): Logger {
  const targets = map(config.LOG_SINKS, (type) => createSink(type, config));
  return pino({
    level: config.LOG_LEVEL,
    base: { service: 'server' },
    transport: { targets },
  });
}
