import type { Env } from '../config/index.js';
import { createLogger } from './logger.js';
import { consoleSink } from './sinks/console.js';
import { mixpanelSink } from './sinks/mixpanel.js';
import { sentrySink } from './sinks/sentry.js';
import type { Logger, LogSink } from './types.js';

export { createLogger, serializeError } from './logger.js';
export type { Logger, LogSink, LogEntry, LogContext, LogLevel } from './types.js';

/** Builds the app logger from config: LOG_SINKS decides where entries go. */
export function createLoggerFromConfig(config: Env): Logger {
  const sinks: LogSink[] = config.LOG_SINKS.map((name) => {
    switch (name) {
      case 'console':
        return consoleSink(config.LOG_FORMAT);
      case 'sentry':
        return sentrySink(config.SENTRY_DSN);
      case 'mixpanel':
        return mixpanelSink(config.MIXPANEL_TOKEN);
    }
  });
  return createLogger({ level: config.LOG_LEVEL, sinks, context: { service: 'server' } });
}
