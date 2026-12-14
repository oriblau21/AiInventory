import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { includes, isUndefined, map, size, some, values } from 'lodash-es';
import { Verdict, type AppStats, type AppUserStats, type DailyCount } from '../../domain/apps.js';
import { ContentType, Direction, type DiscoveryEvent, type IngestResult } from '../../domain/events.js';
import type { Logger } from '../../logger/index.js';
import { withStoreErrors } from '../errors.js';
import { DbDriver, type InventoryStore } from '../types.js';
import { mapSqliteError } from './errors.js';
import { ADDED_COLUMNS, SCHEMA_SQL } from './schema.js';

export interface SqliteStoreOptions {
  /** File path, or ":memory:" (tests). */
  url: string;
  log: Logger;
}

const MEMORY = ':memory:';

interface AppStatsRow {
  tenant_id: string;
  app_domain: string;
  event_count: number;
  input_count: number;
  file_count: number;
  user_count: number;
  first_seen: number;
  last_seen: number;
  verdict: string;
  verdict_updated_at: number | null;
  violation_count: number;
  violation_last_seen: number | null;
}

const VERDICTS: string[] = values(Verdict);

/** UTC calendar day of an epoch-ms timestamp. */
const utcDay = (ts: number): string => new Date(ts).toISOString().slice(0, 10);

function openDatabase(url: string): Database.Database {
  if (url !== MEMORY) mkdirSync(dirname(url), { recursive: true });
  const db = new Database(url);
  db.pragma('journal_mode = WAL'); // readers don't block the ingest writer
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA_SQL);
  addMissingColumns(db);
  return db;
}

