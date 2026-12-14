import { filter, fromPairs, isUndefined, map, max, round, size } from 'lodash-es';
import { Verdict, type AppStats } from '../domain/apps.js';
import { lookupApp } from './catalog.js';
import { RISK_THRESHOLDS } from './config.js';

export enum RiskLevel {
  Low = 'low',
  Medium = 'medium',
  High = 'high',
}

/** The rules that make a score, in the order they apply. */
export enum RiskStepId {
  Exposure = 'exposure',
  CatalogFloor = 'catalogFloor',
  AllowedOverride = 'allowedOverride',
}

/** One rule's effect on the score, so the UI can show how it was reached. */
export interface RiskStep {
  id: RiskStepId;
  /** Whether the rule's condition matched (a step that doesn't apply leaves the score as is). */
  applied: boolean;
  /** Score after this step. */
  score: number;
  /** Plain-language explanation of what this step did and why. */
  detail: string;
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
  /** One-line summary for the UI. */
  reason: string;
  /** How the score was reached: every rule, in order, applied or not. */
  steps: RiskStep[];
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
 * Each rule is returned as a step, so the score explains itself.
 */
export function assessTenantRisk(apps: readonly AppStats[]): Record<string, RiskAssessment> {
  const inputs = map(apps, 'inputCount');
  const assessments = map(apps, (app) => {
    const rank = size(filter(inputs, (v) => v > app.inputCount)) + 1;
    const basis = exposureReason(app.inputCount, rank, size(apps));
    const catalogEntry = lookupApp(app.appDomain);
    const knownVendor = !isUndefined(catalogEntry);
    const allowed = app.verdict === Verdict.Allowed;

    const exposure = exposurePercentile(app.inputCount, inputs);
    const floored = knownVendor ? exposure : (max([exposure, RISK_THRESHOLDS.medium]) ?? exposure);
    const score = allowed ? 0 : floored;

    const steps: RiskStep[] = [
      {
        id: RiskStepId.Exposure,
        applied: true,
        score: exposure,
        detail: app.inputCount === 0 ? 'No data sent to this app: exposure 0' : `${basis}: exposure ${exposure} of 100`,
      },
      {
        id: RiskStepId.CatalogFloor,
        applied: !knownVendor,
        score: floored,
        detail: knownVendor
          ? `${catalogEntry.name} by ${catalogEntry.vendor} is in the catalog of known apps: no change`
          : floored === exposure
            ? `Not in the catalog of known apps: at least ${RISK_THRESHOLDS.medium}, already above it`
            : `Not in the catalog of known apps: raised to ${RISK_THRESHOLDS.medium} (medium)`,
      },
      {
        id: RiskStepId.AllowedOverride,
        applied: allowed,
        score,
        detail: allowed ? 'Allowed by your team: set to 0' : `Verdict is ${app.verdict}: no change`,
      },
    ];

    const reason = allowed
      ? `Allowed by your team. ${basis}`
      : knownVendor
        ? basis
        : `Unknown vendor (not in the catalog), so at least medium. ${basis}`;
    const risk: RiskAssessment = {
      score,
      level: levelFor(score),
      inputEvents: app.inputCount,
      knownVendor,
      reason,
      steps,
    };
    return { domain: app.appDomain, risk };
  });
  return fromPairs(map(assessments, (a) => [a.domain, a.risk]));
}
