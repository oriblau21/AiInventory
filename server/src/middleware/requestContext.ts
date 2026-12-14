import { isString, omit, toString } from 'lodash-es';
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

export function requestContext(log: Logger): RequestHandler[] {
  const httpLogger = pinoHttp({
    logger: log,

    quietReqLogger: true,
    customAttributeKeys: { reqId: 'requestId' },
    genReqId: (req, res) => {
      const incoming = req.headers[REQUEST_ID_HEADER];
      const id = isString(incoming) && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    customLogLevel: (_req, res, err) =>
      err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    customSuccessMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,

    customErrorObject: (_req, _res, _err, value: Record<string, unknown>) => omit(value, 'err'),
    customErrorMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,

    serializers: {
      req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
  });

  const exposeContext: RequestHandler = (req, res, next) => {
    res.locals.requestId = toString(req.id);
    res.locals.log = req.log;
    req.log.info({ method: req.method, path: req.path }, 'request received');
    next();
  };

  return [httpLogger, exposeContext];
}
