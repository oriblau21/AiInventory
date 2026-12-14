export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Every sink the logger can be configured with (VITE_LOG_SINKS values). */
export enum LogSinkType {
  Console = 'console',
  Sentry = 'sentry',
  Mixpanel = 'mixpanel',
}

export type LogContext = Record<string, unknown>;

export interface SerializedError {
  name: string;
  message: string;
  stack?: string;
}

export interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: string;
  context: LogContext;
  error?: SerializedError;
}

/** A destination for log entries. Add Sentry/Mixpanel/etc. by adding a sink. */
export interface LogSink {
  readonly name: string;
  write(entry: LogEntry): void;
}

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, error?: unknown, context?: LogContext): void;
  child(context: LogContext): Logger;
}
