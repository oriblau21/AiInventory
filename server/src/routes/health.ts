import { Router } from 'express';
import { round } from 'lodash-es';
import type { InventoryStore } from '../store/index.js';

export interface HealthResponse {
  status: 'ok';
  db: string;
  uptimeSeconds: number;
  timestamp: string;
}

/** Liveness + DB check: 503 (via the store's error mapping) when the DB is down. */
export function healthRouter(store: InventoryStore): Router {
  const router = Router();
  router.get('/health', async (_req, res) => {
    await store.ping();
    const body: HealthResponse = {
      status: 'ok',
      db: store.driver,
      uptimeSeconds: round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
    res.json(body);
  });
  return router;
}
