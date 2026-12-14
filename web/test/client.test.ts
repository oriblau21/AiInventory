import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, apiRequest, isUnavailable } from '../src/api/client';
import { log } from '../src/logger';

const schema = z.object({ ok: z.boolean() });

const respond = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
  vi.fn().mockResolvedValue(
    new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers,
    }),
  );

beforeEach(() => {
  vi.spyOn(log, 'error').mockImplementation(() => undefined);
  vi.spyOn(log, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const failure = async (promise: Promise<unknown>): Promise<ApiError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('expected the request to fail');
};

describe('apiRequest', () => {
  it('returns parsed, validated data on success', async () => {
    vi.stubGlobal('fetch', respond(200, { ok: true }));
    await expect(apiRequest('/x', { schema })).resolves.toEqual({ ok: true });
  });

  it('sends JSON bodies with a content type and the base path', async () => {
    const fetchMock = respond(200, { ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await apiRequest('/events', { method: 'POST', body: [{ a: 1 }], schema });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/events');
    expect(init.body).toBe('[{"a":1}]');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('maps a server error body to ApiError with code, message and request id', async () => {
    vi.stubGlobal(
      'fetch',
      respond(404, { error: { code: 'NOT_FOUND', message: 'App not found', requestId: 'r-1' } }),
    );
    const err = await failure(apiRequest('/x', { schema }));
    expect(err).toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'App not found', requestId: 'r-1' });
    expect(log.warn).toHaveBeenCalled();
  });

  it('logs 5xx responses as errors', async () => {
    vi.stubGlobal('fetch', respond(500, { error: { code: 'INTERNAL_ERROR', message: 'Internal Server Error' } }));
    await failure(apiRequest('/x', { schema }));
    expect(log.error).toHaveBeenCalled();
  });

  it.each([502, 503, 504])('maps a bodiless %i (proxy, server down) to SERVER_UNAVAILABLE', async (status) => {
    vi.stubGlobal('fetch', respond(status, 'Bad Gateway'));
    const err = await failure(apiRequest('/x', { schema }));
    expect(err).toMatchObject({ status, code: 'SERVER_UNAVAILABLE' });
    expect(isUnavailable(err)).toBe(true);
  });

  it('maps an unknown non-JSON error to HTTP_ERROR', async () => {
    vi.stubGlobal('fetch', respond(418, '<html>teapot</html>'));
    const err = await failure(apiRequest('/x', { schema }));
    expect(err).toMatchObject({ status: 418, code: 'HTTP_ERROR' });
  });

  it('maps a network failure to NETWORK_ERROR (status 0)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const err = await failure(apiRequest('/x', { schema }));
    expect(err).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect(isUnavailable(err)).toBe(true);
    expect(log.error).toHaveBeenCalled();
  });

  it('maps a response that fails the schema to INVALID_RESPONSE', async () => {
    vi.stubGlobal('fetch', respond(200, { ok: 'yes' }));
    const err = await failure(apiRequest('/x', { schema }));
    expect(err).toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(isUnavailable(err)).toBe(false);
  });

  it('rethrows a caller abort without reporting it', async () => {
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')));
    await expect(apiRequest('/x', { schema, signal: controller.signal })).rejects.toThrow('aborted');
    expect(log.error).not.toHaveBeenCalled();
  });
});
