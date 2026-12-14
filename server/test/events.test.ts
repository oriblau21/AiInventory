import { omit, times } from 'lodash-es';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hoursAgo, makeTestApp, rawEvent } from './helpers.js';

type Ctx = ReturnType<typeof makeTestApp>;
let ctx: Ctx;

beforeEach(() => {
  ctx = makeTestApp();
});
afterEach(async () => {
  await ctx.cleanup();
});

const post = (body: unknown, tenant: string | null = 'acme-corp') => {
  const req = request(ctx.app).post('/events');
  if (tenant !== null) req.set('X-Tenant-Id', tenant);
  return req.send(body as object);
};

/** First issue of the first rejected event, from a 400 (all invalid) or a partial 200. */
const firstIssue = (res: request.Response): { path: string; message: string } => {
  const rejected = res.status === 200 ? res.body.errors : res.body.error.details.rejected;
  return rejected[0].issues[0];
};

const storedEvents = (): number =>
  (ctx.inspect().prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n;

const appRow = (domain: string, tenant = 'acme-corp') =>
  ctx.inspect().prepare('SELECT * FROM app_stats WHERE tenant_id = ? AND app_domain = ?').get(tenant, domain) as
    | Record<string, number | string>
    | undefined;

describe('POST /events: happy path', () => {
  it('accepts a single event object', async () => {
    const res = await post(rawEvent());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: 1, accepted: 1, duplicates: 0, rejected: 0, errors: [] });
  });

  it('accepts an array of events', async () => {
    const res = await post(times(5, () => rawEvent()));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: 5, accepted: 5, duplicates: 0, rejected: 0, errors: [] });
    expect(storedEvents()).toBe(5);
  });

  it('echoes a request id on every response', async () => {
    const res = await post(rawEvent());
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('accepts exactly the max batch size (1000)', async () => {
    const res = await post(times(1000, () => rawEvent()));
    expect(res.status).toBe(200);
    expect(res.body.accepted).toBe(1000);
  });

  it('ignores unknown extra fields', async () => {
    const res = await post(rawEvent({ browser: 'chrome', extra: { nested: true } }));
    expect(res.status).toBe(200);
  });

  it('uses the header tenant when the event has no tenant_id', async () => {
    const res = await post(omit(rawEvent(), 'tenant_id'));
    expect(res.status).toBe(200);
    expect(appRow('chatgpt.com')).toBeDefined();
  });
});

describe('POST /events: duplicates (dedupe on event_id per tenant)', () => {
  it('counts a repeated event_id inside one batch as a duplicate', async () => {
    const e = rawEvent();
    const res = await post([e, e]);
    expect(res.body).toEqual({ received: 2, accepted: 1, duplicates: 1, rejected: 0, errors: [] });
    expect(storedEvents()).toBe(1);
  });

  it('counts an event_id seen in an earlier batch as a duplicate', async () => {
    const e = rawEvent();
    await post([e]);
    const res = await post([e, rawEvent()]);
    expect(res.body).toEqual({ received: 2, accepted: 1, duplicates: 1, rejected: 0, errors: [] });
  });

  it('ignores a re-sent event with a fresh "now" timestamp (seed quirk): last_seen and counts unchanged', async () => {
    const e = rawEvent({ timestamp: hoursAgo(24 * 30) });
    await post([e]);
    const before = appRow('chatgpt.com');
    const res = await post([{ ...e, timestamp: new Date().toISOString() }]);
    expect(res.body.duplicates).toBe(1);
    expect(appRow('chatgpt.com')).toEqual(before);
  });

  it('makes resending a whole batch idempotent', async () => {
    const batch = times(10, () => rawEvent());
    await post(batch);
    const res = await post(batch);
    expect(res.body).toEqual({ received: 10, accepted: 0, duplicates: 10, rejected: 0, errors: [] });
    expect(storedEvents()).toBe(10);
  });

  it('treats the same event_id in another tenant as a different event', async () => {
    const e = omit(rawEvent(), 'tenant_id');
    await post([e], 'acme-corp');
    const res = await post([e], 'initech');
    expect(res.body.accepted).toBe(1);
  });
});

