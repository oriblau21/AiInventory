import { z } from 'zod';
import { apiRequest } from './client';

export const tenantsSchema = z.object({ tenants: z.array(z.string()) });

export const listTenants = (signal?: AbortSignal): Promise<string[]> =>
  apiRequest('/tenants', { schema: tenantsSchema, ...(signal ? { signal } : {}) }).then((body) => body.tenants);
