import type { LogSink } from '../types';

export function consoleSink(): LogSink {
  return {
    name: 'console',
    write(entry) {
      const args: unknown[] = [`[${entry.level}] ${entry.message}`];
      if (Object.keys(entry.context).length > 0) args.push(entry.context);
      if (entry.error) args.push(entry.error);
      switch (entry.level) {
        case 'debug':
          console.debug(...args);
          break;
        case 'info':
          console.info(...args);
          break;
        case 'warn':
          console.warn(...args);
          break;
        case 'error':
          console.error(...args);
          break;
      }
    },
  };
}