describe('POST /events: tenant header', () => {
  it('rejects a missing X-Tenant-Id with 400 MISSING_TENANT', async () => {
    const res = await post(rawEvent(), null);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_TENANT');
  });

  it('rejects a blank X-Tenant-Id with 400 MISSING_TENANT', async () => {
    const res = await post(rawEvent(), '   ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_TENANT');
  });

  it.each(['acme corp', 'acme/../x', '-acme', 'a'.repeat(65), 'acme!'])(
    'rejects malformed tenant id %j with 400 INVALID_TENANT',
    async (tenant) => {
      const res = await post(rawEvent(), tenant);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_TENANT');
    },
  );

  it('normalizes header case and whitespace', async () => {
    const res = await post(rawEvent({ tenant_id: 'acme-corp' }), '  ACME-Corp ');
    expect(res.status).toBe(200);
  });

  it('rejects only the event whose tenant_id differs from the header', async () => {
    const res = await post([rawEvent(), rawEvent({ event_id: 'foreign-1', tenant_id: 'globex-industries' })]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 2, accepted: 1, rejected: 1 });
    expect(res.body.errors).toEqual([
      {
        index: 1,
        eventId: 'foreign-1',
        issues: [{ path: 'tenant_id', message: 'does not match the X-Tenant-Id header' }],
      },
    ]);
    expect(storedEvents()).toBe(1);
  });
});

