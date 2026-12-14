import type { SortField, SortOrder } from '../../api/apps';

export const PAGE_SIZE = 25;
export const SEARCH_DEBOUNCE_MS = 300;

export const defaultOrder = (field: SortField): SortOrder => (field === 'domain' ? 'asc' : 'desc');

export const nextSort = (current: { sort: SortField; order: SortOrder }, field: SortField) =>
  ({
    sort: field,
    order: field === current.sort ? (current.order === 'asc' ? 'desc' : 'asc') : defaultOrder(field),
  }) as const;
