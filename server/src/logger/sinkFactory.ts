import type { Env } from '../config/index.js';
import { consoleSink } from './sinks/console.js';
import { LogSinkType, type LogSink } from './types.js';

type SinkFactory = (config: Env) => LogSink;

/**
 * One factory per sink type. Typed as a full Record, so adding a value to
 * LogSinkType fails to compile until its factory is registered here.
 */
const sinkFactories: Record<LogSinkType, SinkFactory> = {
  [LogSinkType.Console]: (config) => consoleSink(config.LOG_FORMAT),
};

export function createSink(type: LogSinkType, config: Env): LogSink {
  return sinkFactories[type](config);
}
