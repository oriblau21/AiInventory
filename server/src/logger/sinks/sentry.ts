import type { LogSink } from '../types.js';

/**
 * Sentry adapter (stub). Forwards warn/error entries as Sentry events.
 *
 * To enable for real: `pnpm add @sentry/node`, call `Sentry.init({ dsn })`
 * here, and replace the TODOs below with `Sentry.captureException` /
 * `Sentry.captureMessage`. Nothing outside this file needs to change.
 */
export function sentrySink(dsn: string | undefined): LogSink {
  return {
    name: 'sentry',
    write(entry) {
      if (!dsn) return;
      if (entry.level !== 'error' && entry.level !== 'warn') return;
      // TODO: Sentry.captureException(entry.error ?? entry.message, { level: entry.level, extra: entry.context })
    },
    async flush() {
      // TODO: await Sentry.flush(2000)
    },
  };
}
