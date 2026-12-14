import { toString } from 'lodash-es';
import type { Server } from 'node:http';
import { createApp } from './app.js';
import { ConfigError, loadConfig, type Env } from './config/index.js';
import { createLoggerFromConfig } from './logger/index.js';
import { createStore, type InventoryStore } from './store/index.js';

function main(): void {
  let config: Env;
  try {
    config = loadConfig();
  } catch (error) {
    // The logger depends on config, so config errors go straight to stderr.
    process.stderr.write(`${error instanceof ConfigError ? error.message : toString(error)}\n`);
    process.exit(1);
  }

  const log = createLoggerFromConfig(config);

  let store: InventoryStore;
  try {
    store = createStore(config, log);
  } catch (error) {
    log.error({ err: error, dbDriver: config.DB_DRIVER }, 'could not open the store');
    log.flush(() => process.exit(1));
    return;
  }

  const app = createApp({ config, log, store });

  const server: Server = app.listen(config.PORT, () => {
    log.info({ port: config.PORT, env: config.NODE_ENV, dbDriver: config.DB_DRIVER }, 'server listening');
  });

  server.on('error', (error) => {
    log.error({ err: error, port: config.PORT }, 'server failed to start');
    log.flush(() => process.exit(1));
  });

  let shuttingDown = false;
  const shutdown = (reason: string, exitCode: number): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ reason }, 'shutting down');
    // Force exit if connections refuse to drain.
    const timer = setTimeout(() => process.exit(exitCode), 5000);
    timer.unref();
    server.close(() => {
      void store
        .close()
        .catch((error: unknown) => log.error({ err: error }, 'failed to close the store'))
        .finally(() => log.flush(() => process.exit(exitCode)));
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));

  // A rejected promise nobody awaited is a bug: log it loudly, keep serving.
  process.on('unhandledRejection', (reason) => {
    log.error({ err: reason }, 'unhandled promise rejection');
  });

  // After an uncaught exception the process state is unknown: log and exit.
  process.on('uncaughtException', (error) => {
    log.error({ err: error }, 'uncaught exception, exiting');
    shutdown('uncaughtException', 1);
  });
}

main();
