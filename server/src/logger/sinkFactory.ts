import type { TransportTargetOptions } from 'pino';
import type { Env } from '../config/index.js';
import { LogSinkType } from './types.js';

type SinkFactory = (config: Env) => TransportTargetOptions;

/**
 * Maps each LOG_SINKS value to a pino transport target. Typed as a full
 * Record, so a new LogSinkType value fails to compile until it is registered
 * here. Adding a monitoring tool = an enum value + its pino transport.
 */
const sinkFactories: Record<LogSinkType, SinkFactory> = {
  [LogSinkType.Console]: (config) =>
    config.LOG_FORMAT === 'pretty'
      ? { target: 'pino-pretty', options: { colorize: true, singleLine: true, translateTime: 'SYS:HH:MM:ss.l' } }
      : { target: 'pino/file', options: { destination: 1 } },
};

export function createSink(type: LogSinkType, config: Env): TransportTargetOptions {
  return { level: config.LOG_LEVEL, ...sinkFactories[type](config) };
}
