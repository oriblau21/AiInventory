import createError, { type HttpError } from 'http-errors';
import { isUndefined, snakeCase, toUpper } from 'lodash-es';

export type { HttpError };
export const { isHttpError } = createError;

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

export const codeForStatus = (status: number): string => toUpper(snakeCase(createError(status).message));

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}
