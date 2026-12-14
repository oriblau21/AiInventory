import { env, envIssues } from '../config/env';
import { createLogger } from './logger';
import { consoleSink } from './sinks/console';
import { mixpanelSink } from './sinks/mixpanel';
import { sentrySink } from './sinks/sentry';
import type { LogSink } from './types';

export { createLogger, serializeError } from './logger';
export type { Logger, LogSink, LogEntry, LogContext, LogLevel } from './types';

const sinks: LogSink[] = env.VITE_LOG_SINKS.map((name) => {
  switch (name) {
    case 'console':
      return consoleSink();
    case 'sentry':
      return sentrySink(env.VITE_SENTRY_DSN);
    case 'mixpanel':
      return mixpanelSink(env.VITE_MIXPANEL_TOKEN);
  }
});

/** The app-wide logger. Import this, never call console directly. */
export const log = createLogger({ level: env.VITE_LOG_LEVEL, sinks, context: { service: 'web' } });

if (envIssues.length > 0) {
  log.warn('invalid client config, using defaults', { issues: envIssues });
}
