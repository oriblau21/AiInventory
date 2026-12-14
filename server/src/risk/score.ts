import { filter, fromPairs, map, round, size } from 'lodash-es';
import type { AppStats } from '../domain/apps.js';
import { RISK_THRESHOLDS } from './config.js';

export enum RiskLevel {
  Low = 'low',
  Medium = 'medium',
  High = 'high',
}

export interface RiskAssessment {
  /** 0-100: percentile of this app's data exposure among the tenant's apps. */
  score: number;
  level: RiskLevel;
  /** The fact the score is based on: events that sent data to the app. */
  inputEvents: number;
  /** Plain-language explanation for the UI. */
  reason: string;
}

export const levelFor = (score: number): RiskLevel =>
  score >= RISK_THRESHOLDS.high ? RiskLevel.High : score >= RISK_THRESHOLDS.medium ? RiskLevel.Medium : RiskLevel.Low;

/**
 * Percentile rank of `value` among `all` (ties count half), as 0-100.
 * No data sent means no exposure: 0 input events always scores 0.
 */
export function exposurePercentile(value: number, all: readonly number[]): number {
  if (value <= 0) return 0;
  const others = size(all) - 1;
  if (others <= 0) return 100;
  const below = size(filter(all, (v) => v < value));
  const tiedOthers = size(filter(all, (v) => v === value)) - 1;
  return round((100 * (below + tiedOthers / 2)) / others);
}

/**
 * Scores every app of one tenant by data exposure: the number of events in
 * which a person sent data (prompts or files) to the app, ranked against the
 * tenant's other apps. Uses only fields the extension reports; no weights.
 */
export function assessTenantRisk(apps: readonly AppStats[]): Record<string, RiskAssessment> {
  const inputs = map(apps, 'inputCount');
  const assessments = map(apps, (app) => {
    const score = exposurePercentile(app.inputCount, inputs);
    const rank = size(filter(inputs, (v) => v > app.inputCount)) + 1;
    const reason =
      app.inputCount === 0
        ? 'No data sent to this app'
        : `${app.inputCount} events sent data to this app, #${rank} of ${size(apps)} apps in this tenant`;
    return { domain: app.appDomain, risk: { score, level: levelFor(score), inputEvents: app.inputCount, reason } };
  });
  return fromPairs(map(assessments, (a) => [a.domain, a.risk]));
}
