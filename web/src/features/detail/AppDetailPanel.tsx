import { FocusTrap } from 'focus-trap-react';
import { isEmpty, map } from 'lodash-es';
import { useEffect } from 'react';
import { useApp } from '../../api/queries';
import { ErrorNotice } from '../../components/ErrorNotice';
import { VerdictBadge } from '../inventory/badges';
import { formatCount, formatDateTime } from '../inventory/format';
import { ActivityChart } from './ActivityChart';
import { RiskExplanation } from './RiskExplanation';
import { VerdictActions } from './VerdictActions';

export interface AppDetailPanelProps {
  tenant: string;
  domain: string;
  onClose: () => void;
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
    </div>
  );
}

/** Side panel for one app: aggregates, risk, verdict, 30-day chart, top users. */
export function AppDetailPanel({ tenant, domain, onClose }: AppDetailPanelProps) {
  const app = useApp(tenant, domain);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="panel-backdrop" onClick={onClose}>
      {/*
        Keeps Tab inside the panel while it is open and returns focus to the
        element that opened it on close. Escape and outside clicks are handled
        here, so the trap itself never deactivates on them.
      */}
      <FocusTrap
        focusTrapOptions={{
          escapeDeactivates: false,
          allowOutsideClick: true,
          // Visibility checks need real layout; the panel is always visible.
          tabbableOptions: { displayCheck: 'none' },
        }}
      >
        <aside
          className="panel"
          role="dialog"
          aria-modal="true"
          aria-label={`Details for ${domain}`}
          onClick={(event) => event.stopPropagation()}
        >
          <header className="panel-header">
            <div>
              <h2>{domain}</h2>
              {app.data && !app.data.risk.knownVendor && <span className="tag">Unknown vendor</span>}
            </div>
            <button type="button" className="close-button" aria-label="Close" onClick={onClose}>
              ×
            </button>
          </header>

          {app.isPending ? (
            <p className="muted">Loading…</p>
          ) : app.isError ? (
            <ErrorNotice error={app.error} title="Couldn't load this app" onRetry={() => void app.refetch()} />
          ) : (
            <>
              <section className="panel-section">
                <div className="verdict-row">
                  <span>
                    Verdict: <VerdictBadge verdict={app.data.verdict} />
                  </span>
                  <VerdictActions tenant={tenant} domain={domain} current={app.data.verdict} />
                </div>
                {app.data.violation && (
                  <div className="notice-violation" role="status">
                    <strong>Used after block.</strong> {formatCount(app.data.violation.events)}{' '}
                    {app.data.violation.events === 1 ? 'event' : 'events'} since it was blocked on{' '}
                    {formatDateTime(app.data.violation.blockedAt)}; last at{' '}
                    {formatDateTime(app.data.violation.lastSeen)}.
                  </div>
                )}
              </section>

              <section className="panel-section">
                <RiskExplanation risk={app.data.risk} />
                <div className="stats">
                  <Stat label="Events" value={formatCount(app.data.events)} />
                  <Stat label="Users" value={formatCount(app.data.users)} />
                  <Stat label="Data sent" value={formatCount(app.data.inputEvents)} />
                  <Stat label="With files" value={formatCount(app.data.fileEvents)} />
                  <Stat label="First seen" value={formatDateTime(app.data.firstSeen)} />
                  <Stat label="Last seen" value={formatDateTime(app.data.lastSeen)} />
                </div>
              </section>

              <section className="panel-section">
                <ActivityChart daily={app.data.daily} />
              </section>

              <section className="panel-section">
                <h3>Top users</h3>
                {isEmpty(app.data.topUsers) ? (
                  <p className="muted">No users.</p>
                ) : (
                  <table className="top-users">
                    <thead>
                      <tr>
                        <th>User</th>
                        <th className="numeric">Events</th>
                        <th>Last seen</th>
                      </tr>
                    </thead>
                    <tbody>
                      {map(app.data.topUsers, (user) => (
                        <tr key={user.user}>
                          <td>{user.user}</td>
                          <td className="numeric">{formatCount(user.events)}</td>
                          <td>{formatDateTime(user.lastSeen)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          )}
        </aside>
      </FocusTrap>
    </div>
  );
}
