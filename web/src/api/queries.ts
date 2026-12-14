import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { log } from '../logger';
import { getApp, listApps, setVerdict, type AppListQuery, type Verdict } from './apps';
import { getHealth } from './health';
import { listTenants } from './tenants';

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
