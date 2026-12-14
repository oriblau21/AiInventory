import type { LogSink } from '../types.js';

/**
 * Mixpanel adapter (stub). Product analytics care about business events,
 * not every log line, so only entries tagged with `context.event` are sent
 * (e.g. `log.info('verdict changed', { event: 'verdict_changed', ... })`).
 *
 * To enable for real: `pnpm add mixpanel`, create the client with the token
 * and replace the TODO with `mixpanel.track(event, properties)`.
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
