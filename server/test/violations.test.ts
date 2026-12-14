import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSqliteStore } from '../src/store/sqlite/sqliteStore.js';
import { hoursAgo, makeTestApp, rawEvent, silentLog } from './helpers.js';

let ctx: ReturnType<typeof makeTestApp>;
beforeEach(() => {
  ctx = makeTestApp();
});
afterEach(async () => {
  await ctx.cleanup();
});

const TENANT = 'acme-corp';
const ingest = async (events: Array<Record<string, unknown>>) => {
  const res = await request(ctx.app).post('/events').set('X-Tenant-Id', TENANT).send(events);
  expect(res.status).toBe(200);
  return res.body as { accepted: number; duplicates: number };
};
const get = (path: string) => request(ctx.app).get(path).set('X-Tenant-Id', TENANT);
const setVerdict = (domain: string, verdict: string) =>
  request(ctx.app).patch(`/apps/${domain}`).set('X-Tenant-Id', TENANT).send({ verdict });
const inAMoment = (seconds = 1) => new Date(Date.now() + seconds * 1000).toISOString();
const violation = async (domain: string) => (await get(`/apps/${domain}`)).body.violation as unknown;

beforeEach(async () => {
  await ingest([
    rawEvent({ app_domain: 'nova-ai-chat.xyz', user: 'dave@acme.com', timestamp: hoursAgo(5) }),
    rawEvent({ app_domain: 'chatgpt.com', user: 'alice@acme.com', timestamp: hoursAgo(5) }),
  ]);
});

describe('policy violations (blocked but still used)', () => {
  it('has no violation for an app that is not blocked, even with new use', async () => {
    await ingest([rawEvent({ app_domain: 'nova-ai-chat.xyz', timestamp: inAMoment() })]);
    expect(await violation('nova-ai-chat.xyz')).toBeNull();
    await setVerdict('chatgpt.com', 'allowed');
    await ingest([rawEvent({ app_domain: 'chatgpt.com', timestamp: inAMoment() })]);
    expect(await violation('chatgpt.com')).toBeNull();
  });

  it('has no violation right after blocking', async () => {
    await setVerdict('nova-ai-chat.xyz', 'blocked');
    expect(await violation('nova-ai-chat.xyz')).toBeNull();
  });

  it('counts events timestamped after the block, with block time and latest use', async () => {
    const blocked = await setVerdict('nova-ai-chat.xyz', 'blocked');
    const later = inAMoment(30);
    await ingest([
      rawEvent({ app_domain: 'nova-ai-chat.xyz', user: 'dave@acme.com', timestamp: inAMoment(10) }),
      rawEvent({ app_domain: 'nova-ai-chat.xyz', user: 'erin@acme.com', timestamp: later }),
    ]);
    expect(await violation('nova-ai-chat.xyz')).toEqual({
      events: 2,
      blockedAt: blocked.body.verdictUpdatedAt,
      lastSeen: later,
    });
  });

  it('ignores events from before the block that arrive late', async () => {
    await setVerdict('nova-ai-chat.xyz', 'blocked');
    await ingest([rawEvent({ app_domain: 'nova-ai-chat.xyz', timestamp: hoursAgo(1) })]);
    expect(await violation('nova-ai-chat.xyz')).toBeNull();
  });

  it('does not count a re-sent (duplicate) event twice', async () => {
    await setVerdict('nova-ai-chat.xyz', 'blocked');
    const event = rawEvent({ app_domain: 'nova-ai-chat.xyz', timestamp: inAMoment() });
    await ingest([event]);
    expect(await ingest([event])).toMatchObject({ accepted: 0, duplicates: 1 });
    expect(await violation('nova-ai-chat.xyz')).toMatchObject({ events: 1 });
  });

  it('keeps the count when blocked again, and starts over after any verdict change', async () => {
    await setVerdict('nova-ai-chat.xyz', 'blocked');
    await ingest([rawEvent({ app_domain: 'nova-ai-chat.xyz', timestamp: inAMoment() })]);
    await setVerdict('nova-ai-chat.xyz', 'blocked'); // same verdict: nothing changes
    expect(await violation('nova-ai-chat.xyz')).toMatchObject({ events: 1 });

    const unblocked = await setVerdict('nova-ai-chat.xyz', 'unreviewed');
    expect(unblocked.body.violation).toBeNull();
    await setVerdict('nova-ai-chat.xyz', 'blocked');
    expect(await violation('nova-ai-chat.xyz')).toBeNull();
  });

  it('filters the inventory by violation', async () => {
    await setVerdict('nova-ai-chat.xyz', 'blocked');
    await ingest([rawEvent({ app_domain: 'nova-ai-chat.xyz', timestamp: inAMoment() })]);
    const only = await get('/apps?violation=true');
    expect(only.body.items.map((a: { domain: string }) => a.domain)).toEqual(['nova-ai-chat.xyz']);
    const rest = await get('/apps?violation=false');
    expect(rest.body.items.map((a: { domain: string }) => a.domain)).toEqual(['chatgpt.com']);
    expect((await get('/apps?violation=')).body.total).toBe(2);
    expect((await get('/apps?violation=TRUE')).body.total).toBe(1);
  });

  it('rejects an unknown violation filter value with 400', async () => {
    const res = await get('/apps?violation=maybe');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_QUERY');
  });
});

describe('database created by an older version', () => {
  it('gets the violation columns on startup and keeps its data', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inventory-old-'));
    const dbPath = join(dir, 'old.db');
    const old = new Database(dbPath);
    old.exec(`CREATE TABLE app_stats (
      tenant_id TEXT NOT NULL, app_domain TEXT NOT NULL,
      event_count INTEGER NOT NULL DEFAULT 0, input_count INTEGER NOT NULL DEFAULT 0,
      file_count INTEGER NOT NULL DEFAULT 0, user_count INTEGER NOT NULL DEFAULT 0,
      first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL,
      verdict TEXT NOT NULL DEFAULT 'unreviewed', verdict_updated_at INTEGER,
      PRIMARY KEY (tenant_id, app_domain)) WITHOUT ROWID;
      INSERT INTO app_stats (tenant_id, app_domain, event_count, first_seen, last_seen)
      VALUES ('acme-corp', 'claude.ai', 7, 1, 2);`);
    old.close();

    const store = createSqliteStore({ url: dbPath, log: silentLog });
    const [app] = await store.listApps('acme-corp');
    expect(app).toMatchObject({ appDomain: 'claude.ai', eventCount: 7, violationCount: 0, violationLastSeen: null });
    await store.close();
    // Opening again is a no-op (columns already there).
    const again = createSqliteStore({ url: dbPath, log: silentLog });
    expect(await again.listApps('acme-corp')).toHaveLength(1);
    await again.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
