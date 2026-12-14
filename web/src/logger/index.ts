import { env, envIssues } from '../config/env';
import { createLogger } from './logger';
import { createSink } from './sinkFactory';

export { createLogger, serializeError } from './logger';
export { createSink } from './sinkFactory';
export { LogSinkType } from './types';
export type { Logger, LogSink, LogEntry, LogContext, LogLevel } from './types';

const sinks = env.VITE_LOG_SINKS.map((type) => createSink(type, env));

/** The app-wide logger. Import this, never call console directly. */
export const log = createLogger({ level: env.VITE_LOG_LEVEL, sinks, context: { service: 'web' } });

if (envIssues.length > 0) {
  log.warn('invalid client config, using defaults', { issues: envIssues });
}
