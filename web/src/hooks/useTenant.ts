import { useQuery } from '@tanstack/react-query';
import { includes, isNull, isString } from 'lodash-es';
import { useCallback, useState } from 'react';
import { listTenants } from '../api/tenants';
import { log } from '../logger';

const STORAGE_KEY = 'shadow-ai.tenant';

const readStored = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

/**
 * The tenants that have data, and the one being viewed. The choice survives
 * reloads (localStorage); a stored tenant that no longer exists falls back
 * to the first one. Stands in for the signed-in user's organization.
 */
export function useTenant() {
  const tenantsQuery = useQuery({ queryKey: ['tenants'], queryFn: ({ signal }) => listTenants(signal) });
  const [chosen, setChosen] = useState<string | null>(readStored);

  const tenants = tenantsQuery.data ?? [];
  const tenant = isString(chosen) && includes(tenants, chosen) ? chosen : (tenants[0] ?? null);

  const selectTenant = useCallback((next: string) => {
    log.info({ tenant: next }, 'tenant selected');
    setChosen(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private mode); the choice just won't persist.
    }
  }, []);

  return { tenants, tenant: isNull(tenant) ? null : tenant, selectTenant, tenantsQuery };
}
