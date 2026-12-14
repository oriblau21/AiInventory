import type { LogEntry, LogSink } from '../types.js';

export type ConsoleFormat = 'json' | 'pretty';

const COLORS: Record<LogEntry['level'], string> = {
  debug: '\x1b[90m',
  info: '\x1b[36m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
};
const RESET = '\x1b[0m';

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return '"[unserializable]"';
  }
}

/** JSON lines for machines (production), colored one-liners for humans (dev). */
export function consoleSink(format: ConsoleFormat = 'pretty'): LogSink {
  return {
    name: 'console',
    write(entry) {
      const stream = entry.level === 'error' || entry.level === 'warn' ? process.stderr : process.stdout;
      if (format === 'json') {
        stream.write(`${safeStringify(entry)}\n`);
        return;
      }
      const ctx = Object.keys(entry.context).length > 0 ? ` ${safeStringify(entry.context)}` : '';
      const err = entry.error ? `\n  ${entry.error.stack ?? `${entry.error.name}: ${entry.error.message}`}` : '';
      stream.write(
        `${entry.timestamp} ${COLORS[entry.level]}${entry.level.toUpperCase().padEnd(5)}${RESET} ${entry.message}${ctx}${err}\n`,
      );
    },
  };
}
