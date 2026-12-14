import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { pino } from 'pino';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/index.js';
import { createSqliteStore } from '../src/store/sqlite/sqliteStore.js';
import type { InventoryStore } from '../src/store/index.js';

export const silentLog = pino({ level: 'silent' });

/** A store backed by a temp SQLite file, plus a read-only handle to inspect it. */
export function makeTestStore(): {
  store: InventoryStore;
  dbPath: string;
  inspect: () => Database.Database;
  cleanup: () => Promise<void>;
} {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-test-'));
  const dbPath = join(dir, 'test.db');
  const store = createSqliteStore({ url: dbPath, log: silentLog });
  const handles: Database.Database[] = [];
  return {
    store,
    dbPath,
    inspect: () => {
      const db = new Database(dbPath, { readonly: true });
      handles.push(db);
      return db;
    },
    cleanup: async () => {
      for (const db of handles) db.close();
      await store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function makeTestApp() {
  const ctx = makeTestStore();
  const config = parseEnv({ NODE_ENV: 'test', DB_URL: ctx.dbPath });
  const app = createApp({ config, log: silentLog, store: ctx.store });
  return { app, ...ctx };
}

let counter = 0;
const HOUR = 60 * 60 * 1000;

/** A valid wire-format event; override any field. */
export function rawEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  counter += 1;
  return {
    event_id: `evt-${counter}-${Date.now()}`,
    tenant_id: 'acme-corp',
    user: 'alice@acme.com',
    app_domain: 'chatgpt.com',
    timestamp: new Date(Date.now() - HOUR).toISOString(),
    direction: 'input',
    content_type: 'text',
    ...overrides,
  };
}

export const hoursAgo = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString();