/** Brings a database created by an older version up to the current columns. */
function addMissingColumns(db: Database.Database): void {
  for (const { table, column, sql } of ADDED_COLUMNS) {
    const existing = db.prepare<[], { name: string }>(`SELECT name FROM pragma_table_info('${table}')`).all();
    if (!some(existing, { name: column })) db.exec(sql);
  }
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
       last_seen   = MAX(last_seen, excluded.last_seen),
       -- A blocked app used after the block: a policy violation. Column
       -- references here read the row as it was before this update.
       violation_count = violation_count +
         CASE WHEN verdict = 'blocked' AND excluded.last_seen > verdict_updated_at THEN 1 ELSE 0 END,
       violation_last_seen =
         CASE WHEN verdict = 'blocked' AND excluded.last_seen > verdict_updated_at
              THEN MAX(COALESCE(violation_last_seen, 0), excluded.last_seen)
              ELSE violation_last_seen END`,
  );
  const upsertDaily = db.prepare<[string, string, string]>(
    `INSERT INTO app_daily (tenant_id, app_domain, day, event_count) VALUES (?, ?, ?, 1)
     ON CONFLICT (tenant_id, app_domain, day) DO UPDATE SET event_count = event_count + 1`,
  );

  const APP_COLUMNS = `tenant_id, app_domain, event_count, input_count, file_count, user_count,
    first_seen, last_seen, verdict, verdict_updated_at, violation_count, violation_last_seen`;
  const selectTenants = db.prepare<[], { tenant_id: string }>(
    'SELECT DISTINCT tenant_id FROM app_stats ORDER BY tenant_id',
  );
  const selectApps = db.prepare<[string], AppStatsRow>(`SELECT ${APP_COLUMNS} FROM app_stats WHERE tenant_id = ?`);
  const selectApp = db.prepare<[string, string], AppStatsRow>(
    `SELECT ${APP_COLUMNS} FROM app_stats WHERE tenant_id = ? AND app_domain = ?`,
  );
  const selectTopUsers = db.prepare<[string, string, number], { user: string; event_count: number; last_seen: number }>(
    `SELECT user, event_count, last_seen FROM app_users WHERE tenant_id = ? AND app_domain = ?
     ORDER BY event_count DESC, last_seen DESC, user ASC LIMIT ?`,
  );
  const selectDaily = db.prepare<[string, string, string], { day: string; event_count: number }>(
    `SELECT day, event_count FROM app_daily WHERE tenant_id = ? AND app_domain = ? AND day >= ? ORDER BY day`,
  );
  // verdict_updated_at only moves when the verdict actually changes, and a
  // change starts violations from zero (they count use after the latest block).
  const updateVerdict = db.prepare<[{ verdict: string; at: number; tenantId: string; appDomain: string }]>(
    `UPDATE app_stats SET
       violation_count     = CASE WHEN verdict = @verdict THEN violation_count ELSE 0 END,
       violation_last_seen = CASE WHEN verdict = @verdict THEN violation_last_seen ELSE NULL END,
       verdict_updated_at  = CASE WHEN verdict = @verdict THEN verdict_updated_at ELSE @at END,
       verdict = @verdict
     WHERE tenant_id = @tenantId AND app_domain = @appDomain`,
  );

  /** Defensive: an unexpected stored verdict reads as unreviewed (and is logged) rather than crashing. */
  const toAppStats = (row: AppStatsRow): AppStats => {
    let verdict = row.verdict as Verdict;
    if (!includes(VERDICTS, row.verdict)) {
      log.warn({ appDomain: row.app_domain, verdict: row.verdict }, 'unknown stored verdict, treating as unreviewed');
      verdict = Verdict.Unreviewed;
    }
    return {
      tenantId: row.tenant_id,
      appDomain: row.app_domain,
      eventCount: row.event_count,
      inputCount: row.input_count,
      fileCount: row.file_count,
      userCount: row.user_count,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
      verdict,
      verdictUpdatedAt: row.verdict_updated_at,
      violationCount: row.violation_count,
      violationLastSeen: row.violation_last_seen,
    };
  };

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
        e.tenantId,
        e.eventId,
        e.user,
        e.appDomain,
        e.timestamp,
        e.direction,
        e.contentType,
        receivedAt,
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

  /**
   * better-sqlite3 is synchronous; the store interface is async so network
   * databases fit. Each call runs through the driver's error mapper and
   * turns a thrown error into a rejected promise.
   */
  const run = <T>(operation: () => T): Promise<T> =>
    new Promise<T>((resolve) => resolve(withStoreErrors(mapSqliteError, operation)));

  return {
    driver: DbDriver.Sqlite,

    ingestEvents: (events) =>
      run(() => {
        const received = size(events);
        log.info({ received }, 'ingest transaction starting');
        const accepted = ingestTx(events);
        const result: IngestResult = { received, accepted, duplicates: received - accepted };
        log.info(result, 'ingest transaction committed');
        return result;
      }),

    listTenants: () => run(() => map(selectTenants.all(), 'tenant_id')),

    listApps: (tenantId) => run(() => map(selectApps.all(tenantId), toAppStats)),

    topUsers: (tenantId, appDomain, limit) =>
      run(() =>
        map(selectTopUsers.all(tenantId, appDomain, limit), (r): AppUserStats => ({
          user: r.user,
          eventCount: r.event_count,
          lastSeen: r.last_seen,
        })),
      ),

    dailyCounts: (tenantId, appDomain, fromDay) =>
      run(() =>
        map(selectDaily.all(tenantId, appDomain, fromDay), (r): DailyCount => ({
          day: r.day,
          eventCount: r.event_count,
        })),
      ),

    setVerdict: (tenantId, appDomain, verdict, at) =>
      run(() => {
        log.info({ tenantId, appDomain, verdict }, 'verdict update starting');
        const { changes } = updateVerdict.run({ verdict, at, tenantId, appDomain });
        const row = changes === 0 ? undefined : selectApp.get(tenantId, appDomain);
        return isUndefined(row) ? null : toAppStats(row);
      }),

    ping: () =>
      run(() => {
        db.prepare('SELECT 1').get();
      }),

    close: () =>
      run(() => {
        if (db.open) db.close();
        log.info('store closed');
      }),
  };
}
