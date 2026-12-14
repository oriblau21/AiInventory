import { Router } from 'express';
import { createAppsController } from '../controllers/appsController.js';
import type { Logger } from '../logger/index.js';
import { requireTenant } from '../middleware/tenant.js';
import { createInventoryService } from '../services/inventoryService.js';
import type { InventoryStore } from '../store/index.js';

export function appsRouter(store: InventoryStore, log: Logger): Router {
  const controller = createAppsController(createInventoryService(store, log.child({ component: 'inventory' })));
  const router = Router();
  router.use('/apps', requireTenant);
  router.get('/apps', controller.list);
  router.get('/apps/:domain', controller.detail);
  router.patch('/apps/:domain', controller.setVerdict);
  return router;
}
