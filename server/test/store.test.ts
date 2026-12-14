import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContentType, Direction, type DiscoveryEvent } from '../src/domain/events.js';
import { createSqliteStore } from '../src/store/sqlite/sqliteStore.js';
import { makeTestStore, silentLog } from './helpers.js';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 12); // 2026-12-01 12:00 UTC

let n = 0;
const ev = (overrides: Partial<DiscoveryEvent> = {}): DiscoveryEvent => ({
  eventId: `e${(n += 1)}`,
  tenantId: 'acme-corp',
  user: 'alice@acme.com',
  appDomain: 'chatgpt.com',
  timestamp: T0,
  direction: Direction.Input,
  contentType: ContentType.Text,
  ...overrides,
});

let ctx: ReturnType<typeof makeTestStore>;
beforeEach(() => {
  ctx = makeTestStore();
});
afterEach(async () => {
  await ctx.cleanup();
});

const q = <T>(sql: string, ...params: unknown[]): T =>
  ctx
    .inspect()
    .prepare(sql)
    .get(...params) as T;
const all = <T>(sql: string, ...params: unknown[]): T[] =>
  ctx
    .inspect()
    .prepare(sql)
    .all(...params) as T[];

describe('SQLite store: aggregate on write', () => {
  it('maintains app_stats counts, distinct users and first/last seen', async () => {
    await ctx.store.ingestEvents([
      ev({ timestamp: T0 }),
      ev({ timestamp: T0 + DAY, direction: Direction.Output }),
      ev({ timestamp: T0 - DAY, user: 'bob@acme.com', contentType: ContentType.File }),
    ]);
    expect(q('SELECT * FROM app_stats WHERE app_domain = ?', 'chatgpt.com')).toMatchObject({
      event_count: 3,
      input_count: 2,
      file_count: 1,
      user_count: 2,
      first_seen: T0 - DAY,
      last_seen: T0 + DAY,
      verdict: 'unreviewed',
    });
  });

  it('maintains per-user counts', async () => {
    await ctx.store.ingestEvents([ev(), ev(), ev({ user: 'bob@acme.com' })]);
    expect(all('SELECT user, event_count FROM app_users ORDER BY user')).toEqual([
      { user: 'alice@acme.com', event_count: 2 },
      { user: 'bob@acme.com', event_count: 1 },
    ]);
  });

  it('buckets daily counts by UTC day', async () => {
    const lateNight = Date.UTC(2026, 11, 1, 23, 59);
    const justAfterMidnight = Date.UTC(2026, 11, 2, 0, 1);
    await ctx.store.ingestEvents([ev({ timestamp: lateNight }), ev({ timestamp: justAfterMidnight })]);
    expect(all('SELECT day, event_count FROM app_daily ORDER BY day')).toEqual([
      { day: '2026-12-01', event_count: 1 },
      { day: '2026-12-02', event_count: 1 },
    ]);
  });

  it('keeps rollups in sync with raw events (sums match)', async () => {
    await ctx.store.ingestEvents([ev(), ev({ appDomain: 'claude.ai' }), ev({ user: 'bob@acme.com' })]);
    const sums = q<{ e: number; s: number; u: number; d: number }>(
      `SELECT (SELECT COUNT(*) FROM events) e, (SELECT SUM(event_count) FROM app_stats) s,
              (SELECT SUM(event_count) FROM app_users) u, (SELECT SUM(event_count) FROM app_daily) d`,
    );
    expect(sums).toEqual({ e: 3, s: 3, u: 3, d: 3 });
  });

  it('does not touch rollups for duplicates', async () => {
    const e = ev({ timestamp: T0 });
    await ctx.store.ingestEvents([e]);
    const result = await ctx.store.ingestEvents([{ ...e, timestamp: T0 + 30 * DAY }]);
    expect(result).toEqual({ received: 1, accepted: 0, duplicates: 1 });
    expect(q('SELECT event_count, last_seen FROM app_stats')).toEqual({ event_count: 1, last_seen: T0 });
  });

  it('keeps tenants isolated', async () => {
    await ctx.store.ingestEvents([ev({ tenantId: 'acme-corp' }), ev({ tenantId: 'initech' })]);
    expect(all('SELECT tenant_id, event_count FROM app_stats ORDER BY tenant_id')).toEqual([
      { tenant_id: 'acme-corp', event_count: 1 },
      { tenant_id: 'initech', event_count: 1 },
    ]);
  });

  it('rolls back the whole batch when one event fails mid-transaction', async () => {
    const bad = ev({ direction: 'sideways' as Direction }); // bypasses validation, hits the CHECK constraint
    await expect(ctx.store.ingestEvents([ev(), bad])).rejects.toThrow();
    expect(q('SELECT COUNT(*) n FROM events')).toEqual({ n: 0 });
    expect(q('SELECT COUNT(*) n FROM app_stats')).toEqual({ n: 0 });
  });

  it('persists across restarts', async () => {
    await ctx.store.ingestEvents([ev(), ev()]);
    const reopened = createSqliteStore({ url: ctx.dbPath, log: silentLog });
    const result = await reopened.ingestEvents([ev()]);
    await reopened.close();
    expect(result.accepted).toBe(1);
    expect(q('SELECT event_count FROM app_stats')).toEqual({ event_count: 3 });
  });
});
