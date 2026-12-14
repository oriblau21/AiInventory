import { ErrorNotice } from './components/ErrorNotice';
import { ServerStatus } from './components/ServerStatus';
import { TenantPicker } from './components/TenantPicker';
import { InventoryPage } from './features/inventory/InventoryPage';
import { useTenant } from './hooks/useTenant';

export function App() {
  const { tenants, tenant, selectTenant, tenantsQuery } = useTenant();

  return (
    <div className="layout">
      <header className="topbar">
        <h1>Shadow AI Inventory</h1>
        <div className="topbar-right">
          {tenant && <TenantPicker tenants={tenants} tenant={tenant} onChange={selectTenant} />}
          <ServerStatus />
        </div>
      </header>
      <main className="content">
        {tenantsQuery.isPending ? (
          <p className="muted">Loading…</p>
        ) : tenantsQuery.isError ? (
          <ErrorNotice
            error={tenantsQuery.error}
            title="Couldn't load tenants"
            onRetry={() => void tenantsQuery.refetch()}
          />
        ) : tenant ? (
          // key: a new tenant starts with fresh filters and page 1.
          <InventoryPage key={tenant} tenant={tenant} />
        ) : (
          <div className="empty">
            <p>
              No data yet. Seed it with <code>pnpm seed:generate && pnpm seed</code>.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
