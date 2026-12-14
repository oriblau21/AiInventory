import { filter, fromPairs, isUndefined, map, max, round, size } from 'lodash-es';
import { Verdict, type AppStats } from '../domain/apps.js';
import { lookupApp } from './catalog.js';
import { RISK_THRESHOLDS } from './config.js';

export enum RiskLevel {
  Low = 'low',
  Medium = 'medium',
  High = 'high',
}

export enum RiskStepId {
  Exposure = 'exposure',
  CatalogFloor = 'catalogFloor',
  AllowedOverride = 'allowedOverride',
}

export interface RiskStep {
  id: RiskStepId;

  applied: boolean;

  score: number;

  detail: string;
}

export interface RiskAssessment {
  score: number;
  level: RiskLevel;

  inputEvents: number;

  knownVendor: boolean;

  reason: string;

  steps: RiskStep[];
}

export const levelFor = (score: number): RiskLevel =>
  score >= RISK_THRESHOLDS.high ? RiskLevel.High : score >= RISK_THRESHOLDS.medium ? RiskLevel.Medium : RiskLevel.Low;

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
