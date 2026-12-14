import type { RequestHandler } from 'express';
import { isString, toLower, trim } from 'lodash-es';
import { appError } from '../errors/index.js';

export const TENANT_HEADER = 'x-tenant-id';

/** Slug-style tenant ids: "acme-corp", "initech". */
export const TENANT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

declare global {
  namespace Express {
    interface Locals {
      tenantId: string;
    }
  }
}

/**
 * Every tenant-scoped route requires X-Tenant-Id. In production this would
 * come from the authenticated session, never from a client-chosen header;
 * the header stands in for that here.
 */
export const requireTenant: RequestHandler = (req, res, next) => {
  const raw = req.get(TENANT_HEADER);
  if (!isString(raw) || trim(raw) === '') {
    next(appError(400, 'MISSING_TENANT', `The ${TENANT_HEADER} header is required`));
    return;
  }
  const tenantId = toLower(trim(raw));
  if (!TENANT_ID_PATTERN.test(tenantId)) {
    next(appError(400, 'INVALID_TENANT', `The ${TENANT_HEADER} header is not a valid tenant id`));
    return;
  }
  res.locals.tenantId = tenantId;
  res.locals.log = res.locals.log.child({ tenantId });
  next();
};
