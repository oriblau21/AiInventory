import { Router } from 'express';
import { createEventsController } from '../controllers/eventsController.js';
import { requireTenant } from '../middleware/tenant.js';
import type { InventoryStore } from '../store/index.js';

/** Routing only: paths, middleware and which controller handles them. */
export function eventsRouter(store: InventoryStore): Router {
  const controller = createEventsController(store);
  const router = Router();
  router.post('/events', requireTenant, controller.ingest);
  return router;
}
