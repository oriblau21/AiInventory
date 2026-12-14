import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { isEmpty, toLower, trim } from 'lodash-es';
import { useCallback, useState } from 'react';
import {
  listApps,
  type AppListQuery,
  type RiskLevel,
  type SortField,
  type SortOrder,
  type Verdict,
} from '../../api/apps';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { log } from '../../logger';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Filters } from './Filters';
import { InventoryTable } from './InventoryTable';
import { nextSort, PAGE_SIZE, SEARCH_DEBOUNCE_MS } from './listQuery';
import { Pagination } from './Pagination';
import { AppDetailPanel } from '../detail/AppDetailPanel';

export function InventoryPage({ tenant }: { tenant: string }) {
  const [searchInput, setSearchInput] = useState('');
  const [verdict, setVerdict] = useState<Verdict[]>([]);
  const [risk, setRisk] = useState<RiskLevel[]>([]);
  const [sort, setSort] = useState<SortField>('risk');
  const [order, setOrder] = useState<SortOrder>('desc');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const closeDetail = useCallback(() => setSelected(null), []);
  const search = useDebouncedValue(toLower(trim(searchInput)), SEARCH_DEBOUNCE_MS);

  const query: AppListQuery = { verdict, risk, search, sort, order, page, pageSize: PAGE_SIZE };
  const apps = useQuery({
    queryKey: ['apps', tenant, query],
    queryFn: ({ signal }) => listApps(tenant, query, signal),
    // Keep the current rows on screen while the next page / sort loads.
    placeholderData: keepPreviousData,
  });

  // Any change to what is shown starts again from page 1.
  const resetting =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  const onSort = (field: SortField) => {
    const next = nextSort({ sort, order }, field);
    log.info(next, 'inventory sorted');
    setSort(next.sort);
    setOrder(next.order);
    setPage(1);
  };

  const clearFilters = () => {
    setSearchInput('');
    setVerdict([]);
    setRisk([]);
    setPage(1);
  };

  return (
    <section className="inventory-page">
      <Filters
        search={searchInput}
        verdict={verdict}
        risk={risk}
        onSearchChange={resetting(setSearchInput)}
        onVerdictChange={resetting(setVerdict)}
        onRiskChange={resetting(setRisk)}
        onClear={clearFilters}
      />
      {apps.isPending ? (
        <p className="muted">Loading apps…</p>
      ) : apps.isError ? (
        <ErrorNotice error={apps.error} title="Couldn't load the inventory" onRetry={() => void apps.refetch()} />
      ) : isEmpty(apps.data.items) ? (
        <div className="empty">
          {apps.data.total === 0 && isEmpty(search) && isEmpty(verdict) && isEmpty(risk) ? (
            <p>No AI apps discovered for this tenant yet.</p>
          ) : (
            <>
              <p>No apps match these filters.</p>
              <button type="button" onClick={clearFilters}>
                Clear filters
              </button>
            </>
          )}
        </div>
      ) : (
        <div className={apps.isPlaceholderData ? 'table-wrap loading' : 'table-wrap'} aria-busy={apps.isFetching}>
          <InventoryTable items={apps.data.items} sort={sort} order={order} onSort={onSort} onSelect={setSelected} />
          <Pagination
            page={apps.data.page}
            pageSize={apps.data.pageSize}
            total={apps.data.total}
            totalPages={apps.data.totalPages}
            onPageChange={setPage}
          />
        </div>
      )}
      {selected && <AppDetailPanel tenant={tenant} domain={selected} onClose={closeDetail} />}
    </section>
  );
}
