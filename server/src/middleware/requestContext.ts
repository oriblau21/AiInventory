import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { pinoHttp } from 'pino-http';
import type { Logger } from '../logger/index.js';

const REQUEST_ID_HEADER = 'x-request-id';
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

declare global {
  namespace Express {
    interface Locals {
      requestId: string;
      log: Logger;
    }
  }
}

/**
 * pino-http gives every request an id (reusing a well-formed incoming
 * X-Request-Id so traces join up) and a child logger bound to it, and logs
 * the outcome with status and duration. We add an entry log on top.
 */
export function requestContext(log: Logger): RequestHandler[] {
  const httpLogger = pinoHttp({
    logger: log,
    // Child logs carry only the request id, not the whole req object.
    quietReqLogger: true,
    customAttributeKeys: { reqId: 'requestId' },
    genReqId: (req, res) => {
      const incoming = req.headers[REQUEST_ID_HEADER];
      const id = typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    customLogLevel: (_req, res, err) =>
      err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    customSuccessMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,
    // The error itself is logged once by the error handler; keep pino-http
    // from attaching a synthetic "failed with status code" error and stack.
    customErrorObject: (_req, _res, _err, value: Record<string, unknown>) => {
      const { err: _omit, ...rest } = value;
      return rest;
    },
    customErrorMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,
    // Keep the completion line short: method/url/status are in the message.
    serializers: {
      req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
  });

  const exposeContext: RequestHandler = (req, res, next) => {
    res.locals.requestId = String(req.id);
    res.locals.log = req.log;
    req.log.info({ method: req.method, path: req.path }, 'request received');
    next();
  };

  return [httpLogger, exposeContext];
}
