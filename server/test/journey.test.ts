/**
 * The product's main flow end to end, through the HTTP API, on one database:
 * ingest → inventory → detail → verdicts change risk → violation → restart.
 * The other suites cover each step's edge cases; this one checks they fit.
 */
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/index.js';
import { createSqliteStore } from '../src/store/sqlite/sqliteStore.js';
import { hoursAgo, makeTestApp, rawEvent } from './helpers.js';

let ctx: ReturnType<typeof makeTestApp>;
beforeEach(() => {
  ctx = makeTestApp();
});
afterEach(async () => {
  await ctx.cleanup();
});

const TENANT = 'acme-corp';

describe('main flow', () => {
  it('discovers apps, ranks them, explains, reviews, flags violations and survives a restart', async () => {
    const api = () => request(ctx.app);
    const events = [
      ...Array.from({ length: 6 }, (_, i) => rawEvent({ app_domain: 'chatgpt.com', user: `u${i}@acme.com` })),
      rawEvent({ app_domain: 'claude.ai', user: 'u1@acme.com', content_type: 'file' }),
      rawEvent({ app_domain: 'claude.ai', user: 'u2@acme.com', timestamp: hoursAgo(30) }),
      rawEvent({ app_domain: 'nova-ai-chat.xyz', user: 'u3@acme.com', direction: 'output' }),
    ];

    // 1. Ingest, including a re-sent batch (idempotent).
    const first = await api().post('/events').set('X-Tenant-Id', TENANT).send(events);
    expect(first.body).toMatchObject({ received: 9, accepted: 9, duplicates: 0 });
    const again = await api().post('/events').set('X-Tenant-Id', TENANT).send(events);
    expect(again.body).toMatchObject({ accepted: 0, duplicates: 9 });

    // 2. Tenants and the inventory, riskiest first.
    expect((await api().get('/tenants')).body).toEqual({ tenants: [TENANT] });
    const list = await api().get('/apps').set('X-Tenant-Id', TENANT);
    expect(list.body.items.map((a: { domain: string }) => a.domain)).toEqual([
      'chatgpt.com',
      'claude.ai',
      'nova-ai-chat.xyz',
    ]);
    expect(list.body.items[2].risk).toMatchObject({ level: 'medium', knownVendor: false }); // catalog floor

    // 3. Detail: aggregates, explanation, top users, 30-day chart.
    const detail = await api().get('/apps/claude.ai').set('X-Tenant-Id', TENANT);
    expect(detail.body).toMatchObject({ events: 2, users: 2, inputEvents: 2, fileEvents: 1 });
    expect(detail.body.risk.steps).toHaveLength(3);
    expect(detail.body.topUsers).toHaveLength(2);
    expect(detail.body.daily).toHaveLength(30);

    // 4. Allow → risk 0; block another → violation once it's used again.
    const allowed = await api().patch('/apps/chatgpt.com').set('X-Tenant-Id', TENANT).send({ verdict: 'allowed' });
    expect(allowed.body.risk).toMatchObject({ score: 0, level: 'low' });
    await api().patch('/apps/nova-ai-chat.xyz').set('X-Tenant-Id', TENANT).send({ verdict: 'blocked' });
    const fresh = rawEvent({ app_domain: 'nova-ai-chat.xyz', timestamp: new Date(Date.now() + 1000).toISOString() });
    await api().post('/events').set('X-Tenant-Id', TENANT).send([fresh]);
    const violations = await api().get('/apps?violation=true').set('X-Tenant-Id', TENANT);
    expect(violations.body.items).toHaveLength(1);
    expect(violations.body.items[0]).toMatchObject({ domain: 'nova-ai-chat.xyz', violation: { events: 1 } });

    // 5. Restart: a new store and app on the same file see the same state.
    const before = (await api().get('/apps').set('X-Tenant-Id', TENANT)).body;
    await ctx.store.close();
    const store = createSqliteStore({ url: ctx.dbPath, log: pino({ level: 'silent' }) });
    const restarted = createApp({
      config: parseEnv({ NODE_ENV: 'test', DB_URL: ctx.dbPath }),
      log: pino({ level: 'silent' }),
      store,
    });
    const after = (await request(restarted).get('/apps').set('X-Tenant-Id', TENANT)).body;
    expect(after).toEqual(before);
    await store.close();
  });
});
