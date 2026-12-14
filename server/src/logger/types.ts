import type { Logger as PinoLogger } from 'pino';

/** The app logger is pino's logger. Errors go under `err`: log.error({ err }, 'msg'). */
export type Logger = PinoLogger;

/** Every sink the logger can be configured with (LOG_SINKS values). */
export enum LogSinkType {
  Console = 'console',
}
