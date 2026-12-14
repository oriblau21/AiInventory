import type { Env } from '../config/index.js';
import type { Logger } from '../logger/index.js';
import { createSqliteStore } from './sqlite/sqliteStore.js';
import { DbDriver, type InventoryStore } from './types.js';

export { DbDriver } from './types.js';
export type { InventoryStore } from './types.js';

type StoreFactory = (config: Env, log: Logger) => InventoryStore;

/**
 * DB_DRIVER → store implementation. A full Record, so adding a DbDriver
 * value fails to compile until its factory is registered here.
 */
const storeFactories: Record<DbDriver, StoreFactory> = {
  [DbDriver.Sqlite]: (config, log) => createSqliteStore({ url: config.DB_URL, log }),
};

export function createStore(config: Env, log: Logger): InventoryStore {
  const storeLog = log.child({ component: 'store', driver: config.DB_DRIVER });
  storeLog.info({ url: config.DB_URL }, 'opening store');
  return storeFactories[config.DB_DRIVER](config, storeLog);
}
