import { Router } from 'express';
import { size } from 'lodash-es';
import { requireTenant } from '../middleware/tenant.js';
import type { InventoryStore } from '../store/index.js';
import { parseEventBatch } from '../validation/events.js';

export function eventsRouter(store: InventoryStore): Router {
  const router = Router();

  /** Ingest discovery events. Idempotent on event_id per tenant. */
  router.post('/events', requireTenant, async (req, res) => {
    const { tenantId, log } = res.locals;
    const events = parseEventBatch(req.body, tenantId);
    log.info({ batchSize: size(events) }, 'ingesting events');
    const result = await store.ingestEvents(events);
    res.status(200).json(result);
  });

  return router;
}
