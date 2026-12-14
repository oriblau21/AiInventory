import { Router } from 'express';
import { createTenantsController } from '../controllers/tenantsController.js';
import type { InventoryStore } from '../store/index.js';

export function tenantsRouter(store: InventoryStore): Router {
  const controller = createTenantsController(store);
  const router = Router();
  router.get('/tenants', controller.list);
  return router;
}
