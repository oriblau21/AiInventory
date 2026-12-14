import { map } from 'lodash-es';
import type { AppSummary, SortField, SortOrder } from '../../api/apps';
import { RiskBadge, VerdictBadge } from './badges';
import { formatCount, formatDateTime } from './format';

interface Column {
  title: string;
  sort?: SortField;
  numeric?: boolean;
  render: (app: AppSummary, onSelect: (domain: string) => void) => React.ReactNode;
}

const COLUMNS: Column[] = [
  {
    title: 'App',
    sort: 'domain',
    render: (app, onSelect) => (
      <>
        <button type="button" className="domain" onClick={() => onSelect(app.domain)}>
          {app.domain}
        </button>
        {!app.risk.knownVendor && <span className="tag">Unknown vendor</span>}
      </>
    ),
  },
  { title: 'Risk', sort: 'risk', render: (app) => <RiskBadge risk={app.risk} /> },
  {
    title: 'Verdict',
    render: (app) => (
      <>
        <VerdictBadge verdict={app.verdict} />
        {app.violation && (
          <span
            className="tag tag-danger"
            title={`${app.violation.events} events after it was blocked; last ${formatDateTime(app.violation.lastSeen)}`}
          >
            Used after block · {formatCount(app.violation.events)}
          </span>
        )}
      </>
    ),
  },
  { title: 'Events', sort: 'events', numeric: true, render: (app) => formatCount(app.events) },
  { title: 'Users', sort: 'users', numeric: true, render: (app) => formatCount(app.users) },
  {
    title: 'Data sent',
    numeric: true,
    render: (app) => (
      <span title={`${app.inputEvents} input events, ${app.fileEvents} with files`}>
        {formatCount(app.inputEvents)}
        {app.fileEvents > 0 && (
          <span className="muted">
            {' '}
            ({formatCount(app.fileEvents)} {app.fileEvents === 1 ? 'file' : 'files'})
          </span>
        )}
      </span>
    ),
  },
  { title: 'First seen', sort: 'firstSeen', render: (app) => formatDateTime(app.firstSeen) },
  { title: 'Last seen', sort: 'lastSeen', render: (app) => formatDateTime(app.lastSeen) },
];

export interface InventoryTableProps {
  items: AppSummary[];
  sort: SortField;
  order: SortOrder;
  onSort: (field: SortField) => void;
  /** Opens the app's details. */
  onSelect: (domain: string) => void;
}

const ariaSort = (active: boolean, order: SortOrder) =>
  active ? (order === 'asc' ? 'ascending' : 'descending') : 'none';

export function InventoryTable({ items, sort, order, onSort, onSelect }: InventoryTableProps) {
  return (
    <table className="inventory">
      <thead>
        <tr>
          {map(COLUMNS, (column) => {
            const active = column.sort === sort;
            return (
              <th
                key={column.title}
                className={column.numeric ? 'numeric' : undefined}
                aria-sort={column.sort ? ariaSort(active, order) : undefined}
              >
                {column.sort ? (
                  <button type="button" className="sort-button" onClick={() => column.sort && onSort(column.sort)}>
                    {column.title}
                    <span className="sort-indicator" aria-hidden>
                      {active ? (order === 'asc' ? '▲' : '▼') : ''}
                    </span>
                  </button>
                ) : (
                  column.title
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {map(items, (app) => (
          <tr key={app.domain} className="clickable" onClick={() => onSelect(app.domain)}>
            {map(COLUMNS, (column) => (
              <td key={column.title} className={column.numeric ? 'numeric' : undefined}>
                {column.render(app, onSelect)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
