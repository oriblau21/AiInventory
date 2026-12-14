import type { Server } from 'node:http';
import { createApp } from './app.js';
import { ConfigError, loadConfig, type Env } from './config/index.js';
import { createLoggerFromConfig } from './logger/index.js';

function main(): void {
  let config: Env;
  try {
    config = loadConfig();
  } catch (error) {
    // The logger depends on config, so config errors go straight to stderr.
    process.stderr.write(`${error instanceof ConfigError ? error.message : String(error)}\n`);
    process.exit(1);
  }

  const log = createLoggerFromConfig(config);
  const app = createApp({ config, log });

  const server: Server = app.listen(config.PORT, () => {
    log.info('server listening', {
      port: config.PORT,
      env: config.NODE_ENV,
      dbDriver: config.DB_DRIVER,
    });
  });

  server.on('error', (error) => {
    log.error('server failed to start', error, { port: config.PORT });
    void log.flush().finally(() => process.exit(1));
  });

  let shuttingDown = false;
  const shutdown = (reason: string, exitCode: number): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('shutting down', { reason });
    // Force exit if connections refuse to drain.
    const timer = setTimeout(() => process.exit(exitCode), 5000);
    timer.unref();
    server.close(() => {
      void log.flush().finally(() => process.exit(exitCode));
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));

  // A rejected promise nobody awaited is a bug: log it loudly, keep serving.
  process.on('unhandledRejection', (reason) => {
    log.error('unhandled promise rejection', reason);
  });

  // After an uncaught exception the process state is unknown: log and exit.
  process.on('uncaughtException', (error) => {
    log.error('uncaught exception, exiting', error);
    shutdown('uncaughtException', 1);
  });
}

main();
