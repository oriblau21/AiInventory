import { map } from 'lodash-es';
import type { Verdict } from '../../api/apps';
import { useSetVerdict } from '../../api/queries';

const ACTIONS: Array<{ verdict: Verdict; label: string; className: string }> = [
  { verdict: 'allowed', label: 'Allow', className: 'action-allow' },
  { verdict: 'blocked', label: 'Block', className: 'action-block' },
  { verdict: 'unreviewed', label: 'Mark unreviewed', className: '' },
];

export interface VerdictActionsProps {
  tenant: string;
  domain: string;
  current: Verdict;
}

/** Sets the verdict, then refreshes the inventory and this app (risk depends on it). */
export function VerdictActions({ tenant, domain, current }: VerdictActionsProps) {
  const mutation = useSetVerdict(tenant, domain);

  return (
    <div className="verdict-actions">
      <div className="verdict-buttons" role="group" aria-label="Set verdict">
        {map(ACTIONS, (action) => (
          <button
            key={action.verdict}
            type="button"
            className={action.className}
            disabled={mutation.isPending || current === action.verdict}
            aria-pressed={current === action.verdict}
            onClick={() => mutation.mutate(action.verdict)}
          >
            {action.label}
          </button>
        ))}
      </div>
      {mutation.isError && (
        <p className="error-text" role="alert">
          Couldn&apos;t save the verdict: {mutation.error.message}
        </p>
      )}
    </div>
  );
}
