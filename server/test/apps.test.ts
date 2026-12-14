import { map, sumBy, times } from 'lodash-es';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hoursAgo, makeTestApp, rawEvent } from './helpers.js';

let ctx: ReturnType<typeof makeTestApp>;
beforeEach(() => {
  ctx = makeTestApp();
});
afterEach(async () => {
  await ctx.cleanup();
});

const TENANT = 'acme-corp';
const ingest = async (events: Array<Record<string, unknown>>, tenant = TENANT) => {
  const res = await request(ctx.app).post('/events').set('X-Tenant-Id', tenant).send(events);
  expect(res.status).toBe(200);
};
const get = (path: string, tenant: string | null = TENANT) => {
  const req = request(ctx.app).get(path);
  return tenant === null ? req : req.set('X-Tenant-Id', tenant);
};
const patch = (path: string, body: unknown, tenant: string | null = TENANT) => {
  const req = request(ctx.app).patch(path);
  if (tenant !== null) req.set('X-Tenant-Id', tenant);
  return req.send(body as object);
};
const domains = (res: request.Response): string[] => map(res.body.items, 'domain');

/** chatgpt: 3 events / 2 users; claude: 2 / 1 (1 file); nova-ai-chat.xyz: 1 / 1; cursor: 4 / 4. */
async function seedBasic(): Promise<void> {
  await ingest([
    rawEvent({ app_domain: 'chatgpt.com', user: 'alice@acme.com', timestamp: hoursAgo(24 * 10) }),
    rawEvent({ app_domain: 'chatgpt.com', user: 'alice@acme.com', timestamp: hoursAgo(2) }),
    rawEvent({ app_domain: 'chatgpt.com', user: 'bob@acme.com', direction: 'output', timestamp: hoursAgo(5) }),
    rawEvent({ app_domain: 'claude.ai', user: 'carol@acme.com', content_type: 'file' }),
    rawEvent({ app_domain: 'claude.ai', user: 'carol@acme.com' }),
    rawEvent({ app_domain: 'nova-ai-chat.xyz', user: 'dave@acme.com' }),
    ...times(4, (i) => rawEvent({ app_domain: 'cursor.sh', user: `dev${i}@acme.com`, timestamp: hoursAgo(24 * 40) })),
  ]);
}

