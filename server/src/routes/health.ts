import { round } from 'lodash-es';
import { Router } from 'express';

export interface HealthResponse {
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
}

/** Liveness probe. M1 adds a store ping so it reports DB outages (503). */
export function healthRouter(): Router {
  const router = Router();
  router.get('/health', (_req, res) => {
    const body: HealthResponse = {
      status: 'ok',
      uptimeSeconds: round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
    res.json(body);
  });
  return router;
}
