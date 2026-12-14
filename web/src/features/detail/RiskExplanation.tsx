import { map } from 'lodash-es';
import type { AppSummary, RiskStep } from '../../api/apps';
import { RiskBadge } from '../inventory/badges';

const STEP_TITLES: Record<RiskStep['id'], string> = {
  exposure: 'Data sent',
  catalogFloor: 'Known vendor',
  allowedOverride: 'Your verdict',
};

/** "Why this score": each scoring rule in order, what it did, and the score after it. */
export function RiskExplanation({ risk }: { risk: AppSummary['risk'] }) {
  return (
    <div className="risk-explanation">
      <h3>
        Why this score <RiskBadge risk={risk} />
      </h3>
      <ol className="risk-steps">
        {map(risk.steps, (step) => (
          <li key={step.id} className={step.applied ? 'risk-step' : 'risk-step risk-step-skipped'}>
            <span className="risk-step-title">{STEP_TITLES[step.id]}</span>
            <span className="risk-step-detail">{step.detail}</span>
            <span className="risk-step-score" aria-label={`Score after this step: ${step.score}`}>
              {step.score}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
