import type { LogSink } from '../types';

/**
 * Mixpanel adapter (stub). Only entries tagged with `context.event` are
 * product events (e.g. `log.info('verdict set', { event: 'verdict_set' })`).
 * To enable: `pnpm add mixpanel-browser`, init with the token, replace the TODO.
 */
export function mixpanelSink(token: string | undefined): LogSink {
  return {
    name: 'mixpanel',
    write(entry) {
      if (!token) return;
      const event = entry.context['event'];
      if (typeof event !== 'string') return;
      // TODO: mixpanel.track(event, { ...entry.context, level: entry.level })
    },
  };
}
