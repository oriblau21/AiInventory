import { inRange } from 'lodash-es';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api/client';
import { log } from './logger';

/** Don't retry what retrying can't fix (4xx); retry network/5xx twice. */
const shouldRetry = (failureCount: number, error: unknown): boolean => {
  if (error instanceof ApiError && inRange(error.status, 400, 500)) return false;
  return failureCount < 2;
};

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      // ApiError is already logged by the client; this catches anything else.
      if (!(error instanceof ApiError)) log.error({ err: error, queryKey: query.queryKey }, 'query failed');
    },
  }),
  mutationCache: new MutationCache({
    onError: (error) => {
      if (!(error instanceof ApiError)) log.error({ err: error }, 'mutation failed');
    },
  }),
  defaultOptions: {
    queries: { retry: shouldRetry, staleTime: 10_000, refetchOnWindowFocus: false },
  },
});
