import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { size } from 'lodash-es';
import { ContentType, Direction, type DiscoveryEvent, type IngestResult } from '../../domain/events.js';
import type { Logger } from '../../logger/index.js';
import { withStoreErrors } from '../errors.js';
import { DbDriver, type InventoryStore } from '../types.js';
import { mapSqliteError } from './errors.js';
import { SCHEMA_SQL } from './schema.js';

export interface SqliteStoreOptions {
  /** File path, or ":memory:" (tests). */
  url: string;
  log: Logger;
}

const MEMORY = ':memory:';

/** UTC calendar day of an epoch-ms timestamp. */
const utcDay = (ts: number): string => new Date(ts).toISOString().slice(0, 10);

function openDatabase(url: string): Database.Database {
  if (url !== MEMORY) mkdirSync(dirname(url), { recursive: true });
  const db = new Database(url);
  db.pragma('journal_mode = WAL'); // readers don't block the ingest writer
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA_SQL);
  return db;
}

export function createSqliteStore({ url, log }: SqliteStoreOptions): InventoryStore {
  const db = withStoreErrors(mapSqliteError, () => openDatabase(url));

  const insertEvent = db.prepare<[string, string, string, string, number, string, string, number]>(
    // ON CONFLICT DO NOTHING (not INSERT OR IGNORE): only a repeated key is a
    // duplicate. OR IGNORE would also swallow CHECK/NOT NULL violations and
    // silently count bad rows as "duplicates".
    `INSERT INTO events (tenant_id, event_id, user, app_domain, ts, direction, content_type, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, event_id) DO NOTHING`,
  );
  const insertAppUser = db.prepare<[string, string, string, number]>(
    `INSERT INTO app_users (tenant_id, app_domain, user, event_count, last_seen) VALUES (?, ?, ?, 0, ?)
     ON CONFLICT (tenant_id, app_domain, user) DO NOTHING`,
  );
  const bumpAppUser = db.prepare<[number, string, string, string]>(
    `UPDATE app_users SET event_count = event_count + 1, last_seen = MAX(last_seen, ?)
     WHERE tenant_id = ? AND app_domain = ? AND user = ?`,
  );
  const upsertAppStats = db.prepare<[string, string, number, number, number, number, number]>(
    `INSERT INTO app_stats (tenant_id, app_domain, event_count, input_count, file_count, user_count, first_seen, last_seen)
     VALUES (?, ?, 1, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, app_domain) DO UPDATE SET
       event_count = event_count + 1,
       input_count = input_count + excluded.input_count,
       file_count  = file_count + excluded.file_count,
       user_count  = user_count + excluded.user_count,
       first_seen  = MIN(first_seen, excluded.first_seen),
       last_seen   = MAX(last_seen, excluded.last_seen)`,
  );
  const upsertDaily = db.prepare<[string, string, string]>(
    `INSERT INTO app_daily (tenant_id, app_domain, day, event_count) VALUES (?, ?, ?, 1)
     ON CONFLICT (tenant_id, app_domain, day) DO UPDATE SET event_count = event_count + 1`,
  );

  /**
   * One transaction per batch: an event's rollups are updated only if the
   * event row itself was new, so duplicates (including the seed's re-sent
   * ids with a fresh "now" timestamp) never inflate counts or last_seen.
   */
  const ingestTx = db.transaction((events: readonly DiscoveryEvent[]): number => {
    const receivedAt = Date.now();
    let accepted = 0;
    for (const e of events) {
      const inserted = insertEvent.run(
        e.tenantId, e.eventId, e.user, e.appDomain, e.timestamp, e.direction, e.contentType, receivedAt,
      );
      if (inserted.changes === 0) continue; // duplicate event_id
      accepted += 1;

      const isNewUser = insertAppUser.run(e.tenantId, e.appDomain, e.user, e.timestamp).changes;
      bumpAppUser.run(e.timestamp, e.tenantId, e.appDomain, e.user);
      upsertAppStats.run(
        e.tenantId,
        e.appDomain,
        e.direction === Direction.Input ? 1 : 0,
        e.contentType === ContentType.File ? 1 : 0,
        isNewUser,
        e.timestamp,
        e.timestamp,
      );
      upsertDaily.run(e.tenantId, e.appDomain, utcDay(e.timestamp));
    }
    return accepted;
  });

  return {
    driver: DbDriver.Sqlite,

    async ingestEvents(events) {
      const received = size(events);
      log.info({ received }, 'ingest transaction starting');
      const accepted = withStoreErrors(mapSqliteError, () => ingestTx(events));
      const result: IngestResult = { received, accepted, duplicates: received - accepted };
      log.info(result, 'ingest transaction committed');
      return result;
    },

    async ping() {
      withStoreErrors(mapSqliteError, () => db.prepare('SELECT 1').get());
    },

    async close() {
      if (db.open) db.close();
      log.info('store closed');
    },
  };
}
