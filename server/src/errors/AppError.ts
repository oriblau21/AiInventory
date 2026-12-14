import { isUndefined } from 'lodash-es';
/**
 * Error codes the API can return. The HTTP status is derived from the code,
 * so a route only says *what* went wrong and the mapping lives in one place.
 */
export const ERROR_STATUS = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 400,
  INVALID_JSON: 400,
  MISSING_TENANT: 400,
  NOT_FOUND: 404,
  ROUTE_NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  UNPROCESSABLE: 422,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface AppErrorOptions {
  details?: unknown;
  cause?: unknown;
  /** Defaults to true. See AppError.isOperational. */
  isOperational?: boolean;
}

/**
 * A typed failure carrying its HTTP status.
 *
 * `isOperational` separates failures we anticipate (bad input, not found,
 * conflict, DB temporarily unavailable) from bugs (anything we did not
 * expect). Operational errors are part of normal life and log without a
 * stack; unexpected ones log as errors with the full stack and are the ones
 * worth paging on / sending to an error tracker.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: unknown;
  readonly isOperational: boolean;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, isUndefined(options.cause) ? undefined : { cause: options.cause });
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
  }
}

export const isAppError = (value: unknown): value is AppError => value instanceof AppError;

/** Shape of every error response body. */
export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    details?: unknown;
  };
}
