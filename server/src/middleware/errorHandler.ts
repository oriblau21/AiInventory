import type { ErrorRequestHandler, RequestHandler } from 'express';
import createError from 'http-errors';
import { get, isError, isString, isUndefined, join, map, toString } from 'lodash-es';
import { z } from 'zod';
import { appError, codeForStatus, isHttpError, type ErrorBody, type HttpError } from '../errors/index.js';

/**
 * express.json() already throws http-errors with a `type`; we only give the
 * common ones a clearer code than the bare status would.
 */
const BODY_PARSER_CODES: Record<string, string> = {
  'entity.parse.failed': 'INVALID_JSON',
  'entity.too.large': 'PAYLOAD_TOO_LARGE',
  'encoding.unsupported': 'UNSUPPORTED_MEDIA_TYPE',
  'charset.unsupported': 'UNSUPPORTED_MEDIA_TYPE',
};

interface NormalizedError {
  httpError: HttpError;
  /** True when this was not an HttpError we (or a library) raised on purpose: a bug. */
  unexpected: boolean;
}

export function normalizeError(error: unknown): NormalizedError {
  if (isHttpError(error)) return { httpError: error, unexpected: false };

  if (error instanceof z.ZodError) {
    return {
      httpError: appError(400, 'VALIDATION_ERROR', 'Request validation failed', {
        details: map(error.issues, (issue) => ({ path: join(issue.path, '.'), message: issue.message })),
        cause: error,
      }),
      unexpected: false,
    };
  }

  // Anything else is a bug. expose:false keeps its message out of the response.
  return { httpError: createError(500, { cause: error, expose: false }), unexpected: true };
}

const responseCode = (error: HttpError): string => {
  const code: unknown = get(error, 'code');
  if (isString(code)) return code;
  const parserCode = isString(error.type) ? BODY_PARSER_CODES[error.type] : undefined;
  return parserCode ?? (error.status >= 500 ? 'INTERNAL_ERROR' : codeForStatus(error.status));
};

/** One-line summary of an underlying error, for logs without a full stack. */
function describeCause(cause: unknown): string | undefined {
  if (isUndefined(cause)) return undefined;
  return isError(cause) ? `${cause.name}: ${cause.message}` : toString(cause);
}

/** 404 for any route nobody handled. Mounted after all routers. */
export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(appError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} does not exist`));
};

/** The final middleware: normalize, log, respond. */
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  const { httpError, unexpected } = normalizeError(error);
  const code = responseCode(httpError);
  const log = res.locals.log;

  if (unexpected) {
    log.error({ err: error, code, unexpected: true }, 'unexpected error while serving request');
  } else if (httpError.status >= 500) {
    // Anticipated but still an outage (e.g. DB unavailable).
    log.error({ code, reason: httpError.message, cause: describeCause(httpError.cause) }, 'request failed');
  } else {
    log.warn({ code, reason: httpError.message }, 'request rejected');
  }

  if (res.headersSent) {
    // Too late to send a clean error body: let Express close the connection.
    next(error);
    return;
  }

  const details: unknown = get(httpError, 'details');
  const body: ErrorBody = {
    error: {
      code,
      // Only exposed messages reach the client; others get the status phrase.
      message: httpError.expose ? httpError.message : createError(httpError.status).message,
      requestId: res.locals.requestId,
      ...(isUndefined(details) ? {} : { details }),
    },
  };
  res
    .status(httpError.status)
    .set(httpError.headers ?? {})
    .json(body);
};
