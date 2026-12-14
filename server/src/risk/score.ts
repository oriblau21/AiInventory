import { filter, fromPairs, map, max, round, size } from 'lodash-es';
import { Verdict, type AppStats } from '../domain/apps.js';
import { isKnownApp } from './catalog.js';
import { RISK_THRESHOLDS } from './config.js';

export enum RiskLevel {
  Low = 'low',
  Medium = 'medium',
  High = 'high',
}

export interface RiskAssessment {
  /**
   * 0-100: percentile of this app's data exposure among the tenant's apps,
   * raised to the medium threshold when the vendor is not in the catalog.
   * 0 once the team has allowed the app.
   */
  score: number;
  level: RiskLevel;
  /** The fact the score is based on: events that sent data to the app. */
  inputEvents: number;
  /** Whether the domain is in the curated catalog of known apps. */
  knownVendor: boolean;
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

const exposureReason = (inputCount: number, rank: number, apps: number): string =>
  inputCount === 0
    ? 'No data sent to this app'
    : `${inputCount} events sent data to this app, #${rank} of ${apps} apps in this tenant`;

/**
 * Scores every app of one tenant by data exposure: the number of events in
 * which a person sent data (prompts or files) to the app, ranked against the
 * tenant's other apps. No weights. Two rules on top:
 * - the curated catalog sets a floor: an unknown vendor is never below medium;
 * - an app the team allowed scores 0: the risk was reviewed and accepted.
 *   An explicit decision beats the catalog.
 */
export function assessTenantRisk(apps: readonly AppStats[]): Record<string, RiskAssessment> {
  const inputs = map(apps, 'inputCount');
  const assessments = map(apps, (app) => {
    const exposure = exposurePercentile(app.inputCount, inputs);
    const knownVendor = isKnownApp(app.appDomain);
    const allowed = app.verdict === Verdict.Allowed;
    const floored = knownVendor ? exposure : (max([exposure, RISK_THRESHOLDS.medium]) ?? exposure);
    const score = allowed ? 0 : floored;
    const rank = size(filter(inputs, (v) => v > app.inputCount)) + 1;
    const basis = exposureReason(app.inputCount, rank, size(apps));
    const reason = allowed
      ? `Allowed by your team. ${basis}`
      : knownVendor
        ? basis
        : `Unknown vendor (not in the catalog), so at least medium. ${basis}`;
    const risk: RiskAssessment = { score, level: levelFor(score), inputEvents: app.inputCount, knownVendor, reason };
    return { domain: app.appDomain, risk };
  });
  return fromPairs(map(assessments, (a) => [a.domain, a.risk]));
}
