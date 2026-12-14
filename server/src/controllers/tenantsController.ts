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
    list: async (_req, res) => {
      const body: TenantsResponse = { tenants: await store.listTenants() };
      res.json(body);
    },
  };
}
