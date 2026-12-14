import type { TransportTargetOptions } from 'pino';
import type { Env } from '../config/index.js';
import { LogSinkType } from './types.js';

type SinkFactory = (config: Env) => TransportTargetOptions;

const sinkFactories: Record<LogSinkType, SinkFactory> = {
  [LogSinkType.Console]: (config) =>
    config.LOG_FORMAT === 'pretty'
      ? { target: 'pino-pretty', options: { colorize: true, singleLine: true, translateTime: 'SYS:HH:MM:ss.l' } }
      : { target: 'pino/file', options: { destination: 1 } },
};

export function createSink(type: LogSinkType, config: Env): TransportTargetOptions {
  return { level: config.LOG_LEVEL, ...sinkFactories[type](config) };
}
