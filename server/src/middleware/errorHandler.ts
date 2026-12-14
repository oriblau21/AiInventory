import type { ErrorRequestHandler, RequestHandler } from 'express';
import createError from 'http-errors';
import { get, isError, isString, isUndefined, join, map, toString } from 'lodash-es';
import { z } from 'zod';
import { appError, codeForStatus, isHttpError, type ErrorBody, type HttpError } from '../errors/index.js';

const BODY_PARSER_CODES: Record<string, string> = {
  'entity.parse.failed': 'INVALID_JSON',
  'entity.too.large': 'PAYLOAD_TOO_LARGE',
  'encoding.unsupported': 'UNSUPPORTED_MEDIA_TYPE',
  'charset.unsupported': 'UNSUPPORTED_MEDIA_TYPE',
};

interface NormalizedError {
  httpError: HttpError;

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

  return { httpError: createError(500, { cause: error, expose: false }), unexpected: true };
}

const responseCode = (error: HttpError): string => {
  const code: unknown = get(error, 'code');
  if (isString(code)) return code;
  const parserCode = isString(error.type) ? BODY_PARSER_CODES[error.type] : undefined;
  return parserCode ?? (error.status >= 500 ? 'INTERNAL_ERROR' : codeForStatus(error.status));
};

function describeCause(cause: unknown): string | undefined {
  if (isUndefined(cause)) return undefined;
  return isError(cause) ? `${cause.name}: ${cause.message}` : toString(cause);
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(appError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} does not exist`));
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  const { httpError, unexpected } = normalizeError(error);
  const code = responseCode(httpError);
  const log = res.locals.log;

  if (unexpected) {
    log.error({ err: error, code, unexpected: true }, 'unexpected error while serving request');
  } else if (httpError.status >= 500) {
    log.error({ code, reason: httpError.message, cause: describeCause(httpError.cause) }, 'request failed');
  } else {
    log.warn({ code, reason: httpError.message }, 'request rejected');
  }

  if (res.headersSent) {
    next(error);
    return;
  }

  const details: unknown = get(httpError, 'details');
  const body: ErrorBody = {
    error: {
      code,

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
