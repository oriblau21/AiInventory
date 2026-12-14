import type { ClientEnv } from '../config/env';
import { consoleSink } from './sinks/console';
import { mixpanelSink } from './sinks/mixpanel';
import { sentrySink } from './sinks/sentry';
import { LogSinkType, type LogSink } from './types';

type SinkFactory = (env: ClientEnv) => LogSink;

/** Full Record: a new LogSinkType value won't compile until registered here. */
const sinkFactories: Record<LogSinkType, SinkFactory> = {
  [LogSinkType.Console]: () => consoleSink(),
  [LogSinkType.Sentry]: (env) => sentrySink(env.VITE_SENTRY_DSN),
  [LogSinkType.Mixpanel]: (env) => mixpanelSink(env.VITE_MIXPANEL_TOKEN),
};

export function createSink(type: LogSinkType, env: ClientEnv): LogSink {
  return sinkFactories[type](env);
}
