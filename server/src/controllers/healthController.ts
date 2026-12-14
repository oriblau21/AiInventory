import type { RequestHandler } from 'express';
import { round } from 'lodash-es';
import type { InventoryStore } from '../store/index.js';

export interface HealthResponse {
  status: 'ok';
  db: string;
  uptimeSeconds: number;
  timestamp: string;
}

export interface HealthController {
  check: RequestHandler;
}

export function createHealthController(store: InventoryStore): HealthController {
  return {
    /** Liveness + DB check: 503 (via the store's error mapping) when the DB is down. */
    check: async (_req, res) => {
      await store.ping();
      const body: HealthResponse = {
        status: 'ok',
        db: store.driver,
        uptimeSeconds: round(process.uptime()),
        timestamp: new Date().toISOString(),
      };
      res.json(body);
    },
  };
}
