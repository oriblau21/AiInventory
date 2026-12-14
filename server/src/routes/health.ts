import { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';
import type { InventoryStore } from '../store/index.js';

export function healthRouter(store: InventoryStore): Router {
  const controller = createHealthController(store);
  const router = Router();
  router.get('/health', controller.check);
  return router;
}
