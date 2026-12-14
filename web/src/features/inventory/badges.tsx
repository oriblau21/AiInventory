import type { AppSummary, Verdict } from '../../api/apps';
import { label } from './format';

export function RiskBadge({ risk }: { risk: AppSummary['risk'] }) {
  return (
    <span className={`badge risk-${risk.level}`} title={risk.reason}>
      {label(risk.level)} · {risk.score}
    </span>
  );
}

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  return <span className={`badge verdict-${verdict}`}>{label(verdict)}</span>;
}
