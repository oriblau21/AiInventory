export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Every sink the logger can be configured with (LOG_SINKS values). */
export enum LogSinkType {
  Console = 'console',
  Sentry = 'sentry',
  Mixpanel = 'mixpanel',
}

export type LogContext = Record<string, unknown>;

export interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: string;
  context: LogContext;
  error?: SerializedError;
}

export interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  code?: string;
}

/**
 * A destination for log entries (console, Sentry, Mixpanel, a file...).
 * Adding a monitoring tool means writing one sink; call sites never change.
 */
export interface LogSink {
  readonly name: string;
  write(entry: LogEntry): void;
  /** Optional: flush buffered entries before shutdown. */
  flush?(): Promise<void>;
}

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  /** `error` may be any thrown value; it is serialized safely. */
  error(message: string, error?: unknown, context?: LogContext): void;
  /** Returns a logger that adds `context` to every entry (e.g. requestId). */
  child(context: LogContext): Logger;
  flush(): Promise<void>;
}
