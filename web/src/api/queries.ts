import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { log } from '../logger';
import { getApp, listApps, setVerdict, type AppListQuery, type Verdict } from './apps';
import { getHealth } from './health';
import { listTenants } from './tenants';

/**
 * Every query key in one place. App keys nest under the tenant, so
 * invalidating `apps.tenant(t)` refreshes that tenant's list and details.
 */
export const queryKeys = {
  health: ['health'] as const,
  tenants: ['tenants'] as const,
  apps: {
    tenant: (tenant: string) => ['apps', tenant] as const,
    list: (tenant: string, query: AppListQuery) => ['apps', tenant, 'list', query] as const,
    detail: (tenant: string, domain: string) => ['apps', tenant, 'detail', domain] as const,
  },
};

const HEALTH_POLL_MS = 30_000;

export const useHealth = () =>
  useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => getHealth(signal),
    refetchInterval: HEALTH_POLL_MS,
    retry: false,
  });

export const useTenants = () => useQuery({ queryKey: queryKeys.tenants, queryFn: ({ signal }) => listTenants(signal) });

/** One page of the inventory. Keeps the current rows on screen while the next page / sort loads. */
export const useApps = (tenant: string, query: AppListQuery) =>
  useQuery({
    queryKey: queryKeys.apps.list(tenant, query),
    queryFn: ({ signal }) => listApps(tenant, query, signal),
    placeholderData: keepPreviousData,
  });

export const useApp = (tenant: string, domain: string) =>
  useQuery({
    queryKey: queryKeys.apps.detail(tenant, domain),
    queryFn: ({ signal }) => getApp(tenant, domain, signal),
  });

/**
 * Sets an app's verdict. The risk score depends on it and is computed by the
 * server, so after it confirms we refetch the tenant's list and details
 * rather than guess the new score.
 */
export function useSetVerdict(tenant: string, domain: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (verdict: Verdict) => {
      log.info({ tenant, domain, verdict }, 'verdict change requested');
      return setVerdict(tenant, domain, verdict);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.apps.tenant(tenant) }),
  });
}
