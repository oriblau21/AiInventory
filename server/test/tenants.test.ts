import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTestApp, rawEvent } from './helpers.js';

let ctx: ReturnType<typeof makeTestApp>;
beforeEach(() => {
  ctx = makeTestApp();
});
afterEach(async () => {
  await ctx.cleanup();
});

const ingest = async (tenant: string, count = 1) => {
  const events = Array.from({ length: count }, () => rawEvent({ tenant_id: tenant }));
  const res = await request(ctx.app).post('/events').set('X-Tenant-Id', tenant).send(events);
  expect(res.status).toBe(200);
};

describe('GET /tenants', () => {
  it('returns an empty list when there is no data', async () => {
    const res = await request(ctx.app).get('/tenants');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tenants: [] });
  });

  it('lists each tenant with data once, sorted, without needing a tenant header', async () => {
    await ingest('initech', 2);
    await ingest('acme-corp', 3);
    await ingest('globex-industries');
    const res = await request(ctx.app).get('/tenants');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tenants: ['acme-corp', 'globex-industries', 'initech'] });
  });

  it('maps a closed database to 503', async () => {
    await ctx.store.close();
    const res = await request(ctx.app).get('/tenants');
    expect(res.status).toBe(503);
  });
});
