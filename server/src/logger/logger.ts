import type { LogContext, LogEntry, Logger, LogLevel, LogSink, SerializedError } from './types.js';

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export function serializeError(value: unknown): SerializedError {
  if (value instanceof Error) {
    const code = (value as { code?: unknown }).code;
    return {
      name: value.name,
      message: value.message,
      ...(value.stack ? { stack: value.stack } : {}),
      ...(typeof code === 'string' ? { code } : {}),
    };
  }
  let message: string;
  try {
    message = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  } catch {
    message = String(value);
  }
  return { name: 'NonError', message };
}

export interface CreateLoggerOptions {
  level: LogLevel;
  sinks: LogSink[];
  context?: LogContext;
}

/**
 * Logger facade. Fans every entry out to the configured sinks. A failing
 * sink never breaks the caller: logging must not take the app down.
 */
export function createLogger({ level, sinks, context = {} }: CreateLoggerOptions): Logger {
  const minLevel = LEVEL_ORDER[level];

  const emit = (entryLevel: LogLevel, message: string, extra?: LogContext, error?: unknown): void => {
    if (LEVEL_ORDER[entryLevel] < minLevel) return;
    const entry: LogEntry = {
      level: entryLevel,
      message,
      timestamp: new Date().toISOString(),
      context: { ...context, ...extra },
      ...(error === undefined ? {} : { error: serializeError(error) }),
    };
    for (const sink of sinks) {
      try {
        sink.write(entry);
      } catch (sinkError) {
        // Last resort: report on stderr, keep the other sinks running.
        process.stderr.write(
          `[logger] sink "${sink.name}" failed: ${serializeError(sinkError).message}\n`,
        );
      }
    }
  };

  return {
    debug: (message, extra) => emit('debug', message, extra),
    info: (message, extra) => emit('info', message, extra),
    warn: (message, extra) => emit('warn', message, extra),
    error: (message, error, extra) => emit('error', message, extra, error),
    child: (extra) => createLogger({ level, sinks, context: { ...context, ...extra } }),
    flush: async () => {
      await Promise.allSettled(sinks.map((sink) => sink.flush?.()));
    },
  };
}
