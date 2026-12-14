import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z } from 'zod';
import { AppError, isAppError, type ErrorBody } from '../errors/index.js';

/** Errors thrown by express.json() / body-parser carry a `type` field. */
interface BodyParserError {
  type: string;
  status?: number;
}
const isBodyParserError = (value: unknown): value is BodyParserError =>
  typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string';

/** Turns any thrown value into an AppError. Unknown errors become a generic 500. */
export function toAppError(error: unknown): AppError {
  if (isAppError(error)) return error;

  if (error instanceof z.ZodError) {
    return new AppError('VALIDATION_ERROR', 'Request validation failed', {
      details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      cause: error,
    });
  }

  if (isBodyParserError(error)) {
    switch (error.type) {
      case 'entity.parse.failed':
        return new AppError('INVALID_JSON', 'Request body is not valid JSON', { cause: error });
      case 'entity.too.large':
        return new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large', { cause: error });
      case 'encoding.unsupported':
      case 'charset.unsupported':
        return new AppError('UNSUPPORTED_MEDIA_TYPE', 'Unsupported body encoding', { cause: error });
    }
  }

  // A bug. Never leak internals (stack, SQL, paths) to the client.
  return new AppError('INTERNAL_ERROR', 'Something went wrong', { cause: error, isOperational: false });
}

/** One-line summary of an underlying error, for logs without a full stack. */
function describeCause(cause: unknown): string | undefined {
  if (cause === undefined) return undefined;
  return cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
}

/** 404 for any route nobody handled. Mounted after all routers. */
export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError('ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} does not exist`));
};

/** Single place that maps errors to HTTP responses and logs them. */
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  const appError = toAppError(error);
  const log = res.locals.log;

  if (!appError.isOperational) {
    // A bug: full stack of the original error, flagged for error tracking.
    log.error(
      { err: appError.cause ?? appError, code: appError.code, unexpected: true },
      'unexpected error while serving request',
    );
  } else if (appError.status >= 500) {
    // Anticipated but still an outage (e.g. DB unavailable): error level, no bug flag.
    log.error({ code: appError.code, reason: appError.message, cause: describeCause(appError.cause) }, 'request failed');
  } else {
    log.warn({ code: appError.code, reason: appError.message }, 'request rejected');
  }

  if (res.headersSent) {
    // Too late to send a clean error body: let Express close the connection.
    next(error);
    return;
  }

  const body: ErrorBody = {
    error: {
      code: appError.code,
      message: appError.message,
      requestId: res.locals.requestId,
      ...(appError.details === undefined ? {} : { details: appError.details }),
    },
  };
  res.status(appError.status).json(body);
};
