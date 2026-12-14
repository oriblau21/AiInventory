import { clamp, filter, includes, join, last, max, round, size, split, sumBy } from 'lodash-es';
import type { AppStats } from '../domain/apps.js';
import { lookupApp, VendorTier } from './catalog.js';
import {
  BAIT_KEYWORDS,
  FILE_SHARE_SATURATION,
  HEURISTIC_POINTS,
  INPUT_SHARE_BASELINE,
  REACH_SATURATION,
  RECENCY_WINDOWS_DAYS,
  RISK_THRESHOLDS,
  RISK_WEIGHTS,
  RISKY_TLDS,
  VENDOR_TIER_SIGNAL,
  type RiskFactorKey,
} from './config.js';

export enum RiskLevel {
  Low = 'low',
  Medium = 'medium',
  High = 'high',
}

export interface RiskFactor {
  key: RiskFactorKey;
  /** 0..1 strength of the signal. */
  signal: number;
  /** Points contributed: signal x weight. */
  points: number;
  weight: number;
  /** Human-readable reason, for the UI's risk explanation. */
  reason: string;
}

export interface RiskAssessment {
  score: number;
  level: RiskLevel;
  factors: RiskFactor[];
}

export interface RiskContext {
  /** Distinct users in the tenant (denominator for reach). */
  tenantUsers: number;
  now: number;
}

const DAY_MS = 86_400_000;
const pct = (value: number): string => `${round(value * 100)}%`;

/** Heuristic signal (0..1) from the domain string alone, with the reasons that fired. */
export function domainHeuristics(domain: string): { signal: number; hits: string[] } {
  const hits: string[] = [];
  let points = 0;
  const tld = last(split(domain, '.')) ?? '';
  if (includes(RISKY_TLDS, tld)) {
    points += HEURISTIC_POINTS.riskyTld;
    hits.push(`.${tld} domain`);
  }
  const keywords = filter(BAIT_KEYWORDS, (word) => includes(domain, word));
  points += size(keywords) * HEURISTIC_POINTS.baitKeyword;
  if (size(keywords) > 0) hits.push(`bait words (${join(keywords, ', ')})`);
  if (size(split(domain, '-')) - 1 >= 2) {
    points += HEURISTIC_POINTS.manyHyphens;
    hits.push('many hyphens');
  }
  if (/\d/.test(domain)) {
    points += HEURISTIC_POINTS.digits;
    hits.push('digits in name');
  }
  return { signal: clamp(points, 0, 1), hits };
}

const factor = (key: RiskFactorKey, signal: number, reason: string): RiskFactor => {
  const s = clamp(signal, 0, 1);
  return { key, signal: round(s, 2), weight: RISK_WEIGHTS[key], points: round(s * RISK_WEIGHTS[key], 1), reason };
};

export const levelFor = (score: number): RiskLevel =>
  score >= RISK_THRESHOLDS.high ? RiskLevel.High : score >= RISK_THRESHOLDS.medium ? RiskLevel.Medium : RiskLevel.Low;

/**
 * Risk score 0-100 for one app: who the vendor is (catalog), what the domain
 * looks like (heuristics), and how it is used (uploads, inputs, reach,
 * recency). Pure, so it is cheap to compute per request over the rollups.
 */
export function assessRisk(app: AppStats, { tenantUsers, now }: RiskContext): RiskAssessment {
  const entry = lookupApp(app.appDomain);
  const tier = entry?.tier ?? VendorTier.Unknown;
  const events = max([app.eventCount, 1]) ?? 1;

  const fileShare = app.fileCount / events;
  const inputShare = app.inputCount / events;
  const reach = tenantUsers > 0 ? app.userCount / tenantUsers : 0;
  const ageDays = (now - app.lastSeen) / DAY_MS;
  const heuristics = domainHeuristics(app.appDomain);

  const factors: RiskFactor[] = [
    factor(
      'vendorTrust',
      VENDOR_TIER_SIGNAL[tier],
      tier === VendorTier.Unknown ? 'Unknown vendor, not in the app catalog' : `${entry?.vendor ?? ''} (${tier} vendor)`,
    ),
    factor(
      'domainHeuristics',
      heuristics.signal,
      size(heuristics.hits) > 0 ? `Suspicious domain: ${join(heuristics.hits, ', ')}` : 'Domain looks ordinary',
    ),
    factor('fileUploads', fileShare / FILE_SHARE_SATURATION, `${pct(fileShare)} of events upload files`),
    factor(
      'dataInput',
      (inputShare - INPUT_SHARE_BASELINE) / (1 - INPUT_SHARE_BASELINE),
      `${pct(inputShare)} of events send data in`,
    ),
    factor('reach', reach / REACH_SATURATION, `${app.userCount} of ${tenantUsers} people (${pct(reach)})`),
    factor(
      'recency',
      ageDays <= RECENCY_WINDOWS_DAYS.full ? 1 : ageDays <= RECENCY_WINDOWS_DAYS.half ? 0.5 : 0,
      ageDays <= 1 ? 'Active in the last day' : `Last seen ${round(ageDays)} days ago`,
    ),
  ];

  const score = clamp(round(sumBy(factors, 'points')), 0, 100);
  return { score, level: levelFor(score), factors };
}
