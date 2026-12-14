import { describe, expect, it } from 'vitest';
import type { AppListQuery } from '../src/api/apps';
import { queryKeys } from '../src/api/queries';

const query: AppListQuery = {
  verdict: [],
  risk: [],
  search: '',
  violationsOnly: false,
  sort: 'risk',
  order: 'desc',
  page: 1,
  pageSize: 25,
};

describe('queryKeys', () => {
  it("nests a tenant's list and detail keys under the tenant key, so one invalidation refreshes both", () => {
    const tenant = queryKeys.apps.tenant('acme-corp');
    expect(queryKeys.apps.list('acme-corp', query).slice(0, tenant.length)).toEqual(tenant);
    expect(queryKeys.apps.detail('acme-corp', 'claude.ai').slice(0, tenant.length)).toEqual(tenant);
  });

  it('keeps tenants apart', () => {
    expect(queryKeys.apps.detail('initech', 'claude.ai')).not.toEqual(queryKeys.apps.detail('acme-corp', 'claude.ai'));
  });
});
