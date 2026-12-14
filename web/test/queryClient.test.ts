import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/client';
import { queryClient } from '../src/queryClient';

const retry = queryClient.getDefaultOptions().queries?.retry as (count: number, error: unknown) => boolean;

describe('query retry policy', () => {
  it.each([400, 404, 409, 422])("doesn't retry a %i: retrying can't fix it", (status) => {
    expect(retry(0, new ApiError(status, 'X', 'no'))).toBe(false);
  });

  it.each([
    ['a 500', new ApiError(500, 'INTERNAL_ERROR', 'boom')],
    ['a 503', new ApiError(503, 'SERVICE_UNAVAILABLE', 'busy')],
    ['a network failure', new ApiError(0, 'NETWORK_ERROR', 'offline')],
    ['an unexpected error', new Error('bug')],
  ])('retries %s twice, then stops', (_name, error) => {
    expect(retry(0, error)).toBe(true);
    expect(retry(1, error)).toBe(true);
    expect(retry(2, error)).toBe(false);
  });
});
