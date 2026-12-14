import { z } from 'zod';
import { apiRequest } from './client';

export const healthSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number(),
  timestamp: z.string(),
});
export type Health = z.infer<typeof healthSchema>;

export const getHealth = (signal?: AbortSignal): Promise<Health> =>
  apiRequest('/health', { schema: healthSchema, ...(signal ? { signal } : {}) });