describe('GET /apps', () => {
  it('returns an empty page for a tenant with no data', async () => {
    const res = await get('/apps');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], page: 1, pageSize: 25, total: 0, totalPages: 0 });
  });

  it('requires the tenant header', async () => {
    const res = await get('/apps', null);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_TENANT');
  });

  it('returns one row per app with aggregates and risk', async () => {
    await seedBasic();
    const res = await get('/apps');
    expect(res.body.total).toBe(4);
    const chatgpt = res.body.items.find((a: { domain: string }) => a.domain === 'chatgpt.com');
    expect(chatgpt).toMatchObject({
      events: 3,
      users: 2,
      inputEvents: 2,
      fileEvents: 0,
      verdict: 'unreviewed',
      verdictUpdatedAt: null,
    });
    expect(Date.parse(chatgpt.lastSeen)).toBeGreaterThan(Date.parse(chatgpt.firstSeen));
    expect(chatgpt.risk).toEqual({
      score: expect.any(Number),
      level: expect.any(String),
      inputEvents: 2,
      knownVendor: true,
      reason: expect.stringContaining('2 events sent data'),
      steps: expect.any(Array),
    });
  });

  it('explains the detail score step by step', async () => {
    await seedBasic();
    await patch('/apps/nova-ai-chat.xyz', { verdict: 'blocked' });
    const res = await get('/apps/nova-ai-chat.xyz');
    expect(res.body.risk.steps).toEqual([
      { id: 'exposure', applied: true, score: 0, detail: expect.stringContaining('exposure 0 of 100') },
      { id: 'catalogFloor', applied: true, score: 34, detail: expect.stringContaining('raised to 34') },
      { id: 'allowedOverride', applied: false, score: 34, detail: 'Verdict is blocked: no change' },
    ]);
  });

  it('raises an app missing from the catalog to at least medium', async () => {
    await seedBasic();
    const nova = (await get('/apps?search=nova')).body.items[0];
    // nova has the fewest input events (exposure 0), the catalog floor lifts it
    expect(nova.risk).toMatchObject({ score: 34, level: 'medium', inputEvents: 1, knownVendor: false });
    expect(nova.risk.reason).toContain('Unknown vendor');
  });

  it('returns exactly the agreed row fields', async () => {
    await seedBasic();
    const res = await get('/apps?search=nova');
    expect(Object.keys(res.body.items[0]).sort()).toEqual([
      'domain',
      'events',
      'fileEvents',
      'firstSeen',
      'inputEvents',
      'lastSeen',
      'risk',
      'users',
      'verdict',
      'verdictUpdatedAt',
      'violation',
    ]);
  });

  it('keeps tenants isolated', async () => {
    await seedBasic();
    await ingest([rawEvent({ tenant_id: 'initech', app_domain: 'poe.com' })], 'initech');
    expect(domains(await get('/apps', 'initech'))).toEqual(['poe.com']);
    expect(domains(await get('/apps'))).not.toContain('poe.com');
  });

  describe('sorting', () => {
    it('defaults to risk, highest first', async () => {
      await seedBasic();
      const res = await get('/apps');
      const scores = map(res.body.items, 'risk.score');
      expect(scores).toEqual([...scores].sort((a, b) => b - a));
      // input events: cursor 4, chatgpt 2, claude 2, nova 1 (ties broken by domain)
      expect(domains(res)).toEqual(['cursor.sh', 'chatgpt.com', 'claude.ai', 'nova-ai-chat.xyz']);
    });

    it.each([
      ['events', ['cursor.sh', 'chatgpt.com', 'claude.ai', 'nova-ai-chat.xyz']],
      ['users', ['cursor.sh', 'chatgpt.com', 'claude.ai', 'nova-ai-chat.xyz']],
      ['domain', ['chatgpt.com', 'claude.ai', 'cursor.sh', 'nova-ai-chat.xyz']],
    ])('sorts by %s (ties broken by domain)', async (sort, expected) => {
      await seedBasic();
      expect(domains(await get(`/apps?sort=${sort}`))).toEqual(expected);
    });

    it('sorts by lastSeen and firstSeen', async () => {
      await seedBasic();
      expect(domains(await get('/apps?sort=lastSeen'))[3]).toBe('cursor.sh');
      expect(domains(await get('/apps?sort=firstSeen&order=asc'))[0]).toBe('cursor.sh');
    });

    it('honours an explicit order (case-insensitive)', async () => {
      await seedBasic();
      expect(domains(await get('/apps?sort=domain&order=DESC'))[0]).toBe('nova-ai-chat.xyz');
      expect(domains(await get('/apps?sort=events&order=asc'))[0]).toBe('nova-ai-chat.xyz');
    });
  });

  describe('filters', () => {
    beforeEach(async () => {
      await seedBasic();
      await patch('/apps/claude.ai', { verdict: 'allowed' });
      await patch('/apps/nova-ai-chat.xyz', { verdict: 'blocked' });
    });

    it('filters by one verdict', async () => {
      expect(domains(await get('/apps?verdict=blocked'))).toEqual(['nova-ai-chat.xyz']);
    });

    it('filters by several verdicts, comma separated or repeated', async () => {
      const comma = await get('/apps?verdict=allowed,blocked&sort=domain');
      const repeated = await get('/apps?verdict=allowed&verdict=blocked&sort=domain');
      expect(domains(comma)).toEqual(['claude.ai', 'nova-ai-chat.xyz']);
      expect(domains(repeated)).toEqual(domains(comma));
    });

    it('treats an empty filter value as no filter', async () => {
      expect((await get('/apps?verdict=&risk=&search=')).body.total).toBe(4);
      expect((await get('/apps?verdict=,')).body.total).toBe(4);
    });

    it('filters by risk level', async () => {
      const all = await get('/apps');
      for (const level of ['low', 'medium', 'high']) {
        const res = await get(`/apps?risk=${level}`);
        for (const app of res.body.items) expect(app.risk.level).toBe(level);
        expect(res.body.total).toBe(
          all.body.items.filter((a: { risk: { level: string } }) => a.risk.level === level).length,
        );
      }
    });

    it('searches the domain, case-insensitively and trimmed', async () => {
      expect(domains(await get('/apps?search=CURSOR'))).toEqual(['cursor.sh']);
      expect(domains(await get('/apps?search=%20gpt%20'))).toEqual(['chatgpt.com']);
      expect(domains(await get('/apps?search=.ai&sort=domain'))).toEqual(['claude.ai']);
    });

    it('combines filters with AND', async () => {
      expect(domains(await get('/apps?verdict=unreviewed&search=c&sort=domain'))).toEqual(['chatgpt.com', 'cursor.sh']);
    });

    it('returns an empty list when nothing matches', async () => {
      const res = await get('/apps?search=does-not-exist');
      expect(res.body).toMatchObject({ items: [], total: 0, totalPages: 0 });
    });

    it('ignores unknown query parameters', async () => {
      expect((await get('/apps?foo=bar')).status).toBe(200);
    });
  });

  describe('pagination', () => {
    it('slices by page and pageSize and reports totals', async () => {
      await seedBasic();
      const page1 = await get('/apps?sort=domain&pageSize=3');
      const page2 = await get('/apps?sort=domain&pageSize=3&page=2');
      expect(domains(page1)).toEqual(['chatgpt.com', 'claude.ai', 'cursor.sh']);
      expect(domains(page2)).toEqual(['nova-ai-chat.xyz']);
      expect(page2.body).toMatchObject({ page: 2, pageSize: 3, total: 4, totalPages: 2 });
    });

    it('returns an empty page (not an error) past the end', async () => {
      await seedBasic();
      const res = await get('/apps?page=99');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ items: [], page: 99, total: 4 });
    });

    it('accepts the max page size of 100', async () => {
      expect((await get('/apps?pageSize=100')).status).toBe(200);
    });
  });

  describe('invalid query values return 400 INVALID_QUERY', () => {
    it.each([
      'verdict=maybe',
      'verdict=allowed,maybe',
      'risk=extreme',
      'sort=popularity',
      'order=sideways',
      'page=0',
      'page=-1',
      'page=abc',
      'page=1.5',
      'pageSize=0',
      'pageSize=101',
      'pageSize=ten',
      `search=${'x'.repeat(201)}`,
    ])('%s', async (qs) => {
      const res = await get(`/apps?${qs}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_QUERY');
      expect(res.body.error.details[0].path).toBeTruthy();
    });
  });
});

describe('GET /apps/:domain', () => {
  it('returns aggregates, risk breakdown, top users and a 30-day chart', async () => {
    await seedBasic();
    const res = await get('/apps/chatgpt.com');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ domain: 'chatgpt.com', events: 3, users: 2 });
    expect(res.body.topUsers).toEqual([
      { user: 'alice@acme.com', events: 2, lastSeen: expect.any(String) },
      { user: 'bob@acme.com', events: 1, lastSeen: expect.any(String) },
    ]);
    // risk is relative to the tenant: chatgpt (2 inputs) ties claude, above nova (1), below cursor (4)
    expect(res.body.risk).toMatchObject({ score: 50, level: 'medium', inputEvents: 2 });
  });

  it('returns exactly 30 zero-filled days ending today, oldest first', async () => {
    await seedBasic();
    const { daily } = (await get('/apps/chatgpt.com')).body;
    expect(daily).toHaveLength(30);
    expect(daily[29].day).toBe(new Date().toISOString().slice(0, 10));
    expect(map(daily, 'day')).toEqual([...map(daily, 'day')].sort());
    expect(sumBy(daily, 'events')).toBe(3);
    expect(daily.filter((d: { events: number }) => d.events === 0).length).toBeGreaterThanOrEqual(27);
  });

  it('leaves events older than 30 days out of the chart but in the totals', async () => {
    await seedBasic();
    const res = await get('/apps/cursor.sh');
    expect(res.body.events).toBe(4);
    expect(sumBy(res.body.daily, 'events')).toBe(0);
  });

  it('caps top users at 10, heaviest first', async () => {
    await ingest(times(12, (i) => rawEvent({ user: `u${i}@acme.com` })));
    await ingest(times(3, () => rawEvent({ user: 'heavy@acme.com' })));
    const { topUsers } = (await get('/apps/chatgpt.com')).body;
    expect(topUsers).toHaveLength(10);
    expect(topUsers[0]).toMatchObject({ user: 'heavy@acme.com', events: 3 });
  });

  it('normalizes the domain in the path', async () => {
    await seedBasic();
    expect((await get('/apps/WWW.ChatGPT.com')).body.domain).toBe('chatgpt.com');
  });

  it('returns 404 for an app the tenant never used', async () => {
    await seedBasic();
    const res = await get('/apps/never-seen.com');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it("returns 404 for another tenant's app", async () => {
    await seedBasic();
    expect((await get('/apps/chatgpt.com', 'initech')).status).toBe(404);
  });

  it.each(['not_a_domain', 'localhost', 'a..b', '%20'])('returns 400 INVALID_DOMAIN for %j', async (domain) => {
    const res = await get(`/apps/${domain}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_DOMAIN');
  });
});

describe('PATCH /apps/:domain', () => {
  beforeEach(seedBasic);

  it('scores an app 0 (low) once allowed, and restores it when reset', async () => {
    const before = (await get('/apps/cursor.sh')).body.risk;
    expect(before.level).toBe('high');
    const allowed = await patch('/apps/cursor.sh', { verdict: 'allowed' });
    expect(allowed.body.risk).toMatchObject({ score: 0, level: 'low', inputEvents: before.inputEvents });
    expect(allowed.body.risk.reason).toMatch(/^Allowed by your team/);
    expect((await get('/apps?risk=low')).body.items.map((a: { domain: string }) => a.domain)).toContain('cursor.sh');
    const reset = await patch('/apps/cursor.sh', { verdict: 'unreviewed' });
    expect(reset.body.risk).toEqual(before);
  });

  it.each(['allowed', 'blocked', 'unreviewed'])('sets the verdict to %s', async (verdict) => {
    const res = await patch('/apps/chatgpt.com', { verdict });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ domain: 'chatgpt.com', verdict });
  });

  it('is reflected in GET /apps and GET /apps/:domain', async () => {
    await patch('/apps/chatgpt.com', { verdict: 'blocked' });
    expect((await get('/apps/chatgpt.com')).body.verdict).toBe('blocked');
    expect(domains(await get('/apps?verdict=blocked'))).toEqual(['chatgpt.com']);
  });

  it('accepts verdicts case-insensitively and ignores extra fields', async () => {
    const res = await patch('/apps/chatgpt.com', { verdict: ' BLOCKED ', reason: 'policy' });
    expect(res.body.verdict).toBe('blocked');
  });

  it('stamps verdictUpdatedAt on change and keeps it when the verdict is unchanged', async () => {
    const first = await patch('/apps/chatgpt.com', { verdict: 'allowed' });
    expect(first.body.verdictUpdatedAt).toEqual(expect.any(String));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const again = await patch('/apps/chatgpt.com', { verdict: 'allowed' });
    expect(again.body.verdictUpdatedAt).toBe(first.body.verdictUpdatedAt);
  });

  it('keeps the verdict when new events arrive', async () => {
    await patch('/apps/chatgpt.com', { verdict: 'blocked' });
    await ingest([rawEvent({ app_domain: 'chatgpt.com' })]);
    expect((await get('/apps/chatgpt.com')).body).toMatchObject({ verdict: 'blocked', events: 4 });
  });

  it('only affects the calling tenant', async () => {
    await ingest([rawEvent({ tenant_id: 'initech', app_domain: 'chatgpt.com' })], 'initech');
    await patch('/apps/chatgpt.com', { verdict: 'blocked' });
    expect((await get('/apps/chatgpt.com', 'initech')).body.verdict).toBe('unreviewed');
  });

  it.each(['maybe', 'approve', 'deny', 'ALLOW'])(
    'rejects unknown verdict %j with 422 INVALID_VERDICT',
    async (verdict) => {
      const res = await patch('/apps/chatgpt.com', { verdict });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('INVALID_VERDICT');
      expect(res.body.error.details.allowed).toEqual(['unreviewed', 'allowed', 'blocked']);
    },
  );

  it.each([
    ['an empty object', {}],
    ['an empty verdict', { verdict: '' }],
    ['a blank verdict', { verdict: '   ' }],
    ['a null verdict', { verdict: null }],
    ['a numeric verdict', { verdict: 1 }],
    ['an array verdict', { verdict: ['allowed'] }],
    ['an array body', [{ verdict: 'allowed' }]],
  ])('rejects %s with 400', async (_label, body) => {
    const res = await patch('/apps/chatgpt.com', body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a missing body with 400', async () => {
    const res = await request(ctx.app).patch('/apps/chatgpt.com').set('X-Tenant-Id', TENANT);
    expect(res.status).toBe(400);
  });

  it('does not change anything on a rejected request', async () => {
    await patch('/apps/chatgpt.com', { verdict: 'maybe' });
    expect((await get('/apps/chatgpt.com')).body.verdict).toBe('unreviewed');
  });

  it('returns 404 for an unknown app', async () => {
    const res = await patch('/apps/never-seen.com', { verdict: 'blocked' });
    expect(res.status).toBe(404);
  });

  it('returns 400 for an invalid domain and for a missing tenant', async () => {
    expect((await patch('/apps/not_a_domain', { verdict: 'blocked' })).status).toBe(400);
    expect((await patch('/apps/chatgpt.com', { verdict: 'blocked' }, null)).status).toBe(400);
  });
});
