import { get, includes, isEmpty, isString, isUndefined } from 'lodash-es';
import type { z } from 'zod';
import { env } from '../config/env';
import { log } from '../logger';

/** Error codes the client can surface. Server codes pass through as strings. */
export type ClientErrorCode =
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'SERVER_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'HTTP_ERROR';

/** Gateway statuses: a proxy answered but our server did not. */
const GATEWAY_STATUSES = new Set([502, 503, 504]);

/** Every failed call becomes an ApiError, so the UI handles one shape. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    /** HTTP status, or 0 when no response arrived at all. */
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

interface ServerErrorBody {
  error: { code: string; message: string; requestId?: string; details?: unknown };
}

const isServerErrorBody = (value: unknown): value is ServerErrorBody =>
  isString(get(value, 'error.code')) && isString(get(value, 'error.message'));

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Validates the response; a mismatch is reported, not silently trusted. */
  schema: z.ZodType<T>;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

export async function apiRequest<T>(path: string, options: RequestOptions<T>): Promise<T> {
  const method = options.method ?? 'GET';
  const url = `${env.VITE_API_BASE_URL}${path}`;
  const reqLog = log.child({ method, path });

  const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  reqLog.debug('api request');

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal,
      headers: {
        Accept: 'application/json',
        ...(isUndefined(options.body) ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
      },
      ...(isUndefined(options.body) ? {} : { body: JSON.stringify(options.body) }),
    });
  } catch (error) {
    // Caller cancelled (e.g. React Query unmount): not a failure worth reporting.
    if (options.signal?.aborted) throw error;
    const timedOut = timeout.aborted;
    const apiError = timedOut
      ? new ApiError(0, 'TIMEOUT', 'The server took too long to respond')
      : new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server');
    reqLog.error({ err: error, code: apiError.code }, 'api request failed before a response');
    throw apiError;
  }

  const requestId = response.headers.get('X-Request-Id') ?? undefined;
  let payload: unknown = undefined;
  const text = await response.text();
  if (!isEmpty(text)) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = undefined;
    }
  }

  if (!response.ok) {
    const apiError = isServerErrorBody(payload)
      ? new ApiError(
          response.status,
          payload.error.code,
          payload.error.message,
          payload.error.requestId ?? requestId,
          payload.error.details,
        )
      : GATEWAY_STATUSES.has(response.status)
        ? new ApiError(response.status, 'SERVER_UNAVAILABLE', 'The server is unavailable', requestId)
        : new ApiError(response.status, 'HTTP_ERROR', `Request failed with status ${response.status}`, requestId);
    if (response.status >= 500) reqLog.error({ err: apiError, status: response.status, requestId }, 'api request failed');
    else reqLog.warn({ status: response.status, code: apiError.code, requestId }, 'api request rejected');
    throw apiError;
  }

  const parsed = options.schema.safeParse(payload);
  if (!parsed.success) {
    const apiError = new ApiError(
      response.status,
      'INVALID_RESPONSE',
      'The server sent an unexpected response',
      requestId,
      parsed.error.issues,
    );
    reqLog.error({ err: apiError, requestId }, 'api response failed validation');
    throw apiError;
  }
  return parsed.data;
}

/** True when the failure means the API is down or unreachable, not that it said no. */
export const isUnavailable = (error: unknown): boolean =>
  error instanceof ApiError &&
  includes(['NETWORK_ERROR', 'TIMEOUT', 'SERVER_UNAVAILABLE', 'SERVICE_UNAVAILABLE'], error.code);
