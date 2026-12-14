import createError, { type HttpError } from 'http-errors';
import { isUndefined, snakeCase, toUpper } from 'lodash-es';

export type { HttpError };
export const { isHttpError } = createError;

/**
 * Machine-readable codes the API returns. The HTTP status comes from
 * http-errors; the code tells the client *which* 400/404/503 it got.
 */
export type ErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'INVALID_JSON'
  | 'MISSING_TENANT'
  | 'INVALID_TENANT'
  | 'INVALID_QUERY'
  | 'INVALID_DOMAIN'
  | 'INVALID_VERDICT'
  | 'INVALID_EVENTS'
  | 'EMPTY_BATCH'
  | 'BATCH_TOO_LARGE'
  | 'NOT_FOUND'
  | 'ROUTE_NOT_FOUND'
  | 'CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'UNPROCESSABLE'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface AppErrorOptions {
  details?: unknown;
  cause?: unknown;
}

/**
 * Creates an anticipated ("operational") failure: an http-errors HttpError
 * with our code attached and a message that is safe to show the client.
 *
 * Convention: anything thrown that is NOT an HttpError is unexpected (a bug)
 * and is answered with a generic 500 and logged with its stack.
 */
export function appError(
  status: number,
  code: ErrorCode,
  message: string,
  { details, cause }: AppErrorOptions = {},
): HttpError {
  return createError(status, message, {
    code,
    expose: true,
    ...(isUndefined(details) ? {} : { details }),
    ...(isUndefined(cause) ? {} : { cause }),
  });
}

/** Fallback code from the status phrase: 404 -> NOT_FOUND, 413 -> PAYLOAD_TOO_LARGE. */
export const codeForStatus = (status: number): string => toUpper(snakeCase(createError(status).message));

/** Shape of every error response body. */
export interface ErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}
