import type { RequestHandler } from 'express';
import type { InventoryStore } from '../store/index.js';

export interface TenantsResponse {
  tenants: string[];
}

export interface TenantsController {
  list: RequestHandler;
}

export function createTenantsController(store: InventoryStore): TenantsController {
  return {
    /**
     * GET /tenants: tenants that have data, for the UI's tenant picker. In
     * production this would come from the authenticated user's memberships.
     */
    list: async (_req, res) => {
      const body: TenantsResponse = { tenants: await store.listTenants() };
      res.json(body);
    },
  };
}
