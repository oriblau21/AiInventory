import express from 'express';
import createError from 'http-errors';
import { Writable } from 'node:stream';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { appError, codeForStatus } from '../src/errors/index.js';
import { errorHandler, normalizeError, notFoundHandler } from '../src/middleware/errorHandler.js';
import { requestContext } from '../src/middleware/requestContext.js';
import { withStoreErrors } from '../src/store/errors.js';
import { mapSqliteError } from '../src/store/sqlite/errors.js';

/** An app with throwing routes and a logger whose lines we can inspect. */
function harness(routes: (app: express.Express) => void) {
  const lines: Array<Record<string, unknown>> = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(JSON.parse(String(chunk)) as Record<string, unknown>);
      done();
    },
  });
  const app = express();
  app.use(...requestContext(pino({ level: 'info' }, stream)));
  app.use(express.json());
  routes(app);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return { app, lines };
}

const sqliteError = (code: string): Error => Object.assign(new Error(`sqlite says ${code}`), { code });

describe('errors: appError and codes', () => {
  it('creates an exposed HttpError carrying our code and details', () => {
    const err = appError(404, 'NOT_FOUND', 'App not found', { details: { domain: 'x.com' } });
    expect(err).toMatchObject({ status: 404, code: 'NOT_FOUND', expose: true, details: { domain: 'x.com' } });
    expect(createError.isHttpError(err)).toBe(true);
  });

  it.each([
    [400, 'BAD_REQUEST'],
    [404, 'NOT_FOUND'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [503, 'SERVICE_UNAVAILABLE'],
  ])('derives a code from status %i', (status, code) => {
    expect(codeForStatus(status)).toBe(code);
  });
});

describe('errorHandler: normalizeError', () => {
  it('passes HttpErrors through as expected (operational)', () => {
    const err = appError(409, 'CONFLICT', 'exists');
    expect(normalizeError(err)).toEqual({ httpError: err, unexpected: false });
  });

  it('turns a ZodError into 400 VALIDATION_ERROR with details', () => {
    const zodError = z.object({ a: z.string() }).safeParse({}).error;
    const { httpError, unexpected } = normalizeError(zodError);
    expect(unexpected).toBe(false);
    expect(httpError).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(httpError.details).toEqual([{ path: 'a', message: expect.any(String) }]);
  });

  it.each([new TypeError('boom'), 'a string', { weird: true }, null, undefined])(
    'treats %j as unexpected: 500, not exposed',
    (thrown) => {
      const { httpError, unexpected } = normalizeError(thrown);
      expect(unexpected).toBe(true);
      expect(httpError).toMatchObject({ status: 500, expose: false });
    },
  );
});

describe('errorHandler: HTTP responses and logging', () => {
  it('answers a bug with a generic 500, never leaking its message, and logs it with the stack', async () => {
    const { app, lines } = harness((a) =>
      a.get('/bug', () => {
        throw new TypeError('SELECT * FROM secrets');
      }),
    );
    const res = await request(app).get('/bug');
    expect(res.status).toBe(500);
    expect(res.body.error).toMatchObject({ code: 'INTERNAL_ERROR', message: 'Internal Server Error' });
    expect(JSON.stringify(res.body)).not.toContain('secrets');
    const logged = lines.find((l) => l['unexpected'] === true);
    expect(logged).toMatchObject({ level: 50, err: { message: 'SELECT * FROM secrets' } });
    expect((logged?.['err'] as { stack?: string }).stack).toContain('TypeError');
  });

  it('catches rejected async handlers (Express 5)', async () => {
    const { app } = harness((a) =>
      a.get('/async', async () => {
        await Promise.resolve();
        throw new Error('async boom');
      }),
    );
    const res = await request(app).get('/async');
    expect(res.status).toBe(500);
  });

  it('logs 4xx as warn without a stack', async () => {
    const { app, lines } = harness((a) =>
      a.get('/missing', () => {
        throw appError(404, 'NOT_FOUND', 'App not found');
      }),
    );
    const res = await request(app).get('/missing');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', message: 'App not found' });
    const logged = lines.find((l) => l['msg'] === 'request rejected');
    expect(logged).toMatchObject({ level: 40, code: 'NOT_FOUND' });
    expect(logged).not.toHaveProperty('err');
  });

  it('returns the same JSON shape with a request id for every error', async () => {
    const { app } = harness(() => undefined);
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'ROUTE_NOT_FOUND', message: expect.any(String), requestId: res.headers['x-request-id'] },
    });
  });
});

describe('request id', () => {
  it('reuses a safe incoming X-Request-Id', async () => {
    const { app } = harness(() => undefined);
    const res = await request(app).get('/nope').set('X-Request-Id', 'trace-123.abc');
    expect(res.headers['x-request-id']).toBe('trace-123.abc');
    expect(res.body.error.requestId).toBe('trace-123.abc');
  });

  it.each(['has spaces', 'a'.repeat(200), '<script>'])('replaces an unsafe X-Request-Id %j', async (id) => {
    const { app } = harness(() => undefined);
    const res = await request(app).get('/nope').set('X-Request-Id', id);
    expect(res.headers['x-request-id']).not.toBe(id);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('SQLite error mapper', () => {
  it.each(['SQLITE_CONSTRAINT_UNIQUE', 'SQLITE_CONSTRAINT_PRIMARYKEY'])('maps %s to 409 CONFLICT', (code) => {
    expect(mapSqliteError(sqliteError(code))).toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  it.each([
    ['SQLITE_BUSY', true],
    ['SQLITE_LOCKED', true],
    ['SQLITE_IOERR_WRITE', false],
    ['SQLITE_FULL', false],
    ['SQLITE_CANTOPEN', false],
    ['SQLITE_READONLY', false],
    ['SQLITE_CORRUPT', false],
  ])('maps %s to 503 (retryable: %s)', (code, retryable) => {
    expect(mapSqliteError(sqliteError(code))).toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      details: { retryable },
    });
  });

  it('maps a closed connection to 503', () => {
    expect(mapSqliteError(new TypeError('The database connection is not open'))).toMatchObject({ status: 503 });
  });

  it.each(['SQLITE_CONSTRAINT_NOTNULL', 'SQLITE_CONSTRAINT_CHECK', 'SQLITE_ERROR', 'ENOENT'])(
    'leaves %s unmapped (a bug, surfaces as unexpected 500)',
    (code) => {
      expect(mapSqliteError(sqliteError(code))).toBeUndefined();
    },
  );

  it('withStoreErrors translates mapped errors, passes unknown and HttpErrors through', () => {
    expect(() =>
      withStoreErrors(mapSqliteError, () => {
        throw sqliteError('SQLITE_BUSY');
      }),
    ).toThrow(expect.objectContaining({ status: 503 }));
    const raw = new Error('raw');
    expect(() =>
      withStoreErrors(mapSqliteError, () => {
        throw raw;
      }),
    ).toThrow(raw);
    const http = appError(404, 'NOT_FOUND', 'nope');
    expect(() =>
      withStoreErrors(mapSqliteError, () => {
        throw http;
      }),
    ).toThrow(http);
    expect(withStoreErrors(mapSqliteError, () => 42)).toBe(42);
  });
});
