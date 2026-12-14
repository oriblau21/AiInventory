import type { Env } from '../config/index.js';
import { consoleSink } from './sinks/console.js';
import { mixpanelSink } from './sinks/mixpanel.js';
import { sentrySink } from './sinks/sentry.js';
import { LogSinkType, type LogSink } from './types.js';

type SinkFactory = (config: Env) => LogSink;

/**
 * One factory per sink type. Typed as a full Record, so adding a value to
 * LogSinkType fails to compile until its factory is registered here.
 */
const sinkFactories: Record<LogSinkType, SinkFactory> = {
  [LogSinkType.Console]: (config) => consoleSink(config.LOG_FORMAT),
  [LogSinkType.Sentry]: (config) => sentrySink(config.SENTRY_DSN),
  [LogSinkType.Mixpanel]: (config) => mixpanelSink(config.MIXPANEL_TOKEN),
};

export function createSink(type: LogSinkType, config: Env): LogSink {
  return sinkFactories[type](config);
}
