import type { ClientEnv } from '../config/env';
import { consoleSink } from './sinks/console';
import { LogSinkType, type LogSink } from './types';

type SinkFactory = (env: ClientEnv) => LogSink;

/** Full Record: a new LogSinkType value won't compile until registered here. */
const sinkFactories: Record<LogSinkType, SinkFactory> = {
  [LogSinkType.Console]: () => consoleSink(),
};

export function createSink(type: LogSinkType, env: ClientEnv): LogSink {
  return sinkFactories[type](env);
}