describe('POST /events: batch shape', () => {
  it('rejects an empty array with 400 EMPTY_BATCH', async () => {
    const res = await post([]);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('EMPTY_BATCH');
  });

  it('rejects more than 1000 events with 413 BATCH_TOO_LARGE', async () => {
    const res = await post(times(1001, () => rawEvent()));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('BATCH_TOO_LARGE');
    expect(storedEvents()).toBe(0);
  });

  it('rejects a body over 1mb with 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await post([rawEvent({ user: 'x'.repeat(1_100_000) })]);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects malformed JSON with 400 INVALID_JSON', async () => {
    const res = await request(ctx.app)
      .post('/events')
      .set('X-Tenant-Id', 'acme-corp')
      .set('Content-Type', 'application/json')
      .send('[{"event_id": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it.each(['null', '42', '"text"', 'true'])('rejects top-level JSON %s with 400', async (raw) => {
    const res = await request(ctx.app)
      .post('/events')
      .set('X-Tenant-Id', 'acme-corp')
      .set('Content-Type', 'application/json')
      .send(raw);
    expect(res.status).toBe(400);
    expect(['INVALID_JSON', 'INVALID_EVENTS']).toContain(res.body.error.code);
  });

  it('rejects non-object items but stores the valid ones', async () => {
    const res = await post([rawEvent(), 'oops', 7, null]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 4, accepted: 1, rejected: 3 });
    expect(res.body.errors.map((e: { index: number }) => e.index)).toEqual([1, 2, 3]);
  });

  it('rejects a non-JSON content type with 415', async () => {
    const res = await request(ctx.app)
      .post('/events')
      .set('X-Tenant-Id', 'acme-corp')
      .set('Content-Type', 'text/plain')
      .send('hello');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('partial acceptance: stores valid events and reports each bad one by index and event_id', async () => {
    const res = await post([rawEvent(), rawEvent(), rawEvent({ event_id: 'bad-1', direction: 'sideways' })]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 3, accepted: 2, duplicates: 0, rejected: 1 });
    expect(res.body.errors[0]).toMatchObject({ index: 2, eventId: 'bad-1' });
    expect(res.body.errors[0].issues[0].path).toBe('direction');
    expect(storedEvents()).toBe(2);
  });

  it('reports received = accepted + duplicates + rejected', async () => {
    const dup = rawEvent();
    await post([dup]);
    const res = await post([dup, rawEvent(), rawEvent({ user: '' })]);
    expect(res.body).toMatchObject({ received: 3, accepted: 1, duplicates: 1, rejected: 1 });
  });

  it('returns 400 INVALID_EVENTS listing every event when none is valid', async () => {
    const res = await post(times(30, () => rawEvent({ user: '' })));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_EVENTS');
    expect(res.body.error.details.rejected).toHaveLength(30);
    expect(storedEvents()).toBe(0);
  });

  it('omits eventId from a rejection when the event_id itself is unreadable', async () => {
    const res = await post([rawEvent(), rawEvent({ event_id: 42 })]);
    expect(res.body.errors[0]).not.toHaveProperty('eventId');
  });
});

describe('POST /events: field validation', () => {
  const REQUIRED = ['event_id', 'user', 'app_domain', 'timestamp', 'direction', 'content_type'];

  it.each(REQUIRED)('rejects a missing %s', async (field) => {
    const res = await post(omit(rawEvent(), field));
    expect(res.status).toBe(400);
    expect(firstIssue(res).path).toBe(field);
  });

  it.each(REQUIRED)('rejects an empty or blank %s', async (field) => {
    const res = await post(rawEvent({ [field]: '   ' }));
    expect(res.status).toBe(400);
    expect(firstIssue(res).path).toBe(field);
  });

  it.each(REQUIRED)('rejects a non-string %s (null, number, array, object)', async (field) => {
    for (const value of [null, 123, ['x'], { a: 1 }]) {
      const res = await post(rawEvent({ [field]: value }));
      expect(res.status, `${field}=${JSON.stringify(value)}`).toBe(400);
    }
  });

  it.each([
    ['direction', 'upload'],
    ['direction', 'in'],
    ['content_type', 'image'],
    ['content_type', 'unknown'],
  ])('rejects unknown %s value %j', async (field, value) => {
    const res = await post(rawEvent({ [field]: value }));
    expect(res.status).toBe(400);
    expect(firstIssue(res).path).toBe(field);
  });

  it('accepts enum values case-insensitively', async () => {
    const res = await post(rawEvent({ direction: ' OUTPUT ', content_type: 'File' }));
    expect(res.status).toBe(200);
    expect(appRow('chatgpt.com')).toMatchObject({ input_count: 0, file_count: 1 });
  });

  it.each(['yesterday', '2026-13-45T10:00:00Z', '2026-12-01T10:00:00', '2026-12-01', '1734000000000'])(
    'rejects invalid timestamp %j',
    async (timestamp) => {
      const res = await post(rawEvent({ timestamp }));
      expect(res.status).toBe(400);
      expect(firstIssue(res).path).toBe('timestamp');
    },
  );

  it('accepts timestamps with a non-UTC offset', async () => {
    const res = await post(rawEvent({ timestamp: '2026-12-10T12:00:00+02:00' }));
    expect(res.status).toBe(200);
  });

  it('rejects a timestamp more than 5 minutes in the future', async () => {
    const res = await post(rawEvent({ timestamp: new Date(Date.now() + 10 * 60_000).toISOString() }));
    expect(res.status).toBe(400);
    expect(firstIssue(res).message).toBe('is in the future');
  });

  it('tolerates small clock skew (1 minute ahead)', async () => {
    const res = await post(rawEvent({ timestamp: new Date(Date.now() + 60_000).toISOString() }));
    expect(res.status).toBe(200);
  });

  it('rejects a timestamp older than 365 days', async () => {
    const res = await post(rawEvent({ timestamp: hoursAgo(24 * 400) }));
    expect(res.status).toBe(400);
    expect(firstIssue(res).path).toBe('timestamp');
  });

  it.each(['has space', 'a'.repeat(129), 'semi;colon', '<script>'])('rejects event_id %j', async (eventId) => {
    const res = await post(rawEvent({ event_id: eventId }));
    expect(res.status).toBe(400);
    expect(firstIssue(res).path).toBe('event_id');
  });

  it.each(['https://chatgpt.com', 'chatgpt.com/c/123', 'localhost', 'chat gpt.com', '-bad.com', 'a..com'])(
    'rejects app_domain %j',
    async (appDomain) => {
      const res = await post(rawEvent({ app_domain: appDomain }));
      expect(res.status).toBe(400);
      expect(firstIssue(res).path).toBe('app_domain');
    },
  );

  it('normalizes app_domain: case, whitespace, trailing dot and www.', async () => {
    await post([
      rawEvent({ app_domain: ' WWW.ChatGPT.com. ' }),
      rawEvent({ app_domain: 'chatgpt.com' }),
      rawEvent({ app_domain: 'github.copilot' }),
    ]);
    expect(appRow('chatgpt.com')).toMatchObject({ event_count: 2 });
    expect(appRow('github.copilot')).toMatchObject({ event_count: 1 });
  });

  it('normalizes user case and whitespace so one person counts once', async () => {
    await post([rawEvent({ user: 'Alice@ACME.com ' }), rawEvent({ user: 'alice@acme.com' })]);
    expect(appRow('chatgpt.com')).toMatchObject({ event_count: 2, user_count: 1 });
  });

  it('rejects a user longer than 320 characters', async () => {
    const res = await post(rawEvent({ user: `${'a'.repeat(320)}@x.com` }));
    expect(res.status).toBe(400);
  });
});

describe('GET /health', () => {
  it('reports ok and the DB driver', async () => {
    const res = await request(ctx.app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'sqlite' });
  });

  it('returns 503 when the database is unavailable', async () => {
    await ctx.store.close();
    const res = await request(ctx.app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('returns 503 (not 500) for ingest when the database is unavailable', async () => {
    await ctx.store.close();
    const res = await post(rawEvent());
    expect(res.status).toBe(503);
  });
});

describe('unknown routes', () => {
  it('returns 404 ROUTE_NOT_FOUND', async () => {
    const res = await request(ctx.app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});
