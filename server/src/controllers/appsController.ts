import type { RequestHandler } from 'express';
import type { InventoryService } from '../services/inventoryService.js';
import { parseDomainParam, parseListAppsQuery, parseVerdictBody } from '../validation/apps.js';

export interface AppsController {
  list: RequestHandler;
  detail: RequestHandler;
  setVerdict: RequestHandler;
}

export function createAppsController(service: InventoryService): AppsController {
  return {
    /** GET /apps: inventory with filters (verdict, risk, search), sort and offset pagination. */
    list: async (req, res) => {
      const query = parseListAppsQuery(req.query);
      res.json(await service.listApps(res.locals.tenantId, query));
    },

    /** GET /apps/:domain: aggregates, risk breakdown, top users, 30-day chart. */
    detail: async (req, res) => {
      const domain = parseDomainParam(req.params['domain']);
      res.json(await service.getApp(res.locals.tenantId, domain));
    },

    /** PATCH /apps/:domain: { verdict: "allowed" | "blocked" | "unreviewed" }. */
    setVerdict: async (req, res) => {
      const domain = parseDomainParam(req.params['domain']);
      const verdict = parseVerdictBody(req.body);
      res.json(await service.setVerdict(res.locals.tenantId, domain, verdict));
    },
  };
}
