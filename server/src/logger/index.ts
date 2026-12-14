import type { Env } from '../config/index.js';
import { createLogger } from './logger.js';
import { createSink } from './sinkFactory.js';
import type { Logger } from './types.js';

export { createLogger, serializeError } from './logger.js';
export { createSink } from './sinkFactory.js';
export { LogSinkType } from './types.js';
export type { Logger, LogSink, LogEntry, LogContext, LogLevel } from './types.js';

/** Builds the app logger from config: LOG_SINKS decides where entries go. */
export function createLoggerFromConfig(config: Env): Logger {
  const sinks = config.LOG_SINKS.map((type) => createSink(type, config));
  return createLogger({ level: config.LOG_LEVEL, sinks, context: { service: 'server' } });
}
