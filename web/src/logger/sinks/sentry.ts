import type { LogSink } from '../types';

/**
 * Sentry adapter (stub). To enable: `pnpm add @sentry/react`, call
 * `Sentry.init({ dsn })` here and replace the TODO. Call sites stay the same.
 */
export function sentrySink(dsn: string | undefined): LogSink {
  return {
    name: 'sentry',
    write(entry) {
      if (!dsn) return;
      if (entry.level !== 'error' && entry.level !== 'warn') return;
      // TODO: Sentry.captureException(entry.error ?? entry.message, { level: entry.level, extra: entry.context })
    },
  };
}
